// Plan 207 step 1: pdf.js reads an invented text PDF inside the core (R1).
// The fixture (apple/scripts/make-import-goldens.mts) holds the PDF bytes and
// the web's own parse of them; the core's readRotaPdf must reply with
// byte-identical JSON, offline, through the app scheme only. A textless PDF
// is refused with the web's own scan message, not a throw past the protocol.
import Foundation
import XCTest
@testable import Evenrota

final class ImportCoreTests: XCTestCase {
    @MainActor func testCoreJavaScriptAssetsHaveModuleCompatibleMIMETypes() {
        XCTAssertEqual(CoreSchemeHandler.mimeType(for: "core.js"), "text/javascript")
        XCTAssertEqual(CoreSchemeHandler.mimeType(for: "pdf.worker.min.mjs"), "text/javascript")
        XCTAssertEqual(CoreSchemeHandler.mimeType(for: "pdf-fonts/FoxitSans.pfb"), "application/octet-stream")
    }

    /// The Swift fixture writer must preserve the same explicit-cell width
    /// as ExcelJS, including empty rows and trailing blanks in a wider row.
    @MainActor func testExcelWriterPreservesTrailingEmptyCells() async throws {
        let setup = SetupCore(engine: { await SharedEngine.get() })
        let rows = [["Name", "Mobile"], ["Doctor A", "", "", ""], [], ["Doctor B"]]
        let sheets = try await setup.readTableFile(name: "blanks.xlsx", bytes: XLSXWriter.workbook([
            .init(name: "Sheet", rows: rows),
        ]))
        XCTAssertEqual(sheets.map(\.grid), [[
            ["Name", "Mobile", "", ""], ["Doctor A", "", "", ""],
            ["", "", "", ""], ["Doctor B", "", "", ""],
        ]])
    }

    /// Draft Call counts per stored month, read off the document (display
    /// parsing for the test, never a second writer).
    static func draftCounts(in state: Data, dept id: String) -> [Int] {
        guard let root = try? JSONSerialization.jsonObject(with: state) as? [String: Any],
              let records = root["departments"] as? [[String: Any]],
              let record = records.first(where: { ($0["department"] as? [String: Any])?["id"] as? String == id }),
              let months = record["months"] as? [String: Any] else { return [] }
        return months.values.compactMap { ($0 as? [String: Any])?["draft"] as? [Any] }.map(\.count)
    }

    @MainActor func testReadRotaPdfMatchesNodeByteForByte() async throws {
        let host = await SharedEngine.get()
        let fixture = try XCTUnwrap(JSONSerialization.jsonObject(with: try Fixture.data("import-pdf-smoke.json")) as? [String: Any])
        let name = try XCTUnwrap(fixture["name"] as? String)
        let pdf = try XCTUnwrap(fixture["pdf"] as? String)
        let golden = try XCTUnwrap(fixture["golden"] as? String)

        let payload = RawJSON.object([("name", .string(name)), ("bytes", .string(pdf))])
        let output = try await host.request(.readRotaPdf, json: payload)
        let value = try XCTUnwrap(try JSONText.member("value", of: output.json), "readRotaPdf: no value")
        XCTAssertEqual(value, Data(golden.utf8), "the core's pdf.js reads byte-identical to Node's")
        let idsUsed = try XCTUnwrap(try JSONText.member("idsUsed", of: output.json), "readRotaPdf: no idsUsed")
        XCTAssertEqual(idsUsed, Data("0".utf8))
        TestResults.record("import-pdf-smoke", ["bytes": pdf.count, "golden": golden.count, "workerMs": output.workerMilliseconds])
    }

    /// Gate a: a file of only marker cells, every Slot excluded. No Doctor,
    /// Slot, Unit or Call is created; the file's warning names the markers;
    /// and the record is byte-identical until Confirm runs.
    @MainActor func testAMarkerOnlyFileWithExcludedSlotsCreatesNothing() async throws {
        let setup = SetupCore(engine: { await SharedEngine.get() })
        let core = ImportCore(core: setup)
        let state = try await setup.createDepartment(DocumentSession.emptyState, name: "Gate Test", presetId: "generic")
        let dept = try XCTUnwrap(DepartmentSnapshot.active(in: state)?.id)
        let before = state

        let grid = [
            ["Date", "Day", "Consultant"],
            ["1-Apr-26", "Wed", "OFF"],
            ["2-Apr-26", "Thu", "-"],
        ]
        let sources = JSONInput.array([.object([
            ("kind", .string("workbook")),
            ("fileName", .string("markers.xlsx")),
            ("sheets", .array([.object([("sheetName", .string("Sheet")), ("grid", .array(grid.map { .strings($0) }))])])),
        ])]).data
        let department = try ImportCore.departmentJSON(of: state, dept: dept)
        let decided = try await core.rotaFilesInit(sources: sources, department: department, existingMonths: [])
        XCTAssertEqual(decided.files.count, 1)
        XCTAssertTrue(decided.files[0].rota.warnings.joined(separator: " ").contains("OFF"), "the markers warning names the tokens")
        var review = try await core.reviewInit(files: decided.files, department: department, presetId: "generic")
        XCTAssertTrue(review.people.isEmpty, "markers are never people")
        for i in review.slotChoices.indices { review.slotChoices[i].include = false }
        let plan = try await core.buildPlan(state, dept, review: review)
        XCTAssertEqual(state, before, "review and plan change nothing before Confirm")
        let applied = try await core.applyRotaImport(state, dept, plan: plan, warnings: [])
        let after = try XCTUnwrap(DepartmentSnapshot.active(in: applied.state))
        XCTAssertTrue(after.doctors.isEmpty && after.slots.isEmpty && after.units.isEmpty, "no Doctors, Slots or Units")
        XCTAssertTrue(Self.draftCounts(in: applied.state, dept: dept).allSatisfy { $0 == 0 }, "no Calls from excluded Slots")
    }

    /// Gate b: Arabic names, both Arabic digit families and the Arabic
    /// marker come through files and review; the R2 digit fold itself is
    /// pinned by the parity goldens and the unitNameKey suite.
    @MainActor func testArabicNamesMarkersAndDigitFamiliesComeThrough() async throws {
        let setup = SetupCore(engine: { await SharedEngine.get() })
        let core = ImportCore(core: setup)
        let state = try await setup.createDepartment(DocumentSession.emptyState, name: "Gate Arabic", presetId: "generic")
        let dept = try XCTUnwrap(DepartmentSnapshot.active(in: state)?.id)

        let grid = [
            ["Date", "Day", "Consultant"],
            ["١-Apr-26", "Wed", "ليلى"],
            ["2-Apr-26", "Thu", "لا يوجد"],
        ]
        let sources = JSONInput.array([.object([
            ("kind", .string("workbook")),
            ("fileName", .string("arabic.xlsx")),
            ("sheets", .array([.object([("sheetName", .string("Sheet")), ("grid", .array(grid.map { .strings($0) }))])])),
        ])]).data
        let department = try ImportCore.departmentJSON(of: state, dept: dept)
        let decided = try await core.rotaFilesInit(sources: sources, department: department, existingMonths: [])
        XCTAssertEqual(decided.files.count, 1)
        XCTAssertTrue(decided.files[0].rota.warnings.joined(separator: " ").contains("لا يوجد"))
        let review = try await core.reviewInit(files: decided.files, department: department, presetId: "generic")
        XCTAssertEqual(review.people.map(\.name), ["ليلى"], "the Arabic-Indic date reads and the Arabic name collects")
    }

    @MainActor func testATextlessPdfIsRefusedWithTheWebsMessage() async throws {
        let host = await SharedEngine.get()
        let fixture = try XCTUnwrap(JSONSerialization.jsonObject(with: try Fixture.data("import-pdf-smoke.json")) as? [String: Any])
        let scannedName = try XCTUnwrap(fixture["scannedName"] as? String)
        let scannedPdf = try XCTUnwrap(fixture["scannedPdf"] as? String)
        let scannedMessage = try XCTUnwrap(fixture["scannedMessage"] as? String)

        let payload = RawJSON.object([("name", .string(scannedName)), ("bytes", .string(scannedPdf))])
        do {
            _ = try await host.request(.readRotaPdf, json: payload)
            XCTFail("a textless PDF must be refused, not read as empty")
        } catch let error as EngineError {
            XCTAssertEqual(error, .engine(scannedMessage), "the refusal carries the web's ScannedPdfError message")
        }
    }
}
