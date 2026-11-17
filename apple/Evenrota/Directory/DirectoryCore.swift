// The Swift half of apple/core/directory.ts (plan 230c). Every hospital and
// entry write goes through the shared ops; Swift only builds the flat
// payloads (`HospitalUpsertInput`, `EntryUpsertInput`, …) and reads the
// `{value, idsUsed}` replies, the same contract as SetupCore.
import Foundation

/// One entry form's fields, as `EntryDraft`/`EntryPatch` carry them. Empty
/// optional strings stay out of the payload entirely, like the web's form:
/// a patch never clears a field the form left blank.
nonisolated struct DirectoryEntryDraft: Equatable, Sendable {
    var service = ""
    var serviceAr: String = ""
    var aliases: [String] = []
    var contactType: String = "extension"
    var number = ""
    var diallingContext: String = ""
    var hours: String = ""
    var notes: String = ""
    var provenance: String = "manual"

    /// `status` and `reviewDue` ride along on edits only (the web's patch).
    var status: String?
    var reviewDue: String?

    var input: JSONInput {
        var draft: [(String, JSONInput)] = [
            ("service", .string(service)),
            ("contactType", .string(contactType)),
            ("number", .string(number)),
            ("provenance", .string(provenance)),
        ]
        if !serviceAr.isEmpty { draft.append(("serviceAr", .string(serviceAr))) }
        if !aliases.isEmpty { draft.append(("aliases", .strings(aliases))) }
        if !diallingContext.isEmpty { draft.append(("diallingContext", .string(diallingContext))) }
        if !hours.isEmpty { draft.append(("hours", .string(hours))) }
        if !notes.isEmpty { draft.append(("notes", .string(notes))) }
        return .object(draft)
    }
}

@MainActor
final class DirectoryCore {
    let engine: @MainActor () async -> EngineHost
    let ids: NewIdSource
    var clock: SetupClock

    init(engine: @escaping @MainActor () async -> EngineHost = { await AppEngine.get() },
         ids: NewIdSource = RandomIds(), clock: SetupClock = SetupClock()) {
        self.engine = engine
        self.ids = ids
        self.clock = clock
    }

    // MARK: The protocol

    /// One directory request. `newIds` is how many it may need; the core says
    /// how many it used. `offered` exists for the parity tests, which replay
    /// the scripted steps' pre-allocated ids instead of minting them.
    func call(_ kind: EngineKind, _ members: [(String, JSONInput)], newIds: Int = 0, offeredIds: [String]? = nil) async throws -> Data {
        try await callReply(kind, members, newIds: newIds, offeredIds: offeredIds).value
    }

    /// `call`, with the reply's `idsUsed` — the parity test checks it against
    /// the goldens.
    func callReply(_ kind: EngineKind, _ members: [(String, JSONInput)], newIds: Int = 0, offeredIds: [String]? = nil) async throws -> (value: Data, idsUsed: Int) {
        let offered = offeredIds ?? ids.peek(newIds)
        let payload = JSONInput.object(members + [("deps", .object([("ids", .strings(offered)), ("today", .string(clock.today()))]))])
        let output = try await engine().request(kind, json: payload.data)
        let usedText = try JSONText.member("idsUsed", of: output.json)
        guard let usedText, let used = Int(String(decoding: usedText, as: UTF8.self)), used <= offered.count else {
            throw EngineError.badReply("\(kind.rawValue): no idsUsed")
        }
        if offeredIds == nil { ids.commit(used) }
        let value = try JSONText.member("value", of: output.json) ?? Data("null".utf8)
        return (value, used)
    }

    // MARK: Hospitals

    /// The web's `createHospital`/`renameHospital`: an upsert with a nil id
    /// mints a new hospital, an existing one renames it.
    func upsertHospital(_ state: Data, hospitalId: String?, name: String, nameAr: String) async throws -> Data {
        var draft: [(String, JSONInput)] = [("name", .string(name))]
        if !nameAr.isEmpty { draft.append(("nameAr", .string(nameAr))) }
        var members: [(String, JSONInput)] = [("state", .raw(state))]
        if let hospitalId { members.append(("hospitalId", .string(hospitalId))) }
        members.append(("draft", .object(draft)))
        return try await call(.directoryHospitalUpsert, members, newIds: hospitalId == nil ? 1 : 0)
    }

    func deleteHospital(_ state: Data, hospitalId: String) async throws -> Data {
        try await call(.directoryHospitalDelete, [("state", .raw(state)), ("hospitalId", .string(hospitalId))])
    }

    // MARK: Entries

    /// The web's `addEntry`/`updateEntry` in one upsert: `entryId` nil adds
    /// (status stays `suggested`); present, the draft is the patch — which is
    /// where the form's status/reviewDue belong: the web's update sends
    /// `{...draft, status, reviewDue}` inside it, so they ride along in the
    /// draft object or `updateEntry` never sees them. The top-level `status`
    /// member only feeds the add path's `addEntry` argument.
    func upsertEntry(_ state: Data, hospitalId: String, entryId: String?, draft: DirectoryEntryDraft) async throws -> Data {
        var members: [(String, JSONInput)] = [("state", .raw(state)), ("hospitalId", .string(hospitalId))]
        if let entryId { members.append(("entryId", .string(entryId))) }
        if case let .object(fields) = draft.input {
            var patched = fields
            if let status = draft.status { patched.append(("status", .string(status))) }
            if let reviewDue = draft.reviewDue, !reviewDue.isEmpty { patched.append(("reviewDue", .string(reviewDue))) }
            members.append(("draft", .object(patched)))
        } else {
            members.append(("draft", draft.input))
        }
        if let status = draft.status { members.append(("status", .string(status))) }
        return try await call(.directoryEntryUpsert, members, newIds: entryId == nil ? 1 : 0)
    }

    func retireEntry(_ state: Data, hospitalId: String, entryId: String) async throws -> Data {
        try await call(.directoryEntryRetire, [("state", .raw(state)), ("hospitalId", .string(hospitalId)), ("entryId", .string(entryId))])
    }

    func reopenEntry(_ state: Data, hospitalId: String, entryId: String) async throws -> Data {
        try await call(.directoryEntryReopen, [("state", .raw(state)), ("hospitalId", .string(hospitalId)), ("entryId", .string(entryId))])
    }

    func deleteEntry(_ state: Data, hospitalId: String, entryId: String) async throws -> Data {
        try await call(.directoryEntryDelete, [("state", .raw(state)), ("hospitalId", .string(hospitalId)), ("entryId", .string(entryId))])
    }

    /// The web's one-tap "Mark checked": no explicit date, so the core stamps
    /// today and today + 12 months itself.
    func markChecked(_ state: Data, hospitalId: String, entryId: String) async throws -> Data {
        try await call(.directoryMarkChecked, [("state", .raw(state)), ("hospitalId", .string(hospitalId)), ("entryId", .string(entryId))])
    }

    /// `directoryApplyImport` — the kind exists for parity with the web's
    /// importer; the 230c screen itself has no import flow. Every `include`
    /// row asks the core for an id (`deps.newId()` per row), so they must be
    /// offered here or the import throws on the first one.
    func applyImport(_ state: Data, hospitalId: String, rows: JSONInput) async throws -> Data {
        var included = 0
        if case let .array(items) = rows {
            for row in items {
                if case let .object(members) = row,
                   case .bool(true) = members.first(where: { $0.0 == "include" })?.1 {
                    included += 1
                }
            }
        }
        return try await call(.directoryApplyImport, [("state", .raw(state)), ("hospitalId", .string(hospitalId)), ("rows", rows)], newIds: included)
    }

    // MARK: Search

    /// `directorySearch` takes the hospital's entries, not its id: the core
    /// returns the matching objects and the reply must byte-compare with the
    /// web's `searchEntries`, so `entries` goes over as the record's own raw
    /// member bytes — re-encoding it would reorder its keys.
    func search(_ state: Data, hospitalId: String, query: String, includeRetired: Bool) async throws -> Data {
        let entries = try DirectorySnapshot.rawEntries(in: state, hospitalId: hospitalId)
        return try await call(.directorySearch, [
            ("entries", .raw(entries)),
            ("query", .string(query)),
            ("includeRetired", .bool(includeRetired)),
        ])
    }

    // MARK: Parity replay

    /// Replays one `directory-script.json` step: the flat input members plus
    /// the step's pre-allocated ids. Search steps resolve `hospitalId` to the
    /// record's raw entries instead.
    func replay(_ kind: EngineKind, state: Data, stepIds: [String], input: [(String, JSONInput)]) async throws -> (value: Data, idsUsed: Int) {
        if kind == .directorySearch {
            guard case .string(let hospitalId)? = input.first(where: { $0.0 == "hospitalId" })?.1 else {
                throw EngineError.badReply("directorySearch step: no hospitalId")
            }
            let entries = try DirectorySnapshot.rawEntries(in: state, hospitalId: hospitalId)
            return try await callReply(.directorySearch, [
                ("entries", .raw(entries)),
            ] + input.filter { $0.0 != "hospitalId" }, offeredIds: stepIds)
        }
        return try await callReply(kind, [("state", .raw(state))] + input, offeredIds: stepIds)
    }
}
