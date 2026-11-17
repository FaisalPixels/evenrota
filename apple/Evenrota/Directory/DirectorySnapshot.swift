// A read-only view over `state.hospitals` (schema 11), the same pattern as
// DepartmentSnapshot: the AppState stays opaque JSON bytes and the screen
// reads just enough of it to render. Nothing here mutates the document.
import Foundation

nonisolated struct DirectorySnapshot {
    struct Entry: Equatable, Sendable, Identifiable {
        let id: String
        let service: String
        let serviceAr: String?
        let aliases: [String]
        let contactType: String
        let number: String
        let diallingContext: String?
        let hours: String?
        let notes: String?
        let provenance: String
        let verifiedAt: String?
        let reviewDue: String?
        let status: String

        /// `isReviewOverdue`: string comparison on YYYY-MM-DD, the core's own
        /// rule — any status counts, a retired entry can be overdue too — so
        /// time zones cannot shift the answer.
        func overdue(today: String) -> Bool {
            guard let reviewDue else { return false }
            return reviewDue < today
        }
    }

    struct Hospital: Equatable, Sendable, Identifiable {
        let id: String
        let name: String
        let nameAr: String?
        let entries: [Entry]

        var hasConfirmedSwitchboard: Bool {
            entries.contains { $0.contactType == "switchboard" && $0.status == "confirmed" }
        }
    }

    static func hospitals(in state: Data) -> [Hospital] {
        guard let object = try? JSONSerialization.jsonObject(with: state) as? [String: Any],
              let rows = object["hospitals"] as? [[String: Any]] else { return [] }
        return rows.map { record in
            let entries = Self.entries(from: record["entries"] as? [[String: Any]] ?? [])
            return Hospital(
                id: record["id"] as? String ?? "",
                name: record["name"] as? String ?? "",
                nameAr: record["nameAr"] as? String,
                entries: entries
            )
        }
    }

    /// Decodes a `searchEntries` reply (a raw entry array) the same way
    /// `hospitals(in:)` decodes each record's entries.
    static func entries(from data: Data) -> [Entry] {
        guard let rows = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else { return [] }
        return entries(from: rows)
    }

    private static func entries(from rows: [[String: Any]]) -> [Entry] {
        rows.map { entry in
            Entry(
                id: entry["id"] as? String ?? "",
                service: entry["service"] as? String ?? "",
                serviceAr: entry["serviceAr"] as? String,
                aliases: entry["aliases"] as? [String] ?? [],
                contactType: entry["contactType"] as? String ?? "",
                number: entry["number"] as? String ?? "",
                diallingContext: entry["diallingContext"] as? String,
                hours: entry["hours"] as? String,
                notes: entry["notes"] as? String,
                provenance: entry["provenance"] as? String ?? "manual",
                verifiedAt: entry["verifiedAt"] as? String,
                reviewDue: entry["reviewDue"] as? String,
                status: entry["status"] as? String ?? "suggested"
            )
        }
    }

    /// The hospital's `entries` member, byte for byte. `directorySearch`
    /// returns entry objects as-is and the reply is compared against the web
    /// fixture byte for byte, so the array must cross the bridge with its key
    /// order intact — JSONSerialization output is not ordered.
    static func rawEntries(in state: Data, hospitalId: String) throws -> Data {
        guard let hospitalsData = try JSONText.member("hospitals", of: state) else {
            throw EngineError.badReply("directorySearch: no hospitals member")
        }
        for element in topLevelObjects(in: hospitalsData) {
            guard let object = try? JSONSerialization.jsonObject(with: element) as? [String: Any],
                  object["id"] as? String == hospitalId else { continue }
            guard let entries = try JSONText.member("entries", of: element) else {
                throw EngineError.badReply("directorySearch: hospital \(hospitalId) has no entries")
            }
            return entries
        }
        throw EngineError.badReply("directorySearch: no hospital \(hospitalId)")
    }

    /// Splits a JSON array's top-level elements, returning each element's
    /// bytes. Skips strings verbatim so brackets inside them do not count.
    static func topLevelObjects(in array: Data) -> [Data] {
        let bytes = Array(array)
        var elements: [Data] = []
        var depth = 0
        var start: Int? = nil
        var i = 0
        while i < bytes.count {
            let b = bytes[i]
            if b == UInt8(ascii: "\"") {
                i += 1
                while i < bytes.count {
                    if bytes[i] == UInt8(ascii: "\\") { i += 1 }
                    else if bytes[i] == UInt8(ascii: "\"") { break }
                    i += 1
                }
            } else if b == UInt8(ascii: "{") || b == UInt8(ascii: "[") {
                if depth == 1 && start == nil { start = i }
                depth += 1
            } else if b == UInt8(ascii: "}") || b == UInt8(ascii: "]") {
                depth -= 1
                if depth == 1, let s = start {
                    elements.append(Data(bytes[s...i]))
                    start = nil
                }
            }
            i += 1
        }
        return elements
    }
}
