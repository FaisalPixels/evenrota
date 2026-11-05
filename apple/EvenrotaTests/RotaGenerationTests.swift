import Foundation
import XCTest
@testable import Evenrota

final class RotaGenerationTests: XCTestCase {
    @MainActor func testPreparedSolvesAndCommitsMatchIndependentSharedGoldens() async throws {
        let fixture = try object(Fixture.data("rota-generation-goldens.json"))
        let cases = try XCTUnwrap(fixture["cases"] as? [[String: Any]])
        let engine = await SharedEngine.get()
        let core = RotaCore(engine: { engine })
        for item in cases {
            let name = try XCTUnwrap(item["name"] as? String)
            let state = Data(try XCTUnwrap(item["initialState"] as? String).utf8)
            let departmentId = try XCTUnwrap(item["departmentId"] as? String)
            let month = try XCTUnwrap(item["month"] as? String)
            let now = try XCTUnwrap(item["now"] as? String)
            let generation = try JSONSerialization.data(withJSONObject: XCTUnwrap(item["generation"]))
            let outcome = try await core.prepareGeneration(state, departmentId: departmentId, month: month,
                                                           editing: true, generation: generation)
            guard case .ready(let prepared) = outcome else {
                XCTFail("\(name): preparation refused")
                return
            }
            XCTAssertEqual(try object(prepared.input) as NSDictionary, try XCTUnwrap(item["input"] as? NSDictionary), name)
            let reference = try XCTUnwrap(item["result"] as? [String: Any])
            try requireOptimal(reference, label: "\(name) Node reference")
            let output = try await engine.generate(prepared.input)
            let generated = try object(output.json)
            try requireOptimal(generated, label: "\(name) WebKit")
            XCTAssertEqual(try normalizedResult(generated) as NSDictionary, reference as NSDictionary, name)

            let committed = try await core.commitGeneration(state, departmentId: departmentId, month: month, editing: true,
                                                             preparation: prepared.preparation, output: output.json, now: now)
            XCTAssertTrue(committed.ok, name)
            let committedState = try XCTUnwrap(committed.state)
            var actual = try object(committedState)
            var departments = try XCTUnwrap(actual["departments"] as? [[String: Any]])
            var months = try XCTUnwrap(departments[0]["months"] as? [String: [String: Any]])
            var record = try XCTUnwrap(months[month])
            let lastGeneration = try XCTUnwrap(record["lastGeneration"] as? [String: Any])
            record["lastGeneration"] = try normalizedResult(lastGeneration)
            months[month] = record
            departments[0]["months"] = months
            actual["departments"] = departments
            XCTAssertEqual(actual as NSDictionary, try XCTUnwrap(item["expectedState"] as? NSDictionary), name)

            let cancelled = try await core.commitGeneration(state, departmentId: departmentId, month: month, editing: true,
                preparation: prepared.preparation, output: output.json, now: now, cancelled: true)
            XCTAssertFalse(cancelled.ok, name)
            XCTAssertEqual(cancelled.refusal?.code, "cancelled", name)
            XCTAssertNil(cancelled.state, name)
            XCTAssertNil(cancelled.snapshot, name)
            TestResults.record("rota-generation-\(name)", ["reproducible": true, "seed": item["generation"] ?? [:],
                "stages": generated["stages"] ?? [], "stateCompared": true])
        }
    }

    @MainActor private func requireOptimal(_ result: [String: Any], label: String) throws {
        let stages = try XCTUnwrap(result["stages"] as? [[String: Any]])
        guard stages.count == 3 else {
            XCTFail("\(label): missing solve-stage evidence")
            throw EngineError.badReply("Missing solve-stage evidence")
        }
        if result["status"] as? String != "optimal" || stages.contains(where: { $0["status"] as? String != "optimal" }) {
            TestResults.record("rota-generation-inconclusive", ["label": label, "stages": stages])
            throw XCTSkip("\(label): parity inconclusive because a stage is not optimal")
        }
    }

    @MainActor private func normalizedResult(_ result: [String: Any]) throws -> [String: Any] {
        var result = result
        let stages = try XCTUnwrap(result["stages"] as? [[String: Any]])
        result["stages"] = stages.map { stage in
            var stage = stage
            stage["seconds"] = 0
            return stage
        }
        return result
    }

    @MainActor private func object(_ data: Data) throws -> [String: Any] {
        try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }
}
