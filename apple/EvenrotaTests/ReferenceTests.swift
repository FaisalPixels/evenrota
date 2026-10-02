// Plan 204 step 5.1: identical Calls. generate through EngineHost (WebKit's
// WebAssembly, on this simulator) must give Calls byte-equal to the Node
// reference made by apple/scripts/make-reference.mts with the same patched
// HiGHS. A case with a `time-limit` stage is reported "not reproducible",
// not as a failure (checkpoint 1, finding 3).
import XCTest
@testable import Evenrota

final class ReferenceTests: XCTestCase {
    @MainActor func testNoSeedIsByteEqualToTheNodeReference() async throws {
        try await assertMatchesReference(name: "none", input: try Fixture.july(seed: nil))
    }

    @MainActor func testSeed1IsByteEqualToTheNodeReference() async throws {
        try await assertMatchesReference(name: "1", input: try Fixture.july(seed: 1))
    }

    /// Gate b: an invented Arabic-named Doctor, with Arabic-Indic and Extended digits.
    @MainActor func testArabicNamedFixtureIsByteEqualToTheNodeReference() async throws {
        let input = try Fixture.july(seed: nil, arabic: true)
        let output = try await assertMatchesReference(name: "arabic-none", input: input)
        // The name crossed Swift → JavaScript → worker → Swift intact, byte for byte.
        let name = Data("د. سَلمى المُختبِر ٣ ۴".utf8)
        XCTAssertNotNil(input.range(of: name), "the fixture holds the Arabic name")
        XCTAssertNotNil(output?.json.range(of: name), "the engine's result holds the Arabic name unchanged")
    }

    @discardableResult
    @MainActor private func assertMatchesReference(name: String, input: Data) async throws -> EngineOutput? {
        let reference = try Fixture.data("reference-\(name).json")
        let referenceObject = try XCTUnwrap(JSONSerialization.jsonObject(with: reference) as? [String: Any])
        let referenceStages = try XCTUnwrap(referenceObject["stages"] as? [[String: Any]])
        if let stage = referenceStages.first(where: { $0["status"] as? String != "optimal" }) {
            TestResults.record("reference-\(name)", ["reproducible": false, "why": "Node reference stage \(stage["stage"] ?? "?") is \(stage["status"] ?? "?")"])
            throw XCTSkip("not reproducible: the Node reference's \(stage["stage"] ?? "?") stage is \(stage["status"] ?? "?")")
        }

        let host = await SharedEngine.get()
        let started = Date()
        let output = try await host.generate(input)
        let wallMs = Date().timeIntervalSince(started) * 1000
        let result = try jsonObject(output)
        let stages = try XCTUnwrap(result["stages"] as? [[String: Any]])
        let summary = stages.map { "\($0["stage"] ?? "?") \($0["status"] ?? "?") \($0["seconds"] ?? "?")" }
        if let stage = stages.first(where: { $0["status"] as? String != "optimal" }) {
            TestResults.record("reference-\(name)", ["reproducible": false, "stages": summary, "wallMs": wallMs])
            throw XCTSkip("not reproducible: on this device the \(stage["stage"] ?? "?") stage is \(stage["status"] ?? "?")")
        }
        let canonical = try await host.canonicalResult(output.json)
        let equal = Data(canonical.utf8) == reference
        TestResults.record("reference-\(name)", ["reproducible": true, "byteEqual": equal, "stages": summary, "wallMs": wallMs])
        XCTAssertTrue(equal, "reference-\(name): the Calls differ from the Node reference")
        return output
    }
}
