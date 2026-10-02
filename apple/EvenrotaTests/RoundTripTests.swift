// Plan 205 step 4: compatibility both ways.
//
//   web → Apple → web: each golden written by the web's code is imported
//   (the core's migrate()), saved in the store, reloaded, and exported. The
//   export must give back exactly what the web's own parseBackup() gives
//   for the original, unknown fields included. Checked here through the
//   core, and again by the web in Node: test.sh hands every export to
//   `make-backup-goldens.mts --verify`.
//
//   Apple → web: a document created on Apple (its department typed in Swift,
//   every other field filled by the web's factory defaults through migrate())
//   is exported and must lose nothing in the web's parseBackup().
import XCTest
@testable import Evenrota

final class RoundTripTests: XCTestCase {
    @MainActor func testEveryWebGoldenRoundTripsThroughTheApp() async throws {
        let engine = await SharedEngine.get()
        for name in BackupFileTests.goldens {
            let folder = try StoreFolder.make()
            let window = DocumentSession(store: DocumentStore(directory: folder), engine: { engine })
            await window.load()
            let source = name == "golden" ? "golden-backup.json" : "backup-\(name).json"
            let pending = try await window.readBackup(try Fixture.data(source))
            await window.replaceState(pending.state)
            XCTAssertEqual(window.saveVersion, 1)
            // A new window on the same store (a relaunch) loads it back.
            let relaunched = DocumentSession(store: DocumentStore(directory: folder), engine: { engine })
            await relaunched.load()
            XCTAssertEqual(relaunched.status, .ready)
            let backup = try relaunched.makeBackup()
            try ExportsFolder.write(backup.contents, as: "roundtrip-\(name).json")
            // The web's parseBackup() of the Apple export, run through the core, equals the web's parseBackup() of the original.
            let again = try await BackupFile.read(backup.contents, using: engine)
            XCTAssertTrue(again.state == (try Fixture.data("backup-parsed-\(name).json")), "\(name): the round trip changed the document")
        }
    }

    /// Gate b: Arabic text and both Arabic digit families survive the round trip byte for byte.
    @MainActor func testArabicTextAndDigitsSurviveTheRoundTrip() async throws {
        let engine = await SharedEngine.get()
        let window = DocumentSession(store: DocumentStore(directory: try StoreFolder.make()), engine: { engine })
        await window.load()
        await window.replaceState(try await window.readBackup(try Fixture.data("backup-v2-sample.json")).state)
        let exported = String(decoding: try window.makeBackup().contents, as: UTF8.self)
        for text in ["قسم التجربة ٢٠٢٦ ۲۰۲۶", "د. سَلمى المُختبِر ٣ ۴", "د. يوسف التجريبي ١٢", "د. نورة الافتراضية ۵۶", "زفاف ١٦ ۱۶", "جدول المناوبات ٤ ۴"] {
            XCTAssertTrue(exported.contains("\"\(text)\""), "\(text) is in the export as itself")
        }
        // Both digit families, unchanged.
        XCTAssertTrue(exported.unicodeScalars.contains { (0x0660...0x0669).contains($0.value) })
        XCTAssertTrue(exported.unicodeScalars.contains { (0x06F0...0x06F9).contains($0.value) })
    }

    /// Apple → web: a department created on Apple; the web's parseBackup() of its export changes nothing.
    @MainActor func testADocumentCreatedOnAppleIsReadByTheWebWithNoLoss() async throws {
        let engine = await SharedEngine.get()
        let folder = try StoreFolder.make()
        let window = DocumentSession(store: DocumentStore(directory: folder), engine: { engine })
        await window.load()
        // Typed on Apple; the core's migrate() fills every other field with the web factory's defaults.
        let department = RawJSON.object([
            ("id", .string("apple-0001")),
            ("name", .string("جراحة آبل ١ ۲")),
            ("weekendDays", .raw(Data("[5,6]".utf8))),
            ("trainingYearStartMonth", .raw(Data("10".utf8))),
            ("grades", .raw(Data(#"[{"id":"junior","name":"Junior Resident","isResident":true}]"#.utf8))),
            ("units", .raw(Data("[]".utf8))),
            ("doctors", .raw(Data(#"[{"id":"d1","name":"د. ريم التجربة ٠٥٠٠٠٠٠٠٠١","gradeId":"junior"}]"#.utf8))),
            ("attachments", .raw(Data("[]".utf8))),
            ("slots", .raw(Data(#"[{"id":"ward","name":"Ward","gradeIds":["junior"],"hours":{"weekday":{"start":"07:00","hours":24}}}]"#.utf8))),
            ("holidays", .raw(Data("[]".utf8))),
        ])
        let record = RawJSON.object([("department", .raw(department)), ("presetId", .string("generic"))])
        let typed = RawJSON.object([
            ("schemaVersion", .raw(Data("2".utf8))),
            ("departments", .raw(Data("[".utf8) + record + Data("]".utf8))),
            ("activeDepartmentId", .string("apple-0001")),
            ("lastBackupAt", .raw(Data("null".utf8))),
        ])
        let created = try await engine.migrate(typed).json
        await window.replaceState(created)
        window.markBackup(at: "2026-10-02T15:00:00.000Z")
        await window.flush()
        let relaunched = DocumentSession(store: DocumentStore(directory: folder), engine: { engine })
        await relaunched.load()
        XCTAssertEqual(relaunched.lastBackupAt, "2026-10-02T15:00:00.000Z")
        let backup = try relaunched.makeBackup()
        try ExportsFolder.write(backup.contents, as: "apple-created.json")
        let parsed = try await BackupFile.read(backup.contents, using: engine)
        let exportedState = try XCTUnwrap(JSONText.member("state", of: backup.contents))
        try assertSameJSON(parsed.state, exportedState, "the web's import changes nothing")
        XCTAssertEqual(parsed.departmentNames, ["جراحة آبل ١ ۲"])
        let names = String(decoding: backup.contents, as: UTF8.self)
        XCTAssertTrue(names.contains("د. ريم التجربة ٠٥٠٠٠٠٠٠٠١"))
    }
}
