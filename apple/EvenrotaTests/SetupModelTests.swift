// Plan 206 finding F1: keyed edits that never land must not stick later
// edits, and the Scheduler must see "not saved" instead of a saved draft.
// Invented data only.
import Foundation
import XCTest
@testable import Evenrota

final class SetupModelTests: XCTestCase {
    @MainActor private func readySession(_ folder: URL) async -> DocumentSession {
        let engine = await SharedEngine.get()
        let window = DocumentSession(store: DocumentStore(directory: folder), engine: { engine })
        await window.load()
        return window
    }

    @MainActor private func model() async -> SetupModel {
        SetupModel(core: SetupCore(engine: { await SharedEngine.get() }, ids: SequenceIds()))
    }

    /// F1: an edit refused in conflict warns "not saved" and drains the key,
    /// so the next keystroke after Reload saves instead of sticking forever.
    @MainActor func testAnEditLostInConflictDoesNotStickLaterEdits() async throws {
        let folder = try StoreFolder.make()
        let window = await readySession(folder)
        // Another writer saves first, so this window is stale.
        _ = try await DocumentStore(directory: folder).save(DocumentSession.emptyState, expectedVersion: 0)
        window.checkStorage()
        try await waitUntil("the window is blocked") { window.conflict }

        let model = await model()
        model.attach(window)
        let notSaved = String(localized: .setupNotSaved)
        model.send("department.name") { state in state }
        try await waitUntil("the refused edit warns") { model.editError != nil }
        XCTAssertEqual(model.editError, notSaved, "a refused edit warns instead of looking saved")

        await window.load()
        XCTAssertFalse(window.conflict)
        var runs = 0
        model.send("department.name") { state in
            runs += 1
            return try JSONText.settingMember("lastBackupAt", to: JSONText.quoted("2026-10-03T00:00:00.000Z"), in: state)
        }
        try await waitUntil("the later edit lands") { runs > 0 }
        try await waitUntil("the warning clears") { model.editError == nil }
        XCTAssertEqual(window.lastBackupAt, "2026-10-03T00:00:00.000Z")
    }

    /// Weekend days: the shared core refuses all seven — nothing lands and
    /// the Scheduler sees the core's own message (PR #22 native follow-up).
    /// Invented data only.
    @MainActor func testSelectingEveryWeekendDayIsRefusedWithTheCoresMessage() async throws {
        let folder = try StoreFolder.make()
        let state = try Fixture.data("acceptance-state.json")
        _ = try await DocumentStore(directory: folder).save(state, expectedVersion: 0)
        let window = await readySession(folder)
        let model = await model()
        model.attach(window)
        model.send("department.weekend") { current in
            try await model.core.setWeekendDays(current, "acceptance-separate", weekendDays: [0, 1, 2, 3, 4, 5, 6])
        }
        try await waitUntil("the refusal warns") { model.editError != nil }
        try assertSameJSON(XCTUnwrap(window.state), state, "the refused selection never lands")
        XCTAssertTrue(model.editError?.contains("Weekend days must leave at least one non-weekend day.") ?? false,
                      "the Scheduler sees the core's message, not a generic failure")
    }

    /// F1: an edit dropped by a reload mid-operation warns "not saved".
    @MainActor func testAnEditDroppedByReloadWarnsNotSaved() async throws {
        let folder = try StoreFolder.make()
        let window = await readySession(folder)
        let model = await model()
        model.attach(window)
        let gate = TestGate()
        let job = Task {
            await model.run { state in
                await gate.enter()
                await gate.waitForRelease()
                return state
            }
        }
        await gate.waitForEnter()
        await window.load()
        await gate.release()
        let landed = await job.value
        XCTAssertFalse(landed, "a reloaded edit never lands")
        XCTAssertEqual(model.editError, String(localized: .setupNotSaved))
        XCTAssertEqual(window.state, DocumentSession.emptyState, "the dropped result never lands on the new document")
    }
}
