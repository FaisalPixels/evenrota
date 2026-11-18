// Shared helpers for the unit tests: fixtures from the test bundle (never the
// app bundle), one engine per test process, and a results file for the report.
import Foundation
import XCTest
@testable import Evenrota

enum Fixture {
    private final class Token {}

    /// A file from EvenrotaTests/Fixtures, byte for byte.
    static func data(_ name: String) throws -> Data {
        let bundle = Bundle(for: Token.self)
        let base = (name as NSString).deletingPathExtension
        let ext = (name as NSString).pathExtension
        guard let url = bundle.url(forResource: base, withExtension: ext) else {
            throw XCTSkip("fixture \(name) is missing from the test bundle")
        }
        return try Data(contentsOf: url)
    }

    /// The acceptance state with its department's weekendDays set to all
    /// seven — a legacy shape the current shared core refuses for editing.
    /// Invented data only.
    static func allWeekendState() throws -> Data {
        var object = try XCTUnwrap(JSONSerialization.jsonObject(with: data("acceptance-state.json")) as? [String: Any])
        var departments = try XCTUnwrap(object["departments"] as? [[String: Any]])
        var department = try XCTUnwrap(departments.first)
        var inner = try XCTUnwrap(department["department"] as? [String: Any])
        inner["weekendDays"] = [0, 1, 2, 3, 4, 5, 6]
        department["department"] = inner
        departments[0] = department
        object["departments"] = departments
        return try JSONSerialization.data(withJSONObject: object)
    }

    /// The July fixture with `options.seed` set (no seed when nil), as JSON.
    static func july(seed: Int?, arabic: Bool = false) throws -> Data {
        let data = try Self.data(arabic ? "fixture-july-arabic.json" : "fixture-july.json")
        guard let seed else { return data }
        var object = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        object["options"] = ["seed": seed]
        return try JSONSerialization.data(withJSONObject: object)
    }
}

/// One engine for the whole test process, created on first use.
@MainActor
enum SharedEngine {
    private static var host: EngineHost?

    static func get() async -> EngineHost {
        if let host { return host }
        let made = await EngineHost.make()
        host = made
        return made
    }
}

/// Writes a JSON result for the plan report, into $EVENROTA_RESULTS_DIR when
/// set (test.sh sets it), and always prints it with a marker test.sh can grep.
enum TestResults {
    static func record(_ name: String, _ object: [String: Any]) {
        var payload = object
        payload["device"] = deviceDescription()
        guard let data = try? JSONSerialization.data(withJSONObject: payload, options: [.sortedKeys]) else { return }
        let text = String(decoding: data, as: UTF8.self)
        print("EVENROTA-RESULT \(name) \(text)")
        if let dir = ProcessInfo.processInfo.environment["EVENROTA_RESULTS_DIR"], !dir.isEmpty {
            let device = (ProcessInfo.processInfo.environment["SIMULATOR_DEVICE_NAME"] ?? "device")
                + "-" + (ProcessInfo.processInfo.environment["SIMULATOR_RUNTIME_VERSION"] ?? "")
            let file = URL(fileURLWithPath: dir).appendingPathComponent("\(name)-\(device.replacingOccurrences(of: " ", with: "_")).json")
            try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            try? data.write(to: file)
        }
    }

    static func deviceDescription() -> String {
        let env = ProcessInfo.processInfo.environment
        return "\(env["SIMULATOR_DEVICE_NAME"] ?? "unknown device"), iOS \(env["SIMULATOR_RUNTIME_VERSION"] ?? "?")"
    }
}

/// Reads a JSON object out of an engine reply.
func jsonObject(_ output: EngineOutput) throws -> [String: Any] {
    try XCTUnwrap(JSONSerialization.jsonObject(with: output.json) as? [String: Any])
}
