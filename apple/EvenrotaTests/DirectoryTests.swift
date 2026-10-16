// Plan 230a phase 2: the hospital directory inside the one AppState
// document (schema 9). The directory loads through the web's own migrate()
// via the core — never a Swift copy — survives a save/load round trip byte
// for byte, a schema-8 document carrying hospitals migrates to 9 with the
// directory untouched, and malformed hospitals refuse the load with the
// file never overwritten. All data is invented ("Ward A Hospital",
// "Kitchen"/"المطبخ", "0123").
import XCTest
@testable import Evenrota

final class DirectoryTests: XCTestCase {
    /// The migrated schema-9 state with the directory (the web's
    /// backup-parsed-v9-directory golden, compact like JSON.stringify).
    private func directoryState() throws -> Data {
        try Fixture.data("backup-parsed-v9-directory.json")
    }

    /** A stored-form document: `state` with `saveVersion` added before the closing brace. */
    private func storedForm(_ state: Data, saveVersion: Int) throws -> Data {
        try JSONText.settingMember("saveVersion", to: Data("\(saveVersion)".utf8), in: state)
    }

    @MainActor func testADirectoryDocumentLoadsAndRoundTripsByteForByte() async throws {
        let folder = try StoreFolder.make()
        let store = DocumentStore(directory: folder)
        let state = try directoryState()
        try storedForm(state, saveVersion: 3).write(to: store.fileURL)
        let loaded = try await store.load(using: await SharedEngine.get())
        XCTAssertEqual(loaded.saveVersion, 3)
        let migrated = try XCTUnwrap(loaded.state)
        XCTAssertEqual(migrated, state)
        // The exact digits survive, leading zeros and the plus included.
        for (what, digits) in [("extension", "0123"), ("direct line", "+96611234567"), ("retired line", "059"), ("pager", "9207")] {
            XCTAssertNotNil(migrated.range(of: Data("\"number\":\"\(digits)\"".utf8)), what)
        }
        // Saving writes only the new save version; the directory is untouched.
        let next = try await store.save(migrated, expectedVersion: 3)
        XCTAssertEqual(next, 4)
        let reopened = try await DocumentStore(directory: folder).load(using: await SharedEngine.get())
        XCTAssertEqual(reopened.state, migrated)
    }

    @MainActor func testASchema8DocumentCarryingHospitalsMigratesTo9WithTheDirectoryUntouched() async throws {
        let folder = try StoreFolder.make()
        let store = DocumentStore(directory: folder)
        let schema8 = try JSONText.settingMember("schemaVersion", to: Data("8".utf8), in: try directoryState())
        try storedForm(schema8, saveVersion: 1).write(to: store.fileURL)
        let loaded = try await store.load(using: await SharedEngine.get())
        XCTAssertEqual(loaded.state, try directoryState())
    }

    @MainActor func testMalformedHospitalsRefuseTheLoadAndNeverOverwriteTheFile() async throws {
        let engine = await SharedEngine.get()
        let malformedEntry = Data(#"[{"id":"hospital-1","name":"Ward A Hospital","entries":[{"id":"entry-x","service":"Kitchen","contactType":"extension","number":"","status":"suggested","provenance":"manual"}]}]"#.utf8)
        let arabicDigitEntry = Data(#"[{"id":"hospital-1","name":"Ward A Hospital","entries":[{"id":"entry-x","service":"Kitchen","contactType":"extension","number":"٠١٢٣","status":"suggested","provenance":"manual"}]}]"#.utf8)
        for (what, hospitals) in [("null", Data("null".utf8)), ("not an array", Data("7".utf8)), ("entry without a number", malformedEntry), ("Arabic-digit number", arabicDigitEntry)] {
            let document = try storedForm(JSONText.settingMember("hospitals", to: hospitals, in: try directoryState()), saveVersion: 1)
            let folder = try StoreFolder.make()
            let store = DocumentStore(directory: folder)
            try document.write(to: store.fileURL)
            do {
                _ = try await store.load(using: engine)
                XCTFail("\(what): accepted")
            } catch let error as StoreError {
                let message = String(describing: error)
                XCTAssertTrue(message.localizedCaseInsensitiveContains("hospital") || message.localizedCaseInsensitiveContains("directory"), "\(what): \(message)")
            }
            XCTAssertEqual(try Data(contentsOf: store.fileURL), document, what)
        }
    }
}
