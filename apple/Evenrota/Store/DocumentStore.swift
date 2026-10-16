// The document store (plan 205): the one AppState document, on disk, in the
// web's own stored form. It mirrors apps/web/src/state/persistence.ts:
//
//   - the file is the AppState JSON plus `saveVersion`, exactly what the web
//     keeps in IndexedDB, so a backup's `state` and this file are the same thing;
//   - loading runs the web's own migrate() through the core (never a Swift copy);
//   - a stored schema newer than this build understands is refused and the
//     file is never overwritten (the web's StateVersionError);
//   - saving is compare-and-swap on `saveVersion` (the web's SaveConflictError,
//     plan 018a finding 3): a copy based on an older version never silently
//     overwrites a newer save, and nothing is written;
//   - every write is atomic: a temporary file in the same folder, then rename(2).
//     A temporary file left by a crash is removed on the next load.
//
// The file lives in Application Support/Evenrota/state.json, inside the app
// container, and is not excluded from the user's device backup (DECISIONS §25).
// It is an actor: one writer at a time, for every window of the app.
import Foundation

/// A loaded document and the save version it was stored with (the web's StoredDocument).
nonisolated struct StoredDocument: Sendable, Equatable {
    /// The migrated AppState as JSON text, or nil when nothing has been saved yet.
    let state: Data?
    let saveVersion: Int
}

nonisolated enum StoreError: Error, Equatable, Sendable {
    /// The stored schema is newer than this build understands; the file is left untouched.
    case versionTooNew(stored: Int)
    /// Storage holds a newer save than the one this copy is based on; nothing was written.
    case conflict(stored: Int, expected: Int)
    /// The stored file could not be read as an app-state document.
    case unreadable(String)
    /// Writing failed; the previous file is intact.
    case writeFailed(String)
}

actor DocumentStore {
    /// The schema this build understands (the web's SCHEMA_VERSION).
    static let schemaVersion = 10
    static let fileName = "state.json"
    /// The web's migrate() message for a document that is not an app state.
    static let notADocument = "Not a Rota app-state document."
    private static let temporaryPrefix = ".state-"
    private static let temporarySuffix = ".tmp"

    /// The app's own store, shared by every window.
    static let shared = DocumentStore(directory: defaultDirectory)

    /// Application Support/Evenrota, inside the app container.
    nonisolated static var defaultDirectory: URL {
        URL.applicationSupportDirectory.appending(path: "Evenrota", directoryHint: .isDirectory)
    }

    nonisolated let directory: URL
    nonisolated var fileURL: URL { directory.appending(path: Self.fileName, directoryHint: .notDirectory) }

    #if DEBUG
    /// Test hook: a fault injected into the next save, between writing the
    /// temporary file and moving it into place (a crash mid-save).
    enum SaveFault: Sendable { case none, failAfterTemporaryFile }
    private var fault: SaveFault = .none
    func injectFault(_ fault: SaveFault) { self.fault = fault }
    #endif

    init(directory: URL) {
        self.directory = directory
    }

    // MARK: Loading

    /// Loads the saved document (nil state when nothing has been saved yet)
    /// with its save version, migrated by the core. Removes temporary files a
    /// crash left behind. Throws `.versionTooNew` for a newer schema.
    func load(using engine: EngineHost) async throws -> StoredDocument {
        removeLeftoverTemporaryFiles()
        guard let raw = try readFile() else { return StoredDocument(state: nil, saveVersion: 0) }
        // A file that is not JSON at all (IndexedDB cannot hold one; a file can) gets migrate()'s own message.
        guard (try? JSONSerialization.jsonObject(with: raw, options: [.fragmentsAllowed])) != nil else {
            throw StoreError.unreadable(Self.notADocument)
        }
        let object = try? JSONSerialization.jsonObject(with: raw) as? [String: Any]
        if let stored = (object?["schemaVersion"] as? NSNumber).flatMap(Self.number), stored > Double(Self.schemaVersion) {
            throw StoreError.versionTooNew(stored: Int(stored))
        }
        let version = Self.versionOf(object)
        do {
            let migrated = try await engine.migrate(raw)
            return StoredDocument(state: migrated.json, saveVersion: version)
        } catch let error as EngineError {
            if case .engine(let message) = error { throw StoreError.unreadable(message) }
            throw error
        }
    }

    /// The save version storage holds now; 0 when nothing (or nothing readable) is stored.
    func readSaveVersion() throws -> Int {
        guard let raw = try readFile() else { return 0 }
        return Self.versionOf(try? JSONSerialization.jsonObject(with: raw) as? [String: Any])
    }

    // MARK: Saving

    /// Saves `state` (AppState JSON) as the next version after
    /// `expectedVersion`, and returns that new version. Storage must still
    /// hold `expectedVersion`, otherwise `.conflict` and nothing is written.
    func save(_ state: Data, expectedVersion: Int) throws -> Int {
        let stored = try readSaveVersion()
        guard stored == expectedVersion else {
            throw StoreError.conflict(stored: stored, expected: expectedVersion)
        }
        let next = stored + 1
        let document: Data
        do {
            document = try JSONText.settingMember("saveVersion", to: Data(String(next).utf8), in: state)
        } catch {
            throw StoreError.writeFailed("the document is not a JSON object: \(error)")
        }
        try writeAtomically(document)
        return next
    }

    /// Removes temporary files a crash left behind. Returns how many.
    @discardableResult
    func removeLeftoverTemporaryFiles() -> Int {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: directory.path(percentEncoded: false))) ?? []
        var removed = 0
        for name in names where name.hasPrefix(Self.temporaryPrefix) && name.hasSuffix(Self.temporarySuffix) {
            if (try? FileManager.default.removeItem(at: directory.appending(path: name))) != nil { removed += 1 }
        }
        return removed
    }

    // MARK: Files

    private func readFile() throws -> Data? {
        do {
            return try Data(contentsOf: fileURL)
        } catch let error as CocoaError where error.code == .fileReadNoSuchFile {
            return nil
        } catch {
            throw StoreError.unreadable(error.localizedDescription)
        }
    }

    private func writeAtomically(_ document: Data) throws {
        let fileManager = FileManager.default
        let temporary = directory.appending(path: Self.temporaryPrefix + UUID().uuidString + Self.temporarySuffix)
        do {
            try fileManager.createDirectory(at: directory, withIntermediateDirectories: true)
            try document.write(to: temporary, options: [.withoutOverwriting])
            let handle = try FileHandle(forWritingTo: temporary)
            try handle.synchronize()
            try handle.close()
        } catch {
            try? fileManager.removeItem(at: temporary)
            throw StoreError.writeFailed(error.localizedDescription)
        }
        #if DEBUG
        if fault == .failAfterTemporaryFile {
            fault = .none
            // The temporary file stays, as it would after a crash at this point.
            throw StoreError.writeFailed("injected fault after the temporary file was written")
        }
        #endif
        // rename(2) replaces the old file in one step: a reader sees the old or the new document, never a mix.
        if rename(temporary.path(percentEncoded: false), fileURL.path(percentEncoded: false)) != 0 {
            let reason = String(cString: strerror(errno))
            try? fileManager.removeItem(at: temporary)
            throw StoreError.writeFailed(reason)
        }
    }

    /// The web's versionOf(): the stored `saveVersion`, or 0.
    private static func versionOf(_ object: [String: Any]?) -> Int {
        guard let number = object?["saveVersion"] as? NSNumber, let value = Self.number(number) else { return 0 }
        return Int(value)
    }

    /// A JSON number (never a boolean) as a Double.
    private static func number(_ value: NSNumber) -> Double? {
        CFGetTypeID(value) == CFBooleanGetTypeID() ? nil : value.doubleValue
    }
}
