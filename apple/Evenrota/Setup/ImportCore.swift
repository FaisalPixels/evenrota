// The rota-import operations through the core (plan 207 step 4, DECISIONS
// §44). Swift collects input and shows results; every read, derivation and
// write is made by the web's own shared import modules
// (apps/web/src/import/rota/*, features/import-rota/*) inside the core
// (apple/core/import.ts). Nothing here builds department JSON: file bytes
// and review answers go in, and the core's own results come back.
//
// The two dependencies the operations take come from Swift:
//   - new ids: UUID().uuidString.lowercased(), the format of crypto.randomUUID();
//   - now: the device's clock as an ISO instant, for the revisions an apply
//     writes without a revisionDate (the web's new Date().toISOString()).
import Foundation

/// The files stage's answer: accepted files and per-file errors.
nonisolated struct RotaFilesInitReply: Decodable, Sendable {
    var files: [RotaReviewFile]
    var errors: [RotaFileError]
}

/// The rota-import operations, through the core.
@MainActor
final class ImportCore {
    let engine: @MainActor () async -> EngineHost
    let ids: NewIdSource
    var clock: SetupClock

    init(engine: @escaping @MainActor () async -> EngineHost = { await AppEngine.get() },
         ids: NewIdSource = RandomIds(), clock: SetupClock = SetupClock()) {
        self.engine = engine
        self.ids = ids
        self.clock = clock
    }

    /// Shares a SetupCore's engine, ids and clock, so golden-test id
    /// sequences advance exactly as the web's counters would.
    init(core: SetupCore) {
        self.engine = core.engine
        self.ids = core.ids
        self.clock = core.clock
    }

    // MARK: The protocol

    /// The web's new Date().toISOString(): UTC, milliseconds, Z.
    static func isoNow(_ date: Date) -> String {
        let format = ISO8601DateFormatter()
        format.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        format.timeZone = TimeZone(identifier: "UTC")
        return format.string(from: date)
    }

    /// One import request. `newIds` is how many new ids it may need; the core says how many it used.
    func call(_ kind: EngineKind, _ members: [(String, JSONInput)], newIds: Int = 0) async throws -> Data {
        let offered = ids.peek(newIds)
        let payload = JSONInput.object(members + [("deps", .object([
            ("ids", .strings(offered)),
            ("now", .string(Self.isoNow(clock.fixedInstant ?? Date()))),
        ]))])
        let output = try await engine().request(kind, json: payload.data)
        let usedText = try JSONText.member("idsUsed", of: output.json)
        guard let usedText, let used = Int(String(decoding: usedText, as: UTF8.self)), used <= offered.count else {
            throw EngineError.badReply("\(kind.rawValue): no idsUsed")
        }
        ids.commit(used)
        return try JSONText.member("value", of: output.json) ?? Data("null".utf8)
    }

    private func decode<T: Decodable>(_ type: T.Type, _ data: Data) throws -> T {
        do { return try JSONDecoder().decode(type, from: data) } catch { throw EngineError.badReply(String(describing: error)) }
    }

    /// The department's JSON as the core's import kinds take it (values, never Swift models).
    static func departmentJSON(of state: Data, dept id: String) throws -> Data {
        guard let root = try? JSONSerialization.jsonObject(with: state) as? [String: Any],
              let records = root["departments"] as? [[String: Any]],
              let record = records.first(where: { ($0["department"] as? [String: Any])?["id"] as? String == id }),
              let dept = record["department"] else {
            throw EngineError.badReply("no department \(id)")
        }
        return try JSONSerialization.data(withJSONObject: dept)
    }

    /// The record's Preset id, for the review's Saudi defaults.
    static func presetID(of state: Data, dept id: String) -> String? {
        guard let root = try? JSONSerialization.jsonObject(with: state) as? [String: Any],
              let records = root["departments"] as? [[String: Any]],
              let record = records.first(where: { ($0["department"] as? [String: Any])?["id"] as? String == id }) else { return nil }
        return record["presetId"] as? String
    }

    // MARK: Reading files

    /// A picked PDF: its rotas as JSON, for the files-stage sources.
    func readRotaPdf(name: String, bytes: Data, grades: [(name: String, isResident: Bool)]) async throws -> Data {
        try await call(.readRotaPdf, [
            ("name", .string(name)),
            ("bytes", .string(bytes.base64EncodedString())),
            ("grades", .array(grades.map { .object([("name", .string($0.name)), ("isResident", .bool($0.isResident))]) })),
        ])
    }

    /// Only measured text boxes cross the bridge, never image bytes.
    func readRotaBoxes(pages: [ScanPdfPage], grades: [(name: String, isResident: Bool)]) async throws -> Data {
        try await call(.readRotaBoxes, [
            ("pages", .raw(try JSONEncoder().encode(pages))),
            ("grades", .array(grades.map { .object([("name", .string($0.name)), ("isResident", .bool($0.isResident))]) })),
        ])
    }

    /// A picked workbook: one entry per sheet, as the core's readTableFile returns them.
    func readTableFile(name: String, bytes: Data) async throws -> Data {
        let encoded = bytes.base64EncodedString()
        let core = SetupCore(engine: engine, ids: ids, clock: clock)
        let sheets = try await core.readTableFile(name: name, base64: encoded)
        return try JSONEncoder().encode(sheets)
    }

    // MARK: The review

    /// The files stage's decisions: accepted files and per-file errors.
    func rotaFilesInit(sources: Data, department: Data, existingMonths: [String]) async throws -> RotaFilesInitReply {
        try decode(RotaFilesInitReply.self, try await call(.rotaFilesInit, [
            ("sources", .raw(sources)),
            ("department", .raw(department)),
            ("existingMonths", .strings(existingMonths)),
        ]))
    }

    /// The review's initial state.
    func reviewInit(files: [RotaReviewFile], department: Data, presetId: String) async throws -> RotaReviewState {
        try decode(RotaReviewState.self, try await call(.reviewInit, [
            ("files", .raw(try JSONEncoder().encode(files))),
            ("department", .raw(department)),
            ("presetId", .string(presetId)),
        ]))
    }

    /// The pure recomputes the stages need after each edit.
    func reviewHelpers(state: RotaReviewState, department: Data, presetId: String, suggestFor: (name: String, hint: String)? = nil) async throws -> RotaReviewHelpers {
        var members: [(String, JSONInput)] = [
            ("state", .raw(try JSONEncoder().encode(state))),
            ("department", .raw(department)),
            ("presetId", .string(presetId)),
        ]
        if let suggestFor {
            members.append(("suggestFor", .object([("name", .string(suggestFor.name)), ("hint", .string(suggestFor.hint))])))
        }
        return try decode(RotaReviewHelpers.self, try await call(.reviewHelpers, members))
    }

    /// The reviewed state as the apply's plan (raw JSON, passed straight to the apply).
    func buildPlan(_ state: Data, _ dept: String, review: RotaReviewState) async throws -> Data {
        try await call(.buildPlan, [
            ("state", .raw(state)),
            ("departmentId", .string(dept)),
            ("review", .raw(try JSONEncoder().encode(review))),
        ])
    }

    /// Confirm: the plan becomes Calls, Slots, doctors, Units and Attachments in one record op.
    func applyRotaImport(_ state: Data, _ dept: String, plan: Data, warnings: [String]) async throws -> (state: Data, warnings: [String]) {
        let counts = (try? JSONSerialization.jsonObject(with: plan) as? [String: Any]).map {
            (($0["people"] as? [Any])?.count ?? 0) + (($0["slots"] as? [Any])?.count ?? 0) + (($0["units"] as? [Any])?.count ?? 0)
        } ?? 0
        let value = try await call(.applyRotaImport, [
            ("state", .raw(state)),
            ("departmentId", .string(dept)),
            ("plan", .raw(plan)),
            ("warnings", .strings(warnings)),
        ], newIds: counts)
        guard let applied = try JSONText.member("state", of: value),
              let warned = try JSONText.member("warnings", of: value) else {
            throw EngineError.badReply("applyRotaImport: no state")
        }
        return (applied, try decode([String].self, warned))
    }
}
