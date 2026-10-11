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
    /// The keys with an edit loop running: later keystrokes coalesce into it
    /// instead of starting another loop (finding F1).
    @ObservationIgnored private var running: Set<String> = []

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
            if !Task.isCancelled { editError = String(localized: .setupReadFailed(Self.reason(error))) }
        }
    }

    // MARK: Edits

    /// Runs one operation on the window's document and waits for it. An edit
    /// that never landed (not loaded, stale, or dropped) warns "not saved"
    /// instead of showing the draft as saved (finding F1).
    @discardableResult
    func run(_ transform: @escaping Transform) async -> Bool {
        guard let session else { return false }
        do {
            let applied = try await session.edit(transform)
            if applied {
                editError = nil
            } else if editError == nil {
                editError = String(localized: .setupNotSaved)
            }
            return applied
        } catch {
            if error is DocumentSession.EditDropped {
                editError = String(localized: .setupNotSaved)
            } else {
                editError = String(localized: .setupEditFailed(Self.reason(error)))
            }
            return false
        }
    }

    /// Queues an operation without waiting. Operations with the same `key`
    /// (one text field) coalesce: the loop runs the newest value not yet
    /// applied, then any newer keystroke that arrived meanwhile, and ends only
    /// when the key has nothing left. A value the document refused drains like
    /// any other, so no later keystroke sticks behind it (finding F1).
    func send(_ key: String? = nil, _ transform: @escaping Transform) {
        guard let key else {
            Task { await run(transform) }
            return
        }
        pending[key] = transform
        guard !running.contains(key) else { return }
        running.insert(key)
        Task {
            defer { running.remove(key) }
            while let next = pending.removeValue(forKey: key) {
                await run(next)
            }
        }
    }

    /// Waits for every queued edit (tests, and before leaving a screen).
    func settle() async {
        await session?.editsSettled()
    }

    func clearError() { editError = nil }

    private static func reason(_ error: any Error) -> String {
        if case EngineError.engine(let message) = error { return message }
        return String(describing: error)
    }
}
