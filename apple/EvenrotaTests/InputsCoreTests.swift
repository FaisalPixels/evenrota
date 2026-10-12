// Plan 209 step 1: the Umm al-Qura smoke test, in the core worker on a
// simulator, before anything else in the plan runs. The core's WebKit (JSC +
// ICU) is not the web's V8, so the oracle table of plan 009 is asserted
// through the core itself: if the worker's Intl lacks islamic-umalqura it
// never throws — it silently resolves another calendar, the parts then
// disagree with the table, and the `calendar` member names the cause. A
// fallback is a STOP, not a tuning opportunity.
import Foundation
import XCTest
@testable import Evenrota

final class InputsCoreTests: XCTestCase {

    /// Plan 009's oracle, unchanged: 1 Shawwal 1447 is 20 March 2026.
    @MainActor func testUmmAlQuraInCoreWorkerMatchesTheOracleTable() async throws {
        let engine = await SharedEngine.get()

        let parts = try await Self.hijriParts("2026-03-20", engine: engine)
        XCTAssertEqual(parts["year"] as? Int, 1447, "the Hijri year of 2026-03-20")
        XCTAssertEqual(parts["month"] as? Int, 10, "the Hijri month of 2026-03-20 (Shawwal)")
        XCTAssertEqual(parts["day"] as? Int, 1, "the Hijri day of 2026-03-20")
        XCTAssertEqual(parts["calendar"] as? String, "islamic-umalqura",
                       "the worker's Intl resolved a different calendar — a STOP to the planner, not a fallback")

        let holidays = try await Self.saudiHolidays(2026, engine: engine)
        let rows = try XCTUnwrap(holidays as? [[String: Any]])
        func row(_ name: String) throws -> [String: Any] {
            try XCTUnwrap(rows.first { ($0["holiday"] as? [String: Any])?["name"] as? String == name }, "no holiday named \(name)")
        }
        func dates(_ name: String) throws -> (from: String, to: String, estimated: Bool) {
            let holiday = try row(name)["holiday"] as! [String: Any]
            return try (holiday["from"] as! String, holiday["to"] as! String, row(name)["estimated"] as! Bool)
        }
        let fitr = try dates("Eid al-Fitr")
        XCTAssertEqual(fitr.from, "2026-03-20")
        XCTAssertEqual(fitr.to, "2026-03-22")
        XCTAssertTrue(fitr.estimated, "Eid dates are estimates")
        let adha = try dates("Eid al-Adha")
        XCTAssertEqual(adha.from, "2026-05-26")
        XCTAssertEqual(adha.to, "2026-05-29")
        XCTAssertTrue(adha.estimated, "Eid dates are estimates")
        XCTAssertFalse(try dates("Founding Day").estimated, "Founding Day is fixed")
        XCTAssertEqual(try dates("Founding Day").from, "2026-02-22")
        XCTAssertFalse(try dates("National Day").estimated, "National Day is fixed")
        XCTAssertEqual(try dates("National Day").from, "2026-09-23")
        TestResults.record("inputs-umm-alqura", ["calendar": parts["calendar"] as? String ?? ""])
    }

    // MARK: Through the core, as the screens will call it

    @MainActor private static func hijriParts(_ date: String, engine: EngineHost) async throws -> [String: Any] {
        let output = try await engine.request(.hijriParts, json: Data(#"{"date":"\#(date)"}"#.utf8))
        let reply = try jsonObject(output)
        return try XCTUnwrap(reply["value"] as? [String: Any])
    }

    @MainActor private static func saudiHolidays(_ year: Int, engine: EngineHost) async throws -> Any {
        let output = try await engine.request(.saudiHolidays, json: Data(#"{"year":\#(year)}"#.utf8))
        return try XCTUnwrap(jsonObject(output)["value"])
    }
}
