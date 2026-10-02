// Plan 206 step 1.3: the setup parity goldens. The script in
// Fixtures/setup-script.json (written with the goldens by
// apple/scripts/make-setup-goldens.mts) runs here through the Swift side
// the screens use — SetupCore, its typed inputs, the doctor form's fields and
// the import review's row edits — and the core. After every step the AppState
// must be byte-identical to what the web's own operations wrote in Node, and
// the same number of ids must have been used.
import Foundation
import XCTest
@testable import Evenrota

final class SetupParityTests: XCTestCase {

    @MainActor func testTheSetupScriptIsByteIdenticalToTheWebsOperations() async throws {
        let script = try XCTUnwrap(JSONSerialization.jsonObject(with: try Fixture.data("setup-script.json")) as? [String: Any])
        let goldens = try XCTUnwrap(JSONSerialization.jsonObject(with: try Fixture.data("setup-goldens.json")) as? [String: Any])
        let steps = try XCTUnwrap(script["steps"] as? [[String: Any]])
        let expected = try XCTUnwrap(goldens["steps"] as? [[String: Any]])
        XCTAssertEqual(steps.count, expected.count)
        XCTAssertEqual(script["today"] as? String, "2026-04-15")

        let ids = SequenceIds()
        let core = SetupCore(engine: { await SharedEngine.get() }, ids: ids)
        // The goldens' fixed "today", 2026-04-15, at noon in Riyadh.
        core.clock = SetupClock(instant: Date(timeIntervalSince1970: 1_776_243_600), timeZone: try XCTUnwrap(TimeZone(identifier: "Asia/Riyadh")))
        XCTAssertEqual(core.clock.today(), "2026-04-15")

        var state = DocumentSession.emptyState
        var identical = 0
        for (index, step) in steps.enumerated() {
            let op = try XCTUnwrap(step["op"] as? String)
            state = try await apply(step, op: op, to: state, core: core)
            let golden = Data(try XCTUnwrap(expected[index]["state"] as? String).utf8)
            XCTAssertEqual(expected[index]["op"] as? String, op)
            if state == golden {
                identical += 1
            } else {
                XCTFail("step \(index) (\(op)): the AppState differs from the web's.\n apple: \(String(decoding: state, as: UTF8.self))\n   web: \(String(decoding: golden, as: UTF8.self))")
                break
            }
            XCTAssertEqual(ids.used, expected[index]["idsUsed"] as? Int, "step \(index) (\(op)): ids used")
        }
        TestResults.record("setup-parity", ["steps": steps.count, "byteIdentical": identical, "idsUsed": ids.used, "bytes": state.count])
    }

    // MARK: The script, through the Swift side

    @MainActor private func apply(_ step: [String: Any], op: String, to state: Data, core: SetupCore) async throws -> Data {
        let dept = DepartmentSnapshot.active(in: state)?.id ?? ""
        func string(_ key: String) throws -> String { try XCTUnwrap(step[key] as? String, "\(op): \(key)") }
        switch op {
        case "createDepartment": return try await core.createDepartment(state, name: string("name"), presetId: string("presetId"))
        case "setDepartmentName": return try await core.setDepartmentName(state, dept, name: string("name"))
        case "setWeekendDays": return try await core.setWeekendDays(state, dept, weekendDays: try XCTUnwrap(step["weekendDays"] as? [Int]))
        case "setTrainingYearStartMonth": return try await core.setTrainingYearStartMonth(state, dept, month: try XCTUnwrap(step["month"] as? Int))
        case "setUnitLabel": return try await core.setUnitLabel(state, dept, unitLabel: string("unitLabel"))
        case "addGrade": return try await core.addGrade(state, dept, name: string("name"))
        case "renameGrade": return try await core.renameGrade(state, dept, gradeId: string("gradeId"), name: string("name"))
        case "setGradeResident": return try await core.setGradeResident(state, dept, gradeId: string("gradeId"), isResident: try XCTUnwrap(step["isResident"] as? Bool))
        case "removeGrade": return try await core.removeGrade(state, dept, gradeId: string("gradeId"))
        case "reapplyPreset": return try await core.reapplyPreset(state, dept)
        case "addUnit": return try await core.addUnit(state, dept)
        case "renameUnit": return try await core.renameUnit(state, dept, unitId: string("unitId"), name: string("name"))
        case "removeUnit": return try await core.removeUnit(state, dept, unitId: string("unitId"))
        case "deleteDoctor": return try await core.deleteDoctor(state, dept, doctorId: string("doctorId"))
        case "saveDoctor":
            let form = try Self.fields(try XCTUnwrap(step["form"] as? [String: Any]))
            switch try await core.saveDoctor(state, dept, doctorId: step["doctorId"] as? String, form: form) {
            case .success(let next): return next
            case .failure: return state // the form shows its error; nothing is saved
            }
        case "importDoctors": return try await importDoctors(step, state: state, dept: dept, core: core)
        default:
            XCTFail("unknown step \(op)")
            return state
        }
    }

    /// The import sheet's path: read, detect the columns, review with the Scheduler's edits, Confirm.
    @MainActor private func importDoctors(_ step: [String: Any], state: Data, dept: String, core: SetupCore) async throws -> Data {
        let source = try XCTUnwrap(step["source"] as? [String: Any])
        let grid: [[String]]
        if let paste = source["paste"] as? String {
            grid = try await core.readPastedText(paste)
        } else {
            let name = try XCTUnwrap(source["name"] as? String)
            let bytes: Data
            if let text = source["text"] as? String {
                bytes = Data(text.utf8)
            } else {
                let sheets = try XCTUnwrap(source["sheets"] as? [[String: Any]])
                bytes = XLSXWriter.workbook(try sheets.map { .init(name: try XCTUnwrap($0["name"] as? String), rows: try XCTUnwrap($0["rows"] as? [[String]])) })
            }
            let sheets = try await core.readTableFile(name: name, bytes: bytes)
            grid = sheets[step["sheet"] as? Int ?? 0].grid
        }
        var columns = try await core.detectColumns(header: grid.first ?? [])
        for (field, value) in step["columns"] as? [String: Any] ?? [:] {
            let index = value as? Int
            switch field {
            case "name": columns.name = index
            case "grade": columns.grade = index
            case "level": columns.level = index
            case "phone": columns.phone = index
            case "unit": columns.unit = index
            default: XCTFail("unknown column \(field)")
            }
        }
        if let headerRow = step["headerRow"] as? Bool { columns.headerRow = headerRow }
        var rows = try await core.buildRows(state, dept, grid: grid, columns: columns)
        let units = DepartmentSnapshot.active(in: state)?.units ?? []
        let noGrade = String(localized: .importDoctorsProblemNoGrade)
        for patch in step["patches"] as? [[String: Any]] ?? [] {
            let i = try XCTUnwrap(patch["index"] as? Int)
            if let include = patch["include"] as? Bool { rows[i] = ImportRowEdit.include(rows[i], include) }
            if let gradeId = patch["gradeId"] as? String { rows[i] = ImportRowEdit.grade(rows[i], gradeId, noGradeProblem: noGrade) }
            if patch.keys.contains("trainingLevel") { rows[i] = ImportRowEdit.level(rows[i], patch["trainingLevel"] as? Int) }
            if let phone = patch["phone"] as? String { rows[i] = ImportRowEdit.phone(rows[i], phone) }
            if let unit = patch["unit"] as? String { rows[i] = ImportRowEdit.unit(rows[i], unit, units: units) }
        }
        return try await core.applyDoctorImport(state, dept, rows: rows)
    }

    /// The doctor form's fields from the script (the web's DoctorFormInput without `initial`).
    static func fields(_ form: [String: Any]) throws -> DoctorFormFields {
        let sessions = try XCTUnwrap(form["sessions"] as? [String: Any])
        var f = DoctorFormFields()
        f.resident = try XCTUnwrap(form["resident"] as? Bool)
        f.name = form["name"] as? String ?? ""
        f.gradeId = form["gradeId"] as? String ?? ""
        f.unitId = form["unitId"] as? String ?? ""
        f.phone = form["phone"] as? String ?? ""
        f.activeFrom = form["activeFrom"] as? String ?? ""
        f.activeTo = form["activeTo"] as? String ?? ""
        f.trainingLevel = form["trainingLevel"] as? String ?? ""
        f.orWeekdays = sessions["orWeekdays"] as? [Int] ?? []
        f.orDates = sessions["orDates"] as? [String] ?? []
        f.orCancelled = sessions["orCancelled"] as? [String] ?? []
        f.clinics = (sessions["clinics"] as? [[String: Any]] ?? []).map { .init(weekday: $0["weekday"] as? Int ?? 0, part: $0["part"] as? String ?? "am") }
        f.clinicDates = (sessions["clinicDates"] as? [[String: Any]] ?? []).map { .init(date: $0["date"] as? String ?? "", part: $0["part"] as? String ?? "am") }
        f.clinicCancelled = sessions["clinicCancelled"] as? [String] ?? []
        f.maxCalls = form["maxCalls"] as? String ?? ""
        f.maxWeekends = form["maxWeekends"] as? String ?? ""
        f.blockedWeekdays = form["blockedWeekdays"] as? [Int] ?? []
        f.excludedSlotIds = form["excludedSlotIds"] as? [String] ?? []
        f.attachments = (form["attachments"] as? [[String: Any]] ?? []).map {
            .init(consultantId: $0["consultantId"] as? String ?? "", from: $0["from"] as? String ?? "", to: $0["to"] as? String ?? "")
        }
        return f
    }
}
