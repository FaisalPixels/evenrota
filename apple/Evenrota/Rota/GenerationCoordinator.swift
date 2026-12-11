// One window's Generate: how long it lives, how it is cancelled and retried,
// and how its result lands on the document (plan 210a). The scheduling
// itself stays in the shared TypeScript core; this only orchestrates it.
//
//   - the global SolveLease means one solve at a time, anywhere in the app;
//   - the solve runs *outside* DocumentSession.edit, so an interleaving
//     change (the backup time, say) makes the guarded commit run again on the
//     newer copy and never makes the engine solve twice;
//   - cancellation, a reload and a restore are all checked around every
//     await: `Task.isCancelled` alone is not enough, because `edit` runs the
//     transform in a task of its own;
//   - the engine's solves are stopped *while the lease is still held*, so an
//     old cancellation can never stop a newer job's solve.
import EvenrotaSubscriptions
import Foundation
import Observation

@MainActor
@Observable
final class GenerationCoordinator {
    /// What was asked for, kept whole so a retry repeats the same seed and
    /// options against whatever the document holds then.
    struct Request: Equatable, Sendable {
        let departmentId: String
        let month: String
        let editing: Bool
        /// The core's generation configuration (mode, seed, boundary, options), as JSON.
        let generation: Data
    }

    enum Phase: Sendable {
        case preparing
        case solving
        case committing
        case cancelling
    }

    /// The job running now.
    struct Job: Identifiable, Sendable {
        let owner: SolveLease.Owner
        let request: Request
        let startedAt: Date
        var phase: Phase

        var id: UUID { owner.jobID }
    }

    /// How a job ended. A cancelled or superseded job is not a failure and
    /// says nothing to the Scheduler; a timed-out or restarted engine can be
    /// tried again.
    enum Outcome: Equatable, Sendable {
        case applied
        case refused(RotaRefusal)
        case cancelled
        case error(String, retryable: Bool)
    }

    /// The core calls this job is made of, so tests can drive every gate,
    /// refusal and timeout without a solver.
    struct Services {
        var prepare: @MainActor (_ state: Data, _ departmentId: String, _ month: String, _ editing: Bool, _ generation: Data) async throws -> RotaPreparationResult
        var solve: @MainActor (_ input: Data, _ budget: Duration) async throws -> Data
        var commit: @MainActor (_ state: Data, _ departmentId: String, _ month: String, _ editing: Bool,
                                _ preparation: Data, _ output: Data, _ now: String, _ cancelled: Bool) async throws -> RotaResult
        /// Stops the engine's solves after an error or a cancellation.
        var cleanUp: @MainActor () async -> Void
        var now: @MainActor () -> Date
    }

    /// The running job, or nil. Drives the source month's own busy state.
    private(set) var job: Job?
    /// How the last job ended.
    private(set) var lastOutcome: Outcome?

    /// Called once before the solver starts, for the view's Undo entry.
    var onPrepared: (@MainActor (UUID, RotaSnapshot) -> Void)?
    /// Called once when the job ends: the committed snapshot, or nil when
    /// nothing was applied and the prepared entry must be removed.
    var onFinished: (@MainActor (UUID, RotaSnapshot?) -> Void)?

    @ObservationIgnored private(set) weak var session: DocumentSession?
    @ObservationIgnored private let lease: SolveLease
    @ObservationIgnored private let services: Services
    @ObservationIgnored private var task: Task<Void, Never>?
    @ObservationIgnored private var cleanupTask: Task<Void, Never>?
    @ObservationIgnored private var token: SolveLease.Token?
    /// Set by `cancel()`: the unstructured child `edit` runs is not cancelled
    /// by cancelling this job's task, so the flag is checked as well.
    @ObservationIgnored private var cancellationRequested = false
    @ObservationIgnored private var lastRequest: Request?

    init(session: DocumentSession, lease: SolveLease = .shared, services: Services? = nil) {
        self.session = session
        self.lease = lease
        self.services = services ?? Self.live(session: session)
    }

    /// The live calls: the shared core and the window's engine, captured as a
    /// value so the coordinator's services never hold the session.
    static func live(session: DocumentSession) -> Services {
        let engine = session.engine
        let core = RotaCore(engine: engine)
        return Services(
            prepare: { state, departmentId, month, editing, generation in
                try await core.prepareGeneration(state, departmentId: departmentId, month: month,
                                                 editing: editing, generation: generation)
            },
            solve: { input, budget in
                try await engine().generate(input, lane: .solve, timeout: budget).json
            },
            commit: { state, departmentId, month, editing, preparation, output, now, cancelled in
                try await core.commitGeneration(state, departmentId: departmentId, month: month,
                                                editing: editing, preparation: preparation,
                                                output: output, now: now, cancelled: cancelled)
            },
            cleanUp: { await engine().cancelSolves() },
            now: { Date() }
        )
    }

    var isBusy: Bool { job != nil }
    var retryRequest: Request? { lastRequest }

    /// Starts one Generate, or refuses it without touching the engine: a job
    /// already runs here or elsewhere, the document is not ready, or this
    /// window is blocked. The lease is taken before the first await.
    @discardableResult
    func start(_ request: Request) -> Bool {
        guard job == nil else { return refuse("busy") }
        guard let session, session.status == .ready, !session.conflict, session.state != nil else { return refuse("not-ready") }
        guard session.pro.allows(.generate) else { return refuse(ProAccess.refusalCode) }
        guard let token = lease.acquire(sessionID: session.id,
                                        document: session.store.fileURL.path(percentEncoded: false),
                                        purpose: .generation, departmentId: request.departmentId, month: request.month) else {
            return refuse("busy")
        }
        self.token = token
        cancellationRequested = false
        cleanupTask = nil
        lastRequest = request
        lastOutcome = nil
        job = Job(owner: token.owner, request: request, startedAt: services.now(), phase: .preparing)
        task = Task { @MainActor [weak self] in
            await self?.run(token: token, request: request)
        }
        return true
    }

    /// Runs the same request again — the same seed and options — against the
    /// document as it is now.
    @discardableResult
    func retry() -> Bool {
        guard let request = lastRequest else { return false }
        return start(request)
    }

    /// Asks the running job to stop. Its clean-up still runs under the lease.
    func cancel() {
        guard job != nil else { return }
        cancellationRequested = true
        job?.phase = .cancelling
        task?.cancel()
        if cleanupTask == nil {
            cleanupTask = Task { @MainActor [services] in await services.cleanUp() }
        }
    }

    /// Waits until the running job, including its clean-up, has settled.
    func settle() async {
        await task?.value
    }

    // MARK: The job

    private func run(token: SolveLease.Token, request: Request) async {
        var prepared: RotaPreparedGeneration?
        var committedSnapshot: RotaSnapshot?
        var outcome: Outcome
        do {
            let captured = try await captureReadyState(token)
            let preparation = try await services.prepare(captured.state, request.departmentId, request.month,
                                                         request.editing, request.generation)
            try check(token, epoch: captured.epoch)
            switch preparation {
            case .refused(let refusal): throw Stop.refused(refusal)
            case .ready(let ready): prepared = ready
            }
            guard let ready = prepared else { throw Stop.cancelled }
            onPrepared?(token.owner.jobID, ready.snapshot)
            try check(token, epoch: captured.epoch)
            job?.phase = .solving
            // The one solve, outside `edit`: a repeated commit never solves again.
            let output = try await services.solve(ready.input, .milliseconds(ready.budgetMilliseconds))
            try check(token, epoch: captured.epoch)
            job?.phase = .committing
            let now = services.now().ISO8601Format()
            let handed = Handoff()
            guard let session else { throw Stop.cancelled }
            let applied = try await session.edit(allowApply: { [weak self, weak session] in
                guard let self, let session else { return false }
                return self.canApply(token, epoch: captured.epoch, to: session)
            }) { [weak self] state in
                guard let self else { throw Stop.cancelled }
                try self.check(token, epoch: captured.epoch)
                try self.checkPro()
                let result = try await self.services.commit(state, request.departmentId, request.month, request.editing,
                                                            ready.preparation, output, now, false)
                try self.check(token, epoch: captured.epoch)
                // The subscription can end while the solver runs: nothing is written then.
                try self.checkPro()
                guard result.ok, let next = result.state else {
                    throw Stop.refused(result.refusal ?? RotaRefusal(code: "failed", message: nil))
                }
                handed.result = result
                return next
            }
            // A commit that changed nothing, or an edit that never landed, is
            // never reported as applied.
            guard applied, let result = handed.result, result.ok else {
                throw Stop.refused(RotaRefusal(code: "not-applied", message: nil))
            }
            committedSnapshot = result.snapshot
            outcome = .applied
        } catch let stop as Stop {
            switch stop {
            case .cancelled: outcome = .cancelled
            case .refused(let refusal): outcome = .refused(refusal)
            }
        } catch is DocumentSession.EditDropped {
            outcome = .cancelled
        } catch let error as EngineError {
            switch error {
            case .cancelled, .superseded: outcome = .cancelled
            case .timedOut, .restarted: outcome = .error(error.description, retryable: true)
            default: outcome = .error(error.description, retryable: false)
            }
        } catch {
            outcome = .error(String(describing: error), retryable: false)
        }
        // Still the owner? A newer job's lease is never freed here, and its
        // solve is never cancelled by this job's clean-up.
        guard lease.holds(token), job?.owner.jobID == token.owner.jobID else { return }
        if outcome != .applied {
            if cleanupTask == nil {
                cleanupTask = Task { @MainActor [services] in await services.cleanUp() }
            }
        }
        await cleanupTask?.value
        let finishedJobID = token.owner.jobID
        let finishedSnapshot = outcome == .applied ? committedSnapshot : nil
        let finish = onFinished
        lease.release(token)
        self.token = nil
        job = nil
        task = nil
        cleanupTask = nil
        cancellationRequested = false
        lastOutcome = outcome
        if prepared != nil { finish?(finishedJobID, finishedSnapshot) }
    }

    /// Waits for earlier edits and returns only raw state/epoch, releasing
    /// its strong session reference before preparation and solving begin.
    private func captureReadyState(_ token: SolveLease.Token) async throws -> CapturedState {
        guard let session else { throw Stop.cancelled }
        await session.editsSettled()
        try check(token)
        guard session.status == .ready, !session.conflict, let state = session.state else {
            throw Stop.refused(RotaRefusal(code: "not-ready", message: nil))
        }
        return CapturedState(state: state, epoch: session.loadEpoch)
    }

    /// Cancellation, ownership and the document's load epoch, checked around
    /// every await.
    private func check(_ token: SolveLease.Token, epoch: Int? = nil) throws {
        if cancellationRequested || Task.isCancelled { throw Stop.cancelled }
        guard self.token == token, lease.holds(token), job?.owner.jobID == token.owner.jobID else {
            throw Stop.cancelled
        }
        if let epoch, session?.loadEpoch != epoch { throw Stop.cancelled }
    }

    /// The final synchronous write permission, evaluated in DocumentSession
    /// immediately before it accepts the edit result.
    private func canApply(_ token: SolveLease.Token, epoch: Int, to session: DocumentSession) -> Bool {
        !cancellationRequested
            && self.token == token
            && lease.holds(token)
            && job?.owner.jobID == token.owner.jobID
            && self.session === session
            && session.loadEpoch == epoch
            && session.status == .ready
            && !session.conflict
            && session.pro.allows(.generate)
    }

    /// Evenrota Pro, asked again around the commit (plan 240).
    private func checkPro() throws {
        guard session?.pro.allows(.generate) == true else { throw Stop.refused(ProAccess.refusal) }
    }

    private func refuse(_ code: String) -> Bool {
        lastOutcome = .refused(RotaRefusal(code: code, message: nil))
        return false
    }

    private enum Stop: Error {
        case cancelled
        case refused(RotaRefusal)
    }

    private struct CapturedState {
        let state: Data
        let epoch: Int
    }

    /// What the guarded commit handed over, from inside `edit`'s own task.
    @MainActor
    private final class Handoff {
        var result: RotaResult?
    }
}
