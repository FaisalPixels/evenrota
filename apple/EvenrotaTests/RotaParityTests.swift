import Foundation
import XCTest
@testable import Evenrota

final class RotaParityTests: XCTestCase {
    @MainActor func testScriptsMatchIndependentSharedOperationGoldens() async throws {
        let script = try XCTUnwrap(JSONSerialization.jsonObject(with: Fixture.data("rota-script.json")) as? [String: Any])
        let goldens = try XCTUnwrap(JSONSerialization.jsonObject(with: Fixture.data("rota-goldens.json")) as? [String: Any])
        let departmentId = try XCTUnwrap(script["departmentId"] as? String)
        let month = try XCTUnwrap(script["month"] as? String)
        let scenarios = try XCTUnwrap(script["scenarios"] as? [[String: Any]])
        let expectations = try XCTUnwrap(goldens["scenarios"] as? [[String: Any]])
        XCTAssertEqual(scenarios.count, expectations.count)
        var stepCount = 0
        for (scenario, expectedScenario) in zip(scenarios, expectations) {
            XCTAssertEqual(scenario["name"] as? String, expectedScenario["name"] as? String)
            var state = Data(try XCTUnwrap(scenario["initialState"] as? String).utf8)
            var core = RotaCore(engine: { await SharedEngine.get() })
            var snapshot: RotaSnapshot?
            let steps = try XCTUnwrap(scenario["steps"] as? [[String: Any]])
            let expectedSteps = try XCTUnwrap(expectedScenario["steps"] as? [[String: Any]])
            XCTAssertEqual(steps.count, expectedSteps.count)
            for (index, pair) in zip(steps, expectedSteps).enumerated() {
                let (step, expected) = pair
                let label = "\(scenario["name"] ?? "?") step \(index)"
                let kind = try XCTUnwrap(step["kind"] as? String)
                let editing = step["editing"] as? Bool ?? true
                let refusal = step["refusal"] as? String
                var result: RotaResult?
                switch kind {
                case "edit", "refuse", "stale":
                    let action = try JSONSerialization.data(withJSONObject: XCTUnwrap(step["action"]))
                    let preview = try await core.preview(state, departmentId: departmentId, month: month, editing: editing, action: action)
                    XCTAssertEqual(preview.accepted, kind != "refuse", label)
                    if kind == "refuse" { XCTAssertEqual(preview.refusal?.code, refusal, label) }
                    result = try await core.commit(state, departmentId: departmentId, month: month, editing: editing,
                        action: action, token: kind == "stale" ? "deliberately-stale" : preview.token)
                case "restore":
                    result = try await core.restore(state, departmentId: departmentId, month: month, editing: editing,
                        snapshot: XCTUnwrap(snapshot))
                case "stale-restore", "wrong-context":
                    var fields = try XCTUnwrap(try dictionary(XCTUnwrap(snapshot).raw) as? [String: Any])
                    fields[kind == "stale-restore" ? "expectedToken" : "month"] = kind == "stale-restore" ? "stale" : "2026-05"
                    let invalid = RotaSnapshot(raw: try JSONSerialization.data(withJSONObject: fields))
                    result = try await core.restore(state, departmentId: departmentId, month: month, editing: editing, snapshot: invalid)
                case "discard":
                    result = try await core.discard(state, departmentId: departmentId, month: month, editing: editing)
                case "reload":
                    state = try JSONSerialization.data(withJSONObject: JSONSerialization.jsonObject(with: state))
                    core = RotaCore(engine: { await SharedEngine.get() })
                case "view":
                    break
                default:
                    XCTFail("Unknown step: \(kind)")
                }
                if let result {
                    XCTAssertEqual(result.ok, refusal == nil, label)
                    XCTAssertEqual(result.refusal?.code, refusal, label)
                    if result.ok {
                        state = try XCTUnwrap(result.state, label)
                        snapshot = result.snapshot
                    } else {
                        XCTAssertNil(result.state, label)
                        XCTAssertNil(result.snapshot, label)
                    }
                }
                let expectedState = Data(try XCTUnwrap(expected["state"] as? String).utf8)
                XCTAssertEqual(try dictionary(state), try dictionary(expectedState), label)
                let view = try await core.view(state, departmentId: departmentId, month: month, editing: editing, today: "2026-04-15")
                let validation = try JSONSerialization.data(withJSONObject: XCTUnwrap(expected["validation"]))
                XCTAssertEqual(view.validation, try JSONDecoder().decode(RotaValidation.self, from: validation), label)
                let capacity = try JSONSerialization.data(withJSONObject: XCTUnwrap(expected["capacity"]))
                XCTAssertEqual(view.capacity, try JSONDecoder().decode(RotaCapacity.self, from: capacity), label)

                let request = JSONInput.object([
                    ("state", .raw(state)), ("departmentId", .string(departmentId)), ("month", .string(month)),
                    ("editing", .bool(editing)), ("today", .string("2026-04-15")),
                ])
                let output = try await SharedEngine.get().request(.rotaView, json: request.data)
                let envelope = try dictionary(output.json)
                XCTAssertEqual(envelope["idsUsed"] as? Int, 0, label)
                var rawView = try XCTUnwrap(envelope["value"] as? [String: Any])
                let slots = try XCTUnwrap(rawView["slots"] as? [[String: Any]])
                let holders = try XCTUnwrap(slots.first?["holders"] as? NSArray)
                XCTAssertEqual(holders, try XCTUnwrap(expected["holders"] as? NSArray), label)
                let breaks = try XCTUnwrap(rawView["breaks"] as? [[String: Any]])
                let ids = breaks.compactMap { $0["id"] as? String }
                XCTAssertEqual(Set(ids).count, breaks.count, label)
                XCTAssertEqual(rawView.removeValue(forKey: "token") as? String, view.token, label)
                XCTAssertEqual(rawView as NSDictionary, try XCTUnwrap(expected["view"] as? NSDictionary), label)
                stepCount += 1
            }
        }
        TestResults.record("rota-parity", ["scenarios": scenarios.count, "steps": stepCount, "idsUsed": 0])
    }

    private func dictionary(_ data: Data) throws -> NSDictionary {
        try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? NSDictionary)
    }
}

private extension Data {
    var jsonObject: Any {
        get throws { try JSONSerialization.jsonObject(with: self) }
    }
}
