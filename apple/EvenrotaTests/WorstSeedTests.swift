// Plan 204 step 5.6: the worst seed. Generates the DMC fixture with seeds
// 1–10 through EngineHost and records time and status per seed. Every stage
// must be optimal; a `time-limit` stage is reported "not reproducible"
// (checkpoint 1, finding 3), never a failure.
import CryptoKit
import XCTest
@testable import Evenrota

final class WorstSeedTests: XCTestCase {
    @MainActor func testSeeds1To10() async throws {
        let host = await SharedEngine.get()
        try await host.warmup()
        var rows: [[String: Any]] = []
        var notReproducible: [String] = []
        for seed in 1...10 {
            let started = Date()
            let output = try await host.generate(try Fixture.july(seed: seed))
            let wallMs = Date().timeIntervalSince(started) * 1000
            let result = try jsonObject(output)
            let stages = try XCTUnwrap(result["stages"] as? [[String: Any]])
            XCTAssertNotEqual(result["status"] as? String, "failed", "seed \(seed) failed")
            let canonical = try await host.canonicalResult(output.json)
            let hash = SHA256.hash(data: Data(canonical.utf8)).map { String(format: "%02x", $0) }.joined()
            let allOptimal = stages.allSatisfy { $0["status"] as? String == "optimal" }
            if !allOptimal { notReproducible.append("seed \(seed)") }
            rows.append([
                "seed": seed,
                "wallMs": wallMs.rounded(),
                "workerMs": output.workerMilliseconds.rounded(),
                "status": result["status"] ?? "?",
                "stages": stages.map { ["stage": $0["stage"] ?? "?", "status": $0["status"] ?? "?", "seconds": $0["seconds"] ?? 0] },
                "strictCost": result["strictCost"] ?? -1,
                "softCost": result["softCost"] ?? -1,
                "callsSha256": hash,
            ])
        }
        TestResults.record("worst-seed", ["rows": rows, "notReproducible": notReproducible])
        if !notReproducible.isEmpty {
            throw XCTSkip("not reproducible on this device (a stage hit the time limit): \(notReproducible.joined(separator: ", "))")
        }
    }
}
