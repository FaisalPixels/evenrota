// Backup files (plan 205), compatible both ways with the web app
// (apps/web/src/state/backup.ts; brief §3.1):
//
//   - a backup is { app: 'rota', schemaVersion: 3, exportedAt, state }, laid
//     out with two-space indentation, byte-identical to the web's
//     serialiseBackup() for the same state and exportedAt;
//   - its file name is rota-backup-YYYY-MM-DD-HHmm.json in local time;
//   - importing checks app === 'rota', refuses an outer or inner
//     schemaVersion newer than this build understands, and runs the web's
//     own migrate() through the core. Nothing is decoded into a Swift model.
//
// `app: 'rota'` and `rota-backup-*` never change (DECISIONS §22).
import Foundation

nonisolated enum BackupFile {
    /// The backup marker (DECISIONS §22: never renamed).
    static let appMarker = "rota"

    enum ImportError: Error, Equatable, Sendable {
        /// Not JSON, not an object, or `app` is not 'rota' (the web's backup.invalid).
        case notABackup
        /// The backup (outer `schemaVersion`) or its document (inner) is newer than this build.
        case versionTooNew(Int)
        /// The core's migrate() refused the document; the message is the web's.
        case unreadable(String)
    }

    /// A backup that has been read and migrated, waiting for the Scheduler's confirmation.
    struct Pending: Sendable, Equatable {
        /// The migrated AppState, as the core's JSON text.
        let state: Data
        /// The backup file's own export time, from its envelope (not `state.lastBackupAt`).
        let exportedAt: String?
        /// The departments it holds, by name, in order.
        let departmentNames: [String]
    }

    // MARK: Export

    /// The backup file's contents for `state` (AppState JSON text), exported at `exportedAt`.
    static func serialise(state: Data, exportedAt: String) throws -> Data {
        var compact = Data(#"{"app":"#.utf8)
        compact.append(JSONText.quoted(appMarker))
        compact.append(Data(#","schemaVersion":"#.utf8))
        compact.append(Data(String(DocumentStore.schemaVersion).utf8))
        compact.append(Data(#","exportedAt":"#.utf8))
        compact.append(JSONText.quoted(exportedAt))
        compact.append(Data(#","state":"#.utf8))
        compact.append(state)
        compact.append(Data("}".utf8))
        return try JSONText.indented(compact)
    }

    /// `rota-backup-YYYY-MM-DD-HHmm.json`, in the given (local) time zone.
    static func fileName(at date: Date, in timeZone: TimeZone = .current) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        let c = calendar.dateComponents([.year, .month, .day, .hour, .minute], from: date)
        return String(format: "rota-backup-%04d-%02d-%02d-%02d%02d.json", c.year ?? 0, c.month ?? 0, c.day ?? 0, c.hour ?? 0, c.minute ?? 0)
    }

    /// JavaScript's Date.prototype.toISOString(): UTC, milliseconds truncated, always three digits.
    static func isoString(_ date: Date) -> String {
        let milliseconds = (date.timeIntervalSince1970 * 1000).rounded(.down)
        let whole = Date(timeIntervalSince1970: (milliseconds / 1000).rounded(.down))
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        let c = calendar.dateComponents([.year, .month, .day, .hour, .minute, .second], from: whole)
        let ms = Int(milliseconds.truncatingRemainder(dividingBy: 1000) + 1000) % 1000
        return String(format: "%04d-%02d-%02dT%02d:%02d:%02d.%03dZ", c.year ?? 0, c.month ?? 0, c.day ?? 0, c.hour ?? 0, c.minute ?? 0, c.second ?? 0, ms)
    }

    // MARK: Import

    /// Reads a backup file: checks the marker and both schema versions, then
    /// migrates its state through the core. Nothing is written here.
    static func read(_ data: Data, using engine: EngineHost) async throws -> Pending {
        guard let envelope = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              envelope["app"] as? String == appMarker else {
            throw ImportError.notABackup
        }
        for container in [envelope, envelope["state"] as? [String: Any] ?? [:]] {
            if let value = container["schemaVersion"] {
                guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID(),
                      number.doubleValue.isFinite, number.doubleValue >= 1,
                      number.doubleValue.rounded() == number.doubleValue else { throw ImportError.notABackup }
            }
        }
        if let outer = schemaNumber(envelope["schemaVersion"]), outer > DocumentStore.schemaVersion {
            throw ImportError.versionTooNew(outer)
        }
        if let inner = schemaNumber((envelope["state"] as? [String: Any])?["schemaVersion"]), inner > DocumentStore.schemaVersion {
            throw ImportError.versionTooNew(inner)
        }
        // The state's own text, byte for byte: never re-encoded before the core sees it.
        guard let stateText = try? JSONText.member("state", of: data) else { throw ImportError.notABackup }
        let migrated: Data
        do {
            migrated = try await engine.migrate(stateText).json
        } catch EngineError.engine(let message) {
            throw ImportError.unreadable(message)
        }
        return Pending(state: migrated, exportedAt: envelope["exportedAt"] as? String, departmentNames: departmentNames(in: migrated))
    }

    /// The department names in an AppState document, for display only.
    static func departmentNames(in state: Data) -> [String] {
        guard let object = (try? JSONSerialization.jsonObject(with: state)) as? [String: Any],
              let records = object["departments"] as? [[String: Any]] else { return [] }
        return records.map { (($0["department"] as? [String: Any])?["name"] as? String) ?? "" }
    }

    /// Whether the document holds a department with this id (the publish backup's guard).
    static func containsDepartment(_ id: String, in state: Data) -> Bool {
        guard let object = (try? JSONSerialization.jsonObject(with: state)) as? [String: Any],
              let records = object["departments"] as? [[String: Any]] else { return false }
        return records.contains { (($0["department"] as? [String: Any])?["id"] as? String) == id }
    }

    /// A schema version: a JSON number, never a boolean; rounded up so 2.5 counts as newer than 2.
    private static func schemaNumber(_ value: Any?) -> Int? {
        guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
        return Int(number.doubleValue.rounded(.up))
    }
}

// MARK: Backups of a window's copy

extension DocumentSession {
    nonisolated enum ExportRefusal: Error, Equatable {
        /// The document has not loaded: a backup now would be an empty shell (the web's pre-hydration guard).
        case notLoaded
        /// A publish backup names a department the document does not hold.
        case departmentMissing
    }

    /// The backup file for this window's copy, or a refusal. `expectDepartmentId`
    /// is for the automatic backup on publish (plan 011); a manual backup omits it.
    func makeBackup(at date: Date = .now, expectDepartmentId: String? = nil) throws -> (contents: Data, fileName: String, exportedAt: String) {
        guard status == .ready, let state else { throw ExportRefusal.notLoaded }
        if let expectDepartmentId, !BackupFile.containsDepartment(expectDepartmentId, in: state) {
            throw ExportRefusal.departmentMissing
        }
        let exportedAt = BackupFile.isoString(date)
        return (try BackupFile.serialise(state: state, exportedAt: exportedAt), BackupFile.fileName(at: date), exportedAt)
    }

    /// Reads a backup file through the core, for the confirmation step.
    func readBackup(_ data: Data) async throws -> BackupFile.Pending {
        try await BackupFile.read(data, using: engine())
    }

    /// The number of departments in this window's copy now.
    var departmentCount: Int { state.map { BackupFile.departmentNames(in: $0).count } ?? 0 }
}
