// Plan 230c: the directory parity goldens. The script in
// Fixtures/directory-script.json (written with the goldens by
// apple/scripts/make-directory-goldens.mts) runs here through the same
// DirectoryCore the screen uses, and the core. After every record step the
// AppState must be byte-identical to what the web's own operations wrote in
// Node, the same number of ids must have been used, and every search step's
// `value` must be byte-identical to the web's searchEntries output.
import Foundation
import XCTest
@testable import Evenrota

/// A malformed parity-script literal (the test bug, never the app).
private enum DirectoryScriptError: Error { case message(String) }

final class DirectoryParityTests: XCTestCase {

    @MainActor func testTheDirectoryScriptIsByteIdenticalToTheWebsOperations() async throws {
        let script = try XCTUnwrap(JSONSerialization.jsonObject(with: try Fixture.data("directory-script.json")) as? [String: Any])
        let goldens = try XCTUnwrap(JSONSerialization.jsonObject(with: try Fixture.data("directory-goldens.json")) as? [String: Any])
        let steps = try XCTUnwrap(script["steps"] as? [[String: Any]])
        let expected = try XCTUnwrap(goldens["steps"] as? [[String: Any]])
        XCTAssertEqual(steps.count, expected.count)
        XCTAssertEqual(script["today"] as? String, "2026-04-15")
        let seed = try XCTUnwrap(script["seed"] as? String)

        // `OfferedIdSource` mints each step's pre-allocated ids, so the
        // production methods the replay calls produce the goldens' ids.
        let core = DirectoryCore(engine: { await SharedEngine.get() }, ids: OfferedIdSource())
        // The goldens' fixed "today", 2026-04-15, at noon in Riyadh.
        core.clock = SetupClock(instant: Date(timeIntervalSince1970: 1_776_243_600), timeZone: try XCTUnwrap(TimeZone(identifier: "Asia/Riyadh")))
        XCTAssertEqual(core.clock.today(), "2026-04-15")

        var state = Data(seed.utf8)
        var identical = 0
        var searches = 0
        for (index, step) in steps.enumerated() {
            let kindText = try XCTUnwrap(step["kind"] as? String)
            let kind = try XCTUnwrap(EngineKind(rawValue: kindText), "step \(index): unknown kind \(kindText)")
            let stepIds = step["ids"] as? [String] ?? []
            let input = try inputMembers(try XCTUnwrap(step["input"] as? [String: Any]))
            let reply: (value: Data, idsUsed: Int)
            do {
                reply = try await core.replay(kind, state: state, stepIds: stepIds, input: input)
            } catch {
                XCTFail("step \(index) (\(kindText)): \(error)")
                break
            }
            let golden = expected[index]
            XCTAssertEqual(golden["kind"] as? String, kindText)
            XCTAssertEqual(golden["idsUsed"] as? Int, reply.idsUsed, "step \(index) (\(kindText)): ids used")
            if let value = golden["value"] as? String {
                // A search: the reply is the matched entries, byte-identical
                // to the web's, and the document does not move.
                searches += 1
                XCTAssertEqual(String(decoding: reply.value, as: UTF8.self), value, "step \(index) (\(kindText)): search value")
            } else {
                state = reply.value
                let goldenState = Data(try XCTUnwrap(golden["state"] as? String).utf8)
                if state == goldenState {
                    identical += 1
                } else {
                    XCTFail("step \(index) (\(kindText)): the AppState differs from the web's.\n apple: \(String(decoding: state, as: UTF8.self))\n   web: \(String(decoding: goldenState, as: UTF8.self))")
                    break
                }
            }
        }
        TestResults.record("directory-parity", ["steps": steps.count, "byteIdentical": identical, "searches": searches, "bytes": state.count])
    }

    // MARK: The script's `input` member, as JSONInput

    /// Turns a script input object into the flat members the core reads. The
    /// member order inside `draft`/`rows` never decides the output: the ops
    /// rebuild every stored record in their own fixed order.
    private func inputMembers(_ input: [String: Any]) throws -> [(String, JSONInput)] {
        try input.map { key, value in (key, try inputJSON(value)) }
    }

    private func inputJSON(_ value: Any) throws -> JSONInput {
        switch value {
        case let text as String:
            return .string(text)
        case let number as NSNumber where CFGetTypeID(number) == CFBooleanGetTypeID():
            return .bool(number.boolValue)
        case let number as NSNumber:
            if number.doubleValue == number.doubleValue.rounded() {
                return .int(number.intValue)
            }
            return .raw(Data(String(number.doubleValue).utf8))
        case is NSNull:
            return .null
        case let array as [Any]:
            return .array(try array.map(inputJSON))
        case let object as [String: Any]:
            return .object(try inputMembers(object))
        default:
            throw DirectoryScriptError.message("script value \(type(of: value))")
        }
    }
}
