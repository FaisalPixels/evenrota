import EvenrotaSubscriptions
import Foundation
import Observation

/// The non-visual state and orchestration for one Rota presentation.
///
/// AppState remains opaque here.  The shared core owns all Rota policy and
/// every document mutation goes through `DocumentSession.edit`.
@MainActor
@Observable
final class RotaModel {
    typealias ViewService = @MainActor (Data, String, String, Bool, String) async throws -> RotaViewData
    typealias CandidatesService = @MainActor (Data, String, String, Bool, Data) async throws -> RotaCandidatesData
    typealias PreviewService = @MainActor (Data, String, String, Bool, Data) async throws -> RotaPreviewData
    typealias CommitService = @MainActor (Data, String, String, Bool, Data, String) async throws -> RotaResult
    typealias RestoreService = @MainActor (Data, String, String, Bool, RotaSnapshot) async throws -> RotaResult
    typealias DiscardService = @MainActor (Data, String, String, Bool) async throws -> RotaResult
    typealias ShiftMonthService = @MainActor (String, Int) async throws -> String

    struct ExplanationServices {
        let prepare: @MainActor (Data, String, String, Bool, Data) async throws -> RotaPreparedExplanation
        let solve: @MainActor (Data, Duration) async throws -> Data
        let review: @MainActor (Data, String, String, Bool, Data, String, Data) async throws -> RotaExplanationPreview
        let cleanUp: @MainActor () async -> Void
    }

    struct PublicationServices {
        let preview: @MainActor (Data, String, String, Bool) async throws -> RotaPublishPreview
        let commit: @MainActor (Data, String, String, Bool, String, String, String) async throws -> RotaResult
        let history: @MainActor (Data, String, String, Bool) async throws -> RotaRevisionHistory
    }

    /// A small seam for model tests.  The live value is made from the
    /// attached session's engine and contains no reference to the session.
    struct Services {
        let view: ViewService
        let candidates: CandidatesService
        let preview: PreviewService
        let commit: CommitService
        let restore: RestoreService?
        let discard: DiscardService?
        let shiftMonth: ShiftMonthService
        let explanation: ExplanationServices?
        let publication: PublicationServices?

        init(view: @escaping ViewService,
             candidates: @escaping CandidatesService,
             preview: @escaping PreviewService,
             commit: @escaping CommitService,
             shiftMonth: @escaping ShiftMonthService,
             restore: RestoreService? = nil,
             discard: DiscardService? = nil,
             explanation: ExplanationServices? = nil,
             publication: PublicationServices? = nil) {
            self.view = view
            self.candidates = candidates
            self.preview = preview
            self.commit = commit
            self.restore = restore
            self.discard = discard
            self.shiftMonth = shiftMonth
            self.explanation = explanation
            self.publication = publication
        }
    }

    private struct Context: Equatable {
        let sessionID: UUID
        let loadEpoch: Int
        let state: Data
        let departmentID: String
        let month: String
        let editing: Bool
        let routeEpoch: Int

        var routeKey: RouteKey {
            RouteKey(sessionID: sessionID, loadEpoch: loadEpoch, departmentID: departmentID,
                     month: month, editing: editing, routeEpoch: routeEpoch)
        }
    }

    private struct RouteKey: Equatable {
        let sessionID: UUID
        let loadEpoch: Int
        let departmentID: String
        let month: String
        let editing: Bool
        let routeEpoch: Int
    }

    private struct Proposal: Equatable {
        let action: Data
        let token: String
        let context: Context
    }

    private struct HistoryScope: Equatable {
        let route: RouteKey
        let revisionCount: Int
    }

    private struct GenerationBinding {
        let context: Context
        var jobID: UUID?
    }

    private final class EditHandoff {
        var result: RotaResult?
    }

    private enum EditFailure: Error {
        case stale
        case refused(RotaRefusal)
        case noChange
    }

    private struct GenerationMetadata: Decodable {
        struct Record: Decodable {
            struct Department: Decodable { let id: String }
            struct Month: Decodable {
                struct LastGeneration: Decodable {
                    let seed: Int?
                    let status: String?
                }
                let lastGeneration: LastGeneration?
            }
            let department: Department
            let months: [String: Month]?
        }

        let activeDepartmentId: String?
        let departments: [Record]

        func generation(departmentID: String, month: String) -> Record.Month.LastGeneration? {
            guard activeDepartmentId == departmentID,
                  let record = departments.first(where: { $0.department.id == departmentID }),
                  let monthRecord = record.months?[month] else { return nil }
            return monthRecord.lastGeneration
        }
    }

    @ObservationIgnored private let clock: SetupClock
    @ObservationIgnored private let injectedServices: Services?
    @ObservationIgnored private var services: Services?
    @ObservationIgnored private(set) weak var session: DocumentSession?
    @ObservationIgnored private var routeEpoch = 0
    @ObservationIgnored private var refreshGeneration = 0
    @ObservationIgnored private var candidateGeneration = 0
    @ObservationIgnored private var previewGeneration = 0
    @ObservationIgnored private var shiftGeneration = 0
    @ObservationIgnored private var editGeneration = 0
    @ObservationIgnored private var explanationGeneration = 0
    @ObservationIgnored private var viewContext: Context?
    @ObservationIgnored private var viewIsFresh = false
    @ObservationIgnored private var proposal: Proposal?
    private var undoHistory: [RotaSnapshot] = []
    private var undoScope: HistoryScope?
    @ObservationIgnored private var generationBinding: GenerationBinding?
    @ObservationIgnored private var documentSessionID: UUID?
    @ObservationIgnored private var documentLoadEpoch: Int?
    @ObservationIgnored private var documentDepartmentID: String?
    @ObservationIgnored private var documentRevisionCount: Int?

    private(set) var month: String
    private(set) var editing = false
    private(set) var view: RotaViewData?
    private(set) var error: String?
    private(set) var isRefreshing = false
    private(set) var isEditing = false
    private(set) var isShifting = false
    private(set) var candidates: RotaCandidatesData?
    private(set) var preview: RotaPreviewData?
    private(set) var isLoadingCandidates = false
    private(set) var isPreviewing = false
    private(set) var isExplaining = false
    private(set) var explanationPreview: RotaExplanationPreview?
    private(set) var publicationPreview: RotaPublishPreview?
    private(set) var revisionHistory: RotaRevisionHistory?
    private(set) var isLoadingPublication = false
    private var publicationContext: Context?
    private var publicationGeneration = 0

    var canPublish: Bool {
        isCurrentView && !isEditing && !isLoadingPublication && !SolveLease.shared.isBusy &&
            (view?.published == false || editing) &&
            view?.actions.canPublish == true
    }

    var canApplyPublication: Bool {
        guard let context = publicationContext else { return false }
        return canPublish && publicationPreview?.accepted == true && matches(context)
    }

    func clearPublication() {
        publicationGeneration += 1
        publicationPreview = nil
        publicationContext = nil
        revisionHistory = nil
        isLoadingPublication = false
    }

    func reviewPublication(history: Bool = false) async {
        guard isCurrentView, !isEditing, !SolveLease.shared.isBusy,
              let session, let publication = services?.publication,
              let context = makeContext(session) else { return }
        clearPublication()
        let operation = publicationGeneration
        isLoadingPublication = true
        error = nil
        defer {
            if operation == publicationGeneration { isLoadingPublication = false }
        }
        do {
            if history {
                let result = try await publication.history(context.state, context.departmentID, context.month, context.editing)
                guard !Task.isCancelled, operation == publicationGeneration, matches(context) else { return }
                revisionHistory = result
            } else {
                let result = try await publication.preview(context.state, context.departmentID, context.month, context.editing)
                guard !Task.isCancelled, operation == publicationGeneration, matches(context) else { return }
                publicationPreview = result
                publicationContext = context
            }
        } catch {
            guard !Task.isCancelled, operation == publicationGeneration, matches(context) else { return }
            self.error = Self.safeError
        }
    }

    /// The returned file is the exact published state, not whatever a later export retry finds.
    func publish(note: String) async -> BackupDocument? {
        guard canApplyPublication, let session, let publication = services?.publication,
              let context = publicationContext, let review = publicationPreview else { return nil }
        let pro = session.pro
        guard pro.allows(.publish) else {
            error = Self.proRequired
            return nil
        }
        editGeneration += 1
        let operation = editGeneration
        let reviewGeneration = publicationGeneration
        isEditing = true
        error = nil
        let now = Date()
        let exportedAt = BackupFile.isoString(now)
        var backup: BackupDocument?
        func current() -> Bool {
            !Task.isCancelled && isCurrentOperation(operation) &&
                publicationGeneration == reviewGeneration && matches(context) &&
                !SolveLease.shared.isBusy
        }
        defer {
            if editGeneration == operation { isEditing = false }
        }
        do {
            let applied = try await session.edit(allowApply: { current() && pro.allows(.publish) }) { state in
                guard current(), state == context.state else { throw EditFailure.stale }
                guard pro.allows(.publish) else { throw EditFailure.refused(ProAccess.refusal) }
                let result = try await publication.commit(state, context.departmentID, context.month,
                    context.editing, review.token, exportedAt, note)
                // The subscription can end during the commit: nothing is published then.
                guard pro.allows(.publish) else { throw EditFailure.refused(ProAccess.refusal) }
                guard current(), let next = result.state, result.ok else {
                    throw EditFailure.refused(result.refusal ?? RotaRefusal(code: "stale", message: nil))
                }
                backup = BackupDocument((try BackupFile.serialise(state: next, exportedAt: exportedAt),
                    BackupFile.fileName(at: now), exportedAt))
                return next
            }
            guard applied else { return nil }
            // Refresh may already have observed the new Revision and invalidated this presentation.
            clearHistory()
            if matchesRoute(context) {
                editing = false
                routeEpoch += 1
                clearTransient()
                await refresh()
            }
            return backup
        } catch {
            if current() { self.error = pro.allows(.publish) ? Self.safeError : Self.proRequired }
            return nil
        }
    }

    func explain(target: Data) async {
        guard canEdit, view?.published == false, let session, let services,
              let explanation = services.explanation, let context = makeContext(session),
              let lease = SolveLease.shared.acquire(sessionID: session.id,
                  document: session.store.fileURL.path(percentEncoded: false), purpose: .explanation,
                  departmentId: context.departmentID, month: context.month) else { return }
        clearProposal()
        let operation = explanationGeneration
        isExplaining = true
        error = nil
        defer {
            isExplaining = false
            SolveLease.shared.release(lease)
        }
        func current() -> Bool {
            !Task.isCancelled && explanationGeneration == operation && matches(context) &&
                SolveLease.shared.holds(lease)
        }
        do {
            let prepared = try await explanation.prepare(context.state, context.departmentID,
                                                        context.month, context.editing, target)
            guard current() else {
                await explanation.cleanUp()
                return
            }
            let output = try await explanation.solve(prepared.input, .milliseconds(prepared.budgetMilliseconds))
            guard current() else {
                await explanation.cleanUp()
                return
            }
            let reviewed = try await explanation.review(context.state, context.departmentID, context.month,
                                                        context.editing, target, prepared.token, output)
            guard current() else {
                await explanation.cleanUp()
                return
            }
            let action = JSONInput.object([
                ("type", .string("apply-explanation")), ("target", .raw(target)),
                ("token", .string(prepared.token)), ("explanation", .raw(output))
            ]).data
            let checked = try await services.preview(context.state, context.departmentID, context.month,
                                                     context.editing, action)
            await explanation.cleanUp()
            guard current(), isCurrentView else { return }
            explanationPreview = reviewed
            preview = checked
            if reviewed.accepted && checked.accepted {
                proposal = Proposal(action: action, token: checked.token, context: context)
            } else {
                error = Self.message(for: reviewed.refusal ?? checked.refusal)
            }
        } catch {
            await explanation.cleanUp()
            guard current() else { return }
            self.error = Self.safeError
        }
    }

    init(month: String? = nil, clock: SetupClock = SetupClock(), services: Services? = nil) {
        self.clock = clock
        self.injectedServices = services
        let todayMonth = String(clock.today().prefix(7))
        self.month = Self.validMonth(month) ? month! : todayMonth
    }

    /// Whether the current core view permits a basic edit right now.
    var canEdit: Bool {
        guard let session, isReady(session), !isRefreshing, !isEditing, !SolveLease.shared.isBusy,
              isCurrentView, let view else { return false }
        return view.actions.canEdit
    }

    /// Whether the current view can start generation.  Generation policy
    /// remains in the shared core; this only checks local freshness and locks.
    var canGenerate: Bool {
        guard let session, isReady(session), !isRefreshing, !isEditing, !SolveLease.shared.isBusy,
              isCurrentView, view != nil else { return false }
        return true
    }

    /// Whether the current view can restore the latest token-bound snapshot.
    var canUndo: Bool {
        guard canEdit, let session, let context = makeContext(session),
              let scope = undoScope, scope == historyScope(context),
              let snapshot = undoHistory.last,
              view?.token == snapshot.expectedToken else { return false }
        return true
    }

    /// The last generation seed for the active department and current month.
    var lastGenerationSeed: Int? { lastGeneration?.seed }

    /// The last generation status for the active department and current month.
    var lastGenerationStatus: String? { lastGeneration?.status }

    func attach(_ session: DocumentSession) {
        guard self.session !== session else {
            if services == nil { services = injectedServices ?? Self.liveServices(session) }
            return
        }
        self.session = session
        services = injectedServices ?? Self.liveServices(session)
        editing = false
        rememberDocumentContext(session)
        routeEpoch += 1
        invalidatePresentation(clearView: true)
    }

    /// Adopts a real calendar month.  Invalid and same-month navigation is
    /// deliberately a no-op so a pending view remains usable.
    func adopt(month next: String) {
        guard Self.validMonth(next), next != month else { return }
        month = next
        editing = false
        routeEpoch += 1
        invalidatePresentation(clearView: true)
    }

    func shiftMonth(_ delta: Int) async {
        guard !isShifting, let session, let services else { return }
        guard let context = makeContext(session) else { return }
        shiftGeneration += 1
        let generation = shiftGeneration
        isShifting = true
        defer {
            if shiftGeneration == generation { isShifting = false }
        }
        do {
            let next = try await services.shiftMonth(context.month, delta)
            guard shiftGeneration == generation, matches(context), Self.validMonth(next) else { return }
            adopt(month: next)
        } catch {
            guard shiftGeneration == generation, matches(context) else { return }
            self.error = Self.safeError
        }
    }

    /// Refreshes the view while retaining same-route data as a visual
    /// fallback.  A retained view is never considered mutable until this
    /// request has produced a current result.
    func refresh() async {
        refreshGeneration += 1
        guard let session, let services else {
            view = nil
            viewContext = nil
            viewIsFresh = false
            isRefreshing = false
            error = nil
            clearTransient()
            clearHistory()
            return
        }
        if synchronizeDocumentContext(session) {
            editing = false
            routeEpoch += 1
            invalidatePresentation(clearView: true)
        }
        guard isReady(session), let context = makeContext(session) else {
            view = nil
            viewContext = nil
            viewIsFresh = false
            isRefreshing = false
            error = nil
            clearTransient()
            return
        }
        let generation = refreshGeneration
        if let old = viewContext, old.routeKey != context.routeKey {
            view = nil
            viewContext = nil
        }
        viewIsFresh = false
        isRefreshing = true
        do {
            let result = try await services.view(context.state, context.departmentID, context.month,
                                                 context.editing, clock.today())
            guard refreshGeneration == generation, matches(context) else { return }
            view = result
            viewContext = context
            viewIsFresh = true
            error = nil
            isRefreshing = false
        } catch {
            guard refreshGeneration == generation, matches(context) else { return }
            self.error = Self.safeError
            isRefreshing = false
        }
    }

    /// Enters the core's editing presentation.  Published state remains
    /// read-only until this transition is explicitly requested.
    func makeChanges() async {
        guard canGenerate, view?.actions.canMakeChanges == true else { return }
        editing = true
        routeEpoch += 1
        invalidatePresentation(clearView: true)
        await refresh()
    }

    /// Leaves this presentation without touching the session's generation
    /// coordinator.  Any pending UI-only operation becomes stale.
    func endPresentation() {
        editing = false
        routeEpoch += 1
        invalidatePresentation(clearView: false)
    }

    func loadCandidates(action: Data) async {
        guard canEdit, let session, let services, let context = makeContext(session) else { return }
        candidateGeneration += 1
        let generation = candidateGeneration
        isLoadingCandidates = true
        candidates = nil
        error = nil
        defer {
            if candidateGeneration == generation { isLoadingCandidates = false }
        }
        do {
            let result = try await services.candidates(context.state, context.departmentID, context.month,
                                                       context.editing, action)
            guard candidateGeneration == generation, matches(context), isCurrentView else { return }
            candidates = result
            if !result.ok { error = Self.message(for: result.refusal) }
        } catch {
            guard candidateGeneration == generation, matches(context) else { return }
            self.error = Self.safeError
        }
    }

    func prepareEdit(action: Data) async {
        guard canEdit, let session, let services, let context = makeContext(session) else { return }
        previewGeneration += 1
        let generation = previewGeneration
        isPreviewing = true
        preview = nil
        proposal = nil
        error = nil
        defer {
            if previewGeneration == generation { isPreviewing = false }
        }
        do {
            let result = try await services.preview(context.state, context.departmentID, context.month,
                                                    context.editing, action)
            guard previewGeneration == generation, matches(context), isCurrentView else { return }
            preview = result
            if result.accepted {
                proposal = Proposal(action: action, token: result.token, context: context)
            } else {
                error = Self.message(for: result.refusal)
            }
        } catch {
            guard previewGeneration == generation, matches(context) else { return }
            self.error = Self.safeError
        }
    }

    /// Applies the exact accepted proposal through the session's final
    /// synchronous write gate.  A changed source state never gets re-previewed.
    @discardableResult
    func applyPreview() async -> Bool {
        guard !isEditing else { return false }
        guard let proposal, let session, let services else {
            error = Self.safeError
            return false
        }
        guard isCurrentProposal(proposal, session: session) else {
            clearProposal()
            error = Self.safeError
            return false
        }
        isEditing = true
        editGeneration += 1
        let operation = editGeneration
        let handoff = EditHandoff()
        defer {
            if editGeneration == operation { isEditing = false }
        }
        do {
            let applied = try await session.edit(allowApply: { [weak self, weak session] in
                guard let self, let session else { return false }
                return self.canApply(proposal, operation: operation, to: session)
            }) { [weak self] state in
                guard let self, let attached = self.session,
                      attached === session else { throw EditFailure.stale }
                guard state == proposal.context.state,
                      self.matches(proposal.context, state: state),
                      self.isCurrentEdit(operation, proposal: proposal),
                      !SolveLease.shared.isBusy else { throw EditFailure.stale }
                let result = try await services.commit(state, proposal.context.departmentID, proposal.context.month,
                                                       proposal.context.editing, proposal.action, proposal.token)
                guard result.ok, let next = result.state else {
                    throw EditFailure.refused(result.refusal ?? RotaRefusal(code: "refused", message: nil))
                }
                guard next != state, self.matches(proposal.context, state: state),
                      self.isCurrentEdit(operation, proposal: proposal),
                      !SolveLease.shared.isBusy else { throw EditFailure.stale }
                handoff.result = result
                return next
            }
            guard isCurrentEdit(operation, proposal: proposal) else { return false }
            guard applied, handoff.result?.ok == true, handoff.result?.state != nil else {
                error = Self.safeError
                return false
            }
            let stillPresented = matchesRoute(proposal.context) &&
                isCurrentEdit(operation, proposal: proposal)
            if stillPresented {
                if let snapshot = handoff.result?.snapshot {
                    pushHistory(snapshot, context: proposal.context)
                }
                clearTransient()
                error = nil
                await refresh()
            }
            return true
        } catch let failure as EditFailure {
            guard isCurrentEdit(operation, proposal: proposal) else { return false }
            switch failure {
            case .refused(let refusal): error = Self.message(for: refusal)
            case .stale, .noChange: error = Self.safeError
            }
            return false
        } catch {
            guard isCurrentEdit(operation, proposal: proposal) else { return false }
            self.error = Self.safeError
            return false
        }
    }

    func clearProposal() {
        explanationGeneration += 1
        explanationPreview = nil
        previewGeneration += 1
        editGeneration += 1
        preview = nil
        proposal = nil
        isPreviewing = false
        isEditing = false
    }

    /// Restores the latest accepted editor snapshot through the shared core.
    @discardableResult
    func undo() async -> Bool {
        guard !isEditing else { return false }
        guard canUndo, let session, let services, let context = makeContext(session),
              let snapshot = undoHistory.last, let restore = services.restore else {
            error = Self.safeError
            return false
        }
        isEditing = true
        editGeneration += 1
        let operation = editGeneration
        let handoff = EditHandoff()
        defer {
            if editGeneration == operation { isEditing = false }
        }
        do {
            let applied = try await session.edit(allowApply: { [weak self, weak session] in
                guard let self, let session else { return false }
                return self.canApply(snapshot, context: context, operation: operation, to: session)
            }) { [weak self] state in
                guard let self, let attached = self.session, attached === session,
                      state == context.state,
                      self.matches(context, state: state),
                      self.isCurrentOperation(operation),
                      self.isCurrentHistory(snapshot, context: context),
                      !SolveLease.shared.isBusy else {
                    throw EditFailure.stale
                }
                let result = try await restore(state, context.departmentID, context.month,
                                               context.editing, snapshot)
                guard result.ok else {
                    throw EditFailure.refused(result.refusal ?? RotaRefusal(code: "refused", message: nil))
                }
                guard let next = result.state, next != state,
                      let inverse = result.snapshot, inverse.expectedToken != nil else {
                    throw EditFailure.noChange
                }
                guard self.matches(context, state: state),
                      self.isCurrentOperation(operation),
                      self.isCurrentHistory(snapshot, context: context),
                      !SolveLease.shared.isBusy else { throw EditFailure.stale }
                handoff.result = result
                return next
            }
            guard isCurrentOperation(operation) else { return false }
            guard applied, let result = handoff.result, result.ok,
                  let inverse = result.snapshot else {
                error = Self.safeError
                return false
            }
            let stillPresented = matchesRoute(context) && isCurrentOperation(operation)
            guard stillPresented else { return false }
            guard undoHistory.last == snapshot else {
                error = Self.safeError
                return false
            }
            undoHistory.removeLast()
            if !undoHistory.isEmpty, let token = inverse.expectedToken,
               let rebound = undoHistory[undoHistory.index(before: undoHistory.endIndex)]
                    .rebindingExpectedToken(token) {
                undoHistory[undoHistory.index(before: undoHistory.endIndex)] = rebound
            } else if undoHistory.isEmpty {
                undoScope = nil
            }
            clearTransient()
            error = nil
            await refresh()
            return true
        } catch let failure as EditFailure {
            guard isCurrentOperation(operation) else { return false }
            switch failure {
            case .refused(let refusal): error = Self.message(for: refusal)
            case .stale, .noChange: error = Self.safeError
            }
            return false
        } catch {
            guard isCurrentOperation(operation) else { return false }
            self.error = Self.safeError
            return false
        }
    }

    /// Discards the current published working copy through the shared core.
    @discardableResult
    func discardChanges() async -> Bool {
        guard !isEditing, canEdit, view?.actions.canDiscardChanges == true,
              let session, let services, let discard = services.discard,
              let context = makeContext(session) else {
            error = Self.safeError
            return false
        }
        isEditing = true
        editGeneration += 1
        let operation = editGeneration
        let handoff = EditHandoff()
        defer {
            if editGeneration == operation { isEditing = false }
        }
        do {
            let applied = try await session.edit(allowApply: { [weak self, weak session] in
                guard let self, let session else { return false }
                return self.canApply(context: context, operation: operation, to: session)
            }) { [weak self] state in
                guard let self, let attached = self.session, attached === session,
                      state == context.state,
                      self.matches(context, state: state),
                      self.isCurrentOperation(operation),
                      self.isCurrentView,
                      self.view?.actions.canDiscardChanges == true,
                      !SolveLease.shared.isBusy else {
                    throw EditFailure.stale
                }
                let result = try await discard(state, context.departmentID, context.month, context.editing)
                guard result.ok else {
                    throw EditFailure.refused(result.refusal ?? RotaRefusal(code: "refused", message: nil))
                }
                guard let next = result.state, next != state else { throw EditFailure.noChange }
                guard self.matches(context, state: state),
                      self.isCurrentOperation(operation),
                      self.isCurrentView,
                      self.view?.actions.canDiscardChanges == true,
                      !SolveLease.shared.isBusy else { throw EditFailure.stale }
                handoff.result = result
                return next
            }
            guard isCurrentOperation(operation) else { return false }
            guard applied, handoff.result?.ok == true, handoff.result?.state != nil else {
                error = Self.safeError
                return false
            }
            guard matchesRoute(context) else { return false }
            clearHistory()
            clearTransient()
            error = nil
            await refresh()
            return true
        } catch let failure as EditFailure {
            guard isCurrentOperation(operation) else { return false }
            switch failure {
            case .refused(let refusal): error = Self.message(for: refusal)
            case .stale, .noChange: error = Self.safeError
            }
            return false
        } catch {
            guard isCurrentOperation(operation) else { return false }
            self.error = Self.safeError
            return false
        }
    }

    /// Starts the existing session-owned generation coordinator.  This model
    /// never owns a solve task; it only observes the coordinator's optional
    /// callbacks to attach accepted generation snapshots to this presentation.
    @discardableResult
    func startGeneration(mode: String, seed: Int, from: String? = nil) -> Bool {
        guard canGenerate, let session, session.pro.allows(.generate),
              let context = makeContext(session) else { return false }
        var members: [(String, JSONInput)] = [("mode", .string(mode)), ("seed", .int(seed))]
        if let from { members.append(("from", .string(from))) }
        clearTransient()
        generationBinding = nil
        installGenerationCallbacks(on: session, context: context)
        let request = GenerationCoordinator.Request(departmentId: context.departmentID, month: context.month,
                                                    editing: context.editing,
                                                    generation: JSONInput.object(members).data)
        let started = session.generation.start(request)
        if !started { generationBinding = nil }
        return started
    }

    private var isCurrentView: Bool {
        guard view != nil, viewIsFresh, let context = viewContext, let session else { return false }
        return matches(context, session: session)
    }

    private func isCurrentProposal(_ proposal: Proposal, session: DocumentSession) -> Bool {
        matches(proposal.context, session: session) && isCurrentView && !SolveLease.shared.isBusy
    }

    private func canApply(_ proposal: Proposal, operation: Int, to session: DocumentSession) -> Bool {
        guard !SolveLease.shared.isBusy, isCurrentEdit(operation, proposal: proposal),
              isCurrentProposal(proposal, session: session),
              session.status == .ready, !session.conflict, session.state == proposal.context.state else { return false }
        return true
    }

    private func canApply(_ snapshot: RotaSnapshot, context: Context, operation: Int,
                          to session: DocumentSession) -> Bool {
        !SolveLease.shared.isBusy
            && isCurrentOperation(operation)
            && isCurrentHistory(snapshot, context: context)
            && view?.actions.canEdit == true
            && self.session === session
            && session.status == .ready
            && !session.conflict
            && session.state == context.state
    }

    private func canApply(context: Context, operation: Int, to session: DocumentSession) -> Bool {
        !SolveLease.shared.isBusy
            && isCurrentOperation(operation)
            && isCurrentView
            && view?.actions.canDiscardChanges == true
            && matches(context, session: session, state: context.state)
            && self.session === session
            && session.status == .ready
            && !session.conflict
            && session.state == context.state
    }

    private func isCurrentEdit(_ operation: Int, proposal: Proposal) -> Bool {
        isEditing && editGeneration == operation && self.proposal == proposal
    }

    private func isCurrentOperation(_ operation: Int) -> Bool {
        isEditing && editGeneration == operation
    }

    private func isCurrentHistory(_ snapshot: RotaSnapshot, context: Context) -> Bool {
        guard let session, let current = undoHistory.last, current == snapshot,
              let scope = undoScope, scope == historyScope(context) else { return false }
        return matches(context, session: session, state: context.state) &&
            isCurrentView && view?.actions.canEdit == true &&
            view?.token == snapshot.expectedToken
    }

    private func historyScope(_ context: Context) -> HistoryScope {
        HistoryScope(route: context.routeKey, revisionCount: revisionCount(in: context.state,
                                                                            departmentID: context.departmentID,
                                                                            month: context.month))
    }

    private func pushHistory(_ snapshot: RotaSnapshot, context: Context) {
        guard snapshot.departmentId == context.departmentID, snapshot.month == context.month,
              snapshot.expectedToken != nil else { return }
        let scope = historyScope(context)
        if let documentRevisionCount, documentRevisionCount != scope.revisionCount {
            clearHistory()
        }
        documentRevisionCount = scope.revisionCount
        if let undoScope,
           undoScope.route != scope.route || undoScope.revisionCount != scope.revisionCount {
            clearHistory()
        }
        undoHistory.append(snapshot)
        if undoHistory.count > 50 { undoHistory.removeFirst(undoHistory.count - 50) }
        undoScope = scope
    }

    private func clearHistory() {
        undoHistory.removeAll(keepingCapacity: true)
        undoScope = nil
        generationBinding = nil
    }

    private func installGenerationCallbacks(on session: DocumentSession, context: Context) {
        let coordinator = session.generation
        coordinator.onPrepared = { [weak self, weak session] jobID, _ in
            guard let self, let session,
                  self.session === session,
                  self.generationBinding == nil,
                  self.matchesRoute(context),
                  self.isCurrentView else { return }
            self.generationBinding = GenerationBinding(context: context, jobID: jobID)
        }
        coordinator.onFinished = { [weak self, weak session] jobID, snapshot in
            guard let self, let session,
                  self.session === session,
                  let binding = self.generationBinding,
                  binding.jobID == jobID else { return }
            self.generationBinding = nil
            guard let snapshot,
                  self.matchesRoute(binding.context) else { return }
            self.pushHistory(snapshot, context: binding.context)
        }
    }

    private func makeContext(_ session: DocumentSession) -> Context? {
        guard isReady(session), let state = session.state,
              let departmentID = DepartmentSnapshot.active(in: state)?.id else { return nil }
        return Context(sessionID: session.id, loadEpoch: session.loadEpoch, state: state,
                       departmentID: departmentID, month: month, editing: editing, routeEpoch: routeEpoch)
    }

    private func matches(_ context: Context, session: DocumentSession? = nil, state: Data? = nil) -> Bool {
        guard let current = session ?? self.session,
              current.id == context.sessionID, self.session === current,
              isReady(current), current.loadEpoch == context.loadEpoch,
              current.state == (state ?? context.state), month == context.month,
              editing == context.editing, routeEpoch == context.routeEpoch,
              DepartmentSnapshot.active(in: current.state ?? Data())?.id == context.departmentID else { return false }
        return true
    }

    private func matchesRoute(_ context: Context) -> Bool {
        guard let current = session else { return false }
        return current.id == context.sessionID && self.session === current &&
            isReady(current) &&
            current.loadEpoch == context.loadEpoch &&
            month == context.month && editing == context.editing &&
            routeEpoch == context.routeEpoch &&
            DepartmentSnapshot.active(in: current.state ?? Data())?.id == context.departmentID
    }

    private func isReady(_ session: DocumentSession) -> Bool {
        session.status == .ready && !session.conflict && session.state != nil
    }

    private func invalidatePresentation(clearView: Bool) {
        clearPublication()
        explanationGeneration += 1
        explanationPreview = nil
        refreshGeneration += 1
        candidateGeneration += 1
        previewGeneration += 1
        shiftGeneration += 1
        editGeneration += 1
        isRefreshing = false
        isLoadingCandidates = false
        isPreviewing = false
        isShifting = false
        isEditing = false
        error = nil
        candidates = nil
        preview = nil
        proposal = nil
        clearHistory()
        viewIsFresh = false
        if clearView {
            view = nil
            viewContext = nil
        }
    }

    private func rememberDocumentContext(_ session: DocumentSession) {
        documentSessionID = session.id
        documentLoadEpoch = session.loadEpoch
        documentDepartmentID = session.state.flatMap { DepartmentSnapshot.active(in: $0)?.id }
        documentRevisionCount = session.state.flatMap { state in
            guard let departmentID = DepartmentSnapshot.active(in: state)?.id else { return nil }
            return revisionCount(in: state, departmentID: departmentID, month: month)
        }
    }

    private func synchronizeDocumentContext(_ session: DocumentSession) -> Bool {
        let departmentID = session.state.flatMap { DepartmentSnapshot.active(in: $0)?.id }
        let changed = documentSessionID != session.id ||
            documentLoadEpoch != session.loadEpoch ||
            documentDepartmentID != departmentID
        if let state = session.state, let departmentID,
           let documentRevisionCount,
           revisionCount(in: state, departmentID: departmentID, month: month) != documentRevisionCount {
            clearHistory()
        }
        rememberDocumentContext(session)
        return changed
    }

    private func clearTransient() {
        clearPublication()
        explanationGeneration += 1
        explanationPreview = nil
        candidateGeneration += 1
        previewGeneration += 1
        editGeneration += 1
        candidates = nil
        preview = nil
        proposal = nil
        isLoadingCandidates = false
        isPreviewing = false
        isEditing = false
    }

    private func revisionCount(in state: Data, departmentID: String, month: String) -> Int {
        guard let root = try? JSONSerialization.jsonObject(with: state) as? [String: Any],
              let departments = root["departments"] as? [[String: Any]],
              let department = departments.first(where: {
                  (($0["department"] as? [String: Any])?["id"] as? String) == departmentID
              }),
              let months = department["months"] as? [String: Any],
              let record = months[month] as? [String: Any],
              let revisions = record["revisions"] as? [[String: Any]] else { return 0 }
        return revisions.count
    }

    private var lastGeneration: GenerationMetadata.Record.Month.LastGeneration? {
        guard let state = session?.state,
              let metadata = try? JSONDecoder().decode(GenerationMetadata.self, from: state),
              let departmentID = DepartmentSnapshot.active(in: state)?.id else { return nil }
        return metadata.generation(departmentID: departmentID, month: month)
    }

    private static func liveServices(_ session: DocumentSession) -> Services {
        let engine = session.engine
        let core = RotaCore(engine: engine)
        let inputs = InputsCore(engine: engine)
        return Services(
            view: { state, departmentID, month, editing, today in
                try await core.view(state, departmentId: departmentID, month: month, editing: editing, today: today)
            },
            candidates: { state, departmentID, month, editing, action in
                try await core.candidates(state, departmentId: departmentID, month: month, editing: editing, action: action)
            },
            preview: { state, departmentID, month, editing, action in
                try await core.preview(state, departmentId: departmentID, month: month, editing: editing, action: action)
            },
            commit: { state, departmentID, month, editing, action, token in
                try await core.commit(state, departmentId: departmentID, month: month, editing: editing, action: action, token: token)
            },
            shiftMonth: { month, delta in try await inputs.shiftMonth(month, delta) },
            restore: { state, departmentID, month, editing, snapshot in
                try await core.restore(state, departmentId: departmentID, month: month, editing: editing, snapshot: snapshot)
            },
            discard: { state, departmentID, month, editing in
                try await core.discard(state, departmentId: departmentID, month: month, editing: editing)
            },
            explanation: ExplanationServices(
                prepare: { state, departmentID, month, editing, target in
                    try await core.prepareExplanation(state, departmentId: departmentID, month: month,
                                                      editing: editing, target: target)
                },
                solve: { input, budget in
                    try await engine().request(.whatWouldItTake, json: input, lane: .solve, timeout: budget).json
                },
                review: { state, departmentID, month, editing, target, token, output in
                    try await core.previewExplanation(state, departmentId: departmentID, month: month,
                        editing: editing, target: target, token: token, output: output)
                },
                cleanUp: { await engine().cancelSolves() }
            ),
            publication: PublicationServices(
                preview: { state, departmentID, month, editing in
                    try await core.previewPublish(state, departmentId: departmentID, month: month, editing: editing)
                },
                commit: { state, departmentID, month, editing, token, now, note in
                    try await core.publish(state, departmentId: departmentID, month: month, editing: editing,
                                           token: token, now: now, note: note)
                },
                history: { state, departmentID, month, editing in
                    try await core.history(state, departmentId: departmentID, month: month, editing: editing)
                }
            )
        )
    }

    private static func validMonth(_ value: String?) -> Bool {
        guard let value else { return false }
        let bytes = Array(value.utf8)
        guard bytes.count == 7,
              bytes[4] == 45,
              bytes[0..<4].allSatisfy({ (48...57).contains($0) }),
              bytes[5..<7].allSatisfy({ (48...57).contains($0) }),
              let year = Int(value.prefix(4)), let month = Int(value.suffix(2)),
              (1...12).contains(month) else { return false }
        return SetupClock.date(fromISO: "\(year)-\(String(format: "%02d", month))-01", in: TimeZone(secondsFromGMT: 0)!) != nil
    }

    private static let safeError = String(localized: .setupNotSaved)
    private static let proRequired = String(localized: "proRequiredPublish")

    private static func message(for refusal: RotaRefusal?) -> String {
        guard let text = refusal?.message, !text.isEmpty else { return safeError }
        return text
    }
}
