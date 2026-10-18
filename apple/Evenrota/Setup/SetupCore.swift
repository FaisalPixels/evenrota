// The setup operations through the core (plan 206, DECISIONS §44). Swift
// collects input and shows results; every change to a department is made by
// the web's own shared operations (apps/web/src/features/setup/ops.ts and
// import-doctors/apply.ts) inside the core (apple/core/setup.ts). Nothing
// here builds department JSON: inputs are what the Scheduler typed, and the
// AppState goes in and comes back as raw JSON text.
//
// The two dependencies the operations take come from Swift:
//   - new ids: UUID().uuidString.lowercased(), the format of crypto.randomUUID();
//   - today: the device's local calendar date, yyyy-MM-dd.
import Foundation

/// JSON that Swift sends as an operation's input: what the Scheduler typed or
/// chose, never department data (which travels as `.raw`, byte for byte).
nonisolated indirect enum JSONInput: Sendable, Equatable {
    case string(String)
    case int(Int)
    case bool(Bool)
    case null
    case array([JSONInput])
    case object([(String, JSONInput)])
    case raw(Data)

    static func == (a: JSONInput, b: JSONInput) -> Bool { a.data == b.data }

    var data: Data {
        var out = Data()
        write(into: &out)
        return out
    }

    private func write(into out: inout Data) {
        switch self {
        case .string(let text): out.append(JSONText.quoted(text))
        case .int(let n): out.append(Data(String(n).utf8))
        case .bool(let b): out.append(Data((b ? "true" : "false").utf8))
        case .null: out.append(Data("null".utf8))
        case .raw(let data): out.append(data)
        case .array(let items):
            out.append(UInt8(ascii: "["))
            for (i, item) in items.enumerated() {
                if i > 0 { out.append(UInt8(ascii: ",")) }
                item.write(into: &out)
            }
            out.append(UInt8(ascii: "]"))
        case .object(let members):
            out.append(UInt8(ascii: "{"))
            for (i, (key, value)) in members.enumerated() {
                if i > 0 { out.append(UInt8(ascii: ",")) }
                out.append(JSONText.quoted(key))
                out.append(UInt8(ascii: ":"))
                value.write(into: &out)
            }
            out.append(UInt8(ascii: "}"))
        }
    }

    static func strings(_ values: [String]) -> JSONInput { .array(values.map { .string($0) }) }
    static func ints(_ values: [Int]) -> JSONInput { .array(values.map { .int($0) }) }
}

/// Where new ids come from. The core reports how many it used, so a
/// deterministic sequence advances exactly as the web's `newId()` would.
@MainActor
protocol NewIdSource: AnyObject {
    /// The next `count` ids, not yet used.
    func peek(_ count: Int) -> [String]
    /// The first `used` of the ids last peeked were used.
    func commit(_ used: Int)
}

/// The app's ids: random UUIDs in crypto.randomUUID()'s format (lower case).
@MainActor
final class RandomIds: NewIdSource {
    func peek(_ count: Int) -> [String] { (0..<count).map { _ in UUID().uuidString.lowercased() } }
    func commit(_ used: Int) {}
}

/// Deterministic ids for tests: `id-1`, `id-2`, … in the order they are used.
@MainActor
final class SequenceIds: NewIdSource {
    private(set) var used = 0
    let prefix: String
    init(prefix: String = "id-") { self.prefix = prefix }
    func peek(_ count: Int) -> [String] { (0..<count).map { "\(prefix)\(used + $0 + 1)" } }
    func commit(_ used: Int) { self.used += used }
}

/// "Today" on the device's own calendar, as yyyy-MM-dd. Tests inject the instant and the time zone.
nonisolated struct SetupClock: Sendable {
    /// A fixed instant and time zone (tests); nil means now, in the device's current zone.
    let fixedInstant: Date?
    let fixedZone: TimeZone?

    /// The device's clock and time zone.
    init() {
        fixedInstant = nil
        fixedZone = nil
    }

    /// A fixed instant in a fixed time zone.
    init(instant: Date, timeZone: TimeZone) {
        fixedInstant = instant
        fixedZone = timeZone
    }

    func today() -> String { Self.localDate(fixedInstant ?? Date(), in: fixedZone ?? TimeZone.current) }

    static func localDate(_ instant: Date, in zone: TimeZone) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        let c = calendar.dateComponents([.year, .month, .day], from: instant)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }

    /// The local calendar date of a date picker's value.
    static func isoDate(_ date: Date, in zone: TimeZone = .current) -> String { localDate(date, in: zone) }

    /// A date picker's value for an ISO date: noon on that local day.
    static func date(fromISO text: String, in zone: TimeZone = .current) -> Date? {
        let parts = text.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return nil }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        return calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: 12))
    }
}

/// The doctor form's fields as typed (the web's DoctorFormInput without `initial`):
/// strings for text inputs, "" for blank.
nonisolated struct DoctorFormFields: Equatable, Sendable {
    struct Clinic: Equatable, Sendable { var weekday: Int; var part: String }
    struct ClinicDate: Equatable, Sendable { var date: String; var part: String }
    struct AttachmentDraft: Equatable, Sendable { var consultantId: String; var from: String; var to: String }

    var resident = false
    var name = ""
    var gradeId = ""
    var unitId = ""
    var phone = ""
    var activeFrom = ""
    var activeTo = ""
    var trainingLevel = ""
    /// Nil preserves old callers; the visible form always supplies its draft.
    var contractedFraction: String?
    var orWeekdays: [Int] = []
    var orDates: [String] = []
    var orCancelled: [String] = []
    var clinics: [Clinic] = []
    var clinicDates: [ClinicDate] = []
    var clinicCancelled: [String] = []
    var maxCalls = ""
    var maxWeekends = ""
    var blockedWeekdays: [Int] = []
    var excludedSlotIds: [String] = []
    var attachments: [AttachmentDraft] = []

    var json: JSONInput {
        .object([
            ("resident", .bool(resident)),
            ("name", .string(name)),
            ("gradeId", .string(gradeId)),
            ("unitId", .string(unitId)),
            ("phone", .string(phone)),
            ("activeFrom", .string(activeFrom)),
            ("activeTo", .string(activeTo)),
            ("trainingLevel", .string(trainingLevel)),
            ("sessions", .object([
                ("orWeekdays", .ints(orWeekdays)),
                ("orDates", .strings(orDates)),
                ("orCancelled", .strings(orCancelled)),
                ("clinics", .array(clinics.map { .object([("weekday", .int($0.weekday)), ("part", .string($0.part))]) })),
                ("clinicDates", .array(clinicDates.map { .object([("date", .string($0.date)), ("part", .string($0.part))]) })),
                ("clinicCancelled", .strings(clinicCancelled)),
            ])),
            ("maxCalls", .string(maxCalls)),
            ("maxWeekends", .string(maxWeekends)),
            ("blockedWeekdays", .ints(blockedWeekdays)),
            ("excludedSlotIds", .strings(excludedSlotIds)),
            ("attachments", .array(attachments.map {
                .object([("consultantId", .string($0.consultantId)), ("from", .string($0.from)), ("to", .string($0.to))])
            })),
        ] + (contractedFraction.map { [("contractedFraction", JSONInput.string($0))] } ?? []))
    }
}

/// The doctor import's column choice (the web's DetectedColumns).
nonisolated struct ImportColumns: Codable, Equatable, Sendable {
    var name: Int?
    var grade: Int?
    var level: Int?
    var phone: Int?
    var unit: Int?
    var fte: Int?
    var headerRow: Bool
}

/// One row of the doctor import's review (the web's ImportRow): review state, not department data.
nonisolated struct ImportRow: Codable, Equatable, Sendable {
    var include: Bool
    var name: String
    var gradeId: String?
    var gradeConfidence: String?
    var trainingLevel: Int?
    var phone: String?
    var unitName: String?
    var unitId: String?
    var duplicateOf: String?
    var fte: String?
    var contractedFraction: Double?
    var problems: [String]
}

/// One sheet of a read file.
nonisolated struct ImportSheet: Codable, Equatable, Sendable {
    var grid: [[String]]
    var sheetName: String?
}

/// What the setup screens show for one department (setup.ts `setupView`).
nonisolated struct SetupViewData: Decodable, Equatable, Sendable {
    struct CurrentAttachment: Decodable, Equatable, Sendable {
        let consultantId: String
        let from: String
        let to: String
        let range: String
    }
    let unitLabel: String
    let unitLabelPlural: String
    let unitLabels: [String]
    let presetNotes: [String]
    let presetGradeIds: [String]
    let gradeUsers: [String: [String]]
    let currentAttachments: [String: CurrentAttachment]
    let attachmentRanges: [String]
    /// The set-up checks, already readable (setup.ts `checkProblems`).
    let checkProblems: [String]
}

/// The Slot form's fields as typed (the web's SlotFormInput without `initial`
/// and `otherSlots`): strings for text inputs, "" for blank.
nonisolated struct SlotFormFields: Equatable, Sendable {
    struct HoursDraft: Equatable, Sendable {
        var start = ""
        var hours = ""
        var json: JSONInput { .object([("start", .string(start)), ("hours", .string(hours))]) }
    }

    var name = ""
    var gradeIds: [String] = []
    var weekdayHours = HoursDraft()
    var weekendDifferent = false
    var weekendHours = HoursDraft()
    var holidayDifferent = false
    var holidayHours = HoursDraft()
    var runsOn: [Int] = []
    var balanceGroup = ""
    var burdenClass = ""
    var weekendBlock = false
    var nightFloat = false
    var blockLength = ""
    var restDaysBefore = ""
    var restDaysAfter = ""
    var releasedFromDayWork = true
    var countsAsCall = true
    // Nil keeps old script/caller fields omitted; the visible form always sends the full set.
    var callGapOverride: Bool?
    var callGapMinDays: String?
    var nightCapOverride: Bool?
    var maxConsecutiveNights: String?
    var inheritedCallGap: Double?
    var inheritedNightCap: Double?
    var weekdayCount: String?
    var weekendCountDifferent: Bool?
    var weekendCount: String?
    var holidayCountDifferent: Bool?
    var holidayCount: String?
    struct CyclePhaseDraft: Equatable, Sendable {
        var doctorId = ""
        var line = ""
        var json: JSONInput { .object([("doctorId", .string(doctorId)), ("line", .string(line))]) }
    }
    var cycleEnabled: Bool?
    var cycleAnchorDate: String?
    var cycleOnDays: String?
    var cycleOffDays: String?
    var cyclePhases: [CyclePhaseDraft]?
    var cycleFairnessUnit: String?
    /// Call-type identity (plan 220b): sent like the web form always sends them.
    var presence = "inHouse"
    var tier = "primary"
    /// Empty string means no link, exactly as the web picker's "None" option.
    var primarySlotId = ""

    mutating func seedIdentity(_ slot: DepartmentSnapshot.Slot?) {
        presence = slot?.presence ?? "inHouse"
        tier = slot?.tier ?? "primary"
        primarySlotId = slot?.primarySlotId ?? ""
        if tier == "primary" { primarySlotId = "" }
    }

    mutating func seedCycle(_ cycle: DepartmentSnapshot.Cycle?) {
        cycleEnabled = cycle != nil
        cycleAnchorDate = cycle?.anchorDate ?? ""
        cycleOnDays = cycle.map { String($0.onDays) } ?? ""
        cycleOffDays = cycle.map { String($0.offDays) } ?? ""
        cyclePhases = cycle?.phases.map { .init(doctorId: $0.doctorId, line: String($0.line + 1)) } ?? []
        cycleFairnessUnit = cycle?.fairnessUnit ?? "calls"
    }

    /// Form seeding only. Inheritance and validation stay in the shared core.
    mutating func seedStaffing(_ count: DepartmentSnapshot.StaffingCount?) {
        weekdayCount = String(count?.weekday ?? 1)
        weekendCountDifferent = count?.weekend != nil
        weekendCount = count?.weekend.map(String.init) ?? "1"
        holidayCountDifferent = count?.holiday != nil
        holidayCount = count?.holiday.map(String.init) ?? "1"
    }

    var members: [(String, JSONInput)] {
        var out: [(String, JSONInput)] = [
            ("name", .string(name)),
            ("gradeIds", .strings(gradeIds)),
            ("weekdayHours", weekdayHours.json),
            ("weekendDifferent", .bool(weekendDifferent)),
            ("weekendHours", weekendHours.json),
            ("holidayDifferent", .bool(holidayDifferent)),
            ("holidayHours", holidayHours.json),
            ("runsOn", .ints(runsOn)),
            ("balanceGroup", .string(balanceGroup)),
            ("burdenClass", .string(burdenClass)),
            ("weekendBlock", .bool(weekendBlock)),
            ("nightFloat", .bool(nightFloat)),
            ("blockLength", .string(blockLength)),
            ("restDaysBefore", .string(restDaysBefore)),
            ("restDaysAfter", .string(restDaysAfter)),
            ("releasedFromDayWork", .bool(releasedFromDayWork)),
            ("countsAsCall", .bool(countsAsCall)),
        ]
        if let callGapOverride { out.append(("callGapOverride", .bool(callGapOverride))) }
        if let callGapMinDays { out.append(("callGapMinDays", .string(callGapMinDays))) }
        if let nightCapOverride { out.append(("nightCapOverride", .bool(nightCapOverride))) }
        if let maxConsecutiveNights { out.append(("maxConsecutiveNights", .string(maxConsecutiveNights))) }
        if let inheritedCallGap { out.append(("inheritedCallGap", SetupNumber.json(inheritedCallGap))) }
        if let inheritedNightCap { out.append(("inheritedNightCap", SetupNumber.json(inheritedNightCap))) }
        if let weekdayCount { out.append(("weekdayCount", .string(weekdayCount))) }
        if let weekendCountDifferent { out.append(("weekendCountDifferent", .bool(weekendCountDifferent))) }
        if let weekendCount { out.append(("weekendCount", .string(weekendCount))) }
        if let holidayCountDifferent { out.append(("holidayCountDifferent", .bool(holidayCountDifferent))) }
        if let holidayCount { out.append(("holidayCount", .string(holidayCount))) }
        if let cycleEnabled { out.append(("cycleEnabled", .bool(cycleEnabled))) }
        if let cycleAnchorDate { out.append(("cycleAnchorDate", .string(cycleAnchorDate))) }
        if let cycleOnDays { out.append(("cycleOnDays", .string(cycleOnDays))) }
        if let cycleOffDays { out.append(("cycleOffDays", .string(cycleOffDays))) }
        if let cyclePhases { out.append(("cyclePhases", .array(cyclePhases.map(\.json)))) }
        if let cycleFairnessUnit { out.append(("cycleFairnessUnit", .string(cycleFairnessUnit))) }
        out.append(("presence", .string(presence)))
        out.append(("tier", .string(tier)))
        out.append(("primarySlotId", .string(primarySlotId)))
        return out
    }

    var json: JSONInput { .object(members) }
}

/// One entry of the "Start from a template" menu (setup.ts `templateSlots`).
nonisolated struct SlotTemplate: Decodable, Equatable, Sendable {
    let id: String
    let name: String
}

/// One row of the rules catalogue (setup.ts `rulesCatalog`).
nonisolated struct RuleCatalogEntry: Decodable, Equatable, Sendable {
    let id: String
    let title: String
    let description: String
    let structural: Bool
}

/// One rule-pack card (setup.ts `rulePacks`, plan 222b): display fields only.
/// Provision text and the preview rows travel through `rulePackDiff`.
nonisolated struct RulePackCard: Decodable, Equatable, Sendable {
    let id: String
    let version: Int
    let published: String
    let jurisdiction: String
    let scope: String
    let effectiveFrom: String
    let effectiveTo: String?
    let base: String?
    let sourceTitle: String
    let sourceUrl: String
    let sourceLocator: String?
}

/// One preview row (setup.ts `rulePackDiff`, plan 222b), flattened so the
/// screens stay presentational. `currentText`/`packText` arrive formatted.
nonisolated struct PackDiffRow: Decodable, Equatable, Sendable {
    let packId: String
    let version: Int
    let provisionId: String
    let label: String
    let kind: String
    let rowKind: String
    let rule: String?
    let status: String?
    let currentText: String
    let packText: String
    let note: String?
    let reason: String?
    let citationTitle: String
    let citationUrl: String
    let citationLocator: String?
}

/// One Call of the Opening Balance window.
nonisolated struct OpeningCall: Decodable, Equatable, Sendable {
    let date: String
    let slotId: String
    let doctorId: String
}

/// One year-to-date totals row.
nonisolated struct OpeningTotal: Decodable, Equatable, Sendable {
    let doctorId: String
    let total: Double
    let weekend: Double
    let holiday: Double
}

/// One doctor who worked a Holiday last year.
nonisolated struct HolidayWorked: Decodable, Equatable, Sendable {
    let doctorId: String
    let holidayName: String
    let year: Int
}

/// Everything the Opening Balance step reads (setup.ts `openingBalanceView`).
nonisolated struct OpeningBalanceView: Decodable, Equatable, Sendable {
    struct ViewSlot: Decodable, Equatable, Sendable {
        let id: String
        let name: String
        let doctorIds: [String]
    }
    struct ViewDoctor: Decodable, Equatable, Sendable {
        let id: String
        let name: String
    }
    struct ListCell: Decodable, Equatable, Sendable {
        let date: String
        let slotId: String
        let holders: [OpeningCall]
        let required: Int
        let canAdd: Bool
        let doctorIds: [String]
    }
    let listCells: [ListCell]
    let firstMonth: String?
    let dates: [String]
    let previousMonth: String?
    let imported: Bool
    let importedCalls: [OpeningCall]
    let slots: [ViewSlot]
    let totalsDoctors: [ViewDoctor]
    let holidayNames: [String]
    let carryOver: Bool
    let trainingYearStart: String?
    let resolved: Bool
    let skipped: Bool
    let cells: [OpeningCall]
    let totals: [OpeningTotal]
    let holidaysWorked: [HolidayWorked]
}

nonisolated enum DoctorFormError: String, Error, Equatable, Sendable {
    case nameRequired, gradeRequired, fte
}

/// Which Call Hours groups a refused Slot form misfilled.
nonisolated struct SlotFormGroups: Decodable, Equatable, Sendable {
    var weekday = false
    var weekend = false
    var holiday = false
}

nonisolated enum SlotFormError: Error, Equatable, Sendable {
    case nameRequired, nameTaken, gradesRequired
    case hours(SlotFormGroups)
    case times(SlotFormGroups)
    case counts(SlotFormGroups)
    case rulesOverride
    case cycle(String)
    case link
}

/// The setup operations, through the core.
@MainActor
final class SetupCore {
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

    /// One setup request. `newIds` is how many new ids it may need; the core says how many it used.
    func call(_ kind: EngineKind, _ members: [(String, JSONInput)], newIds: Int = 0) async throws -> Data {
        let offered = ids.peek(newIds)
        let payload = JSONInput.object(members + [("deps", .object([("ids", .strings(offered)), ("today", .string(clock.today()))]))])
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

    private func decode<T: Decodable>(_ type: T.Type, _ data: Data) throws -> T {
        do { return try JSONDecoder().decode(type, from: data) } catch { throw EngineError.badReply(String(describing: error)) }
    }

    // MARK: Departments

    /// A new department from a Preset (the web's createDepartment): appended and made active.
    func createDepartment(_ state: Data, name: String, presetId: String) async throws -> Data {
        let record = try await call(.newDepartmentRecord, [("name", .string(name)), ("presetId", .string(presetId))], newIds: 1)
        return try await call(.addDepartment, [("state", .raw(state)), ("record", .raw(record))])
    }

    /// "Try a sample department" (the web's HomePage): appended and made active.
    func addSampleDepartment(_ state: Data) async throws -> Data {
        let record = try await call(.sampleDepartmentRecord, [], newIds: 1)
        return try await call(.addDepartment, [("state", .raw(state)), ("record", .raw(record))])
    }

    // MARK: Step 1, the Department

    func setDepartmentName(_ state: Data, _ dept: String, name: String) async throws -> Data {
        try await recordOp(.setDepartmentName, state, dept, .object([("name", .string(name))]))
    }

    func setWeekendDays(_ state: Data, _ dept: String, weekendDays: [Int]) async throws -> Data {
        try await recordOp(.setWeekendDays, state, dept, .object([("weekendDays", .ints(weekendDays))]))
    }

    /// The department's late-finish clock threshold (plan 221); nil clears it.
    func setLateFinishAfter(_ state: Data, _ dept: String, value: String?) async throws -> Data {
        try await recordOp(.setLateFinishAfter, state, dept, .object([("value", value.map(JSONInput.string) ?? .null)]))
    }

    /// One burden-class weight (plan 221); nil removes the class.
    func setBurdenWeight(_ state: Data, _ dept: String, name: String, value: Double?) async throws -> Data {
        try await recordOp(.setBurdenWeight, state, dept, .object([("name", .string(name)), ("value", value.map(SetupNumber.json) ?? .null)]))
    }

    func sessionHoursInputProblem(_ raw: String) async throws -> String? {
        try decode(String?.self, try await call(.sessionHoursInputProblem, [("raw", .string(raw))]))
    }

    func setSessionHours(_ state: Data, _ dept: String, key: String, raw: String) async throws -> Data {
        try await recordOp(.setSessionHours, state, dept, .object([("key", .string(key)), ("raw", .string(raw))]))
    }

    func setTrainingYearStartMonth(_ state: Data, _ dept: String, month: Int) async throws -> Data {
        try await recordOp(.setTrainingYearStartMonth, state, dept, .object([("month", .int(month))]))
    }

    func setUnitLabel(_ state: Data, _ dept: String, unitLabel: String) async throws -> Data {
        try await recordOp(.setUnitLabel, state, dept, .object([("unitLabel", .string(unitLabel))]))
    }

    func addGrade(_ state: Data, _ dept: String, name: String) async throws -> Data {
        try await recordOp(.addGrade, state, dept, .object([("name", .string(name))]), newIds: 1)
    }

    func renameGrade(_ state: Data, _ dept: String, gradeId: String, name: String) async throws -> Data {
        try await recordOp(.renameGrade, state, dept, .object([("gradeId", .string(gradeId)), ("name", .string(name))]))
    }

    func setGradeResident(_ state: Data, _ dept: String, gradeId: String, isResident: Bool) async throws -> Data {
        try await recordOp(.setGradeResident, state, dept, .object([("gradeId", .string(gradeId)), ("isResident", .bool(isResident))]))
    }

    func removeGrade(_ state: Data, _ dept: String, gradeId: String) async throws -> Data {
        try await recordOp(.removeGrade, state, dept, .object([("gradeId", .string(gradeId))]))
    }

    func reapplyPreset(_ state: Data, _ dept: String) async throws -> Data {
        try await recordOp(.reapplyPreset, state, dept)
    }

    // MARK: Step 2, Units and consultants; step 3, residents

    func addUnit(_ state: Data, _ dept: String) async throws -> Data {
        try await recordOp(.addUnit, state, dept, newIds: 1)
    }

    func renameUnit(_ state: Data, _ dept: String, unitId: String, name: String) async throws -> Data {
        try await recordOp(.renameUnit, state, dept, .object([("unitId", .string(unitId)), ("name", .string(name))]))
    }

    func removeUnit(_ state: Data, _ dept: String, unitId: String) async throws -> Data {
        try await recordOp(.removeUnit, state, dept, .object([("unitId", .string(unitId))]))
    }

    func deleteDoctor(_ state: Data, _ dept: String, doctorId: String) async throws -> Data {
        try await recordOp(.deleteDoctor, state, dept, .object([("doctorId", .string(doctorId))]))
    }

    /// The doctor form's save, as the web's PeopleStep (consultants: upsertDoctor)
    /// and ResidentsStep (residents: upsertResident) do it: doctorFromForm, then
    /// the upsert with the doctor and Attachments it returned, byte for byte.
    func saveDoctor(_ state: Data, _ dept: String, doctorId: String?, form: DoctorFormFields) async throws -> Result<Data, DoctorFormError> {
        let result = try await call(.doctorFromForm, [
            ("state", .raw(state)), ("departmentId", .string(dept)),
            ("doctorId", doctorId.map { .string($0) } ?? .null), ("form", form.json),
        ], newIds: doctorId == nil ? 1 : 0)
        guard let ok = try JSONText.member("ok", of: result), ok == Data("true".utf8),
              let doctor = try JSONText.member("doctor", of: result),
              let attachments = try JSONText.member("attachments", of: result) else {
            let error = try JSONText.member("error", of: result).flatMap { try? JSONDecoder().decode(String.self, from: $0) }
            return .failure(DoctorFormError(rawValue: error ?? "") ?? .nameRequired)
        }
        if form.resident {
            return .success(try await recordOp(.upsertResident, state, dept, .object([("doctor", .raw(doctor)), ("attachments", .raw(attachments))])))
        }
        return .success(try await recordOp(.upsertDoctor, state, dept, .object([("doctor", .raw(doctor))])))
    }

    // MARK: Step 4, Slots and Call Hours; the Academic Day

    func addTemplateSlots(_ state: Data, _ dept: String, templateId: String) async throws -> Data {
        try await recordOp(.addTemplateSlots, state, dept, .object([("templateId", .string(templateId))]), newIds: 2)
    }

    func moveSlot(_ state: Data, _ dept: String, index: Int, delta: Int) async throws -> Data {
        try await recordOp(.moveSlot, state, dept, .object([("index", .int(index)), ("delta", .int(delta))]))
    }

    func removeSlot(_ state: Data, _ dept: String, slotId: String) async throws -> Data {
        try await recordOp(.removeSlot, state, dept, .object([("slotId", .string(slotId))]))
    }

    /// Read-only calendar rows computed by the shared TypeScript cycle grid.
    nonisolated struct CyclePreviewSegment: Decodable, Equatable, Sendable {
        let line: Int
        let start: String
        let end: String
    }

    func cyclePreview(_ state: Data, _ dept: String, slotId: String?, form: SlotFormFields) async throws -> [CyclePreviewSegment] {
        let result = try await call(.cyclePreview, [("state", .raw(state)), ("departmentId", .string(dept)),
            ("slotId", slotId.map { .string($0) } ?? .null)] + form.members)
        return try JSONDecoder().decode([CyclePreviewSegment].self, from: result)
    }

    /// The Slot form's save, as SlotsStep and SlotForm do it: slotFromForm,
    /// then the upsert with the Slot it returned, byte for byte. A new Slot
    /// peeks one id; a re-edit peeks none. A refusal carries which groups it
    /// misfilled, as the web form's badHours and badTimes do.
    func saveSlot(_ state: Data, _ dept: String, slotId: String?, form: SlotFormFields) async throws -> Result<Data, SlotFormError> {
        let result = try await call(.slotFromForm, [
            ("state", .raw(state)), ("departmentId", .string(dept)),
            ("slotId", slotId.map { .string($0) } ?? .null),
        ] + form.members, newIds: slotId == nil ? 1 : 0)
        guard let ok = try JSONText.member("ok", of: result), ok == Data("true".utf8),
              let slot = try JSONText.member("slot", of: result) else {
            let error = try JSONText.member("error", of: result).flatMap { try? JSONDecoder().decode(String.self, from: $0) }
            switch error {
            case "nameTaken": return .failure(.nameTaken)
            case "gradesRequired": return .failure(.gradesRequired)
            case "hours":
                let bad = try JSONText.member("badHours", of: result).flatMap { try? JSONDecoder().decode(SlotFormGroups.self, from: $0) }
                return .failure(.hours(bad ?? SlotFormGroups()))
            case "cycle":
                let reason = try JSONText.member("reason", of: result).flatMap { try? JSONDecoder().decode(String.self, from: $0) } ?? "phases"
                return .failure(.cycle(reason))
            case "rules-override": return .failure(.rulesOverride)
            case "link": return .failure(.link)
            case "counts":
                let bad = try JSONText.member("badCounts", of: result).flatMap { try? JSONDecoder().decode(SlotFormGroups.self, from: $0) }
                return .failure(.counts(bad ?? SlotFormGroups()))
            case "times":
                let bad = try JSONText.member("badTimes", of: result).flatMap { try? JSONDecoder().decode(SlotFormGroups.self, from: $0) }
                return .failure(.times(bad ?? SlotFormGroups()))
            default: return .failure(.nameRequired)
            }
        }
        return .success(try await recordOp(.upsertSlot, state, dept, .object([("slot", .raw(slot))])))
    }

    func setAcademicDayEnabled(_ state: Data, _ dept: String, on: Bool) async throws -> Data {
        try await recordOp(.setAcademicDayEnabled, state, dept, .object([("on", .bool(on))]))
    }

    func patchAcademicDay(_ state: Data, _ dept: String, change: JSONInput) async throws -> Data {
        try await recordOp(.patchAcademicDay, state, dept, .object([("change", change)]))
    }

    func setAcademicGradeReleased(_ state: Data, _ dept: String, gradeId: String, on: Bool) async throws -> Data {
        try await recordOp(.setAcademicGradeReleased, state, dept, .object([("gradeId", .string(gradeId)), ("on", .bool(on))]))
    }

    func addAcademicDoctor(_ state: Data, _ dept: String, list: String, doctorId: String) async throws -> Data {
        try await recordOp(.addAcademicDoctor, state, dept, .object([("list", .string(list)), ("doctorId", .string(doctorId))]))
    }

    func removeAcademicDoctor(_ state: Data, _ dept: String, list: String, doctorId: String) async throws -> Data {
        try await recordOp(.removeAcademicDoctor, state, dept, .object([("list", .string(list)), ("doctorId", .string(doctorId))]))
    }

    // MARK: Step 5, Rules

    func patchRule(_ state: Data, _ dept: String, id: String, change: JSONInput) async throws -> Data {
        try await recordOp(.patchRule, state, dept, .object([("id", .string(id)), ("change", change)]))
    }

    /// A Grade's monthly limit, or nil to clear it.
    func setRuleGradeLimit(_ state: Data, _ dept: String, rule: String, gradeId: String, value: Double?) async throws -> Data {
        let json: JSONInput = value.map(SetupNumber.json) ?? .null
        return try await recordOp(.setRuleGradeLimit, state, dept, .object([("rule", .string(rule)), ("gradeId", .string(gradeId)), ("value", json)]))
    }

    /// A Training Level's monthly Call limit, or nil to clear it.
    func setTrainingLevelLimit(_ state: Data, _ dept: String, key: String, value: Double?) async throws -> Data {
        let json: JSONInput = value.map(SetupNumber.json) ?? .null
        return try await recordOp(.setTrainingLevelLimit, state, dept, .object([("key", .string(key)), ("value", json)]))
    }

    func setClinicPostCallPart(_ state: Data, _ dept: String, part: String, on: Bool) async throws -> Data {
        try await recordOp(.setClinicPostCallPart, state, dept, .object([("part", .string(part)), ("on", .bool(on))]))
    }

    func resetRulesToPreset(_ state: Data, _ dept: String) async throws -> Data {
        try await recordOp(.resetRulesToPreset, state, dept)
    }

    /// Applies a rule pack after the Scheduler's explicit preview + Apply
    /// (plan 222b): the shared `applyRulePack` operation writes the settings
    /// and the provenance in one record operation.
    func applyRulePack(_ state: Data, _ dept: String, packId: String) async throws -> Data {
        try await recordOp(.applyRulePack, state, dept, .object([("packId", .string(packId))]))
    }

    // MARK: Step 6, the Opening Balance

    func ensureFirstMonth(_ state: Data, _ dept: String) async throws -> Data {
        try await recordOp(.ensureFirstMonth, state, dept)
    }

    /// The first month, or nil to clear it (a cleared field stays cleared).
    func setFirstMonth(_ state: Data, _ dept: String, month: String?) async throws -> Data {
        try await recordOp(.setFirstMonth, state, dept, .object([("month", month.map { .string($0) } ?? .null)]))
    }

    /// One required Opening Balance cell; an empty doctor clears it.
    func setOpeningCell(_ state: Data, _ dept: String, date: String, slotId: String, doctorId: String, replaceDoctorId: String? = nil, mode: String? = nil) async throws -> Data {
        var input: [(String, JSONInput)] = [("date", .string(date)), ("slotId", .string(slotId)), ("doctorId", .string(doctorId))]
        if let replaceDoctorId { input.append(("replaceDoctorId", .string(replaceDoctorId))) }
        if let mode { input.append(("mode", .string(mode))) }
        return try await recordOp(.setOpeningCell, state, dept, .object(input))
    }

    /// One year-to-date total, as typed.
    func setOpeningTotal(_ state: Data, _ dept: String, doctorId: String, field: String, raw: String) async throws -> Data {
        try await recordOp(.setOpeningTotal, state, dept, .object([("doctorId", .string(doctorId)), ("field", .string(field)), ("raw", .string(raw))]))
    }

    func setHolidayWorked(_ state: Data, _ dept: String, holidayName: String, doctorId: String, on: Bool) async throws -> Data {
        try await recordOp(.setHolidayWorked, state, dept, .object([("holidayName", .string(holidayName)), ("doctorId", .string(doctorId)), ("on", .bool(on))]))
    }

    func skipOpeningBalance(_ state: Data, _ dept: String) async throws -> Data {
        try await recordOp(.skipOpeningBalance, state, dept)
    }

    func completeSetup(_ state: Data, _ dept: String) async throws -> Data {
        try await recordOp(.completeSetup, state, dept)
    }

    // MARK: Read-only helpers

    func setupView(_ state: Data, _ dept: String) async throws -> SetupViewData {
        try decode(SetupViewData.self, try await call(.setupView, [("state", .raw(state)), ("departmentId", .string(dept))]))
    }

    /// The "Start from a template" menu's entries.
    func templateSlots() async throws -> [SlotTemplate] {
        try decode([SlotTemplate].self, try await call(.templateSlots, []))
    }

    /// A Call Hours group's end time, from the web's own arithmetic.
    func callHoursEnd(start: String, hours: Double) async throws -> (time: String, nextDay: Bool) {
        struct End: Decodable { let time: String; let nextDay: Bool }
        let end = try decode(End.self, try await call(.callHoursEnd, [("start", .string(start)), ("hours", SetupNumber.json(hours))]))
        return (end.time, end.nextDay)
    }

    /// Whether the Call ends after midnight, creating a Post-call Day.
    func createsPostCallDay(start: String, hours: Double) async throws -> Bool {
        try decode(Bool.self, try await call(.createsPostCallDay, [("start", .string(start)), ("hours", SetupNumber.json(hours))]))
    }

    /// The seventeen configurable rules.
    func rulesCatalog() async throws -> [RuleCatalogEntry] {
        try decode([RuleCatalogEntry].self, try await call(.rulesCatalog, []))
    }

    /// The four rule packs' cards (plan 222b).
    func rulePacks() async throws -> [RulePackCard] {
        try decode([RulePackCard].self, try await call(.rulePacks, []))
    }

    /// One pack's preview rows against the department's stored rules.
    func rulePackDiff(_ state: Data, _ dept: String, packId: String) async throws -> [PackDiffRow] {
        try decode([PackDiffRow].self, try await call(.rulePackDiff, [
            ("state", .raw(state)), ("departmentId", .string(dept)), ("packId", .string(packId)),
        ]))
    }

    /// A rule's Grade list after ticking or unticking one Grade, in
    /// department order — or nil when it is exactly the resident Grades.
    func gradeSelection(grades: [(id: String, name: String, isResident: Bool)], selected: [String]?, gradeId: String, on: Bool) async throws -> [String]? {
        let gradesJSON = JSONInput.array(grades.map { .object([("id", .string($0.id)), ("name", .string($0.name)), ("isResident", .bool($0.isResident))]) })
        let selectedJSON: JSONInput = selected.map { .strings($0) } ?? .null
        return try decode([String]?.self, try await call(.gradeSelection, [
            ("grades", gradesJSON), ("selected", selectedJSON), ("gradeId", .string(gradeId)), ("on", .bool(on)),
        ]))
    }

    /// Everything the Opening Balance step reads.
    func openingBalanceView(_ state: Data, _ dept: String) async throws -> OpeningBalanceView {
        try decode(OpeningBalanceView.self, try await call(.openingBalanceView, [("state", .raw(state)), ("departmentId", .string(dept))]))
    }

    func currentAttachment(_ state: Data, _ dept: String, residentId: String) async throws -> Data {
        try await call(.currentAttachment, [("state", .raw(state)), ("departmentId", .string(dept)), ("residentId", .string(residentId))])
    }

    func dateRange(from: String, to: String) async throws -> String {
        try decode(String.self, try await call(.dateRange, [("from", .string(from)), ("to", .string(to))]))
    }

    /// "This month" and "This quarter" for the Attachment quick-fill (dates.ts), on today's local date.
    func thisMonthRange() async throws -> (from: String, to: String) {
        let range = try decode([String: String].self, try await call(.thisMonthRange, []))
        return (range["from"] ?? "", range["to"] ?? "")
    }

    func thisQuarterRange() async throws -> (from: String, to: String) {
        let range = try decode([String: String].self, try await call(.thisQuarterRange, []))
        return (range["from"] ?? "", range["to"] ?? "")
    }

    func inheritedSummary(_ state: Data, _ dept: String, consultantId: String, from: String, to: String) async throws -> String {
        try decode(String.self, try await call(.inheritedSummary, [
            ("state", .raw(state)), ("departmentId", .string(dept)),
            ("consultantId", .string(consultantId)), ("from", .string(from)), ("to", .string(to)),
        ]))
    }

    // MARK: The doctor import

    /// A picked file: .csv, .txt or .xlsx, one entry per sheet.
    func readTableFile(name: String, bytes: Data) async throws -> [ImportSheet] {
        try await readTableFile(name: name, base64: bytes.base64EncodedString())
    }

    /// The same file, read and encoded off the main actor (ImportDoctorsSheet.read, finding F4).
    func readTableFile(name: String, base64 bytes: String) async throws -> [ImportSheet] {
        try decode([ImportSheet].self, try await call(.readTableFile, [("name", .string(name)), ("bytes", .string(bytes))]))
    }

    func readPastedText(_ text: String) async throws -> [[String]] {
        try decode([[String]].self, try await call(.readPastedText, [("text", .string(text))]))
    }

    func detectColumns(header: [String]) async throws -> ImportColumns {
        try decode(ImportColumns.self, try await call(.detectColumns, [("header", .strings(header))]))
    }

    func buildRows(_ state: Data, _ dept: String, grid: [[String]], columns: ImportColumns) async throws -> [ImportRow] {
        let columnsJSON = try JSONEncoder().encode(columns)
        let gridJSON = JSONInput.array(grid.map { .strings($0) })
        return try decode([ImportRow].self, try await call(.buildRows, [
            ("state", .raw(state)), ("departmentId", .string(dept)), ("grid", gridJSON), ("columns", .raw(columnsJSON)),
        ]))
    }

    /// The review's summary: doctors to be added and new Units.
    func importSummary(_ rows: [ImportRow]) async throws -> (doctors: Int, newUnits: Int) {
        let summary = try decode([String: Int].self, try await call(.importSummary, [("rows", .raw(try JSONEncoder().encode(rows)))]))
        return (summary["doctors"] ?? 0, summary["newUnits"] ?? 0)
    }

    /// Confirm: the included rows become doctors (and their new Units).
    func applyDoctorImport(_ state: Data, _ dept: String, rows: [ImportRow]) async throws -> Data {
        try await recordOp(.applyDoctorImport, state, dept, .object([("rows", .raw(try JSONEncoder().encode(rows)))]), newIds: rows.count * 2)
    }
}
