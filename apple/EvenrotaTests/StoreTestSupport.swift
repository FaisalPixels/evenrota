// Helpers for the plan 205 store and backup tests: a fresh store folder per
// test (never the app's own), JSON comparisons, and waiting for async state.
import Foundation
import XCTest
@testable import Evenrota

enum StoreFolder {
    /// A new, empty folder under the test process's temporary directory.
    static func make(_ name: String = #function) throws -> URL {
        let url = FileManager.default.temporaryDirectory
            .appending(path: "evenrota-store-tests", directoryHint: .isDirectory)
            .appending(path: "\(name.filter { $0.isLetter || $0.isNumber })-\(UUID().uuidString)", directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }

    static func temporaryFiles(in folder: URL) -> [String] {
        ((try? FileManager.default.contentsOfDirectory(atPath: folder.path(percentEncoded: false))) ?? []).filter { $0.hasSuffix(".tmp") }.sorted()
    }
}

/// JSON compared as values (key order and layout ignored).
func jsonValue(_ data: Data) throws -> NSObject {
    try XCTUnwrap(JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed]) as? NSObject)
}

func assertSameJSON(_ a: Data, _ b: Data, _ message: String = "", file: StaticString = #filePath, line: UInt = #line) throws {
    XCTAssertEqual(try jsonValue(a), try jsonValue(b), message, file: file, line: line)
}

/// A top-level member of a JSON object, as a Foundation value.
func member(_ key: String, of data: Data) throws -> Any? {
    try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])[key]
}

/// A gate a test holds open until an asynchronous transform is running, then
/// releases (finding F1/F5: reload or restore mid-edit).
actor TestGate {
    private var entered = false
    private var released = false

    func enter() { entered = true }

    func waitForEnter() async {
        while !entered { await Task.yield() }
    }

    func waitForRelease() async {
        while !released { await Task.yield() }
    }

    func release() { released = true }
}

/// Waits until `condition` holds, polling on the main actor.
@MainActor
func waitUntil(timeout: Duration = .seconds(10), _ what: String, _ condition: @MainActor () -> Bool) async throws {
    let clock = ContinuousClock()
    let deadline = clock.now + timeout
    while !condition() {
        if clock.now > deadline {
            XCTFail("timed out waiting for: \(what)")
            return
        }
        try await Task.sleep(for: .milliseconds(20))
    }
}

/// Where the round-trip tests write their exports for the web's check in Node
/// (apple/scripts/make-backup-goldens.mts --verify), when test.sh sets EVENROTA_RESULTS_DIR.
enum ExportsFolder {
    static var url: URL? {
        guard let dir = ProcessInfo.processInfo.environment["EVENROTA_RESULTS_DIR"], !dir.isEmpty else { return nil }
        let env = ProcessInfo.processInfo.environment
        let device = "\(env["SIMULATOR_DEVICE_NAME"] ?? "device")-\(env["SIMULATOR_RUNTIME_VERSION"] ?? "")"
            .replacingOccurrences(of: " ", with: "_")
        return URL(fileURLWithPath: dir).deletingLastPathComponent().appending(path: "exports").appending(path: device)
    }

    static func write(_ data: Data, as name: String) throws {
        guard let url else { return }
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        try data.write(to: url.appending(path: name))
    }
}
