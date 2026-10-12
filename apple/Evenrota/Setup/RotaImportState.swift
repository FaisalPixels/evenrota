// The rota import's review state (plan 207 step 4): Codable views of the
// JSON the core's import kinds return (apple/core/import.ts, whose shapes
// come from apps/web/src/features/import-rota/review.ts). Swift renders and
// edits these; every derivation (labels, warnings, merges, the plan) is
// recomputed in the core, never here (DECISIONS §44).
//
// Values round-trip byte for byte in meaning: the core re-parses whatever
// Swift sends, so key order and number formatting may change but no value
// does. The parity goldens (plan 207 step 5) prove the outputs identical.
import Foundation

/// One day's names under one Slot column.
nonisolated struct RotaGridRow: Codable, Equatable, Sendable {
    var date: String
    var names: [String?]
}

/// One parsed Slot column.
nonisolated struct RotaSlotColumn: Codable, Equatable, Sendable {
    var col: Int
    var header: String
    var gradeHint: String
    var empty: Bool
}

/// One row of a Units table.
nonisolated struct RotaUnitRow: Codable, Equatable, Sendable {
    var consultant: String?
    var assistant: [String]
    var seniors: [String]
    var juniors: [String]
}

/// One Units table of a parsed rota.
nonisolated struct RotaUnitsTable: Codable, Equatable, Sendable {
    var unit: String
    var consultant: String?
    var assistant: [String]
    var seniors: [String]
    var juniors: [String]
    var notes: [String]
    var rows: [RotaUnitRow]
}

/// One rota month as parsed: the core's ParsedRota, every member kept so
/// re-encoding never drops what the review still needs (contacts feed
/// collectPeople; nameModes carries the reviewed list mode).
nonisolated struct RotaParsedRota: Codable, Equatable, Sendable {
    var month: String?
    var extraMonth: RotaExtraMonth?
    var nameModes: [String]?
    /// PDF pages the month was read from (the core's PdfRota): kept so files round-trip whole.
    var pages: [Int]?
    var slotColumns: [RotaSlotColumn]
    var rows: [RotaGridRow]
    var contacts: [RotaContact]
    var units: [RotaUnitsTable]
    var header: RotaRotaHeader
    var signatures: [RotaSignature]
    var warnings: [String]
}

nonisolated struct RotaExtraMonth: Codable, Equatable, Sendable {
    var month: String
    var rows: [RotaGridRow]
}

nonisolated struct RotaContact: Codable, Equatable, Sendable {
    var name: String
    var phone: String?
    var section: String?
}

nonisolated struct RotaRotaHeader: Codable, Equatable, Sendable {
    var organisation: String?
    var title: String?
    var revisionLabel: String?
    var revisionDate: String?
}

nonisolated struct RotaSignature: Codable, Equatable, Sendable {
    var name: String
    var title: String
}

/// One accepted file: its review label and its month's parsed rota.
nonisolated struct RotaReviewFile: Codable, Equatable, Sendable {
    var fileName: String
    var rota: RotaParsedRota
}

/// One failing file: the message names the file.
nonisolated struct RotaFileError: Codable, Equatable, Sendable {
    var fileName: String
    var message: String
}

/// Call-hours halves, as the review round-trips them (never edited here).
nonisolated struct RotaHoursPart: Codable, Equatable, Sendable {
    var start: String
    var hours: Double
}

nonisolated struct RotaSlotHours: Codable, Equatable, Sendable {
    var weekday: RotaHoursPart
    var weekend: RotaHoursPart?
    var holiday: RotaHoursPart?
}

/// The reviewed staffing, as the review round-trips it (edited as text).
nonisolated struct RotaStaffingCount: Codable, Equatable, Sendable {
    var weekday: Int
    var weekend: Int?
    var holiday: Int?
}

/// A Slot column's review state: the ImportSlotChoice plus wizard fields.
nonisolated struct RotaReviewSlot: Codable, Equatable, Sendable, Identifiable {
    var id: String { header }
    var header: String
    var include: Bool
    var empty: Bool
    var needsMode: Bool
    var name: String
    var gradeHint: String?
    var gradeId: String?
    var hours: RotaSlotHours
    var balanceGroup: String?
    var weekendBlock: Bool?
    var count: RotaStaffingCount?
    var nameMode: String?
    var updateExistingCount: Bool?
    var weekdayCount: String
    var weekendCountDifferent: Bool
    var weekendCount: String
    var holidayCountDifferent: Bool
    var holidayCount: String
    var cols: [RotaSlotCol]
}

nonisolated struct RotaSlotCol: Codable, Equatable, Sendable {
    var fileName: String
    var col: Int
}

/// An imported person with the Scheduler's review choices.
nonisolated struct RotaReviewPerson: Codable, Equatable, Sendable, Identifiable {
    var id: String { key }
    var key: String
    var name: String
    var hint: String
    var phone: String?
    var unit: String?
    var appearances: Int
    var suspect: Bool?
    var gradeId: String?
    var unitId: String?
    var restore: Bool?
    var mergedIntoKey: String?
}

/// The whole review: every review.ts ReviewState member, as data.
nonisolated struct RotaReviewState: Codable, Equatable, Sendable {
    var files: [RotaReviewFile]
    var slotChoices: [RotaReviewSlot]
    var people: [RotaReviewPerson]
    var restoreAll: Bool
    var attachmentEnds: [String: String]
    var firstMonth: String?
    var useHeading: Bool
    var useSignatures: Bool
    var replaceMonths: [String: Bool]
    var unitNameMap: [String: String]
}

/// One merge the review suggests.
nonisolated struct RotaMergeSuggestion: Decodable, Equatable, Sendable {
    var keep: String
    var merge: String
    var reason: String
}

/// A Units-table name that matches no imported person.
nonisolated struct RotaUnitTableName: Decodable, Equatable, Sendable {
    var key: String
    var name: String
    var hint: String
    var units: [String]
}

/// One reviewed Unit with its Attachments (the core's buildUnitPlan).
/// Unit names are unique: the plan keys them by name.
nonisolated struct RotaImportUnit: Decodable, Equatable, Sendable, Identifiable {
    var id: String { name }
    var name: String
    var attachments: [RotaImportAttachment]
}

nonisolated struct RotaImportAttachment: Decodable, Equatable, Sendable {
    var residentKey: String
    var consultantKey: String
    var from: String?
    var end: String
}

/// Everything the review stages recompute after each edit (the core's
/// reviewHelpers): merges, the recollected people, per-month labels and
/// cards, and the Confirm gates' warnings.
nonisolated struct RotaReviewHelpers: Decodable, Equatable, Sendable {
    struct MonthLabel: Decodable, Equatable, Sendable {
        var fileName: String
        var label: String
    }
    struct FileCard: Decodable, Equatable, Sendable {
        var fileName: String
        var warnings: [String]
        var spill: String?
    }
    var merges: [RotaMergeSuggestion]
    var suggested: String?
    /// The recollected doctors-stage list. Adopted only when entering the
    /// doctors stage (the web's continueToDoctors), never under typed edits.
    var people: [RotaReviewPerson]
    var monthLabels: [MonthLabel]
    var fileCards: [FileCard]
    var signatureCount: Int
    var unmatched: [RotaUnitTableName]
    var units: [RotaImportUnit]
    /// Headers whose reviewed name matches an existing Slot: the update toggle shows for these.
    var matchedSlots: [String]
    var staffingWarnings: [String]
    var peopleGradeError: String?
    var slotsGradeError: String?
}

/// One Slot choice, found by header; one person, found by person key. Shared
/// by the review screen and the parity tests' scripted edits.
extension Array where Element == RotaReviewSlot {
    mutating func mutate(_ header: String, _ change: (inout Element) -> Void) {
        guard let i = firstIndex(where: { $0.header == header }) else { return }
        change(&self[i])
    }
}

extension Array where Element == RotaReviewPerson {
    mutating func mutate(_ key: String, _ change: (inout Element) -> Void) {
        guard let i = firstIndex(where: { $0.key == key }) else { return }
        change(&self[i])
    }
}

/// The months already stored in one department's record: the summary
/// stage's replace-existing check and the Confirm gate read them from the
/// document, never from the review.
nonisolated enum RotaStoredMonths {
    static func months(in state: Data, dept id: String) -> [String] {
        guard let root = try? JSONSerialization.jsonObject(with: state) as? [String: Any],
              let records = root["departments"] as? [[String: Any]],
              let record = records.first(where: { ($0["department"] as? [String: Any])?["id"] as? String == id }) else { return [] }
        return (((record["months"] as? [String: Any])?.keys).map(Array.init) ?? []).sorted()
    }

    /// Draft, pinned and revision counts plus deadlines for a stored month's
    /// replace label (display only; the replace itself is the core's).
    static func summary(in state: Data, dept id: String, month: String) -> (draft: Int, pinned: Int, revisions: String, deadlines: String?) {
        guard let root = try? JSONSerialization.jsonObject(with: state) as? [String: Any],
              let records = root["departments"] as? [[String: Any]],
              let record = records.first(where: { ($0["department"] as? [String: Any])?["id"] as? String == id }),
              let months = record["months"] as? [String: Any],
              let entry = months[month] as? [String: Any] else { return (0, 0, "", nil) }
        let revisions = (entry["revisions"] as? [[String: Any]])?.compactMap { $0["number"] as? Int } ?? []
        let deadlines = [entry["requestDeadline"] as? String, entry["dueDate"] as? String].compactMap { $0 }.filter { !$0.isEmpty }
        return (
            (entry["draft"] as? [Any])?.count ?? 0,
            (entry["pinned"] as? [Any])?.count ?? 0,
            revisions.map(String.init).joined(separator: ", "),
            deadlines.isEmpty ? nil : deadlines.joined(separator: ", ")
        )
    }
}
