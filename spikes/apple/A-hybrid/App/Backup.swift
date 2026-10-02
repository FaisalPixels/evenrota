// Option A's backup round trip: the web backup is kept as raw JSON (never a
// Codable model) and passed through the core's migrate(). Also measures what a
// Codable-only model would silently lose (evidence for plan 205).
import Foundation

enum BackupRoundTrip {
    /// Reads golden-backup.json, migrates its state in the core, and saves the result. Returns a summary.
    static func run(core: CoreEngine) async throws -> [String: Any] {
        let url = Bundle.main.resourceURL!.appendingPathComponent("shared/golden-backup.json")
        let data = try Data(contentsOf: url)
        guard var doc = try JSONSerialization.jsonObject(with: data) as? [String: Any], let state = doc["state"] else {
            throw CoreError(description: "golden backup is not an object with state")
        }
        let stateText = String(decoding: try JSONSerialization.data(withJSONObject: state, options: [.withoutEscapingSlashes]), as: UTF8.self)
        let reply = try await core.call("migrate", stateText)
        guard let migrated = reply["result"] else { throw CoreError(description: "migrate returned nothing") }
        doc["state"] = migrated
        let out = try JSONSerialization.data(withJSONObject: doc, options: [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes])
        try out.write(to: SpikeLog.documents.appendingPathComponent("roundtrip-backup.json"))
        return ["inBytes": data.count, "outBytes": out.count, "codable": codableLoss(data)]
    }

    // A deliberately typical Codable model: the fields a hand-written app model would declare today.
    struct Envelope: Codable { var app: String; var schemaVersion: Int; var exportedAt: String; var state: State }
    struct State: Codable { var schemaVersion: Int; var departments: [Record]; var activeDepartmentId: String?; var lastBackupAt: String? }
    struct Record: Codable { var department: Department; var presetId: String }
    struct Department: Codable { var id: String; var name: String; var doctors: [Doctor] }
    struct Doctor: Codable { var id: String; var name: String; var gradeId: String }

    /// Key paths present in the raw document that a Codable round trip drops.
    static func codableLoss(_ data: Data) -> [String: Any] {
        guard var raw = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return ["error": "unreadable"] }
        // Simulate a newer web build adding one field this app does not know yet.
        if var state = raw["state"] as? [String: Any], var depts = state["departments"] as? [[String: Any]], !depts.isEmpty {
            depts[0]["futureField"] = ["addedBy": "a newer web build"]
            state["departments"] = depts
            raw["state"] = state
        }
        let rawData = (try? JSONSerialization.data(withJSONObject: raw)) ?? data
        let before = keyPaths(raw)
        guard let decoded = try? JSONDecoder().decode(Envelope.self, from: rawData),
              let again = try? JSONEncoder().encode(decoded),
              let after = try? JSONSerialization.jsonObject(with: again) else { return ["error": "Codable decode failed"] }
        let kept = keyPaths(after)
        let lost = before.subtracting(kept)
        return ["rawKeyPaths": before.count, "codableKeyPaths": kept.count, "lostKeyPaths": lost.count,
                "lostIncludesFutureField": lost.contains { $0.hasSuffix("futureField") },
                "lostSample": Array(lost.sorted().prefix(12))]
    }

    /// Distinct key paths, with array indices collapsed to [].
    static func keyPaths(_ value: Any, _ prefix: String = "") -> Set<String> {
        var out = Set<String>()
        if let d = value as? [String: Any] {
            for (k, v) in d {
                let p = prefix.isEmpty ? k : "\(prefix).\(k)"
                out.insert(p)
                out.formUnion(keyPaths(v, p))
            }
        } else if let a = value as? [Any] {
            for v in a { out.formUnion(keyPaths(v, "\(prefix)[]")) }
        }
        return out
    }
}
