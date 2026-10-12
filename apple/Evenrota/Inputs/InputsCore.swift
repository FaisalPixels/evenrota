// The monthly-inputs operations through the core (plan 209, DECISIONS
// §44). Swift collects input and shows results; every edit to a
// department's Leave, Day-off Requests, Preferences, Holidays or deadlines
// is made by the web's own shared operations
// (apps/web/src/features/inputs/ops.ts, holidays.ts, months.ts) inside the
// core (apple/core/inputs.ts). Nothing here builds department JSON and
// nothing here derives a date, a balance or a countdown: the screens read
// `inputsView`'s structured reply and format it through the String
// Catalogue. Holiday names are the one verbatim carry-over (holiday equity
// compares them across years, byte-identical to the web's).
//
// The dependencies arrive as data, as SetupCore sends them: new ids (a
// deterministic sequence in tests), today's local date (SetupClock) and
// the current instant (a Day-off Request's `createdAt`).
import Foundation

// MARK: The forms' drafts, as the web's inputs hold them

/// A Leave form draft (the web's LeaveDraftInput): strings for the date
/// fields, nil when adding.
struct LeaveDraft: Equatable, Sendable, Decodable {
    var id: String?
    var doctorId = ""
    var type = "annual"
    var from = ""
    var to = ""

    var json: JSONInput {
        .object([
            ("id", id.map { .string($0) } ?? .null),
            ("doctorId", .string(doctorId)),
            ("type", .string(type)),
            ("from", .string(from)),
            ("to", .string(to)),
        ])
    }
}

/// A Preference form draft (the web's PreferenceDraftInput): both value
/// fields, used per kind.
struct PreferenceDraft: Equatable, Sendable {
    var id: String?
    var doctorId = ""
    var kind = "avoid-date"
    var date = ""
    var weekday = 0
    var weight = 2

    var json: JSONInput {
        .object([
            ("id", id.map { .string($0) } ?? .null),
            ("doctorId", .string(doctorId)),
            ("kind", .string(kind)),
            ("date", .string(date)),
            ("weekday", .int(weekday)),
            ("weight", .int(weight)),
        ])
    }
}

/// A stored Day-off Request, exactly as `inputsView` listed it — what the
/// approve flow re-sends as the request and its snapshot.
struct RequestRef: Equatable, Sendable {
    var id: String
    var doctorId: String
    var date: String
    var status: String
    var note: String?
    var createdAt: String

    var json: JSONInput {
        var members: [(String, JSONInput)] = [
            ("id", .string(id)), ("doctorId", .string(doctorId)), ("date", .string(date)),
            ("status", .string(status)),
        ]
        if let note { members.append(("note", .string(note))) }
        members.append(("createdAt", .string(createdAt)))
        return .object(members)
    }
}

/// A stored Holiday: named without a year, compared across years.
struct HolidayRef: Equatable, Sendable {
    var name: String
    var from: String
    var to: String

    var json: JSONInput { .object([("name", .string(name)), ("from", .string(from)), ("to", .string(to))]) }
}

// MARK: What inputsView returns (structured; the words stay local)

/// One row of the Leave list.
struct LeaveRow: Decodable, Equatable, Sendable, Identifiable {
    let id: String
    let doctorId: String
    let doctorName: String
    let type: String
    let from: String
    let to: String
    /// Calendar days from `from` to `to`; nil when the dates are not real dates.
    let days: Int?
    let invalid: Bool
}

/// One resident's per-type balance row (also the form's live preview).
struct BalanceRow: Decodable, Equatable, Sendable, Hashable {
    let doctor: String?
    let type: String
    let entitled: Int
    let used: Int
    let remaining: Int
    let source: String
    let over: Bool
}

/// The Training Year's first and last day.
struct TrainingYearRange: Decodable, Equatable, Sendable {
    let from: String
    let to: String
}

/// One editable entitlement field ('other' is not an entitlement).
struct EntitlementField: Decodable, Equatable, Sendable {
    let type: String
    let days: Int
    /// The Preset's citation; empty once the department edited the value.
    let source: String
}

/// One row of the month's requests.
struct RequestRow: Decodable, Equatable, Sendable, Identifiable {
    let id: String
    let doctorId: String
    let date: String
    let status: String
    let note: String?
    let createdAt: String
    let doctorName: String
    let invalid: Bool

    var ref: RequestRef { RequestRef(id: id, doctorId: doctorId, date: date, status: status, note: note, createdAt: createdAt) }
}

/// A deadline's countdown, as the web's DeadlineCountdownParts.
struct CountdownParts: Decodable, Equatable, Sendable {
    let days: Int
    let variant: String
}

/// One row of the Preferences list.
struct PreferenceRow: Decodable, Equatable, Sendable, Identifiable {
    let id: String
    let doctorId: String
    let doctorName: String
    let kind: String
    let date: String?
    let weekday: Int?
    let weight: Int
    let invalid: Bool
}

/// One row of the Holidays list: the Holiday, its stored index and its
/// estimated flag.
struct HolidayRow: Decodable, Equatable, Sendable, Identifiable {
    let name: String
    let from: String
    let to: String
    let index: Int
    let estimated: Bool
    var id: String { "\(index)-\(name)-\(from)" }

    var ref: HolidayRef { HolidayRef(name: name, from: from, to: to) }
}

/// Why a From–To pair cannot be saved (the web's RangeErrors).
struct RangeErrorView: Decodable, Equatable, Sendable, Error {
    var from: String?
    var to: String?
}

/// A Slot that approving a request would make impossible to fill.
struct UnfillableSlotView: Decodable, Equatable, Sendable {
    let slotId: String
    let date: String
    let message: String
    let reasons: [String]
}

/// Everything the five tabs read for one month (core/inputs.ts inputsView).
struct InputsViewData: Decodable, Equatable, Sendable {
    struct Ref: Decodable, Equatable, Sendable {
        let id: String
        let name: String
    }
    let month: String
    let isSaudi: Bool
    let monthStart: String
    let monthEnd: String
    let firstMonth: String?
    let doctors: [Ref]
    let slots: [Ref]
    let leaves: [LeaveRow]
    let leaveTypes: [String]
    let balances: [BalanceRow]
    let trainingYearRange: TrainingYearRange
    let entitlements: [EntitlementField]
    let requests: [RequestRow]
    let deadlinePassed: Bool
    let requestDeadline: String?
    let requestDeadlineCountdown: CountdownParts?
    let dueDate: String?
    let dueDateCountdown: CountdownParts?
    let requestCap: Int?
    let preferences: [PreferenceRow]
    let holidays: [HolidayRow]
    let weekdays: [String]

    func doctorName(_ id: String) -> String { doctors.first { $0.id == id }?.name ?? id }
    func slotName(_ id: String) -> String { slots.first { $0.id == id }?.name ?? id }
}

// MARK: The refusals the record operations report

/// setRequestStatus's refusal: the request was deleted ('gone') or changed
/// ('changed') while its check ran, or the doctor reached the cap ('cap').
enum RequestStatusRefusal: String, Sendable, Error { case gone, changed, cap }

/// The quiet refusals: unreadable text in a number field, an invalid date.
/// The record does not move; the field shows its inline error.
enum InputsRefusal: Error { case unreadable, invalidDate }

// MARK: The core calls

/// The monthly-inputs operations, through the core.
@MainActor
final class InputsCore {
    let engine: @MainActor () async -> EngineHost
    let ids: NewIdSource
    var clock: SetupClock
    /// The current instant's ISO timestamp (a Day-off Request's createdAt). Tests fix it.
    var nowText: () -> String

    init(engine: @escaping @MainActor () async -> EngineHost = { await AppEngine.get() },
         ids: NewIdSource = RandomIds(), clock: SetupClock = SetupClock(),
         nowText: @escaping () -> String = { ISO8601DateFormatter().string(from: Date()) }) {
        self.engine = engine
        self.ids = ids
        self.clock = clock
        self.nowText = nowText
    }

    /// One inputs request. `newIds` is how many new ids it may need; the core says how many it used.
    private func call(_ kind: EngineKind, _ members: [(String, JSONInput)], newIds: Int = 0) async throws -> Data {
        let offered = ids.peek(newIds)
        let payload = JSONInput.object(members + [(
            "deps", .object([("ids", .strings(offered)), ("today", .string(clock.today())), ("now", .string(nowText()))])
        )])
        let output = try await engine().request(kind, json: payload.data)
        let usedText = try JSONText.member("idsUsed", of: output.json)
        guard let usedText, let used = Int(String(decoding: usedText, as: UTF8.self)), used <= offered.count else {
            throw EngineError.badReply("\(kind.rawValue): no idsUsed")
        }
        ids.commit(used)
        return try JSONText.member("value", of: output.json) ?? Data("null".utf8)
    }

    private func recordOp(_ kind: EngineKind, _ state: Data, _ departmentId: String, _ input: JSONInput = .object([]), newIds: Int = 0) async throws -> Data {
        try await call(kind, [("state", .raw(state)), ("departmentId", .string(departmentId)), ("input", input)], newIds: newIds)
    }

    /// `{ ok: true, state }` → the state; anything else → the refusal payload.
    private func applied(_ result: Data) throws -> Data? {
        guard let ok = try JSONText.member("ok", of: result), ok == Data("true".utf8) else { return nil }
        return try JSONText.member("state", of: result)
    }

    private func decode<T: Decodable>(_ type: T.Type, _ data: Data) throws -> T {
        do { return try JSONDecoder().decode(type, from: data) } catch { throw EngineError.badReply(String(describing: error)) }
    }

    // MARK: The view

    func inputsView(_ state: Data, _ dept: String, month: String) async throws -> InputsViewData {
        try decode(InputsViewData.self, try await call(.inputsView, [("state", .raw(state)), ("departmentId", .string(dept)), ("month", .string(month))]))
    }

    // MARK: Month arithmetic and the Leave draft helpers (the web's own rules)

    func shiftMonth(_ month: String, _ delta: Int) async throws -> String {
        try decode(String.self, try await call(.shiftMonth, [("month", .string(month)), ("delta", .int(delta))]))
    }

    func rangeErrors(from: String, to: String) async throws -> RangeErrorView {
        try decode(RangeErrorView.self, try await call(.rangeErrors, [("from", .string(from)), ("to", .string(to))]))
    }

    /// A fresh add-form draft: the month's own span.
    func emptyLeaveDraft(doctorId: String, month: String) async throws -> LeaveDraft {
        try decode(LeaveDraft.self, try await call(.emptyLeaveDraft, [("doctorId", .string(doctorId)), ("month", .string(month))]))
    }

    /// The from-field rule: `to` follows a `from` moved past it.
    func applyLeaveFrom(_ draft: LeaveDraft, from: String) async throws -> LeaveDraft {
        try decode(LeaveDraft.self, try await call(.applyLeaveFrom, [("draft", draft.json), ("from", .string(from))]))
    }

    /// "3 May – 9 May", the web's own range format (the Balances heading).
    func dateRange(from: String, to: String) async throws -> String {
        try decode(String.self, try await call(.dateRange, [("from", .string(from)), ("to", .string(to))]))
    }

    // MARK: Leave

    func upsertLeave(_ state: Data, _ dept: String, draft: LeaveDraft) async throws -> Result<Data, RangeErrorView> {
        let result = try await recordOp(.upsertLeave, state, dept, .object([("draft", draft.json)]), newIds: draft.id == nil ? 1 : 0)
        if let next = try applied(result) { return .success(next) }
        let errors = try JSONText.member("errors", of: result).flatMap { try? JSONDecoder().decode(RangeErrorView.self, from: $0) }
        return .failure(errors ?? RangeErrorView(from: "invalid", to: nil))
    }

    func removeLeave(_ state: Data, _ dept: String, id: String) async throws -> Data {
        try await recordOp(.removeLeave, state, dept, .object([("id", .string(id))]))
    }

    /// Success carries the state (nil when it did not move); a refusal is unreadable text.
    func setLeaveEntitlement(_ state: Data, _ dept: String, type: String, raw: String) async throws -> Result<Data?, InputsRefusal> {
        let result = try await recordOp(.setLeaveEntitlement, state, dept, .object([("type", .string(type)), ("raw", .string(raw))]))
        if let ok = try JSONText.member("ok", of: result), ok == Data("true".utf8) {
            return .success(try applied(result))
        }
        return .failure(.unreadable)
    }

    /// The form's live balance preview: the draft applied, a warning never a block.
    func previewLeaveBalances(_ state: Data, _ dept: String, draft: LeaveDraft) async throws -> [BalanceRow] {
        try decode([BalanceRow].self, try await call(.previewLeaveBalances, [("state", .raw(state)), ("departmentId", .string(dept)), ("draft", draft.json)]))
    }

    // MARK: Day-off Requests

    func addDayOffRequest(_ state: Data, _ dept: String, doctorId: String, date: String, note: String) async throws -> Data {
        try await recordOp(.addDayOffRequest, state, dept, .object([("doctorId", .string(doctorId)), ("date", .string(date)), ("note", .string(note))]), newIds: 1)
    }

    func setRequestStatus(_ state: Data, _ dept: String, request: RequestRef, status: String, snapshot: RequestRef?) async throws -> Result<Data, RequestStatusRefusal> {
        let snapshotJSON: JSONInput = snapshot.map { $0.json } ?? .null
        let result = try await recordOp(.setRequestStatus, state, dept, .object([
            ("id", .string(request.id)), ("status", .string(status)), ("snapshot", snapshotJSON),
        ]))
        if let next = try applied(result) { return .success(next) }
        let reason = try JSONText.member("reason", of: result).flatMap { try? JSONDecoder().decode(String.self, from: $0) }
        return .failure(RequestStatusRefusal(rawValue: reason ?? "") ?? .gone)
    }

    func removeDayOffRequest(_ state: Data, _ dept: String, id: String) async throws -> Data {
        try await recordOp(.removeDayOffRequest, state, dept, .object([("id", .string(id))]))
    }

    /// The monthly cap gate; false means the request is over the cap.
    func canApprove(_ state: Data, _ dept: String, request: RequestRef) async throws -> Bool {
        struct Gate: Decodable { let ok: Bool }
        return try decode(Gate.self, try await call(.canApprove, [("state", .raw(state)), ("departmentId", .string(dept)), ("request", request.json)])).ok
    }

    /// The Slots the approval would make impossible to fill (the validator runs in the worker).
    func dayOffUnfillable(_ state: Data, _ dept: String, month: String, request: RequestRef) async throws -> [UnfillableSlotView] {
        try decode([UnfillableSlotView].self, try await call(.dayOffUnfillable, [
            ("state", .raw(state)), ("departmentId", .string(dept)), ("month", .string(month)), ("request", request.json),
        ]))
    }

    // MARK: Preferences

    func upsertPreference(_ state: Data, _ dept: String, draft: PreferenceDraft) async throws -> Result<Data, InputsRefusal> {
        let result = try await recordOp(.upsertPreference, state, dept, .object([("draft", draft.json)]), newIds: draft.id == nil ? 1 : 0)
        if let next = try applied(result) { return .success(next) }
        return .failure(.invalidDate)
    }

    func removePreference(_ state: Data, _ dept: String, id: String) async throws -> Data {
        try await recordOp(.removePreference, state, dept, .object([("id", .string(id))]))
    }

    // MARK: Holidays

    func addHoliday(_ state: Data, _ dept: String, name: String, from: String, to: String) async throws -> Data? {
        let result = try await recordOp(.addHoliday, state, dept, .object([("name", .string(name)), ("from", .string(from)), ("to", .string(to))]))
        return try applied(result)
    }

    /// The edit, resolved by row index while that index still holds the original (206y step 17).
    func editHolidayAt(_ state: Data, _ dept: String, original: HolidayRef, index: Int, prefix: [HolidayRef], name: String, from: String, to: String) async throws -> Data? {
        let result = try await recordOp(.editHolidayAt, state, dept, .object([
            ("original", original.json), ("index", .int(index)), ("prefix", .array(prefix.map { $0.json })),
            ("name", .string(name)), ("from", .string(from)), ("to", .string(to)),
        ]))
        return try applied(result)
    }

    func removeHolidayAt(_ state: Data, _ dept: String, name: String, from: String) async throws -> Data {
        try await recordOp(.removeHolidayAt, state, dept, .object([("name", .string(name)), ("from", .string(from))]))
    }

    func addSaudiHolidays(_ state: Data, _ dept: String, year: Int) async throws -> Data {
        try await recordOp(.addSaudiHolidays, state, dept, .object([("year", .int(year))]))
    }

    // MARK: Deadlines

    /// One deadline; nil clears the field entirely.
    func setDeadline(_ state: Data, _ dept: String, month: String, field: String, value: String?) async throws -> Data {
        try await recordOp(.setDeadline, state, dept, .object([
            ("month", .string(month)), ("field", .string(field)), ("value", value.map { .string($0) } ?? .null),
        ]))
    }

    /// The cap; a refusal is unreadable text and nothing moves.
    func setRequestCap(_ state: Data, _ dept: String, raw: String) async throws -> Result<Data?, InputsRefusal> {
        let result = try await recordOp(.setRequestCap, state, dept, .object([("raw", .string(raw))]))
        if let ok = try JSONText.member("ok", of: result), ok == Data("true".utf8) {
            return .success(try applied(result))
        }
        return .failure(.unreadable)
    }
}
