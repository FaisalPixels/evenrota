// Plan 204 step 5.2–5.5: EngineHost's contract. Each test uses its own
// engine, so a cancelled or restarted web view never affects another test.
import WebKit
import XCTest
@testable import Evenrota

final class EngineHostTests: XCTestCase {
    /// 5.2: cancel mid-solve rejects the request; the next solve succeeds with the same Calls.
    @MainActor func testCancelMidSolveThenANormalSolveSucceeds() async throws {
        let host = await EngineHost.make()
        try await host.warmup()
        let seeded = try Fixture.july(seed: 1)
        let solving = Task { try await host.generate(seeded) }
        try await Task.sleep(for: .milliseconds(700))
        let cancelledAt = Date()
        await host.cancelSolves()
        do {
            _ = try await solving.value
            XCTFail("the solve finished; cancel did not stop it")
        } catch let error as EngineError {
            XCTAssertEqual(error, .cancelled)
        }
        let cancelToRejectMs = Date().timeIntervalSince(cancelledAt) * 1000

        let output = try await host.generate(try Fixture.july(seed: nil))
        let canonical = try await host.canonicalResult(output.json)
        XCTAssertEqual(Data(canonical.utf8), try Fixture.data("reference-none.json"), "the solve after a cancel gives the reference Calls")
        TestResults.record("cancel", ["cancelToRejectMs": cancelToRejectMs])
    }

    /// Swift task cancellation reaches the worker too.
    @MainActor func testCancellingTheSwiftTaskCancelsTheSolve() async throws {
        let host = await EngineHost.make()
        try await host.warmup()
        let seeded = try Fixture.july(seed: 1)
        let solving = Task { try await host.generate(seeded) }
        try await Task.sleep(for: .milliseconds(700))
        let started = Date()
        solving.cancel()
        do {
            _ = try await solving.value
            XCTFail("the solve finished; task cancellation did not stop it")
        } catch let error as EngineError {
            XCTAssertEqual(error, .cancelled)
        }
        XCTAssertLessThan(Date().timeIntervalSince(started), 2, "the request ended at once, not when the solve would have")
    }

    /// 5.3: two requests on one lane; the first is superseded, its result is dropped, and only the second is delivered.
    @MainActor func testALateResultIsDropped() async throws {
        let host = await EngineHost.make()
        try await host.warmup()
        let droppedBefore = await host.droppedResults
        // The first is small and finishes first, after the second has been sent.
        let first = Task { try await host.generate(EngineCheckSample.generateInput, lane: .solve) }
        try await Task.sleep(for: .milliseconds(20))
        let second = Task { try await host.generate(try Fixture.july(seed: nil), lane: .solve) }

        do {
            _ = try await first.value
            XCTFail("the superseded result was delivered")
        } catch let error as EngineError {
            XCTAssertEqual(error, .superseded)
        }
        let delivered = try await second.value
        let canonical = try await host.canonicalResult(delivered.json)
        XCTAssertEqual(Data(canonical.utf8), try Fixture.data("reference-none.json"))
        let dropped = await host.droppedResults - droppedBefore
        XCTAssertEqual(dropped, 1, "the first result arrived and was dropped, not merely cancelled")
    }

    /// 5.4: the scheme-only policy blocks https:// loads from the core's page, and logs each attempt.
    @MainActor func testTheSchemePolicyBlocksAndLogsAnHTTPSSubresource() async throws {
        let host = await EngineHost.make()
        try await host.warmup()
        let outcome = try await host.evaluateInHostPage("""
            const out = {};
            try { await fetch('https://blocked.invalid/probe.json'); out.fetch = 'loaded'; } catch (e) { out.fetch = 'blocked'; }
            out.image = await new Promise((resolve) => {
              const img = new Image();
              img.onload = () => resolve('loaded');
              img.onerror = () => resolve('blocked');
              img.src = 'https://blocked.invalid/probe.png';
              setTimeout(() => resolve('timeout'), 5000);
            });
            return JSON.stringify(out);
            """)
        XCTAssertEqual(outcome, #"{"fetch":"blocked","image":"blocked"}"#)
        // Violations reach Swift asynchronously.
        var logged: [SchemeLogEntry] = []
        for _ in 0..<50 {
            logged = await host.schemeLog().filter { $0.kind == .policyViolation && $0.url.hasPrefix("https://blocked.invalid/") }
            if logged.count >= 2 { break }
            try await Task.sleep(for: .milliseconds(100))
        }
        XCTAssertEqual(Set(logged.map(\.url)), ["https://blocked.invalid/probe.json", "https://blocked.invalid/probe.png"], "each blocked attempt is in the scheme log")
        let served = await host.schemeLog().filter { $0.kind == .served }
        XCTAssertFalse(served.isEmpty)
        XCTAssertTrue(served.allSatisfy { $0.url.hasPrefix("evenrota-core://core/") }, "only evenrota-core:// was ever served")
    }

    /// A navigation to any other scheme is denied and logged, and the engine keeps working.
    @MainActor func testANavigationAwayIsDeniedAndLogged() async throws {
        let host = await EngineHost.make()
        try await host.warmup()
        _ = try await host.evaluateInHostPage("location.href = 'https://blocked.invalid/'; return 'sent';")
        var denied: [SchemeLogEntry] = []
        for _ in 0..<50 {
            denied = await host.schemeLog().filter { $0.kind == .navigationDenied }
            if !denied.isEmpty { break }
            try await Task.sleep(for: .milliseconds(100))
        }
        XCTAssertEqual(denied.map(\.url), ["https://blocked.invalid/"])
        let output = try await host.checkDepartment(EngineCheckSample.department)
        XCTAssertEqual(String(decoding: output.json, as: UTF8.self), "[]", "the host page is still the core's")
    }

    /// 5.5: the core's migrate() returns what the web's own migrate() returns in Node.
    @MainActor func testMigrateThroughTheCoreDeepEqualsTheWebsMigrate() async throws {
        let backup = try XCTUnwrap(JSONSerialization.jsonObject(with: try Fixture.data("golden-backup.json")) as? [String: Any])
        let state = try JSONSerialization.data(withJSONObject: try XCTUnwrap(backup["state"]))
        let host = await SharedEngine.get()
        let output = try await host.migrate(state)
        XCTAssertEqual(try normalised(output.json), try normalised(try Fixture.data("golden-migrated.json")))
    }

    /// The other kinds answer through the core, and an engine error becomes EngineError.engine.
    @MainActor func testEveryKindAnswersThroughTheCore() async throws {
        let host = await SharedEngine.get()
        let input = EngineCheckSample.generateInput
        let generated = try jsonObject(try await host.generate(input))
        let calls = try JSONSerialization.data(withJSONObject: try XCTUnwrap(generated["calls"]))
        var inputObject = try XCTUnwrap(JSONSerialization.jsonObject(with: input) as? [String: Any])
        inputObject["calls"] = try JSONSerialization.jsonObject(with: calls)
        let validateInput = try JSONSerialization.data(withJSONObject: inputObject)

        let validation = try jsonObject(try await host.validateRota(validateInput))
        XCTAssertEqual(validation["strictCost"] as? Double, generated["strictCost"] as? Double)

        let candidates = try await host.slotCandidates(validateInput, date: "2026-11-03", slotId: "ward")
        XCTAssertFalse(try XCTUnwrap(JSONSerialization.jsonObject(with: candidates.json) as? [Any]).isEmpty)

        let withoutDay = try JSONSerialization.data(withJSONObject: (inputObject["calls"] as? [[String: Any]] ?? []).filter {
            !($0["date"] as? String == "2026-11-03" && $0["slotId"] as? String == "ward")
        })
        let cost = try jsonObject(try await host.whatWouldItTake(input, current: withoutDay, date: "2026-11-03", slotId: "ward"))
        XCTAssertFalse(cost.isEmpty)

        var broken = try XCTUnwrap(JSONSerialization.jsonObject(with: EngineCheckSample.department) as? [String: Any])
        broken["doctors"] = [["id": "x", "name": "Doctor X", "gradeId": "no-such-grade"]]
        let warnings = try await host.checkDepartment(try JSONSerialization.data(withJSONObject: broken))
        XCTAssertFalse(try XCTUnwrap(JSONSerialization.jsonObject(with: warnings.json) as? [String]).isEmpty, "a Doctor with an unknown Grade is reported")

        let grid = Data(#"[["Date","Day","Consultant "],["1/7/2026","Wed","Test Alpha"],["2/7/2026","Thu","Test Gamma"]]"#.utf8)
        let parsed = try jsonObject(try await host.parseRotaGrid(grid))
        XCTAssertEqual(parsed["month"] as? String, "2026-07")
        XCTAssertEqual((parsed["rows"] as? [Any])?.count, 2)

        do {
            _ = try await host.generate(Data("{}".utf8))
            XCTFail("generate accepted an empty input")
        } catch EngineError.engine(let message) {
            XCTAssertFalse(message.isEmpty)
        }
    }

    /// Recovery: if WebKit's content process ends, running requests fail with
    /// `.restarted`, the web view is rebuilt, and the next request works.
    @MainActor func testAContentProcessCrashRestartsTheEngine() async throws {
        let host = await EngineHost.make()
        try await host.warmup()
        let web = await host.webViewForTesting()
        let kill = NSSelectorFromString("_killWebContentProcess")
        guard web.webView.responds(to: kill) else {
            throw XCTSkip("this WebKit has no way for a test to end its content process")
        }
        let solving = Task { try await host.generate(try Fixture.july(seed: 1)) }
        try await Task.sleep(for: .milliseconds(700))
        web.webView.perform(kill)
        do {
            _ = try await solving.value
            XCTFail("the solve survived its process")
        } catch let error as EngineError {
            XCTAssertEqual(error, .restarted)
        }
        let restarts = await host.restarts()
        XCTAssertEqual(restarts, 1)
        let output = try await host.generate(try Fixture.july(seed: nil))
        let canonical = try await host.canonicalResult(output.json)
        XCTAssertEqual(Data(canonical.utf8), try Fixture.data("reference-none.json"))
    }

    /// Finding F3: a non-solve request the core never answers fails with
    /// `.timedOut`, so `working` resets and the import sheet can be
    /// dismissed. Solve kinds are excluded: they run as long as they take.
    /// The race bounds the proof: without a timeout the request just hangs.
    @MainActor func testANonSolveRequestThatNeverAnswersTimesOut() async throws {
        let host = await EngineHost.make()
        try await host.warmup()
        let stubbed = try await host.evaluateInHostPage("""
            window.__evenrotaOriginalCoreCall = window.core.call;
            window.core.call = () => new Promise(() => {});
            return 'stubbed';
            """)
        XCTAssertEqual(stubbed, "stubbed")
        EngineHost.nonSolveTimeout = .milliseconds(500)
        defer { EngineHost.nonSolveTimeout = .seconds(30) }
        let outcome: TimedOutcome = try await withThrowingTaskGroup(of: TimedOutcome.self) { group in
            group.addTask {
                do {
                    _ = try await host.request(.migrate, json: Data("null".utf8))
                    return .answered
                } catch let error as EngineError {
                    return .failed(error)
                }
            }
            group.addTask {
                try await Task.sleep(for: .seconds(5))
                return .gaveUp
            }
            let first = try await group.next() ?? .gaveUp
            group.cancelAll()
            return first
        }
        XCTAssertEqual(outcome, .failed(.timedOut), "a wedged core fails fast with .timedOut")
        XCTAssertTrue(EngineKind.generate.solves && EngineKind.whatWouldItTake.solves, "solves are excluded")
        XCTAssertFalse(EngineKind.migrate.solves || EngineKind.readTableFile.solves, "table reading and setup ops time out")
        let restored = try await host.evaluateInHostPage("""
            window.core.call = window.__evenrotaOriginalCoreCall;
            return typeof window.core.call;
            """)
        XCTAssertEqual(restored, "function")
        let utility = try await host.checkDepartment(EngineCheckSample.department)
        XCTAssertEqual(String(decoding: utility.json, as: UTF8.self), "[]")
    }

    @MainActor func testGenerateWithExplicitBudgetTimesOutWhenTheCoreNeverAnswers() async throws {
        let host = await EngineHost.make()
        try await host.warmup()
        let stubbed = try await host.evaluateInHostPage("""
            window.__evenrotaOriginalCoreCall = window.core.call;
            window.core.call = () => new Promise(() => {});
            return 'stubbed';
            """)
        XCTAssertEqual(stubbed, "stubbed")
        let outcome: TimedOutcome
        do {
            outcome = try await withThrowingTaskGroup(of: TimedOutcome.self) { group in
                group.addTask {
                    do {
                        _ = try await host.generate(EngineCheckSample.generateInput, timeout: .milliseconds(500))
                        return .answered
                    } catch let error as EngineError {
                        return .failed(error)
                    }
                }
                group.addTask {
                    try await Task.sleep(for: .seconds(5))
                    return .gaveUp
                }
                let first = try await group.next() ?? .gaveUp
                group.cancelAll()
                return first
            }
        } catch {
            _ = try? await host.evaluateInHostPage("""
                window.core.call = window.__evenrotaOriginalCoreCall;
                return typeof window.core.call;
                """)
            throw error
        }
        XCTAssertEqual(outcome, .failed(.timedOut))
        let restored = try await host.evaluateInHostPage("""
            window.core.call = window.__evenrotaOriginalCoreCall;
            return typeof window.core.call;
            """)
        XCTAssertEqual(restored, "function")
        let utility = try await host.checkDepartment(EngineCheckSample.department)
        XCTAssertEqual(String(decoding: utility.json, as: UTF8.self), "[]")
    }

    /// JSON with sorted keys, so two documents compare as values (types included), not as text.
    private func normalised(_ data: Data) throws -> Data {
        try JSONSerialization.data(withJSONObject: try JSONSerialization.jsonObject(with: data), options: [.sortedKeys])
    }
}

/// What the F3 race saw first: the request's own answer, its failure, or the
/// harness giving up after 5 s (no timeout exists).
private enum TimedOutcome: Equatable {
    case answered
    case failed(EngineError)
    case gaveUp
}
