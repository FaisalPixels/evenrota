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

    /// `idsUsed` reported by the latest request — read by the parity test,
    /// which checks it against the goldens.
    private(set) var lastIdsUsed = 0

    // MARK: The protocol

    /// One directory request. `newIds` is how many it may need; the core says
    /// how many it used.
    func call(_ kind: EngineKind, _ members: [(String, JSONInput)], newIds: Int = 0) async throws -> Data {
        try await callReply(kind, members, newIds: newIds).value
    }

    /// `call`, with the reply's `idsUsed` — the parity test checks it against
    /// the goldens.
    func callReply(_ kind: EngineKind, _ members: [(String, JSONInput)], newIds: Int = 0) async throws -> (value: Data, idsUsed: Int) {
        let offered = ids.peek(newIds)
        let payload = JSONInput.object(members + [("deps", .object([("ids", .strings(offered)), ("today", .string(clock.today()))]))])
        let output = try await engine().request(kind, json: payload.data)
        let usedText = try JSONText.member("idsUsed", of: output.json)
        guard let usedText, let used = Int(String(decoding: usedText, as: UTF8.self)), used <= offered.count else {
            throw EngineError.badReply("\(kind.rawValue): no idsUsed")
        }
        ids.commit(used)
        lastIdsUsed = used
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
    /// today and today + 12 months itself — unless `reviewDue` is given, the
    /// web op's optional override for a date the caller already knows.
    func markChecked(_ state: Data, hospitalId: String, entryId: String, reviewDue: String? = nil) async throws -> Data {
        var members: [(String, JSONInput)] = [("state", .raw(state)), ("hospitalId", .string(hospitalId)), ("entryId", .string(entryId))]
        if let reviewDue { members.append(("reviewDue", .string(reviewDue))) }
        return try await call(.directoryMarkChecked, members)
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

    /// Replays one `directory-script.json` step through the same methods the
    /// iPhone forms call — decoding the scripted input into the production
    /// arguments (`DirectoryEntryDraft`, name/nameAr, query flags) so byte
    /// parity covers the whole form-to-payload path, not just the worker.
    /// `stepIds` prime the injected `OfferedIdSource` with the step's
    /// pre-allocated ids instead of minting them.
    func replay(_ kind: EngineKind, state: Data, stepIds: [String], input: [(String, JSONInput)]) async throws -> (value: Data, idsUsed: Int) {
        if let offered = ids as? OfferedIdSource { offered.offer(stepIds) }
        let value: Data
        switch kind {
        case .directoryHospitalUpsert:
            let draft = Self.members("draft", of: input)
            value = try await upsertHospital(state,
                                             hospitalId: Self.string("hospitalId", of: input),
                                             name: try Self.required("name", of: draft),
                                             nameAr: Self.string("nameAr", of: draft) ?? "")
        case .directoryHospitalDelete:
            value = try await deleteHospital(state, hospitalId: try Self.required("hospitalId", of: input))
        case .directoryEntryUpsert:
            let hospitalId = try Self.required("hospitalId", of: input)
            value = try await upsertEntry(state,
                                          hospitalId: hospitalId,
                                          entryId: Self.string("entryId", of: input),
                                          draft: Self.entryDraft(from: input, state: state, hospitalId: hospitalId))
        case .directoryEntryRetire:
            value = try await retireEntry(state, hospitalId: try Self.required("hospitalId", of: input), entryId: try Self.required("entryId", of: input))
        case .directoryEntryReopen:
            value = try await reopenEntry(state, hospitalId: try Self.required("hospitalId", of: input), entryId: try Self.required("entryId", of: input))
        case .directoryEntryDelete:
            value = try await deleteEntry(state, hospitalId: try Self.required("hospitalId", of: input), entryId: try Self.required("entryId", of: input))
        case .directoryMarkChecked:
            value = try await markChecked(state,
                                          hospitalId: try Self.required("hospitalId", of: input),
                                          entryId: try Self.required("entryId", of: input),
                                          reviewDue: Self.string("reviewDue", of: input))
        case .directoryApplyImport:
            value = try await applyImport(state,
                                          hospitalId: try Self.required("hospitalId", of: input),
                                          rows: Self.member("rows", of: input) ?? .array([]))
        case .directorySearch:
            value = try await search(state,
                                     hospitalId: try Self.required("hospitalId", of: input),
                                     query: Self.string("query", of: input) ?? "",
                                     includeRetired: Self.flag("includeRetired", of: input))
        default:
            throw EngineError.badReply("parity replay: no production route for \(kind.rawValue)")
        }
        return (value, lastIdsUsed)
    }

    /// The script step's `draft` object as the form's `DirectoryEntryDraft`.
    /// The entry form always submits a full draft: an edit starts from the
    /// stored entry and the form's fields override it, so a scripted update
    /// prefills the existing entry the same way before overlaying the step's
    /// members. An add's `status` rides at the top level of the step's input
    /// — `upsertEntry`'s single status channel.
    private static func entryDraft(from input: [(String, JSONInput)], state: Data, hospitalId: String) -> DirectoryEntryDraft {
        var draft = DirectoryEntryDraft()
        if let entryId = Self.string("entryId", of: input),
           let existing = DirectorySnapshot.hospitals(in: state)
               .first(where: { $0.id == hospitalId })?.entries
               .first(where: { $0.id == entryId }) {
            draft.service = existing.service
            draft.serviceAr = existing.serviceAr ?? ""
            draft.aliases = existing.aliases
            draft.contactType = existing.contactType
            draft.number = existing.number
            draft.diallingContext = existing.diallingContext ?? ""
            draft.hours = existing.hours ?? ""
            draft.notes = existing.notes ?? ""
            draft.provenance = existing.provenance
            draft.status = existing.status
            draft.reviewDue = existing.reviewDue
        }
        let fields = members("draft", of: input)
        if let service = string("service", of: fields) { draft.service = service }
        if let serviceAr = string("serviceAr", of: fields) { draft.serviceAr = serviceAr }
        if let aliases = strings("aliases", of: fields) { draft.aliases = aliases }
        if let contactType = string("contactType", of: fields) { draft.contactType = contactType }
        if let number = string("number", of: fields) { draft.number = number }
        if let diallingContext = string("diallingContext", of: fields) { draft.diallingContext = diallingContext }
        if let hours = string("hours", of: fields) { draft.hours = hours }
        if let notes = string("notes", of: fields) { draft.notes = notes }
        if let provenance = string("provenance", of: fields) { draft.provenance = provenance }
        draft.status = string("status", of: fields) ?? draft.status ?? string("status", of: input)
        if let reviewDue = string("reviewDue", of: fields) { draft.reviewDue = reviewDue }
        return draft
    }

    private static func member(_ name: String, of members: [(String, JSONInput)]) -> JSONInput? {
        members.first(where: { $0.0 == name })?.1
    }

    private static func members(_ name: String, of input: [(String, JSONInput)]) -> [(String, JSONInput)] {
        guard case .object(let object)? = member(name, of: input) else { return [] }
        return object
    }

    private static func string(_ name: String, of input: [(String, JSONInput)]) -> String? {
        guard case .string(let text)? = member(name, of: input) else { return nil }
        return text
    }

    private static func strings(_ name: String, of input: [(String, JSONInput)]) -> [String]? {
        guard case .array(let items)? = member(name, of: input) else { return nil }
        var list: [String] = []
        for item in items {
            guard case .string(let text) = item else { return nil }
            list.append(text)
        }
        return list
    }

    private static func flag(_ name: String, of input: [(String, JSONInput)]) -> Bool {
        guard case .bool(let flag)? = member(name, of: input) else { return false }
        return flag
    }

    private static func required(_ name: String, of input: [(String, JSONInput)]) throws -> String {
        guard let text = string(name, of: input) else {
            throw EngineError.badReply("parity replay: no \(name)")
        }
        return text
    }
}

/// A `NewIdSource` the parity test injects: `replay` primes it with each
/// script step's pre-allocated ids so the production methods mint the golden
/// ids instead of random ones.
@MainActor
final class OfferedIdSource: NewIdSource {
    private var queue: [String] = []

    func offer(_ ids: [String]) { queue = ids }

    func peek(_ count: Int) -> [String] { Array(queue.prefix(count)) }

    func commit(_ used: Int) { queue.removeFirst(min(used, queue.count)) }
}
