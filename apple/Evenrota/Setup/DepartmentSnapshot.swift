// What the setup screens read from the active department (plan 206): a
// read-only view of the raw JSON, built with JSONSerialization. It is never
// written back; every change goes through SetupCore (the web's operations),
// so no field is lost or reordered by Swift (ADR 0002: no Codable domain model).
import Foundation

nonisolated struct DepartmentSnapshot: Equatable, Sendable {
    struct Grade: Equatable, Sendable, Identifiable { let id: String; let name: String; let isResident: Bool }
    struct Unit: Equatable, Sendable, Identifiable { let id: String; let name: String }
    struct CallHours: Equatable, Sendable { let start: String; let hours: Double }
    struct NightFloat: Equatable, Sendable {
        let blockLength: Int?
        let restDaysBefore: Int?
        let restDaysAfter: Int?
        let releasedFromDayWork: Bool?
    }
    struct Cycle: Equatable, Sendable {
        struct Phase: Equatable, Sendable { let doctorId: String; let line: Int }
        let anchorDate: String
        let onDays: Int
        let offDays: Int
        let phases: [Phase]
        let fairnessUnit: String?
    }
    struct StaffingCount: Equatable, Sendable { let weekday: Int; let weekend: Int?; let holiday: Int? }
    struct Slot: Equatable, Sendable, Identifiable {
        let id: String
        let name: String
        /// Call-type identity (plan 220b); nil is the default (in-house primary, no link).
        let presence: String?
        let tier: String?
        let primarySlotId: String?
        let gradeIds: [String]
        let weekdayHours: CallHours
        let weekendHours: CallHours?
        let holidayHours: CallHours?
        /// Nil means every day.
        let weekdays: [Int]?
        let balanceGroup: String?
        /// The 221 burden class tag: accounting identity only.
        let burdenClass: String?
        let weekendBlock: Bool
        let cycle: Cycle?
        let nightFloat: NightFloat?
        /// Nil means the default (true, except Night Float Slots, which default to false).
        let countsAsCall: Bool?
        let callGapMinDays: Int?
        let maxConsecutiveNights: Int?
        let count: StaffingCount?
    }
    struct AcademicDay: Equatable, Sendable {
        let weekday: Int
        let start: String
        let end: String
        /// Nil means every resident Grade.
        let releasedGradeIds: [String]?
        let alsoReleased: [String]
        let notReleased: [String]
        let noCallDayBefore: Bool
    }
    /// One rule's settings. Members the rule does not have stay nil, so an
    /// emptied limit reads as nil exactly as the JSON omits it.
    struct Rule: Equatable, Sendable {
        let id: String
        let strength: String?
        let weight: Double?
        let source: String?
        let max: Double?
        let restHoursAfter: Double?
        let longShiftHours: Double?
        let windowHours: Double?
        let mode: String?
        let minDays: Double?
        let hours: Double?
        let preferredGapDays: Double?
        let maxAverage: Double?
        let windowDays: Double?
        let defaultLimit: Double?
        let byGrade: [String: Double]?
        let byTrainingLevel: [String: Double]?
        let parts: [String]?
        let gradeIds: [String]?
        let carryOver: Bool?
        let total: Double?
        let weekend: Double?
        let holiday: Double?
        /// The 221 measure weights and unit; nil means the key is absent.
        let night: Double?
        let lateFinish: Double?
        let home: Double?
        let backup: Double?
        let burdenWeights: [String: Double]?
        let weekendUnit: String?

        /// One 221 static measure weight by its rules key, for the fairness row's fields.
        func value(forMeasure key: String) -> Double? {
            switch key {
            case "night": return night
            case "lateFinish": return lateFinish
            case "home": return home
            case "backup": return backup
            default: return nil
            }
        }
    }
    struct Attachment: Equatable, Sendable { let residentId: String; let consultantId: String; let from: String; let to: String }
    /// An explicitly applied rule pack (plan 222b): the exact version, when
    /// it was applied, any later manual change, and the provisions left out.
    struct PackProvenance: Equatable, Sendable {
        let id: String
        let version: Int
        let appliedAt: String
        let modifiedAt: String?
        let pending: [String]
    }
    struct Clinic: Equatable, Sendable { let weekday: Int; let part: String }
    struct ClinicDate: Equatable, Sendable { let date: String; let part: String }

    struct Doctor: Equatable, Sendable, Identifiable {
        let id: String
        let name: String
        let gradeId: String
        let unitId: String?
        let phone: String?
        let activeFrom: String?
        let activeTo: String?
        let trainingLevel: Int?
        let contractedFraction: Double?
        let orWeekdays: [Int]
        let orDates: [String]
        let orCancelled: [String]
        let clinics: [Clinic]
        let clinicDates: [ClinicDate]
        let clinicCancelled: [String]
        let maxCallsPerMonth: Int?
        let maxWeekendsPerMonth: Int?
        let blockedWeekdays: [Int]
        let excludedSlotIds: [String]
    }

    let id: String
    let name: String
    let presetId: String
    let rulePack: PackProvenance?
    let unitLabel: String
    let weekendDays: [Int]
    /// The 221 late-finish clock threshold; nil means the key is absent.
    let lateFinishAfter: String?
    let trainingYearStartMonth: Int
    let grades: [Grade]
    let units: [Unit]
    let doctors: [Doctor]
    let attachments: [Attachment]
    let slots: [Slot]
    let academicDay: AcademicDay?
    let rules: [String: Rule]
    let sessionHours: [String: Double]

    /// The active department of an AppState, or nil when there is none.
    static func active(in state: Data) -> DepartmentSnapshot? {
        guard let root = try? JSONSerialization.jsonObject(with: state) as? [String: Any],
              let activeId = root["activeDepartmentId"] as? String,
              let records = root["departments"] as? [[String: Any]],
              let record = records.first(where: { ($0["department"] as? [String: Any])?["id"] as? String == activeId }),
              let dept = record["department"] as? [String: Any] else { return nil }
        return DepartmentSnapshot(record: record, dept: dept)
    }

    /// How many departments the state holds.
    static func departmentCount(in state: Data) -> Int {
        ((try? JSONSerialization.jsonObject(with: state) as? [String: Any])?["departments"] as? [Any])?.count ?? 0
    }

    private init(record: [String: Any], dept: [String: Any]) {
        id = dept["id"] as? String ?? ""
        name = dept["name"] as? String ?? ""
        presetId = record["presetId"] as? String ?? ""
        if let pack = record["rulePack"] as? [String: Any],
           let packId = pack["id"] as? String,
           let version = (pack["version"] as? NSNumber)?.intValue,
           let appliedAt = pack["appliedAt"] as? String {
            rulePack = PackProvenance(
                id: packId,
                version: version,
                appliedAt: appliedAt,
                modifiedAt: pack["modifiedAt"] as? String,
                pending: pack["pending"] as? [String] ?? []
            )
        } else {
            rulePack = nil
        }
        unitLabel = record["unitLabel"] as? String ?? "Unit"
        weekendDays = Self.ints(dept["weekendDays"])
        lateFinishAfter = dept["lateFinishAfter"] as? String
        trainingYearStartMonth = (dept["trainingYearStartMonth"] as? NSNumber)?.intValue ?? 1
        grades = Self.objects(dept["grades"]).map {
            Grade(id: $0["id"] as? String ?? "", name: $0["name"] as? String ?? "", isResident: ($0["isResident"] as? NSNumber)?.boolValue ?? false)
        }
        units = Self.objects(dept["units"]).map { Unit(id: $0["id"] as? String ?? "", name: $0["name"] as? String ?? "") }
        slots = Self.objects(dept["slots"]).map { Self.slot($0) }
        academicDay = (dept["academicDay"] as? [String: Any]).map { Self.academicDay($0) }
        var parsedRules: [String: Rule] = [:]
        for (id, value) in (dept["rules"] as? [String: Any] ?? [:]) {
            if let obj = value as? [String: Any] { parsedRules[id] = Self.rule(id: id, obj) }
        }
        rules = parsedRules
        sessionHours = Self.numberMap(dept["sessionHours"]) ?? [:]
        attachments = Self.objects(dept["attachments"]).map {
            Attachment(residentId: $0["residentId"] as? String ?? "", consultantId: $0["consultantId"] as? String ?? "",
                       from: $0["from"] as? String ?? "", to: $0["to"] as? String ?? "")
        }
        doctors = Self.objects(dept["doctors"]).map { doc in
            let sessions = doc["sessions"] as? [String: Any] ?? [:]
            let exception = doc["exception"] as? [String: Any] ?? [:]
            return Doctor(
                id: doc["id"] as? String ?? "",
                name: doc["name"] as? String ?? "",
                gradeId: doc["gradeId"] as? String ?? "",
                unitId: doc["unitId"] as? String,
                phone: doc["phone"] as? String,
                activeFrom: doc["activeFrom"] as? String,
                activeTo: doc["activeTo"] as? String,
                trainingLevel: (doc["trainingLevel"] as? NSNumber)?.intValue,
                contractedFraction: Self.num(doc["contractedFraction"]),
                orWeekdays: Self.ints(sessions["orWeekdays"]),
                orDates: sessions["orDates"] as? [String] ?? [],
                orCancelled: sessions["orCancelled"] as? [String] ?? [],
                clinics: Self.objects(sessions["clinics"]).map { Clinic(weekday: ($0["weekday"] as? NSNumber)?.intValue ?? 0, part: $0["part"] as? String ?? "am") },
                clinicDates: Self.objects(sessions["clinicDates"]).map { ClinicDate(date: $0["date"] as? String ?? "", part: $0["part"] as? String ?? "am") },
                clinicCancelled: sessions["clinicCancelled"] as? [String] ?? [],
                maxCallsPerMonth: (exception["maxCallsPerMonth"] as? NSNumber)?.intValue,
                maxWeekendsPerMonth: (exception["maxWeekendsPerMonth"] as? NSNumber)?.intValue,
                blockedWeekdays: Self.ints(exception["blockedWeekdays"]),
                excludedSlotIds: exception["excludedSlotIds"] as? [String] ?? []
            )
        }
    }

    private static func objects(_ value: Any?) -> [[String: Any]] { value as? [[String: Any]] ?? [] }
    private static func ints(_ value: Any?) -> [Int] { (value as? [NSNumber])?.map(\.intValue) ?? [] }

    /// A JSON number that is not a bool, as a Double.
    private static func num(_ value: Any?) -> Double? {
        guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
        return number.doubleValue
    }

    private static func int(_ value: Any?) -> Int? { num(value).map(Int.init) }

    private static func numberMap(_ value: Any?) -> [String: Double]? {
        guard let obj = value as? [String: Any] else { return nil }
        var out: [String: Double] = [:]
        for (key, member) in obj {
            guard let n = num(member) else { return nil }
            out[key] = n
        }
        return out
    }

    private static func callHours(_ value: Any?) -> CallHours? {
        guard let obj = value as? [String: Any] else { return nil }
        return CallHours(start: obj["start"] as? String ?? "", hours: num(obj["hours"]) ?? 0)
    }

    private static func slot(_ obj: [String: Any]) -> Slot {
        let hours = obj["hours"] as? [String: Any] ?? [:]
        let night: NightFloat?
        if let raw = obj["nightFloat"] as? [String: Any] {
            night = NightFloat(blockLength: int(raw["blockLength"]), restDaysBefore: int(raw["restDaysBefore"]),
                               restDaysAfter: int(raw["restDaysAfter"]), releasedFromDayWork: raw["releasedFromDayWork"] as? Bool)
        } else {
            night = nil
        }
        return Slot(
            id: obj["id"] as? String ?? "",
            name: obj["name"] as? String ?? "",
            presence: obj["presence"] as? String,
            tier: obj["tier"] as? String,
            primarySlotId: obj["primarySlotId"] as? String,
            gradeIds: obj["gradeIds"] as? [String] ?? [],
            weekdayHours: callHours(hours["weekday"]) ?? CallHours(start: "", hours: 0),
            weekendHours: callHours(hours["weekend"]),
            holidayHours: callHours(hours["holiday"]),
            weekdays: obj["weekdays"] as? [Int],
            balanceGroup: obj["balanceGroup"] as? String,
            burdenClass: obj["burdenClass"] as? String,
            weekendBlock: (obj["weekendBlock"] as? Bool) ?? false,
            cycle: (obj["cycle"] as? [String: Any]).map { raw in
                Cycle(anchorDate: raw["anchorDate"] as? String ?? "", onDays: int(raw["onDays"]) ?? 0,
                      offDays: int(raw["offDays"]) ?? 0,
                      phases: (raw["phases"] as? [[String: Any]] ?? []).map { .init(doctorId: $0["doctorId"] as? String ?? "", line: int($0["line"]) ?? 0) },
                      fairnessUnit: raw["fairnessUnit"] as? String)
            },
            nightFloat: night,
            countsAsCall: obj["countsAsCall"] as? Bool,
            callGapMinDays: int(obj["callGapMinDays"]),
            maxConsecutiveNights: int(obj["maxConsecutiveNights"]),
            count: (obj["count"] as? [String: Any]).map { StaffingCount(weekday: int($0["weekday"]) ?? 1, weekend: int($0["weekend"]), holiday: int($0["holiday"])) }
        )
    }

    private static func academicDay(_ obj: [String: Any]) -> AcademicDay {
        AcademicDay(
            weekday: (obj["weekday"] as? NSNumber)?.intValue ?? 0,
            start: obj["start"] as? String ?? "",
            end: obj["end"] as? String ?? "",
            releasedGradeIds: obj["releasedGradeIds"] as? [String],
            alsoReleased: obj["alsoReleased"] as? [String] ?? [],
            notReleased: obj["notReleased"] as? [String] ?? [],
            noCallDayBefore: (obj["noCallDayBefore"] as? Bool) ?? false
        )
    }

    private static func rule(id: String, _ obj: [String: Any]) -> Rule {
        Rule(
            id: id,
            strength: obj["strength"] as? String,
            weight: num(obj["weight"]),
            source: obj["source"] as? String,
            max: num(obj["max"]),
            restHoursAfter: num(obj["restHoursAfter"]),
            longShiftHours: num(obj["longShiftHours"]),
            windowHours: num(obj["windowHours"]),
            mode: obj["mode"] as? String,
            minDays: num(obj["minDays"]),
            hours: num(obj["hours"]),
            preferredGapDays: num(obj["preferredGapDays"]),
            maxAverage: num(obj["maxAverage"]),
            windowDays: num(obj["windowDays"]),
            defaultLimit: num(obj["default"]),
            byGrade: numberMap(obj["byGrade"]),
            byTrainingLevel: numberMap(obj["byTrainingLevel"]),
            parts: obj["parts"] as? [String],
            gradeIds: obj["gradeIds"] as? [String],
            carryOver: obj["carryOver"] as? Bool,
            total: num(obj["total"]),
            weekend: num(obj["weekend"]),
            holiday: num(obj["holiday"]),
            night: num(obj["night"]),
            lateFinish: num(obj["lateFinish"]),
            home: num(obj["home"]),
            backup: num(obj["backup"]),
            burdenWeights: numberMap(obj["burdenWeights"]),
            weekendUnit: obj["weekendUnit"] as? String
        )
    }

    // MARK: What the steps list

    var residentGradeIds: Set<String> { Set(grades.filter(\.isResident).map(\.id)) }

    /// Step 2's doctors, and who a resident may be attached to: every doctor
    /// whose Grade is not a resident Grade, including anyone whose Grade no
    /// longer exists (after Re-apply Preset), who must stay editable.
    var consultants: [Doctor] { doctors.filter { !residentGradeIds.contains($0.gradeId) } }

    /// Step 3's doctors: resident Grades.
    var residents: [Doctor] { doctors.filter { residentGradeIds.contains($0.gradeId) } }

    func doctor(_ id: String) -> Doctor? { doctors.first { $0.id == id } }
    func grade(_ id: String) -> Grade? { grades.first { $0.id == id } }
    func unit(_ id: String?) -> Unit? { units.first { $0.id == id } }

    /// The Slots' burden classes in department order (plan 221), for the Slot
    /// form's and the Rules step's suggestions.
    var burdenClasses: [String] {
        var seen: [String] = []
        for slot in slots {
            if let tag = slot.burdenClass?.trimmingCharacters(in: .whitespacesAndNewlines), !tag.isEmpty, !seen.contains(tag) { seen.append(tag) }
        }
        return seen
    }
}
