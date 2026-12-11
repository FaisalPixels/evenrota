import Foundation

struct InsightName: Decodable, Identifiable, Sendable {
    let id: String
    let name: String
}

struct FairnessCounts: Decodable, Sendable {
    let total: Double
    let weekend: Double
    let holiday: Double
    let hours: Double?
    let night: Double?
    let lateFinish: Double?
    let home: Double?
    let backup: Double?
    let byBurden: [String: Double]?
}

struct FairnessData: Decodable, Sendable {
    struct Measure: Decodable, Identifiable, Sendable {
        struct Band: Decodable, Sendable { let lo: Double; let hi: Double }
        let id: String
        let value: Double
        let target: Double?
        let band: Band?
        let status: String?
        let exposure: Double?
    }
    struct Slot: Decodable, Identifiable, Sendable {
        let id: String
        let name: String
        let count: Double
    }
    struct Balance: Decodable, Sendable {
        let group: String
        let counts: [String: Double]
        let uneven: Bool
    }
    struct Row: Decodable, Identifiable, Sendable {
        let doctorId: String
        let doctorName: String
        let gradeId: String
        let availableDays: Double
        let measures: [Measure]
        let slots: [Slot]
        let balanceGaps: [Balance]
        let ytd: FairnessCounts?
        var id: String { doctorId }
    }
    struct Year: Decodable, Identifiable, Sendable {
        struct Month: Decodable, Identifiable, Sendable {
            let month: String
            let counts: FairnessCounts?
            var id: String { month }
        }
        let doctorId: String
        let doctorName: String
        let gradeId: String
        let months: [Month]
        let ytd: FairnessCounts?
        var id: String { doctorId }
    }
    let departmentId: String
    let departmentName: String
    let month: String
    let carryOver: Bool
    let draft: Bool
    let revisionLabel: String?
    let weekendUnit: String
    let grades: [InsightName]
    let rows: [Row]
    let months: [String]
    let year: [Year]
}

struct FairnessDistribution: Identifiable {
    struct Entry: Identifiable {
        let id: String
        let name: String
        let value: Double?
    }

    let id: String
    let entries: [Entry]

    var total: Double? {
        guard !entries.isEmpty, entries.allSatisfy({ $0.value != nil }) else { return nil }
        return entries.compactMap(\.value).reduce(0, +)
    }
}

enum FairnessWeekendUnit: String {
    case episodes, days, hours

    var titleKey: String {
        switch self {
        case .episodes: "fairnessOverviewWeekendEpisodes"
        case .days: "fairnessOverviewWeekendDays"
        case .hours: "fairnessOverviewWeekendHours"
        }
    }

    var explanationKey: String {
        switch self {
        case .episodes: "fairnessWeekendEpisodes"
        case .days: "fairnessWeekendDays"
        case .hours: "fairnessWeekendHours"
        }
    }
}

extension FairnessData {
    func distributions(trainingYear: Bool, grade: String) -> [FairnessDistribution] {
        ["total", "weekend", "holiday", "night"].compactMap { measure in
            let entries: [FairnessDistribution.Entry]
            if trainingYear {
                entries = year.filter { grade.isEmpty || $0.gradeId == grade }.map { row in
                    let value: Double?
                    switch measure {
                    case "total": value = row.ytd?.total
                    case "weekend": value = row.ytd?.weekend
                    case "holiday": value = row.ytd?.holiday
                    default: value = row.ytd?.night
                    }
                    return .init(id: row.id, name: row.doctorName, value: value)
                }
            } else {
                entries = rows.filter { grade.isEmpty || $0.gradeId == grade }.map { row in
                    .init(id: row.id, name: row.doctorName,
                          value: row.measures.first { $0.id == measure }?.value)
                }
            }
            guard entries.contains(where: { $0.value != nil }) else { return nil }
            return FairnessDistribution(id: measure, entries: entries)
        }
    }
}

struct CompareMetrics: Decodable, Sendable {
    let empty: Double
    let strictCost: Double
    let breaksByRule: [String: Double]
    let callsRange: [String: [Double]]
    let weekendsRange: [String: [Double]]
    let nightsRange: [String: [Double]]
    let lateFinishRange: [String: [Double]]
    let homeRange: [String: [Double]]
    let backupRange: [String: [Double]]
    let burdenRanges: [String: [Double]]
    let balanceGap: [String: Double]
    let shortestGapDays: Double?
}

struct CompareData: Decodable, Sendable {
    let departmentId: String
    let departmentName: String
    let month: String
    let eligible: Bool
    let token: String
    let imported: Bool
    let revisionLabel: String?
    let grades: [InsightName]
    let metrics: CompareMetrics?
}

struct CompareReview: Decodable, Sendable {
    struct Change: Decodable, Sendable {
        let date: String
        let slotId: String
        let from: String?
        let to: String?
    }
    let token: String
    let status: String
    let metrics: CompareMetrics
    let changes: [Change]
}

struct ComparePreparation: Sendable {
    let token: String
    let input: Data
    let budgetMilliseconds: Int
}

/// Presentation DTOs only; all counts, bands and comparisons come from the shared core.
@MainActor
struct InsightsCore {
    private let engine: @MainActor () async -> EngineHost

    init(engine: @escaping @MainActor () async -> EngineHost = { await AppEngine.get() }) {
        self.engine = engine
    }

    func fairness(_ state: Data, department: String, month: String) async throws -> FairnessData {
        try JSONDecoder().decode(FairnessData.self, from: await value(.fairnessView, state, department, month))
    }

    func compare(_ state: Data, department: String, month: String) async throws -> CompareData {
        try JSONDecoder().decode(CompareData.self, from: await value(.compareView, state, department, month))
    }

    func prepare(_ state: Data, department: String, month: String) async throws -> ComparePreparation {
        let data = try await value(.comparePrepare, state, department, month)
        try accepted(data)
        struct Header: Decodable { let token: String; let budgetMilliseconds: Int }
        let header = try JSONDecoder().decode(Header.self, from: data)
        guard header.budgetMilliseconds > 0, let input = try JSONText.member("input", of: data) else {
            throw EngineError.badReply("Missing Compare input.")
        }
        return ComparePreparation(token: header.token, input: input, budgetMilliseconds: header.budgetMilliseconds)
    }

    func review(_ state: Data, department: String, month: String, token: String, result: Data) async throws -> CompareReview {
        let data = try await value(.compareReview, state, department, month,
                                   extra: [("token", .string(token)), ("result", .raw(result))])
        try accepted(data)
        return try JSONDecoder().decode(CompareReview.self, from: data)
    }

    func useDraft(_ state: Data, department: String, month: String, token: String, result: Data) async throws -> Data {
        let data = try await value(.compareUseDraft, state, department, month,
                                   extra: [("token", .string(token)), ("result", .raw(result))])
        try accepted(data)
        guard let next = try JSONText.member("state", of: data) else {
            throw EngineError.badReply("Missing Compare Draft.")
        }
        return next
    }

    private func accepted(_ data: Data) throws {
        guard try JSONText.member("ok", of: data) == Data("true".utf8) else {
            throw EngineError.badReply("Compare refused stale or invalid input.")
        }
    }

    private func value(_ kind: EngineKind, _ state: Data, _ department: String, _ month: String,
                       extra: [(String, JSONInput)] = []) async throws -> Data {
        let members: [(String, JSONInput)] = [
            ("state", .raw(state)), ("departmentId", .string(department)), ("month", .string(month)),
        ] + extra
        let reply = try await engine().request(kind, json: JSONInput.object(members).data)
        guard try JSONText.member("idsUsed", of: reply.json) == Data("0".utf8),
              let value = try JSONText.member("value", of: reply.json) else {
            throw EngineError.badReply("Invalid Insights envelope.")
        }
        return value
    }
}
