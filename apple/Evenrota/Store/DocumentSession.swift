// One window's copy of the document (plan 205), the Apple counterpart of the
// web's store (apps/web/src/state/store.ts):
//
//   - each window (scene) holds its own copy and the save version it is
//     based on, as each browser tab does;
//   - `update` changes the raw JSON and saves after a short debounce (0.4 s,
//     the web's AUTOSAVE_DEBOUNCE_MS), with "Saving…" until it is written;
//   - a save refused because another window saved first blocks this window
//     for good (`conflict`): it never saves again until it reloads, and it
//     offers to save its own copy as a backup (plan 018a);
//   - a failed save shows a banner (`saveFailed`) and never blocks the app.
import Foundation
import Observation

/// The engine the whole app shares, created on first use.
@MainActor
enum AppEngine {
    private static let provider = EngineProvider()

    static func get() async -> EngineHost {
        await provider.get()
    }
}

extension Notification.Name {
    /// Posted after any window saves; `object` is the new save version (Int).
    static let evenrotaDocumentSaved = Notification.Name("EvenrotaDocumentSaved")
}

@MainActor
@Observable
final class DocumentSession {
    enum Status: Equatable {
        case loading
        case ready
        /// The saved document could not be loaded. Settings stays usable to restore a backup.
        case failed(LoadFailure)
    }

    enum LoadFailure: Equatable {
        case versionTooNew(stored: Int)
        case unreadable(String)
    }

    /// An edit that ran but never landed: the document was reloaded or
    /// restored while the operation ran, or interleaving updates kept moving
    /// it (plan 206 finding F5). SetupModel surfaces this as "not saved".
    struct EditDropped: Error {}

    /// The debounce between a change and its save (the web's 400 ms).
    static let autosaveDelay: Duration = .milliseconds(400)

    private(set) var status: Status = .loading
    /// This window's copy of the AppState, as JSON text; nil until loaded.
    private(set) var state: Data?
    /// The save version this copy is based on (the one it loaded or last wrote).
    private(set) var saveVersion = 0
    /// True from a change until it is written ("Saving…").
    private(set) var pendingSave = false
    /// Another window saved a newer version; this window never saves again.
    private(set) var conflict = false
    /// The last save failed; the app keeps working.
    private(set) var saveFailed = false
    /// The document's `lastBackupAt`, read from the state.
    private(set) var lastBackupAt: String?

    @ObservationIgnored let store: DocumentStore
    @ObservationIgnored let engine: @MainActor () async -> EngineHost
    /// What Evenrota Pro allows (plan 240). Never part of the stored document.
    @ObservationIgnored let pro: ProAccess
    @ObservationIgnored private let makeGeneration: @MainActor (DocumentSession) -> GenerationCoordinator
    @ObservationIgnored private var saveTimer: Task<Void, Never>?
    /// This window's reads and writes, one at a time, so its own saves never race each other.
    @ObservationIgnored private var io: Task<Void, Never>?
    /// The state last loaded or written, so loading never writes the document back unchanged.
    @ObservationIgnored private var persisted: Data?
    @ObservationIgnored private var observer: NSObjectProtocol?
    /// The asynchronous edits (setup operations), chained one after another.
    @ObservationIgnored private var edits: Task<Void, Never>?
    /// Bumped whenever the document is reloaded or replaced, so an edit that
    /// started on the old document never lands on the new one.
    @ObservationIgnored private var loadGeneration = 0
    @ObservationIgnored private var generationCoordinator: GenerationCoordinator?

    /// Stable identity for this window for the lifetime of the session.
    let id = UUID()

    /// The document load/restore generation, for dropping work from an older
    /// copy without exposing a way to change it.
    var loadEpoch: Int { loadGeneration }

    /// Lazily attached so screens that never Generate do not allocate a coordinator.
    var generation: GenerationCoordinator {
        if let generationCoordinator { return generationCoordinator }
        let made = makeGeneration(self)
        generationCoordinator = made
        return made
    }

    init(store: DocumentStore = .shared,
         engine: @escaping @MainActor () async -> EngineHost = { await AppEngine.get() },
         generationFactory: @escaping @MainActor (DocumentSession) -> GenerationCoordinator = { GenerationCoordinator(session: $0) },
         pro: ProAccess = .shared) {
        self.store = store
        self.engine = engine
        self.pro = pro
        self.makeGeneration = generationFactory
    }

    isolated deinit {
        generationCoordinator?.cancel()
    }

    /// Listens for other windows' saves, once (the web's BroadcastChannel; storage decides).
    private func observeOtherWindows() {
        guard observer == nil else { return }
        observer = NotificationCenter.default.addObserver(forName: .evenrotaDocumentSaved, object: nil, queue: .main) { [weak self] note in
            let heard = note.object as? Int ?? 0
            MainActor.assumeIsolated {
                guard let self, heard > self.saveVersion else { return }
                self.checkStorage()
            }
        }
    }

    // MARK: Loading

    /// Loads the saved document. Called when the window opens, and by Reload.
    func load() async {
        observeOtherWindows()
        saveTimer?.cancel()
        saveTimer = nil
        loadGeneration += 1
        let generation = loadGeneration
        status = .loading
        generationCoordinator?.cancel()
        await generationCoordinator?.settle()
        await queued { [self] in
            guard generation == loadGeneration else { return }
            do {
                let document = try await store.load(using: engine())
                guard generation == loadGeneration else { return }
                let loaded = document.state ?? Self.emptyState
                saveVersion = document.saveVersion
                persisted = loaded
                setState(loaded)
                pendingSave = false
                conflict = false
                status = .ready
            } catch {
                // Settings stays usable to restore a backup over what is stored;
                // that restore builds on the stored version, a deliberate replacement.
                let storedVersion = try? await store.readSaveVersion()
                guard generation == loadGeneration else { return }
                saveVersion = storedVersion ?? saveVersion
                switch error {
                case StoreError.versionTooNew(let stored): status = .failed(.versionTooNew(stored: stored))
                case StoreError.unreadable(let message): status = .failed(.unreadable(message))
                default: status = .failed(.unreadable(String(describing: error)))
                }
            }
        }
    }

    /// The document before anything has been saved (the web's emptyState()).
    static let emptyState = Data(#"{"schemaVersion":\#(DocumentStore.schemaVersion),"departments":[],"hospitals":[],"activeDepartmentId":null,"lastBackupAt":null}"#.utf8)

    // MARK: Changes

    /// Changes this window's copy (raw JSON in, raw JSON out) and saves it after the debounce.
    /// Does nothing before the document has loaded, or once this window is stale.
    func update(_ transform: (Data) throws -> Data) rethrows {
        guard status == .ready, !conflict, let current = state else { return }
        setState(try transform(current))
        scheduleSave()
    }

    /// Changes this window's copy through an asynchronous transform: a setup
    /// operation in the core (plan 206). Edits run one at a time, in the order
    /// they were asked for, each on the copy the previous one left, and the
    /// result autosaves like `update`. Returns false when nothing changed hands
    /// because the document is not loaded or this window is stale. Throws
    /// `EditDropped` when the operation ran but its result was dropped, never
    /// applied over a newer document: the document was reloaded or restored
    /// while it ran, or interleaving updates kept moving it three times.
    /// A synchronous `update` that lands meanwhile (the backup time) is kept:
    /// the operation runs again on the newer copy.
    @discardableResult
    func edit(allowApply: @escaping @MainActor () -> Bool = { true },
              _ transform: @escaping @MainActor (Data) async throws -> Data) async throws -> Bool {
        let previous = edits
        let job = Task { @MainActor () -> Result<Bool, any Error> in
            await previous?.value
            for _ in 0..<3 {
                guard status == .ready, !conflict, let base = state else { return .success(false) }
                let generation = loadGeneration
                let next: Data
                do { next = try await transform(base) } catch { return .failure(error) }
                guard generation == loadGeneration, status == .ready, !conflict else { return .failure(EditDropped()) }
                guard state == base else { continue }
                guard allowApply() else { return .failure(EditDropped()) }
                if next != base {
                    setState(next)
                    scheduleSave()
                }
                return .success(true)
            }
            return .failure(EditDropped())
        }
        edits = Task { _ = await job.value }
        return try await job.value.get()
    }

    /// Waits until every edit asked for so far has finished.
    func editsSettled() async {
        await edits?.value
    }

    /// Replaces the whole document (a restored backup) and saves it at once.
    /// Allowed after a failed load too: the restore builds on the stored version.
    func replaceState(_ next: Data) async {
        guard !conflict else { return }
        saveTimer?.cancel()
        saveTimer = nil
        loadGeneration += 1
        let generation = loadGeneration
        let previousState = state
        generationCoordinator?.cancel()
        await generationCoordinator?.settle()
        guard generation == loadGeneration, state == previousState, !conflict else { return }
        setState(next)
        status = .ready
        pendingSave = true
        await saveNow()
    }

    /// Records when the last backup was taken (the web's markBackup).
    func markBackup(at isoTime: String) {
        try? update { try JSONText.settingMember("lastBackupAt", to: JSONText.quoted(isoTime), in: $0) }
    }

    /// Requests cancellation without creating a coordinator for windows that
    /// never used Generate.
    func cancelGeneration() {
        generationCoordinator?.cancel()
    }

    /// Waits for its engine cleanup and lease release.
    func settleGeneration() async {
        await generationCoordinator?.settle()
    }

    /// Saves now, skipping the debounce: the window is going to the background or closing.
    func flush() async {
        guard let timer = saveTimer else { await io?.value; return }
        timer.cancel()
        saveTimer = nil
        await saveNow()
    }

    /// Blocks this window when storage holds a newer save than its copy.
    func checkStorage() {
        Task {
            await queued { [self] in
                guard status == .ready, !conflict else { return }
                if let stored = try? await store.readSaveVersion(), stored > saveVersion { markConflict() }
            }
        }
    }

    // MARK: Saving

    private func scheduleSave() {
        guard !conflict else { return }
        pendingSave = true
        saveTimer?.cancel()
        saveTimer = Task { [weak self] in
            try? await Task.sleep(for: Self.autosaveDelay)
            guard !Task.isCancelled, let self else { return }
            self.saveTimer = nil
            await self.saveNow()
        }
    }

    private func saveNow() async {
        await queued { [self] in
            guard !conflict, let snapshot = state else { return }
            do {
                saveVersion = try await store.save(snapshot, expectedVersion: saveVersion)
                persisted = snapshot
                NotificationCenter.default.post(name: .evenrotaDocumentSaved, object: saveVersion)
                saveFailed = false
                // A newer change may already be waiting; it clears the flag when it lands.
                if saveTimer == nil, state == snapshot { pendingSave = false }
            } catch StoreError.conflict {
                markConflict()
            } catch {
                // Never lock the Scheduler out over a failed save: the app stays usable to save a backup.
                saveFailed = true
            }
        }
    }

    private func markConflict() {
        saveTimer?.cancel()
        saveTimer = nil
        conflict = true
        generationCoordinator?.cancel()
    }

    private func setState(_ next: Data) {
        state = next
        lastBackupAt = Self.lastBackup(in: next)
    }

    private static func lastBackup(in state: Data) -> String? {
        guard let text = try? JSONText.member("lastBackupAt", of: state) else { return nil }
        return (try? JSONSerialization.jsonObject(with: text, options: [.fragmentsAllowed])) as? String
    }

    private func queued(_ work: @escaping @MainActor () async -> Void) async {
        let previous = io
        let next = Task { @MainActor in
            await previous?.value
            await work()
        }
        io = next
        await next.value
    }
}
