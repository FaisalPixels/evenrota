import EvenrotaSubscriptions
import Foundation
import Observation

@MainActor
@Observable
final class InsightsModel {
    enum Mode { case fairness, compare }

    struct Services {
        var fairness: @MainActor (Data, String, String) async throws -> FairnessData
        var compare: @MainActor (Data, String, String) async throws -> CompareData
        var prepare: @MainActor (Data, String, String) async throws -> ComparePreparation
        var solve: @MainActor (Data, Duration) async throws -> Data
        var review: @MainActor (Data, String, String, String, Data) async throws -> CompareReview
        var useDraft: @MainActor (Data, String, String, String, Data) async throws -> Data
        var cleanUp: @MainActor () async -> Void
    }

    let mode: Mode
    private(set) var month: String
    private(set) var fairness: FairnessData?
    private(set) var comparison: CompareData?
    private(set) var proposal: CompareReview?
    private(set) var proposalId: UUID?
    private(set) var isLoading = false
    private(set) var isSolving = false
    private(set) var isApplying = false
    private(set) var failed = false
    private(set) var applied = false
    @ObservationIgnored private weak var session: DocumentSession?
    @ObservationIgnored private let injected: Services?
    @ObservationIgnored private let lease: SolveLease
    @ObservationIgnored private var route: RotaExportRoute?
    @ObservationIgnored private var result: Data?
    @ObservationIgnored private var task: Task<Void, Never>?
    @ObservationIgnored private var cleanup: Task<Void, Never>?
    private var version = 0
    private var closed = true
    private var cancelled = false

    init(mode: Mode, month: String? = nil, services: Services? = nil, lease: SolveLease = .shared) {
        self.mode = mode
        self.month = month ?? String(SetupClock().today().prefix(7))
        self.injected = services
        self.lease = lease
    }

    static func live(_ session: DocumentSession) -> Services {
        let engine = session.engine
        let core = InsightsCore(engine: engine)
        return Services(
            fairness: { try await core.fairness($0, department: $1, month: $2) },
            compare: { try await core.compare($0, department: $1, month: $2) },
            prepare: { try await core.prepare($0, department: $1, month: $2) },
            solve: {
                #if DEBUG
                if let result = LaunchOptions.compareSolveResult { return result }
                #endif
                return try await engine().generate($0, lane: .solve, timeout: $1).json
            },
            review: { try await core.review($0, department: $1, month: $2, token: $3, result: $4) },
            useDraft: { try await core.useDraft($0, department: $1, month: $2, token: $3, result: $4) },
            cleanUp: { await engine().cancelSolves() }
        )
    }

    func attach(_ session: DocumentSession) {
        self.session = session
        closed = false
    }

    func adopt(_ month: String) {
        guard self.month != month else { return }
        invalidate()
        self.month = month
    }

    func shift(_ delta: Int) async {
        let current = month
        let attempt = version
        do {
            let next = try await InputsCore().shiftMonth(current, delta)
            guard !closed, version == attempt, month == current else { return }
            adopt(next)
        } catch { if version == attempt, !closed { failed = true } }
    }

    func isCurrent(_ session: DocumentSession) -> Bool {
        !closed && route?.matches(session, month: month) == true
    }

    var canGenerate: Bool {
        guard let session else { return false }
        return isCurrent(session) && comparison?.eligible == true && !isSolving && !isApplying && !lease.isBusy
    }

    var canApply: Bool {
        guard let session else { return false }
        return isCurrent(session) && proposal != nil && result != nil && !isSolving && !isApplying && !lease.isBusy
    }

    func refresh() async {
        invalidate()
        guard !closed, let session, let captured = RotaExportRoute(session: session, month: month) else { return }
        let attempt = version
        let services = injected ?? Self.live(session)
        route = captured
        isLoading = true
        defer { if attempt == version { isLoading = false } }
        do {
            if mode == .fairness {
                let next = try await services.fairness(captured.state, captured.departmentId, captured.month)
                guard current(captured, session, attempt), !Task.isCancelled else { return }
                fairness = next
            } else {
                let next = try await services.compare(captured.state, captured.departmentId, captured.month)
                guard current(captured, session, attempt), !Task.isCancelled else { return }
                comparison = next
            }
        } catch {
            if current(captured, session, attempt), !Task.isCancelled { failed = true }
        }
    }

    func generate() {
        guard canGenerate, let session, session.pro.allows(.generate), let captured = route,
              let token = lease.acquire(sessionID: session.id,
                                        document: session.store.fileURL.path(percentEncoded: false),
                                        purpose: .comparison, departmentId: captured.departmentId, month: month) else { return }
        let services = injected ?? Self.live(session)
        let attempt = version
        cancelled = false
        cleanup = nil
        isSolving = true
        proposal = nil
        proposalId = nil
        result = nil
        failed = false
        applied = false
        task = Task { @MainActor in
            defer {
                lease.release(token)
                isSolving = false
                task = nil
                cleanup = nil
            }
            do {
                let ready = try await services.prepare(captured.state, captured.departmentId, captured.month)
                try check(captured, session, attempt)
                let output = try await services.solve(ready.input, .milliseconds(ready.budgetMilliseconds))
                try check(captured, session, attempt)
                let review = try await services.review(captured.state, captured.departmentId, captured.month, ready.token, output)
                try check(captured, session, attempt)
                // The subscription can end while the solver runs: the proposal is dropped.
                guard session.pro.allows(.generate) else { throw CancellationError() }
                proposal = review
                proposalId = UUID()
                result = output
            } catch {
                if current(captured, session, attempt), !cancelled, !Task.isCancelled { failed = true }
                if cleanup == nil { cleanup = Task { @MainActor in await services.cleanUp() } }
            }
            // Cancellation may arrive after review; cleanup finishes before the lease is released.
            await cleanup?.value
        }
    }

    func cancel() {
        guard isSolving else { return }
        cancelled = true
        task?.cancel()
        proposal = nil
        proposalId = nil
        result = nil
        if cleanup == nil, let session {
            let services = injected ?? Self.live(session)
            cleanup = Task { @MainActor in await services.cleanUp() }
        }
    }

    func settle() async { await task?.value }

    func useDraft(confirmedId: UUID) async {
        guard canApply, proposalId == confirmedId, let session, let captured = route, let proposal, let result else { return }
        let pro = session.pro
        guard pro.allows(.applyGeneratedProposal) else {
            failed = true
            return
        }
        let attempt = version
        let services = injected ?? Self.live(session)
        isApplying = true
        failed = false
        defer { isApplying = false }
        do {
            let saved = try await session.edit(allowApply: { [weak self, weak session] in
                guard let self, let session else { return false }
                return self.current(captured, session, attempt) && self.proposalId == confirmedId && !self.lease.isBusy
                    && pro.allows(.applyGeneratedProposal)
            }) { [weak self] state in
                guard let self, self.current(captured, session, attempt), state == captured.state,
                      pro.allows(.applyGeneratedProposal) else {
                    throw CancellationError()
                }
                let next = try await services.useDraft(state, captured.departmentId, captured.month, proposal.token, result)
                guard pro.allows(.applyGeneratedProposal) else { throw CancellationError() }
                return next
            }
            if saved {
                self.proposal = nil
                self.proposalId = nil
                self.result = nil
                applied = true
            }
        } catch { if current(captured, session, attempt) { failed = true } }
    }

    func close() {
        closed = true
        invalidate()
    }

    private func current(_ captured: RotaExportRoute, _ session: DocumentSession, _ attempt: Int) -> Bool {
        !closed && self.session === session && version == attempt && captured.matches(session, month: month)
    }

    private func check(_ captured: RotaExportRoute, _ session: DocumentSession, _ attempt: Int) throws {
        guard current(captured, session, attempt), !cancelled, !Task.isCancelled else { throw CancellationError() }
    }

    private func invalidate() {
        version += 1
        cancel()
        route = nil
        fairness = nil
        comparison = nil
        proposal = nil
        proposalId = nil
        result = nil
        isLoading = false
        failed = false
    }
}
