// Plan 218b: shared-core duty validation and collection parity. No Swift hours arithmetic.
import Foundation
import XCTest
@testable import Evenrota

final class DutyHoursTests: XCTestCase {
    @MainActor func testCompleteDutyValidationMatchesTheSharedWebResult() async throws {
        let fixture = try Fixture.data("fixture-duty-hours.json")
        let input = try XCTUnwrap(JSONText.member("input", of: fixture))
        let expected = try XCTUnwrap(JSONText.member("result", of: fixture))
        let result = try await SharedEngine.get().validateRota(input)
        try assertSameJSON(result.json, expected, "complete session/FTE validation parity")
        let object = try XCTUnwrap(JSONSerialization.jsonObject(with: result.json) as? [String: Any])
        let rows = try XCTUnwrap(object["fairness"] as? [[String: Any]])
        XCTAssertEqual(rows.count, 1)
        XCTAssertNotNil(rows.first?["hours"])
        XCTAssertNotNil(rows.first?["targetHours"])
        let breaks = try XCTUnwrap(object["breaks"] as? [[String: Any]])
        XCTAssertTrue(breaks.contains { $0["ruleId"] as? String == "weeklyHours" })
        XCTAssertTrue(breaks.contains { $0["ruleId"] as? String == "rollingHours" })
    }

    @MainActor func testDraftRefusalArabicDigitsAndDefaultRemovalUseSharedOperations() async throws {
        let core = SetupCore(engine: { await SharedEngine.get() }, ids: SequenceIds())
        var state = try await core.createDepartment(DocumentSession.emptyState, name: "Duty test", presetId: "generic")
        let id = try XCTUnwrap(DepartmentSnapshot.active(in: state)?.id)
        for raw in ["25", "-1", "oops", "Infinity"] {
            let problem = try await core.sessionHoursInputProblem(raw)
            XCTAssertNotNil(problem)
            let refused = try await core.setSessionHours(state, id, key: "orDay", raw: raw)
            XCTAssertEqual(refused, state)
        }
        state = try await core.setSessionHours(state, id, key: "orDay", raw: "٨")
        XCTAssertEqual(DepartmentSnapshot.active(in: state)?.sessionHours["orDay"], 8)
        var form = DoctorFormFields()
        form.name = "سارة الاختبار ١ ۲"; form.gradeId = "junior"; form.contractedFraction = "٠٫٦"
        switch try await core.saveDoctor(state, id, doctorId: nil, form: form) {
        case .success(let next): state = next
        case .failure(let error): XCTFail("valid FTE refused: \(error)")
        }
        let doctor = try XCTUnwrap(DepartmentSnapshot.active(in: state)?.doctors.first)
        XCTAssertEqual(doctor.contractedFraction, 0.6)
        for raw in ["", "0", "-1", "1.1", "NaN"] {
            form.contractedFraction = raw
            switch try await core.saveDoctor(state, id, doctorId: doctor.id, form: form) {
            case .success: XCTFail("malformed FTE saved")
            case .failure(let error): XCTAssertEqual(error, .fte)
            }
        }
        form.contractedFraction = "1"
        switch try await core.saveDoctor(state, id, doctorId: doctor.id, form: form) {
        case .success(let next): state = next
        case .failure: XCTFail("full-time refused")
        }
        state = try await core.setSessionHours(state, id, key: "orDay", raw: "")
        let text = String(decoding: state, as: UTF8.self)
        XCTAssertFalse(text.contains("contractedFraction")); XCTAssertFalse(text.contains("sessionHours"))
    }

    @MainActor func testOptionalImportFteSurvivesTheSwiftReviewAdapter() async throws {
        let core = SetupCore(engine: { await SharedEngine.get() }, ids: SequenceIds())
        let state = try await core.createDepartment(DocumentSession.emptyState, name: "Duty import", presetId: "generic")
        let id = try XCTUnwrap(DepartmentSnapshot.active(in: state)?.id)
        let grid = [["Name", "Grade", "FTE"], ["Test", "Junior Resident", "۰.۶"], ["Unsafe", "Junior Resident", "0"]]
        let columns = try await core.detectColumns(header: grid[0])
        XCTAssertEqual(columns.fte, 2)
        let rows = try await core.buildRows(state, id, grid: grid, columns: columns)
        XCTAssertEqual(rows[0].contractedFraction, 0.6)
        XCTAssertFalse(rows[1].problems.isEmpty)
        let next = try await core.applyDoctorImport(state, id, rows: rows)
        XCTAssertEqual(DepartmentSnapshot.active(in: next)?.doctors.count, 1)
        XCTAssertEqual(DepartmentSnapshot.active(in: next)?.doctors.first?.contractedFraction, 0.6)
    }
}
