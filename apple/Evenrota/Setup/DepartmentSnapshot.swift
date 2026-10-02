// What the setup screens read from the active department (plan 206): a
// read-only view of the raw JSON, built with JSONSerialization. It is never
// written back; every change goes through SetupCore (the web's operations),
// so no field is lost or reordered by Swift (ADR 0002: no Codable domain model).
import Foundation

nonisolated struct DepartmentSnapshot: Equatable, Sendable {
    struct Grade: Equatable, Sendable, Identifiable { let id: String; let name: String; let isResident: Bool }
    struct Unit: Equatable, Sendable, Identifiable { let id: String; let name: String }
    struct Slot: Equatable, Sendable, Identifiable { let id: String; let name: String }
    struct Attachment: Equatable, Sendable { let residentId: String; let consultantId: String; let from: String; let to: String }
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
    let unitLabel: String
    let weekendDays: [Int]
    let trainingYearStartMonth: Int
    let grades: [Grade]
    let units: [Unit]
    let doctors: [Doctor]
    let attachments: [Attachment]
    let slots: [Slot]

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
        unitLabel = record["unitLabel"] as? String ?? "Unit"
        weekendDays = Self.ints(dept["weekendDays"])
        trainingYearStartMonth = (dept["trainingYearStartMonth"] as? NSNumber)?.intValue ?? 1
        grades = Self.objects(dept["grades"]).map {
            Grade(id: $0["id"] as? String ?? "", name: $0["name"] as? String ?? "", isResident: ($0["isResident"] as? NSNumber)?.boolValue ?? false)
        }
        units = Self.objects(dept["units"]).map { Unit(id: $0["id"] as? String ?? "", name: $0["name"] as? String ?? "") }
        slots = Self.objects(dept["slots"]).map { Slot(id: $0["id"] as? String ?? "", name: $0["name"] as? String ?? "") }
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
}
