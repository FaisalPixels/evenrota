// Plan 205 step 1: the document store. Load, save, compare-and-swap between
// two copies, atomic writes, a crash between the temporary file and the
// rename, a newer schema never overwritten, the device-backup flag, and
// gate a (removal and zero).
import XCTest
@testable import Evenrota

final class DocumentStoreTests: XCTestCase {
    private func sampleState() throws -> Data {
        try Fixture.data("backup-parsed-v2-sample.json")
    }

    @MainActor func testNothingSavedLoadsAsNoDocumentAtVersionZero() async throws {
        let store = DocumentStore(directory: try StoreFolder.make())
        let loaded = try await store.load(using: await SharedEngine.get())
        XCTAssertEqual(loaded, StoredDocument(state: nil, saveVersion: 0))
        let version = try await store.readSaveVersion()
        XCTAssertEqual(version, 0)
    }

    /// The file is the web's stored form: the AppState plus saveVersion. Loading migrates it through the core.
    @MainActor func testASavedDocumentLoadsBackExactlyWithItsVersion() async throws {
        let folder = try StoreFolder.make()
        let store = DocumentStore(directory: folder)
        let state = try sampleState()
        let first = try await store.save(state, expectedVersion: 0)
        XCTAssertEqual(first, 1)
        let onDisk = try Data(contentsOf: store.fileURL)
        XCTAssertEqual(try member("saveVersion", of: onDisk) as? Int, 1)
        // Every other byte is the state's own: only `,"saveVersion":1` was added before the closing brace.
        XCTAssertEqual(onDisk, state.dropLast() + Data(#","saveVersion":1}"#.utf8))
        let loaded = try await DocumentStore(directory: folder).load(using: await SharedEngine.get())
        XCTAssertEqual(loaded.saveVersion, 1)
        // The core's migrate() of a v2 document changes nothing and drops saveVersion, as the web's does.
        XCTAssertEqual(loaded.state, state)
    }

    /// The web's SaveConflictError: two copies of the same document (two windows); the stale one writes nothing.
    @MainActor func testAStaleCopyNeverOverwritesANewerSave() async throws {
        let folder = try StoreFolder.make()
        let store = DocumentStore(directory: folder)
        let engine = await SharedEngine.get()
        _ = try await store.save(try sampleState(), expectedVersion: 0)
        // Two clients load version 1.
        let a = try await store.load(using: engine)
        let b = try await store.load(using: engine)
        XCTAssertEqual(a.saveVersion, 1)
        XCTAssertEqual(b.saveVersion, 1)
        let aState = try JSONText.settingMember("lastBackupAt", to: JSONText.quoted("2026-10-02T10:00:00.000Z"), in: try XCTUnwrap(a.state))
        let saved = try await store.save(aState, expectedVersion: a.saveVersion)
        XCTAssertEqual(saved, 2)
        let before = try Data(contentsOf: store.fileURL)
        let bState = Data(#"{"schemaVersion":2,"departments":[],"activeDepartmentId":null,"lastBackupAt":null}"#.utf8)
        do {
            _ = try await store.save(bState, expectedVersion: b.saveVersion)
            XCTFail("the stale copy's save was accepted")
        } catch let error as StoreError {
            XCTAssertEqual(error, .conflict(stored: 2, expected: 1))
        }
        XCTAssertEqual(try Data(contentsOf: store.fileURL), before, "nothing was written")
        XCTAssertEqual(StoreFolder.temporaryFiles(in: folder), [])
    }

    /// Many saves at once, from two clients: the actor lets exactly one writer win each version.
    @MainActor func testConcurrentSavesOfTheSameVersionHaveOneWinner() async throws {
        let store = DocumentStore(directory: try StoreFolder.make())
        let state = try sampleState()
        let results = await withTaskGroup(of: Bool.self) { group in
            for _ in 0..<8 {
                group.addTask { (try? await store.save(state, expectedVersion: 0)) != nil }
            }
            var all: [Bool] = []
            for await result in group { all.append(result) }
            return all
        }
        XCTAssertEqual(results.filter { $0 }.count, 1)
        let version = try await store.readSaveVersion()
        XCTAssertEqual(version, 1)
    }

    /// A crash between writing the temporary file and moving it into place:
    /// the previous state.json is intact and loads, and the next launch removes the leftover.
    @MainActor func testACrashMidSaveLeavesThePreviousDocumentIntact() async throws {
        let folder = try StoreFolder.make()
        let store = DocumentStore(directory: folder)
        let state = try sampleState()
        _ = try await store.save(state, expectedVersion: 0)
        let before = try Data(contentsOf: store.fileURL)
        await store.injectFault(.failAfterTemporaryFile)
        do {
            _ = try await store.save(DocumentSession.emptyState, expectedVersion: 1)
            XCTFail("the injected fault did not fire")
        } catch let error as StoreError {
            guard case .writeFailed = error else { return XCTFail("unexpected \(error)") }
        }
        XCTAssertEqual(try Data(contentsOf: store.fileURL), before, "state.json is untouched")
        XCTAssertEqual(StoreFolder.temporaryFiles(in: folder).count, 1, "the crash left its temporary file")
        // The next launch: a new store on the same folder.
        let relaunched = DocumentStore(directory: folder)
        let loaded = try await relaunched.load(using: await SharedEngine.get())
        XCTAssertEqual(loaded.saveVersion, 1)
        XCTAssertEqual(loaded.state, state)
        XCTAssertEqual(StoreFolder.temporaryFiles(in: folder), [], "the leftover was removed")
        let next = try await relaunched.save(DocumentSession.emptyState, expectedVersion: 1)
        XCTAssertEqual(next, 2)
    }

    /// The web's StateVersionError: a newer schema is refused and the file is never overwritten.
    @MainActor func testANewerSchemaIsRefusedAndNeverOverwritten() async throws {
        let folder = try StoreFolder.make()
        let store = DocumentStore(directory: folder)
        let backup = try Fixture.data("backup-v11.json")
        let future = try XCTUnwrap(try JSONText.settingMember("saveVersion", to: Data("6".utf8), in: XCTUnwrap(JSONText.member("state", of: backup))))
        try future.write(to: store.fileURL)
        do {
            _ = try await store.load(using: await SharedEngine.get())
            XCTFail("a schema 11 document loaded")
        } catch let error as StoreError {
            XCTAssertEqual(error, .versionTooNew(stored: 11))
        }
        XCTAssertEqual(try Data(contentsOf: store.fileURL), future)
        // A window that failed to load never autosaves over it.
        let session = DocumentSession(store: store, engine: { await SharedEngine.get() })
        await session.load()
        XCTAssertEqual(session.status, .failed(.versionTooNew(stored: 11)))
        session.markBackup(at: "2026-10-02T10:00:00.000Z")
        await session.flush()
        try await Task.sleep(for: DocumentSession.autosaveDelay * 2)
        XCTAssertEqual(try Data(contentsOf: store.fileURL), future, "the newer document is untouched")
    }

    @MainActor func testAnUnreadableDocumentIsReportedNotReplaced() async throws {
        let store = DocumentStore(directory: try StoreFolder.make())
        try Data("not json".utf8).write(to: store.fileURL)
        do {
            _ = try await store.load(using: await SharedEngine.get())
            XCTFail("garbage loaded")
        } catch let error as StoreError {
            XCTAssertEqual(error, .unreadable("Not a Rota app-state document."))
        }
        XCTAssertEqual(try Data(contentsOf: store.fileURL), Data("not json".utf8))
    }

    /// DECISIONS §25: Application Support/Evenrota/state.json, in the app container, included in the device backup.
    @MainActor func testTheStoreLivesInApplicationSupportAndIsNotExcludedFromBackup() async throws {
        let directory = DocumentStore.defaultDirectory
        XCTAssertEqual(directory.lastPathComponent, "Evenrota")
        XCTAssertEqual(directory.deletingLastPathComponent().lastPathComponent, "Application Support")
        XCTAssertTrue(directory.path(percentEncoded: false).hasPrefix(URL.homeDirectory.path(percentEncoded: false)), "inside the app container")
        XCTAssertEqual(DocumentStore.shared.fileURL, directory.appending(path: "state.json"))
        // A store of its own in the same kind of place, so the app's own data is never touched.
        let folder = URL.applicationSupportDirectory.appending(path: "EvenrotaBackupFlagTest-\(UUID().uuidString)", directoryHint: .isDirectory)
        defer { try? FileManager.default.removeItem(at: folder) }
        let store = DocumentStore(directory: folder)
        _ = try await store.save(DocumentSession.emptyState, expectedVersion: 0)
        for url in [store.fileURL, folder, URL.applicationSupportDirectory] {
            let values = try url.resourceValues(forKeys: [.isExcludedFromBackupKey])
            XCTAssertEqual(values.isExcludedFromBackup, false, "\(url.lastPathComponent) is included in the device backup")
        }
    }

    /// Gate a: removing the only department, a null lastBackupAt, an empty departments array; each saved and reloaded exactly.
    @MainActor func testRemovalAndZeroAreSavedAndReloadedExactly() async throws {
        let folder = try StoreFolder.make()
        let engine = await SharedEngine.get()
        let session = DocumentSession(store: DocumentStore(directory: folder), engine: { engine })
        await session.load()
        await session.replaceState(try sampleState())
        XCTAssertEqual(BackupFile.departmentNames(in: try XCTUnwrap(session.state)).count, 1)
        // Remove the only department (the web's deleteDepartment: the active id becomes null).
        try session.update { state in
            var object = try XCTUnwrap(JSONSerialization.jsonObject(with: state) as? [String: Any])
            object["departments"] = [Any]()
            object["activeDepartmentId"] = NSNull()
            object["lastBackupAt"] = NSNull()
            return try JSONSerialization.data(withJSONObject: object)
        }
        await session.flush()
        let saved = try XCTUnwrap(session.state)
        let reloaded = try await DocumentStore(directory: folder).load(using: engine)
        XCTAssertEqual(reloaded.saveVersion, 2)
        let state = try XCTUnwrap(reloaded.state)
        try assertSameJSON(state, saved)
        XCTAssertEqual((try member("departments", of: state) as? [Any])?.count, 0)
        XCTAssertTrue(try member("lastBackupAt", of: state) is NSNull)
        XCTAssertTrue(try member("activeDepartmentId", of: state) is NSNull)
        XCTAssertEqual(state, DocumentSession.emptyState, "an empty document reloads as the web's emptyState(), byte for byte")
        // A fresh window shows "No backup taken yet" and exports a backup of the empty document.
        let fresh = DocumentSession(store: DocumentStore(directory: folder), engine: { engine })
        await fresh.load()
        XCTAssertNil(fresh.lastBackupAt)
        XCTAssertEqual(fresh.departmentCount, 0)
        let backup = try fresh.makeBackup(at: Date(timeIntervalSince1970: 0))
        let parsed = try await fresh.readBackup(backup.contents)
        XCTAssertEqual(parsed.state, DocumentSession.emptyState)
        XCTAssertEqual(parsed.departmentNames, [])
    }
}
