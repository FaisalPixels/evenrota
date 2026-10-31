// Plan 205 step 3: backup files. Export is byte-identical to the web's
// serialiseBackup() for the same state and exportedAt (goldens made by the
// web's own code in Node, apple/scripts/make-backup-goldens.mts); import
// refuses a file that is not a backup, a newer schema (outer or inner) and
// corrupt JSON; file names and exportedAt across time zones (gate c); and
// the export guard (never an empty shell).
import XCTest
@testable import Evenrota

final class BackupFileTests: XCTestCase {
    func testBackupDeliveryOnlyReportsSavedAfterSuccessfulExport() {
        let timestamp = "2026-04-01T10:00:00.000Z"
        let destination = URL(fileURLWithPath: "/invented/backup.json")
        XCTAssertEqual(BackupExportOutcome(result: .success(destination), exportedAt: timestamp), .saved(timestamp))
        XCTAssertEqual(BackupExportOutcome(result: .success(destination), exportedAt: nil), .failed)
        let failure = NSError(domain: NSCocoaErrorDomain, code: NSFileWriteNoPermissionError)
        XCTAssertEqual(BackupExportOutcome(result: .failure(failure), exportedAt: timestamp), .failed)
        let cancellation = NSError(domain: NSCocoaErrorDomain, code: NSUserCancelledError)
        XCTAssertEqual(BackupExportOutcome(result: .failure(cancellation), exportedAt: timestamp), .cancelled)
        let providerFailure = NSError(domain: "invented.file-provider", code: NSUserCancelledError)
        XCTAssertEqual(BackupExportOutcome(result: .failure(providerFailure), exportedAt: timestamp), .failed)
    }

    @MainActor func testBackupExportOutcomeSeparatesDeliveryAndPreparationGuidance() {
        let failedDelivery = BackupExportOutcome.failed.deliveryError
        let savedDelivery = BackupExportOutcome.saved("2026-04-01T10:00:00.000Z").deliveryError
        let cancelledDelivery = BackupExportOutcome.cancelled.deliveryError
        let deliveryText = failedDelivery.map { String(localized: $0) }
        let preparationText = String(localized: .backupExportFailed)

        XCTAssertEqual(deliveryText, "The backup could not be saved to the selected location. Try again or choose another location.")
        XCTAssertNil(savedDelivery)
        XCTAssertNil(cancelledDelivery)
        XCTAssertEqual(preparationText, "No backup file was created. If your data is still loading, wait a moment and try again.")
        XCTAssertNotEqual(deliveryText, preparationText)
    }

    static let goldens = ["v1", "v2-sample", "unknown-fields", "golden", "v3-staffing", "v4-rules", "v5-duty-hours", "v6-cycles", "v7-packs", "v8-codes", "v9-directory", "v10-calltypes", "v11-fairness"]

    /// The web's fixed export time for every backup-export-*.json golden.
    private func fixedExportedAt() throws -> String {
        let names = try XCTUnwrap(JSONSerialization.jsonObject(with: try Fixture.data("backup-names.json")) as? [String: Any])
        return try XCTUnwrap(names["exportedAt"] as? String)
    }

    /// Byte for byte: serialiseBackup(parseBackup(golden)) in Node equals the Apple export of the same state.
    func testExportIsByteIdenticalToTheWebsSerialiseBackup() throws {
        let exportedAt = try fixedExportedAt()
        for name in Self.goldens {
            let state = try Fixture.data("backup-parsed-\(name).json")
            let expected = try Fixture.data("backup-export-\(name).json")
            let exported = try BackupFile.serialise(state: state, exportedAt: exportedAt)
            XCTAssertEqual(exported.count, expected.count, "\(name): length")
            XCTAssertTrue(exported == expected, "\(name): the export differs from the web's serialiseBackup()")
        }
    }

    /// The same, through a window: import the web's file, then export it at the fixed clock.
    @MainActor func testAnImportedBackupExportsByteIdentically() async throws {
        let exportedAt = try fixedExportedAt()
        let engine = await SharedEngine.get()
        let window = DocumentSession(store: DocumentStore(directory: try StoreFolder.make()), engine: { engine })
        await window.load()
        for name in Self.goldens {
            let source = name == "golden" ? "golden-backup.json" : "backup-\(name).json"
            let pending = try await window.readBackup(try Fixture.data(source))
            // The core's migrate() gives exactly the text Node's JSON.stringify(parseBackup()) gives.
            XCTAssertTrue(pending.state == (try Fixture.data("backup-parsed-\(name).json")), "\(name): the import differs from the web's parseBackup()")
            await window.replaceState(pending.state)
            let date = try XCTUnwrap(BackupDates.date(from: exportedAt))
            let backup = try window.makeBackup(at: date)
            XCTAssertEqual(backup.exportedAt, exportedAt)
            XCTAssertTrue(backup.contents == (try Fixture.data("backup-export-\(name).json")), "\(name): the export differs from the web's")
        }
    }

    @MainActor func testImportRefusesAFileThatIsNotABackup() async throws {
        let engine = await SharedEngine.get()
        let sample = try Fixture.data("backup-v2-sample.json")
        let notRota = try XCTUnwrap(String(data: sample, encoding: .utf8)).replacingOccurrences(of: #""app": "rota""#, with: #""app": "rota-other""#)
        let cases: [(String, Data)] = [
            ("app is not 'rota'", Data(notRota.utf8)),
            ("no app marker", Data(#"{"schemaVersion":2,"state":{"schemaVersion":2,"departments":[]}}"#.utf8)),
            ("corrupt JSON", sample.prefix(sample.count / 2)),
            ("not JSON at all", Data("rota-backup".utf8)),
            ("a JSON array", Data("[]".utf8)),
            ("no state", Data(#"{"app":"rota","schemaVersion":2}"#.utf8)),
        ]
        for (what, data) in cases {
            do {
                _ = try await BackupFile.read(data, using: engine)
                XCTFail("\(what): accepted")
            } catch let error as BackupFile.ImportError {
                XCTAssertEqual(error, .notABackup, what)
            }
        }
        XCTAssertEqual(BackupSettings.message(for: BackupFile.ImportError.notABackup), "This file is not an Evenrota backup.")
        // A state migrate() refuses gives migrate()'s own message.
        do {
            _ = try await BackupFile.read(Data(#"{"app":"rota","schemaVersion":2,"state":{"departments":"no"}}"#.utf8), using: engine)
            XCTFail("a broken state was accepted")
        } catch let error as BackupFile.ImportError {
            XCTAssertEqual(error, .unreadable("Not a Rota app-state document."))
        }
    }

    /// A backup from a newer schema is refused, whether the outer or the inner version says so; nothing is migrated down.
    /// The future version is derived, as the web's backup.test.ts derives SCHEMA_VERSION + 1: the golden fixture, the
    /// patched envelopes and the message all move together at a schema bump.
    @MainActor func testImportRefusesANewerSchemaOuterOrInner() async throws {
        let engine = await SharedEngine.get()
        let next = DocumentStore.schemaVersion + 1
        let future = try Fixture.data("backup-v\(next).json")
        let v2 = try Fixture.data("backup-v2-sample.json")
        let outerOnly = try JSONText.settingMember("schemaVersion", to: Data(String(next).utf8), in: v2)
        let innerOnly = try JSONText.settingMember("state", to: try JSONText.settingMember("schemaVersion", to: Data(String(next).utf8), in: try XCTUnwrap(JSONText.member("state", of: v2))), in: v2)
        for (what, data) in [("v\(next) golden", future), ("outer \(next)", outerOnly), ("inner \(next)", innerOnly)] {
            do {
                _ = try await BackupFile.read(data, using: engine)
                XCTFail("\(what): accepted")
            } catch let error as BackupFile.ImportError {
                XCTAssertEqual(error, .versionTooNew(next), what)
            }
        }
        XCTAssertEqual(BackupSettings.message(for: BackupFile.ImportError.versionTooNew(next)),
                       "This backup was saved by a newer version of Evenrota (version \(next); this app understands up to version \(DocumentStore.schemaVersion)). Update the app, then restore it.")
    }

    @MainActor func testInvalidVersionsAreRefusedBeforeMigration() async throws {
        let engine = await SharedEngine.get()
        let v2 = try Fixture.data("backup-v2-sample.json")
        for raw in ["0", "-1", "2.5", "true", "null", "\"3\""] {
            let data = try JSONText.settingMember("schemaVersion", to: Data(raw.utf8), in: v2)
            do { _ = try await BackupFile.read(data, using: engine); XCTFail("Accepted \(raw)") }
            catch let error as BackupFile.ImportError { XCTAssertEqual(error, .notABackup) }
        }
    }

    /// The confirmation names what the backup holds: departments by name and its export time.
    @MainActor func testTheImportSummaryNamesTheDepartments() async throws {
        let engine = await SharedEngine.get()
        let pending = try await BackupFile.read(try Fixture.data("backup-unknown-fields.json"), using: engine)
        XCTAssertEqual(pending.departmentNames, ["Sample department", "Second sample"])
        XCTAssertEqual(pending.exportedAt, "2026-05-02T07:15:30.500Z")
        let arabic = try await BackupFile.read(try Fixture.data("backup-v2-sample.json"), using: engine)
        XCTAssertEqual(arabic.departmentNames, ["قسم التجربة ٢٠٢٦ ۲۰۲۶"])
    }

    /// Gate c: the file name is local time and exportedAt is UTC, as the web computes them under each TZ.
    func testFileNamesAndExportTimesMatchTheWebInEveryTimeZone() throws {
        let golden = try XCTUnwrap(JSONSerialization.jsonObject(with: try Fixture.data("backup-names.json")) as? [String: Any])
        let rows = try XCTUnwrap(golden["names"] as? [[String: String]])
        XCTAssertEqual(rows.count, 12)
        for row in rows {
            let instant = try XCTUnwrap(row["instant"])
            let zone = try XCTUnwrap(TimeZone(identifier: try XCTUnwrap(row["timeZone"])))
            let date = try XCTUnwrap(BackupDates.date(from: instant))
            XCTAssertEqual(BackupFile.fileName(at: date, in: zone), row["fileName"], "\(instant) in \(zone.identifier)")
            XCTAssertEqual(BackupFile.isoString(date), row["exportedAt"], "\(instant) exportedAt")
        }
        // toISOString() truncates to the millisecond; it never rounds up.
        XCTAssertEqual(BackupFile.isoString(Date(timeIntervalSince1970: 1_790_000_000.9999)), "2026-09-21T14:13:20.999Z")
        XCTAssertEqual(BackupFile.isoString(Date(timeIntervalSince1970: 0)), "1970-01-01T00:00:00.000Z")
    }

    /// The pre-hydration guard (plans 011, 018a): never an empty shell, and a publish backup must hold its department.
    @MainActor func testExportIsRefusedBeforeLoadingAndWithoutThePublishedDepartment() async throws {
        let engine = await SharedEngine.get()
        let window = DocumentSession(store: DocumentStore(directory: try StoreFolder.make()), engine: { engine })
        XCTAssertThrowsError(try window.makeBackup()) { error in
            XCTAssertEqual(error as? DocumentSession.ExportRefusal, .notLoaded)
        }
        await window.load()
        await window.replaceState(try Fixture.data("backup-parsed-v2-sample.json"))
        XCTAssertNoThrow(try window.makeBackup(expectDepartmentId: "a7e0c2d4-0000-4000-8000-000000000205"))
        XCTAssertThrowsError(try window.makeBackup(expectDepartmentId: "not-there")) { error in
            XCTAssertEqual(error as? DocumentSession.ExportRefusal, .departmentMissing)
        }
        let backup = try window.makeBackup(at: try XCTUnwrap(BackupDates.date(from: "2026-10-02T21:05:00.007Z")))
        XCTAssertTrue(backup.fileName.hasPrefix("rota-backup-2026-"))
        XCTAssertTrue(backup.fileName.hasSuffix(".json"))
    }
}
