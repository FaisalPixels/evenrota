// Plan 205 step 2 and step 1.5: one window's copy. Autosave after the
// debounce with "Saving…" until written, two windows where the stale one is
// blocked and never saves again, a failed save that never blocks the app,
// and changes that arrive after the window became stale.
import XCTest
@testable import Evenrota

final class DocumentSessionTests: XCTestCase {
    @MainActor private func session(_ folder: URL) async -> DocumentSession {
        let engine = await SharedEngine.get()
        return DocumentSession(store: DocumentStore(directory: folder), engine: { engine })
    }

    @MainActor private func setBackup(_ session: DocumentSession, _ time: String) {
        session.markBackup(at: time)
    }

    /// Rapid changes coalesce into one save after about 0.4 s; "Saving…" until it is written.
    @MainActor func testChangesAreSavedOnceAfterTheDebounce() async throws {
        let folder = try StoreFolder.make()
        let window = await session(folder)
        await window.load()
        XCTAssertEqual(window.status, .ready)
        XCTAssertEqual(window.state, DocumentSession.emptyState)
        XCTAssertFalse(window.pendingSave)
        XCTAssertFalse(FileManager.default.fileExists(atPath: window.store.fileURL.path(percentEncoded: false)), "loading writes nothing")
        for minute in 0..<5 {
            setBackup(window, "2026-10-02T10:0\(minute):00.000Z")
        }
        XCTAssertTrue(window.pendingSave, "Saving…")
        XCTAssertEqual(window.lastBackupAt, "2026-10-02T10:04:00.000Z")
        try await Task.sleep(for: .milliseconds(150))
        XCTAssertFalse(FileManager.default.fileExists(atPath: window.store.fileURL.path(percentEncoded: false)), "not before the debounce")
        try await waitUntil("All changes saved") { !window.pendingSave }
        XCTAssertEqual(window.saveVersion, 1, "five changes, one save")
        let onDisk = try Data(contentsOf: window.store.fileURL)
        XCTAssertEqual(try member("lastBackupAt", of: onDisk) as? String, "2026-10-02T10:04:00.000Z")
        XCTAssertEqual(try member("saveVersion", of: onDisk) as? Int, 1)
    }

    /// Two windows on one store: the first save wins; the second window is blocked and never saves again.
    @MainActor func testTheStaleWindowIsBlockedAndNeverSavesAgain() async throws {
        let folder = try StoreFolder.make()
        let first = await session(folder)
        let second = await session(folder)
        await first.load()
        await second.load()
        setBackup(first, "2026-10-02T11:00:00.000Z")
        await first.flush()
        XCTAssertEqual(first.saveVersion, 1)
        // The second window hears of the newer save and checks storage, before it even tries to save.
        try await waitUntil("the second window is blocked") { second.conflict }
        let afterFirst = try Data(contentsOf: first.store.fileURL)
        // Its later changes are ignored and nothing is written.
        setBackup(second, "2026-10-02T12:00:00.000Z")
        await second.flush()
        try await Task.sleep(for: DocumentSession.autosaveDelay * 2)
        XCTAssertEqual(try Data(contentsOf: first.store.fileURL), afterFirst)
        XCTAssertEqual(second.lastBackupAt, nil, "a blocked window takes no changes")
        // Its own copy can still be exported (the 018a "save this window's copy").
        XCTAssertNoThrow(try second.makeBackup())
        // Reload brings it up to date and unblocks it.
        await second.load()
        XCTAssertFalse(second.conflict)
        XCTAssertEqual(second.saveVersion, 1)
        XCTAssertEqual(second.lastBackupAt, "2026-10-02T11:00:00.000Z")
    }

    /// Without the message (missed, as a BroadcastChannel message can be): the save itself refuses, writes nothing, and blocks.
    @MainActor func testASaveThatFindsANewerVersionBlocksTheWindow() async throws {
        let folder = try StoreFolder.make()
        let window = await session(folder)
        await window.load()
        // Another writer (a second process, or a window whose message was missed) saves first.
        _ = try await DocumentStore(directory: folder).save(DocumentSession.emptyState, expectedVersion: 0)
        let theirs = try Data(contentsOf: window.store.fileURL)
        setBackup(window, "2026-10-02T13:00:00.000Z")
        await window.flush()
        XCTAssertTrue(window.conflict)
        XCTAssertFalse(window.saveFailed, "a conflict is not a failed save")
        XCTAssertEqual(try Data(contentsOf: window.store.fileURL), theirs)
    }

    /// A save that fails shows the banner and never blocks the app; the next good save clears it.
    @MainActor func testAFailedSaveShowsTheBannerAndTheAppKeepsWorking() async throws {
        let folder = try StoreFolder.make()
        let window = await session(folder)
        // The store's folder becomes read-only, so no save can succeed.
        try FileManager.default.setAttributes([.posixPermissions: 0o555], ofItemAtPath: folder.path(percentEncoded: false))
        defer { try? FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: folder.path(percentEncoded: false)) }
        await window.load()
        XCTAssertEqual(window.status, .ready)
        setBackup(window, "2026-10-02T14:00:00.000Z")
        await window.flush()
        XCTAssertTrue(window.saveFailed)
        XCTAssertFalse(window.conflict)
        XCTAssertEqual(window.status, .ready)
        // Still usable: changes are taken and a backup can be exported.
        setBackup(window, "2026-10-02T14:05:00.000Z")
        XCTAssertEqual(window.lastBackupAt, "2026-10-02T14:05:00.000Z")
        XCTAssertNoThrow(try window.makeBackup())
        // The folder is writable again: the next save succeeds and clears the banner.
        try FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: folder.path(percentEncoded: false))
        await window.flush()
        XCTAssertFalse(window.saveFailed)
        XCTAssertEqual(window.saveVersion, 1)
    }

    /// F5: an edit dropped by a reload mid-operation throws a distinguishable
    /// error (SetupModel surfaces it as "not saved"), instead of returning
    /// false silently.
    @MainActor func testAnEditReloadedMidOperationThrowsDropped() async throws {
        let folder = try StoreFolder.make()
        let window = await session(folder)
        await window.load()
        let gate = TestGate()
        let job = Task {
            try await window.edit { state in
                await gate.enter()
                await gate.waitForRelease()
                return state
            }
        }
        await gate.waitForEnter()
        await window.load()
        await gate.release()
        do {
            _ = try await job.value
            XCTFail("a reloaded edit landed")
        } catch {
            XCTAssertTrue(error is DocumentSession.EditDropped, "got \(error)")
        }
        XCTAssertEqual(window.state, DocumentSession.emptyState, "the dropped result never lands on the new document")
    }

    /// F5: three interleaving updates drop the edit with the same
    /// distinguishable error.
    @MainActor func testThreeInterleavingsDropTheEdit() async throws {
        let folder = try StoreFolder.make()
        let window = await session(folder)
        await window.load()
        var runs = 0
        do {
            _ = try await window.edit { state in
                runs += 1
                window.update { _ in Data("{\"v\":\(runs)}".utf8) }
                return state
            }
            XCTFail("a thrice-interleaved edit landed")
        } catch {
            XCTAssertTrue(error is DocumentSession.EditDropped, "got \(error)")
        }
        XCTAssertEqual(runs, 3, "the edit ran again on each newer copy, then gave up")
    }

    @MainActor func testEditApplyPermissionIsCheckedAfterTheAsyncTransform() async throws {
        let folder = try StoreFolder.make()
        let window = await session(folder)
        await window.load()
        let gate = TestGate()
        var allowApply = true
        let job = Task {
            try await window.edit(allowApply: { allowApply }) { state in
                await gate.enter()
                await gate.waitForRelease()
                return state + Data(" ".utf8)
            }
        }
        await gate.waitForEnter()
        allowApply = false
        await gate.release()
        do {
            _ = try await job.value
            XCTFail("an edit without final apply permission landed")
        } catch {
            XCTAssertTrue(error is DocumentSession.EditDropped, "got \(error)")
        }
        XCTAssertEqual(window.state, DocumentSession.emptyState, "the denied result never lands")
    }

    /// A restore replaces the whole document through the compare-and-swap, and a stale window cannot restore over a newer save.
    @MainActor func testARestoreIsWrittenThroughTheCompareAndSwap() async throws {
        let folder = try StoreFolder.make()
        let first = await session(folder)
        let second = await session(folder)
        await first.load()
        await second.load()
        let pending = try await first.readBackup(try Fixture.data("backup-v2-sample.json"))
        await first.replaceState(pending.state)
        XCTAssertEqual(first.saveVersion, 1)
        XCTAssertFalse(first.pendingSave)
        let other = try await second.readBackup(try Fixture.data("backup-unknown-fields.json"))
        await second.replaceState(other.state)
        XCTAssertTrue(second.conflict)
        let reloaded = try await DocumentStore(directory: folder).load(using: await SharedEngine.get())
        XCTAssertEqual(reloaded.state, pending.state, "the first restore stands")
    }
}
