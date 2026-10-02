// Plan 204 step 3: does WebKit throttle a web view that is not on screen?
// Runs the seeded fixture solve in each placement, round-robin, and records
// the times. Opt-in (it takes minutes): apple/scripts/test.sh --probe sets
// EVENROTA_PROBE=1.
import XCTest
@testable import Evenrota

final class ThrottlingProbeTests: XCTestCase {
    @MainActor func testPlacementsSolveTimes() async throws {
        guard ProcessInfo.processInfo.environment["EVENROTA_PROBE"] == "1" else {
            throw XCTSkip("the throttling probe runs only with apple/scripts/test.sh --probe")
        }
        let rounds = Int(ProcessInfo.processInfo.environment["EVENROTA_PROBE_ROUNDS"] ?? "") ?? 10
        let placements: [(String, EngineWebView.Placement)] = [
            ("detached", .detached),
            ("keyWindow alpha 0", .keyWindow(alpha: 0)),
            ("keyWindow alpha 0.01", .keyWindow(alpha: 0.01)),
        ]
        var hosts: [EngineHost] = []
        for (_, placement) in placements {
            let host = await EngineHost.make(placement: placement)
            try await host.warmup()
            hosts.append(host)
        }
        let input = try Fixture.july(seed: 1)
        var times = Array(repeating: [Double](), count: placements.count)
        var inWindow = Array(repeating: false, count: placements.count)
        for _ in 0..<rounds {
            for (index, host) in hosts.enumerated() {
                let started = Date()
                _ = try await host.generate(input)
                times[index].append((Date().timeIntervalSince(started) * 1000).rounded())
                inWindow[index] = await host.webViewForTesting().webView.window != nil
            }
        }
        var summary: [[String: Any]] = []
        for (index, (name, _)) in placements.enumerated() {
            // The first solve of each engine is reported apart: it includes first-use costs, not placement.
            let later = Array(times[index].dropFirst()).sorted()
            let median = later.count % 2 == 1 ? later[later.count / 2] : (later[later.count / 2 - 1] + later[later.count / 2]) / 2
            summary.append(["placement": name, "inWindow": inWindow[index], "ms": times[index], "first": times[index].first ?? 0,
                            "median": median, "min": later.first ?? 0, "max": later.last ?? 0])
        }
        TestResults.record("throttling-probe", ["rounds": rounds, "placements": summary])
    }
}
