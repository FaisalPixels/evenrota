// One window's setup screens (plan 206): what they read from the document
// and how they change it. Every change is a core operation run through the
// window's DocumentSession, which applies edits one at a time and autosaves
// them (plan 205's store).
import Foundation
import Observation

@MainActor
@Observable
final class SetupModel {
    typealias Transform = @MainActor (Data) async throws -> Data

    @ObservationIgnored let core: SetupCore
    @ObservationIgnored private(set) weak var session: DocumentSession?

    /// The web helpers' view of the department (Unit words, Grade users, current Attachments…).
    private(set) var view: SetupViewData?
    /// The last edit the core refused, shown above the step.
    private(set) var editError: String?

    @ObservationIgnored private var cachedState: Data?
    @ObservationIgnored private var cachedSnapshot: DepartmentSnapshot?
    /// The newest value of each text field not yet applied: typing coalesces.
    @ObservationIgnored private var pending: [String: Transform] = [:]

    init(core: SetupCore = SetupCore()) {
        self.core = core
    }

    func attach(_ session: DocumentSession) {
        self.session = session
    }

    /// The active department as the screens read it; cached per document text.
    func snapshot(of state: Data?) -> DepartmentSnapshot? {
        guard let state else { return nil }
        if state != cachedState {
            cachedState = state
            cachedSnapshot = DepartmentSnapshot.active(in: state)
        }
        return cachedSnapshot
    }

    /// Re-reads the web helpers' view after the document changed. A late answer
    /// for an older document is dropped (the task is cancelled when the state changes).
    func refreshView(_ state: Data?) async {
        guard let state, let dept = DepartmentSnapshot.active(in: state) else {
            view = nil
            return
        }
        do {
            let next = try await core.setupView(state, dept.id)
            if !Task.isCancelled, session?.state == state { view = next }
        } catch {
            if !Task.isCancelled { editError = String(describing: error) }
        }
    }

    // MARK: Edits

    /// Runs one operation on the window's document and waits for it.
    @discardableResult
    func run(_ transform: @escaping Transform) async -> Bool {
        guard let session else { return false }
        do {
            let applied = try await session.edit(transform)
            if applied { editError = nil }
            return applied
        } catch {
            editError = String(localized: .setupEditFailed(Self.reason(error)))
            return false
        }
    }

    /// Queues an operation without waiting. Operations with the same `key`
    /// (one text field) coalesce: only the newest value not yet applied runs.
    func send(_ key: String? = nil, _ transform: @escaping Transform) {
        guard let key else {
            Task { await run(transform) }
            return
        }
        let queued = pending[key] != nil
        pending[key] = transform
        if queued { return }
        // The newest value is taken when the edit starts, and kept if the edit
        // has to run again on a newer copy of the document.
        let taken = TakenTransform()
        Task {
            await run { state in
                if taken.transform == nil { taken.transform = self.pending.removeValue(forKey: key) }
                guard let newest = taken.transform else { return state }
                return try await newest(state)
            }
        }
    }

    /// Waits for every queued edit (tests, and before leaving a screen).
    func settle() async {
        await session?.editsSettled()
    }

    func clearError() { editError = nil }

    @MainActor private final class TakenTransform {
        var transform: Transform?
    }

    private static func reason(_ error: any Error) -> String {
        if case EngineError.engine(let message) = error { return message }
        return String(describing: error)
    }
}
