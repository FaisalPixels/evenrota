// Plan 203 spike: a shared event log (requests served, navigations allowed or
// denied, page-reported resources and policy violations), written as JSON
// into the app's Documents folder so the host-side harness can read it.
import Foundation

final class SpikeLog {
    static let shared = SpikeLog()
    private(set) var events: [[String: Any]] = []
    let started = Date()

    func add(_ type: String, _ fields: [String: Any] = [:]) {
        var e = fields
        e["type"] = type
        e["t"] = Date().timeIntervalSince(started)
        events.append(e)
    }

    static var documents: URL {
        FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
    }

    static func write(_ object: Any, to name: String) {
        let url = documents.appendingPathComponent(name)
        do {
            let data = try JSONSerialization.data(withJSONObject: object, options: [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes])
            try data.write(to: url)
        } catch {
            NSLog("SPIKE could not write \(name): \(error)")
        }
    }

    static func writeText(_ text: String, to name: String) {
        try? Data(text.utf8).write(to: documents.appendingPathComponent(name))
    }
}
