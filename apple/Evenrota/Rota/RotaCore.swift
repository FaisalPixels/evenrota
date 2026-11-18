import Foundation

enum RotaExportFormat: String, CaseIterable, Sendable {
    case pdf, xlsx, html

    var contentType: String {
        switch self {
        case .pdf: "application/pdf"
        case .xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        case .html: "text/html"
        }
    }
}

struct RotaExportData: Decodable, Sendable {
    let name: String
    let contentType: String
    let base64: String
    let draft: Bool
    let revisionLabel: String?

    func contents(format: RotaExportFormat) throws -> Data {
        guard contentType == format.contentType,
              !name.isEmpty, !name.contains("/"), !name.contains("\\"),
              name.hasSuffix("." + format.rawValue),
              base64.utf8.count <= 44_739_244,
              let data = Data(base64Encoded: base64),
              !data.isEmpty, data.count <= 32 * 1024 * 1024 else {
            throw EngineError.badReply("Invalid Rota export file.")
        }
        return data
    }
}

struct RotaRefusal: Decodable, Equatable, Sendable {
    let code: String
    let message: String?
}

struct RotaPublicationChange: Decodable, Equatable, Sendable {
    let date: String
    let slotId: String
    let kind: String
    let from: String?
    let to: String?
    let slotName: String
    let fromName: String?
    let toName: String?
}

struct RotaPublicationDoctor: Decodable, Equatable, Sendable {
    let id: String
    let name: String
}

struct RotaPublishPreview: Decodable, Sendable {
    let accepted: Bool
    let token: String
    let refusal: RotaRefusal?
    let number: Int
    let first: Bool
    let missingPlaces: Int
    let affectedCells: Int
    let hardCount: Int
    let strictCount: Int
    let breaks: [RotaBreak]
    let followingMonth: RotaPublishFollowingMonth?
    let changes: [RotaPublicationChange]
    let affectedDoctors: [RotaPublicationDoctor]
}

struct RotaPublishFollowingMonth: Decodable, Sendable {
    let month: String
    let breaks: [RotaBreak]
}

struct RotaRevisionHolder: Decodable, Sendable {
    let date: String
    let slotId: String
    let doctorId: String
    let doctorName: String
    let slotName: String
    let callBackHours: Double?
}

struct RotaCallBackHoursChange: Decodable, Equatable, Sendable {
    let date: String
    let slotId: String
    let doctorId: String
    let doctorName: String
    let slotName: String
    let before: Double?
    let after: Double?
}

struct RotaRevision: Decodable, Sendable {
    let number: Int
    let publishedAt: String
    let note: String?
    let importedFrom: String?
    let changes: [RotaPublicationChange]
    let callBackHoursChanges: [RotaCallBackHoursChange]?
    let holders: [RotaRevisionHolder]
}

struct RotaRevisionHistory: Decodable, Sendable {
    let departmentId: String
    let month: String
    let revisions: [RotaRevision]
}

struct RotaDate: Decodable, Equatable, Sendable {
    let date: String
}

struct RotaHolder: Decodable, Equatable, Sendable {
    let date: String
    let slotId: String
    let doctorId: String
    let doctorName: String
    let pinned: Bool
    let callBackHours: Double?

    var identityKey: String {
        String(decoding: JSONInput.strings([date, slotId, doctorId]).data, as: UTF8.self)
    }
}

struct RotaCell: Decodable, Equatable, Sendable {
    let date: String
    let required: Int
    let assigned: Int
    let missing: Int
    let holders: [RotaHolder]
    let breaks: [RotaBreak]
}

struct RotaSlot: Decodable, Equatable, Sendable {
    let id: String
    let name: String
    let presence: String?
    var identityParts: [String]? = nil
    let missingSlot: Bool?
    let holders: [RotaHolder]
    let cells: [RotaCell]
}

struct RotaCapacity: Decodable, Equatable, Sendable {
    let required: Int
    let assigned: Int
    let missingPlaces: Int
    let affectedCells: Int
}

struct RotaViewData: Decodable, Equatable, Sendable {
    let departmentId: String
    let month: String
    let dates: [RotaDate]
    let slots: [RotaSlot]
    let validation: RotaValidation
    /// Set only when the shared core refuses the stored inputs (today: a
    /// department marking all seven days weekend); absent for valid views.
    /// `validation` is then an empty placeholder, never a checked Rota.
    let validationError: String?
    let breaks: [RotaBreak]
    let capacity: RotaCapacity
    let published: Bool
    let dirty: Bool
    let neverGenerated: Bool
    let editing: Bool
    let openingBalance: RotaOpeningBalance
    let dueDate: RotaDueDate?
    let actions: RotaActions
    let token: String
}

struct RotaValidation: Decodable, Equatable, Sendable {
    let breaks: [RotaValidationBreak]
    let empty: [RotaEmptySlot]
    let fairness: [RotaFairnessRow]
    let strictCost: Double
    let softCost: Double
}

struct RotaValidationBreak: Decodable, Equatable, Sendable {
    let ruleId: String
    let strength: String
    let cost: Double
    let doctorId: String?
    let dates: [String]
    let slotIds: [String]
    let message: String
    let candidates: [RotaCandidate]?
}

struct RotaEmptySlot: Decodable, Equatable, Sendable {
    let required: Int?
    let assigned: Int?
    let missing: Int?
    let additionalMissing: Int?
    let date: String
    let slotId: String
    let message: String
    let candidates: [RotaCandidate]
}

struct RotaOpeningBalance: Decodable, Equatable, Sendable {
    let firstMonth: String?
    let state: String
    let resolved: Bool
    let appliesToMonth: Bool
}

struct RotaDueDate: Decodable, Equatable, Sendable {
    let date: String
    let days: Int
    let variant: String
}

struct RotaActions: Decodable, Equatable, Sendable {
    let canEdit: Bool
    let canMakeChanges: Bool
    let canDiscardChanges: Bool
    let canPublish: Bool
    let canUndo: Bool
}

struct RotaCandidate: Decodable, Equatable, Sendable {
    let doctorId: String
    let doctorName: String
    let status: String
    let reasons: [String]
    let fairnessTotal: Int?
}

struct RotaCandidateGroup: Decodable, Equatable, Sendable {
    let status: String
    let candidates: [RotaCandidate]
}

struct RotaFairnessRow: Decodable, Equatable, Sendable {
    let doctorId: String
    let total: Double
}

struct RotaCandidatesData: Decodable, Equatable, Sendable {
    let ok: Bool
    let token: String
    let coverMode: Bool?
    let groups: [RotaCandidateGroup]
    let candidates: [RotaCandidate]
    let fairness: [RotaFairnessRow]
    let refusal: RotaRefusal?
}

struct RotaPreviewData: Decodable, Equatable, Sendable {
    let accepted: Bool
    let token: String
    let refusal: RotaRefusal?
    let before: RotaValidation?
    let after: RotaValidation?
    let addedBreaks: [RotaBreak]
    let strictBreaks: [RotaBreak]
    let softBreaks: [RotaBreak]
}

struct RotaBreak: Decodable, Equatable, Sendable {
    let id: String?
    let ruleId: String
    let strength: String
    let cost: Double
    let doctorId: String?
    let message: String
    let dates: [String]
    let slotIds: [String]
    let candidates: [RotaCandidate]?
}

struct RotaResult: Sendable {
    let ok: Bool
    let state: Data?
    let snapshot: RotaSnapshot?
    let refusal: RotaRefusal?
}

struct RotaPreparedGeneration: Sendable {
    let input: Data
    let preparation: Data
    let budgetMilliseconds: Double
    let snapshot: RotaSnapshot
}

enum RotaPreparationResult: Sendable {
    case ready(RotaPreparedGeneration)
    case refused(RotaRefusal)
}

struct RotaPreparedExplanation: Sendable {
    let input: Data
    let token: String
    let budgetMilliseconds: Double
}

struct RotaExplanationChange: Decodable, Sendable {
    let date: String
    let slotId: String
    let slotName: String
    let fromName: String?
    let toName: String?
}

struct RotaExplanationVacancy: Decodable, Sendable {
    let date: String
    let slotId: String
    let slotName: String
    let missing: Int
    let additionalMissing: Int
}

struct RotaExplanationPreview: Decodable, Sendable {
    let accepted: Bool
    let token: String
    let refusal: RotaRefusal?
    let addedBreaks: [RotaBreak]
    let changes: [RotaExplanationChange]
    var message: String? = nil
    var newlyEmpty: [RotaExplanationVacancy] = []
}

/// Raw AppState in/out; all edit and validation policy stays in the shared core.
@MainActor
final class RotaCore {
    let engine: @MainActor () async -> EngineHost

    init(engine: @escaping @MainActor () async -> EngineHost = { await AppEngine.get() }) {
        self.engine = engine
    }

    func view(_ state: Data, departmentId: String, month: String, editing: Bool, today: String) async throws -> RotaViewData {
        try decode(RotaViewData.self, try await value(.rotaView, state: state, departmentId: departmentId, month: month,
            editing: editing, extra: [("today", .string(today))]))
    }

    func candidates(_ state: Data, departmentId: String, month: String, editing: Bool, action: Data) async throws -> RotaCandidatesData {
        try decode(RotaCandidatesData.self, try await value(.rotaCandidates, state: state, departmentId: departmentId, month: month,
            editing: editing, extra: [("action", .raw(action))]))
    }

    func preview(_ state: Data, departmentId: String, month: String, editing: Bool, action: Data) async throws -> RotaPreviewData {
        try decode(RotaPreviewData.self, try await value(.rotaPreviewEdit, state: state, departmentId: departmentId, month: month,
            editing: editing, extra: [("action", .raw(action))]))
    }

    func commit(_ state: Data, departmentId: String, month: String, editing: Bool, action: Data, token: String) async throws -> RotaResult {
        try result(try await value(.rotaCommitEdit, state: state, departmentId: departmentId, month: month, editing: editing,
            extra: [("action", .raw(action)), ("token", .string(token))]))
    }

    func restore(_ state: Data, departmentId: String, month: String, editing: Bool, snapshot: RotaSnapshot) async throws -> RotaResult {
        try result(try await value(.rotaRestoreSnapshot, state: state, departmentId: departmentId, month: month, editing: editing,
            extra: [("snapshot", snapshot.json)]))
    }

    func discard(_ state: Data, departmentId: String, month: String, editing: Bool) async throws -> RotaResult {
        try result(try await value(.rotaDiscardChanges, state: state, departmentId: departmentId, month: month, editing: editing))
    }

    func previewPublish(_ state: Data, departmentId: String, month: String, editing: Bool) async throws -> RotaPublishPreview {
        try decode(RotaPublishPreview.self, try await value(.rotaPreviewPublish, state: state,
            departmentId: departmentId, month: month, editing: editing))
    }

    func publish(_ state: Data, departmentId: String, month: String, editing: Bool,
                 token: String, now: String, note: String) async throws -> RotaResult {
        try result(try await value(.rotaCommitPublish, state: state, departmentId: departmentId,
            month: month, editing: editing,
            extra: [("token", .string(token)), ("now", .string(now)), ("note", .string(note))]))
    }

    func history(_ state: Data, departmentId: String, month: String, editing: Bool) async throws -> RotaRevisionHistory {
        try decode(RotaRevisionHistory.self, try await value(.rotaRevisionHistory, state: state,
            departmentId: departmentId, month: month, editing: editing))
    }

    func export(_ state: Data, departmentId: String, month: String, format: RotaExportFormat,
                codes: Bool, includePhones: Bool, now: String) async throws -> RotaExportData {
        let result = try decode(RotaExportData.self, try await value(.rotaExport, state: state,
            departmentId: departmentId, month: month, editing: false,
            extra: [("format", .string(format.rawValue)), ("layout", .string(codes ? "codes" : "names")),
                    ("includePhones", .bool(includePhones && format == .html && !codes)), ("now", .string(now))]))
        _ = try result.contents(format: format)
        return result
    }

    func prepareGeneration(_ state: Data, departmentId: String, month: String, editing: Bool,
                           generation: Data) async throws -> RotaPreparationResult {
        let data = try await value(.rotaPrepareGeneration, state: state, departmentId: departmentId, month: month,
                                   editing: editing, extra: [("generation", .raw(generation))])
        if try JSONText.member("ok", of: data) == Data("false".utf8),
           let refusal = try JSONText.member("refusal", of: data) {
            return .refused(try decode(RotaRefusal.self, refusal))
        }
        guard try JSONText.member("ok", of: data) == Data("true".utf8),
              let input = try JSONText.member("input", of: data),
              let preparation = try JSONText.member("preparation", of: data),
              let budget = try JSONText.member("budgetMilliseconds", of: data),
              let snapshot = try JSONText.member("snapshot", of: data) else {
            throw EngineError.badReply("Missing generation preparation.")
        }
        let milliseconds = try decode(Double.self, budget)
        guard milliseconds.isFinite, milliseconds > 0 else {
            throw EngineError.badReply("Invalid generation budget.")
        }
        return .ready(RotaPreparedGeneration(input: input, preparation: preparation,
                                            budgetMilliseconds: milliseconds, snapshot: RotaSnapshot(raw: snapshot)))
    }

    func commitGeneration(_ state: Data, departmentId: String, month: String, editing: Bool,
                          preparation: Data, output: Data, now: String, cancelled: Bool = false) async throws -> RotaResult {
        try result(try await value(.rotaCommitGeneration, state: state, departmentId: departmentId, month: month, editing: editing,
            extra: [("preparation", .raw(preparation)), ("result", .raw(output)),
                    ("now", .string(now)), ("cancelled", .bool(cancelled))]))
    }

    func prepareExplanation(_ state: Data, departmentId: String, month: String, editing: Bool,
                            target: Data) async throws -> RotaPreparedExplanation {
        let data = try await value(.rotaPrepareExplanation, state: state, departmentId: departmentId, month: month,
                                   editing: editing, extra: [("target", .raw(target))])
        guard try JSONText.member("ok", of: data) == Data("true".utf8) else {
            throw EngineError.engine("This explanation is available only for a shortage in an unpublished Draft.")
        }
        guard let input = try JSONText.member("input", of: data),
              let token = try JSONText.member("token", of: data),
              let budget = try JSONText.member("budgetMilliseconds", of: data) else {
            throw EngineError.badReply("Missing explanation preparation.")
        }
        let milliseconds = try decode(Double.self, budget)
        guard milliseconds.isFinite, milliseconds > 0 else { throw EngineError.badReply("Invalid explanation budget.") }
        return RotaPreparedExplanation(input: input, token: try decode(String.self, token), budgetMilliseconds: milliseconds)
    }

    func previewExplanation(_ state: Data, departmentId: String, month: String, editing: Bool,
                            target: Data, token: String, output: Data) async throws -> RotaExplanationPreview {
        try decode(RotaExplanationPreview.self, try await value(.rotaPreviewExplanation, state: state,
            departmentId: departmentId, month: month, editing: editing,
            extra: [("target", .raw(target)), ("token", .string(token)), ("explanation", .raw(output))]))
    }

    func commitExplanation(_ state: Data, departmentId: String, month: String, editing: Bool,
                           target: Data, token: String, output: Data) async throws -> RotaResult {
        try result(try await value(.rotaCommitExplanation, state: state, departmentId: departmentId, month: month,
            editing: editing, extra: [("target", .raw(target)), ("token", .string(token)), ("explanation", .raw(output))]))
    }

    private func value(_ kind: EngineKind, state: Data, departmentId: String, month: String, editing: Bool,
                       extra: [(String, JSONInput)] = []) async throws -> Data {
        let members: [(String, JSONInput)] = [
            ("state", .raw(state)), ("departmentId", .string(departmentId)), ("month", .string(month)),
            ("editing", .bool(editing)),
        ] + extra
        let output = try await engine().request(kind, json: JSONInput.object(members).data)
        guard let idsText = try JSONText.member("idsUsed", of: output.json),
              String(decoding: idsText, as: UTF8.self) == "0" else {
            throw EngineError.badReply("\(kind.rawValue): Rota operations must use zero ids.")
        }
        return try JSONText.member("value", of: output.json) ?? Data("null".utf8)
    }

    private func result(_ data: Data) throws -> RotaResult {
        let okText = try JSONText.member("ok", of: data)
        let ok = okText == Data("true".utf8)
        return RotaResult(
            ok: ok,
            state: ok ? try JSONText.member("state", of: data) : nil,
            snapshot: ok ? try JSONText.member("snapshot", of: data).map(RotaSnapshot.init(raw:)) : nil,
            refusal: ok ? nil : try JSONText.member("refusal", of: data).map { try decode(RotaRefusal.self, $0) }
        )
    }

    private func decode<T: Decodable>(_ type: T.Type, _ data: Data) throws -> T {
        do { return try JSONDecoder().decode(type, from: data) }
        catch { throw EngineError.badReply(String(describing: error)) }
    }
}
