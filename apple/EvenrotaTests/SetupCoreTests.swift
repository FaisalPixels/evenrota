// Plan 206 step 1: the setup operations and table reading run inside the core.
//   - ExcelJS and papaparse load and read in the core's worker (the smoke test
//     the plan asks for first): a tiny .xlsx built in code, a CSV and a paste;
//   - every setup kind answers;
//   - ids and today come from Swift, and the core says how many ids it used.
import Foundation
import XCTest
@testable import Evenrota

final class SetupCoreTests: XCTestCase {

    @MainActor private func core(_ ids: NewIdSource = SequenceIds()) -> SetupCore {
        SetupCore(engine: { await SharedEngine.get() }, ids: ids)
    }

    /// The smoke test: ExcelJS reads an .xlsx inside the core's worker; papaparse reads CSV and pasted text.
    @MainActor func testExcelCSVAndPastedTextAreReadInsideTheCore() async throws {
        let core = core()
        let xlsx = XLSXWriter.workbook([
            .init(name: "Doctors", rows: [
                ["Name", "Grade", "Phone", "Unit"],
                ["Test Alpha", "Consultant", "0500000001", "Unit 1"],
                ["د. سارة ١", "Junior Resident", "٠٥٠٠٠٠٠٠٠٢", ""],
            ]),
            .init(name: "Notes", rows: [["only", "", "here"]]),
        ])
        let sheets = try await core.readTableFile(name: "invented-doctors.xlsx", bytes: xlsx)
        XCTAssertEqual(sheets, [
            ImportSheet(grid: [
                ["Name", "Grade", "Phone", "Unit"],
                ["Test Alpha", "Consultant", "0500000001", "Unit 1"],
                ["د. سارة ١", "Junior Resident", "٠٥٠٠٠٠٠٠٠٢", ""],
            ], sheetName: "Doctors"),
            ImportSheet(grid: [["only", "", "here"]], sheetName: "Notes"),
        ])

        let csv = Data("Name,Phone\n\"Test, Beta\",۰۵۰۰۰۰۰۰۰۳\nTest Gamma,\n".utf8)
        let csvSheets = try await core.readTableFile(name: "invented.CSV", bytes: csv)
        XCTAssertEqual(csvSheets, [ImportSheet(grid: [["Name", "Phone"], ["Test, Beta", "۰۵۰۰۰۰۰۰۰۳"], ["Test Gamma", ""]], sheetName: nil)])

        let pasted = try await core.readPastedText("Name\tGrade\nTest Delta\tSenior\n")
        XCTAssertEqual(pasted, [["Name", "Grade"], ["Test Delta", "Senior"]])

        do {
            _ = try await core.readTableFile(name: "old.xls", bytes: Data([0xD0, 0xCF]))
            XCTFail("an .xls file was read")
        } catch EngineError.engine(let message) {
            XCTAssertTrue(message.contains(".xlsx"), message)
        }
        do {
            _ = try await core.readTableFile(name: "broken.xlsx", bytes: Data("not a zip".utf8))
            XCTFail("a broken .xlsx was read")
        } catch EngineError.engine {
            // The import shows "{name} could not be read."
        }
    }

    /// A department is created with the id Swift supplied; the core reports the ids it used.
    @MainActor func testIdsAndTodayComeFromSwift() async throws {
        let ids = SequenceIds(prefix: "t-")
        let core = core(ids)
        let riyadh = try XCTUnwrap(TimeZone(identifier: "Asia/Riyadh"))
        core.clock = SetupClock(instant: Date(timeIntervalSince1970: 1_777_000_000), timeZone: riyadh)
        let state = try await core.createDepartment(DocumentSession.emptyState, name: "Test Surgery", presetId: "generic")
        let object = try XCTUnwrap(JSONSerialization.jsonObject(with: state) as? [String: Any])
        XCTAssertEqual(object["activeDepartmentId"] as? String, "t-1")
        XCTAssertEqual(ids.used, 1)
        let withUnit = try await core.addUnit(state, "t-1")
        let withName = try await core.setDepartmentName(withUnit, "t-1", name: "Renamed")
        XCTAssertEqual(ids.used, 2, "addUnit used one id; setDepartmentName none")
        let dept = try XCTUnwrap(DepartmentSnapshot.active(in: withName))
        XCTAssertEqual(dept.units.map(\.id), ["t-2"])
        XCTAssertEqual(dept.units.map(\.name), ["Unit 1"])
        XCTAssertEqual(dept.name, "Renamed")
        let month = try await core.thisMonthRange()
        XCTAssertEqual(String(month.from.prefix(7)), String(SetupClock.localDate(Date(timeIntervalSince1970: 1_777_000_000), in: riyadh).prefix(7)))
    }

    /// A request that needs more ids than it was given fails, and nothing is half-done.
    @MainActor func testARequestWithTooFewIdsFails() async throws {
        let engine = await SharedEngine.get()
        let payload = Data(#"{"name":"X","presetId":"generic","deps":{"ids":[],"today":"2026-04-01"}}"#.utf8)
        do {
            _ = try await engine.request(.newDepartmentRecord, json: payload)
            XCTFail("a department was made without an id")
        } catch EngineError.engine(let message) {
            XCTAssertTrue(message.contains("new id"), message)
        }
    }
}
