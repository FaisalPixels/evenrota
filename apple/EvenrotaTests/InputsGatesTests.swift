// Plan 209 step 5, gates b–c at the unit level: the deadline countdown's
// strictness on the deadline day and the day after (on the day itself the
// deadline has not passed), the Hijri parts near midnight under both
// zones, and createdAt as an instant while today is a local date. The
// department is the parity golden's own state at the step where the
// Request Deadline is 2026-04-10, so the assertions run on a real record
// with the clock injected (SetupClock), as SetupParityTests does.
import Foundation
import XCTest
@testable import Evenrota

final class InputsGatesTests: XCTestCase {

    private enum InjectedViewFailure: Error { case unavailable }

    @MainActor func testSlotPreferenceKindsHaveDistinctLabels() {
        XCTAssertEqual(InputsWords.kind("want-slot"), String(localized: .inputsPreferencesKindWantSlot))
        XCTAssertEqual(InputsWords.kind("avoid-slot"), String(localized: .inputsPreferencesKindAvoidSlot))
        XCTAssertNotEqual(InputsWords.kind("want-slot"), InputsWords.kind("avoid-slot"))
        XCTAssertNotEqual(InputsWords.kind("avoid-slot"), InputsWords.kind("avoid-date"))
    }

    @MainActor func testOverviewLoadFailureCanRecoverOnRetry() async throws {
        let folder = try StoreFolder.make()
        let (state, _) = try deadlineState()
        _ = try await DocumentStore(directory: folder).save(state, expectedVersion: 0)
        let window = DocumentSession(store: DocumentStore(directory: folder), engine: { await SharedEngine.get() })
        await window.load()
        let core = InputsCore(engine: { await SharedEngine.get() })
        var attempts = 0
        let model = InputsModel(core: core, month: "2026-04", loadView: { state, departmentId, month in
            attempts += 1
            if attempts == 1 { throw InjectedViewFailure.unavailable }
            return try await core.inputsView(state, departmentId, month: month)
        })
        model.attach(window)
        let currentState = try XCTUnwrap(window.state)

        await model.refreshView(currentState)
        XCTAssertNotNil(model.viewError, "the initial view load failure is visible")
        XCTAssertNil(model.currentView(for: currentState), "a failed load is not an empty overview")
        XCTAssertEqual(attempts, 1)

        await model.refreshView(currentState)
        XCTAssertNil(model.viewError, "a successful retry clears the load error")
        XCTAssertNotNil(model.currentView(for: currentState), "the real core loader repopulates the overview")
        XCTAssertEqual(attempts, 2)
        await window.flush()
    }

    @MainActor func testOverviewRejectsAViewFromAnotherMonthOrDocument() async throws {
        let folder = try StoreFolder.make()
        let (state, _) = try deadlineState()
        _ = try await DocumentStore(directory: folder).save(state, expectedVersion: 0)
        let window = DocumentSession(store: DocumentStore(directory: folder), engine: { await SharedEngine.get() })
        await window.load()
        let model = InputsModel(core: InputsCore(engine: { await SharedEngine.get() }), month: "2026-04")
        model.attach(window)
        XCTAssertNil(model.currentView(for: window.state), "loading is not an empty overview")
        await model.refreshView(window.state)
        XCTAssertNotNil(model.currentView(for: window.state))

        model.adopt(month: "2026-05")
        XCTAssertNil(model.currentView(for: window.state), "April entries cannot be shown under May")
        await model.refreshView(window.state)
        XCTAssertEqual(model.currentView(for: window.state)?.month, "2026-05")

        window.markBackup(at: "2026-04-15T09:30:00Z")
        XCTAssertNil(model.currentView(for: window.state), "a changed document needs a fresh view")
        await model.refreshView(window.state)
        XCTAssertNotNil(model.currentView(for: window.state))
        await window.flush()
    }

    /// The golden's state after the step that sets the Request Deadline.
    @MainActor private func deadlineState() throws -> (Data, String) {
        let goldens = try XCTUnwrap(JSONSerialization.jsonObject(with: try Fixture.data("inputs-goldens.json")) as? [String: Any])
        let steps = try XCTUnwrap(goldens["steps"] as? [[String: Any]])
        let index = try XCTUnwrap(steps.firstIndex {
            ($0["op"] as? String) == "setDeadline" && (($0["state"] as? String)?.contains("2026-04-10") ?? false)
        }, "the step that sets the Request Deadline to 2026-04-10")
        let state = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(try XCTUnwrap(steps[index]["state"] as? String).utf8)) as? [String: Any])
        let id = try XCTUnwrap(state["activeDepartmentId"] as? String)
        return (Data(try XCTUnwrap(steps[index]["state"] as? String).utf8), id)
    }

    @MainActor private func core(clock: SetupClock) -> InputsCore {
        InputsCore(engine: { await SharedEngine.get() }, ids: SequenceIds(), clock: clock, nowText: { "2026-04-15T09:30:00.000Z" })
    }

    /// On the deadline day itself the deadline has not passed; the day
    /// after it has (requests.ts's strictness), and the countdown's variant
    /// follows: strict on the day, hard once past.
    @MainActor func testDeadlineCountdownOnAndAfterTheDay() async throws {
        let (state, dept) = try deadlineState()
        let onTheDay = try await core(clock: SetupClock(instant: Date(timeIntervalSince1970: 1_775_811_600), timeZone: TimeZone(identifier: "Asia/Riyadh")!)).inputsView(state, dept, month: "2026-04")
        XCTAssertEqual(onTheDay.requestDeadlineCountdown?.days, 0, "the deadline day counts 0")
        XCTAssertEqual(onTheDay.requestDeadlineCountdown?.variant, "strict")
        XCTAssertFalse(onTheDay.deadlinePassed, "on the deadline day itself the deadline has not passed")

        let dayAfter = try await core(clock: SetupClock(instant: Date(timeIntervalSince1970: 1_775_898_000), timeZone: TimeZone(identifier: "Asia/Riyadh")!)).inputsView(state, dept, month: "2026-04")
        XCTAssertEqual(dayAfter.requestDeadlineCountdown?.days, -1)
        XCTAssertEqual(dayAfter.requestDeadlineCountdown?.variant, "hard")
        XCTAssertTrue(dayAfter.deadlinePassed, "the day after, requests are closed")
    }

    /// The Hijri conversion reads the ISO date at UTC midnight, so the
    /// parts cannot move with the device's zone — pinned across a Hijri
    /// day boundary (1 Shawwal 1447 is 2026-03-20; the 19th is still
    /// Ramadan), on both sides of local midnight in both zones.
    @MainActor func testHijriPartsAreZoneFreeNearMidnight() async throws {
        let engine = await SharedEngine.get()
        func parts(_ date: String) async throws -> [String: Any] {
            let output = try await engine.request(.hijriParts, json: Data(#"{"date":"\#(date)"}"#.utf8))
            let reply = try XCTUnwrap(JSONSerialization.jsonObject(with: output.json) as? [String: Any])
            return try XCTUnwrap(reply["value"] as? [String: Any])
        }
        let before = try await parts("2026-03-19")
        let eid = try await parts("2026-03-20")
        XCTAssertEqual(before["year"] as? Int, 1447)
        XCTAssertEqual(before["month"] as? Int, 9, "19 March 2026 is still Ramadan")
        XCTAssertEqual(before["day"] as? Int, 30)
        XCTAssertEqual(eid["month"] as? Int, 10, "20 March 2026 is Shawwal")
        XCTAssertEqual(eid["day"] as? Int, 1)
        TestResults.record("inputs-hijri-midnight", ["calendar": eid["calendar"] as? String ?? ""])
    }

    /// `createdAt` is an instant (deps.now, the same timestamp in every
    /// zone) while `today` is the device's local date: the same instant is
    /// 15 April in New York and 16 April in Riyadh, and the deadline
    /// countdown follows the local date, never the instant.
    @MainActor func testTodayIsALocalDateNotAnInstant() async throws {
        let (state, dept) = try deadlineState()
        // 2026-04-15T23:30Z: still the 15th in New York, already the 16th
        // in Riyadh.
        let instant = try XCTUnwrap(ISO8601DateFormatter().date(from: "2026-04-15T23:30:00Z"))
        let riyadh = try await core(clock: SetupClock(instant: instant, timeZone: TimeZone(identifier: "Asia/Riyadh")!)).inputsView(state, dept, month: "2026-04")
        let newYork = try await core(clock: SetupClock(instant: instant, timeZone: TimeZone(identifier: "America/New_York")!)).inputsView(state, dept, month: "2026-04")
        XCTAssertEqual(riyadh.requestDeadlineCountdown?.days, -6, "Riyadh's local date is the 16th")
        XCTAssertEqual(newYork.requestDeadlineCountdown?.days, -5, "New York's local date is still the 15th")
    }
}
