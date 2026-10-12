// Plan 207 step 5: the import parity goldens. The script in
// Fixtures/import-script.json (written with the goldens by
// apple/scripts/make-import-goldens.mts) runs here through the Swift side
// the screens use — SetupCore, ImportCore and the review structs — and the
// core. After every step the AppState must be byte-identical to what the
// core wrote in Node, the same number of ids must have been used, and every
// pinned result (grids, files, rotas, reviews, helpers, plan, warnings)
// must match: rotas and the plan byte for byte (one serializer, the
// core's), everything else decoded and compared by value.
import Foundation
import XCTest
@testable import Evenrota

/// One scripted review edit (the script's static EDITS).
private struct ImportReviewEdits: Decodable {
    struct NameMode: Decodable { var header: String; var mode: String }
    struct SlotGrade: Decodable { var header: String; var gradeId: String }
    struct PersonGrade: Decodable { var key: String; var gradeId: String }
    struct Merge: Decodable { var from: String; var into: String }
    struct MapUnit: Decodable { var key: String; var to: String }
    struct AttachmentEnd: Decodable { var residentKey: String; var consultantKey: String; var from: String; var end: String }
    struct Count: Decodable { var header: String; var weekdayCount: String }
    var nameModes: [NameMode]
    var slotGrades: [SlotGrade]
    var personGrades: [PersonGrade]
    var merge: Merge
    var mapUnit: MapUnit
    var attachmentEnd: AttachmentEnd
    var counts: [Count]
}

/// A malformed parity-script literal (the test bug, never the app).
private enum ParityScriptError: Error { case message(String) }

final class ImportParityTests: XCTestCase {

    @MainActor func testTheImportScriptIsByteIdenticalToTheCore() async throws {
        let script = try XCTUnwrap(JSONSerialization.jsonObject(with: try Fixture.data("import-script.json")) as? [String: Any])
        let goldens = try XCTUnwrap(JSONSerialization.jsonObject(with: try Fixture.data("import-goldens.json")) as? [String: Any])
        XCTAssertEqual(script["today"] as? String, "2026-05-20")
        XCTAssertEqual(script["now"] as? String, "2026-05-20T09:30:00.000Z")
        XCTAssertEqual(goldens["today"] as? String, script["today"] as? String)
        XCTAssertEqual(goldens["now"] as? String, script["now"] as? String)
        let steps = try XCTUnwrap(script["steps"] as? [[String: Any]])
        let expected = try XCTUnwrap(goldens["steps"] as? [[String: Any]])
        XCTAssertEqual(steps.count, expected.count)

        let ids = SequenceIds()
        let core = SetupCore(engine: { await SharedEngine.get() }, ids: ids)
        // The golden NOW, 2026-05-20T09:30:00Z: the clock's today is the
        // golden TODAY in Riyadh, and its instant is the golden NOW.
        core.clock = SetupClock(instant: Date(timeIntervalSince1970: 1_779_269_400), timeZone: try XCTUnwrap(TimeZone(identifier: "Asia/Riyadh")))
        XCTAssertEqual(core.clock.today(), "2026-05-20")
        XCTAssertEqual(ImportCore.isoNow(Date(timeIntervalSince1970: 1_779_269_400)), "2026-05-20T09:30:00.000Z")
        let importCore = ImportCore(core: core)

        var state = DocumentSession.emptyState
        var files: [RotaReviewFile] = []
        var review: RotaReviewState?
        var edited: RotaReviewState?
        var plan = Data()
        var identical = 0
        for (index, step) in steps.enumerated() {
            let op = try XCTUnwrap(step["op"] as? String)
            let golden = try XCTUnwrap(expected.first(where: { ($0["op"] as? String) == op }), "\(op): no golden step")
            do {
                state = try await apply(step, op: op, golden: golden, state: &state, core: core, importCore: importCore,
                                        files: &files, review: &review, edited: &edited, plan: &plan)
            } catch {
                XCTFail("step \(index) (\(op)): \(error)")
                break
            }
            let goldenState = Data(try XCTUnwrap(expected[index]["state"] as? String).utf8)
            XCTAssertEqual(expected[index]["op"] as? String, op)
            if state == goldenState {
                identical += 1
            } else {
                XCTFail("step \(index) (\(op)): the AppState differs from the core's.\n apple: \(String(decoding: state, as: UTF8.self))\n  node: \(String(decoding: goldenState, as: UTF8.self))")
                break
            }
            XCTAssertEqual(ids.used, expected[index]["idsUsed"] as? Int, "step \(index) (\(op)): ids used")
        }
        TestResults.record("import-parity", ["steps": steps.count, "byteIdentical": identical, "idsUsed": ids.used, "bytes": state.count])
    }

    // MARK: The script, through the Swift side

    @MainActor private func apply(_ step: [String: Any], op: String, golden: [String: Any], state: inout Data,
                                 core: SetupCore, importCore: ImportCore,
                                 files: inout [RotaReviewFile], review: inout RotaReviewState?,
                                 edited: inout RotaReviewState?, plan: inout Data) async throws -> Data {
        func string(_ key: String) throws -> String { try XCTUnwrap(step[key] as? String, "\(op): \(key)") }
        func result() throws -> [String: Any] { try XCTUnwrap(golden["result"] as? [String: Any], "\(op): no pinned result") }
        let dept = try XCTUnwrap(DepartmentSnapshot.active(in: state)?.id, "\(op): no active department")
        switch op {
        case "createDepartment":
            return try await core.createDepartment(state, name: string("name"), presetId: string("presetId"))
        case "setUnitLabel":
            return try await core.setUnitLabel(state, dept, unitLabel: string("unitLabel"))
        case "addGrade":
            return try await core.addGrade(state, dept, name: string("name"))
        case "importDoctors":
            return try await importDoctors(step, state: state, dept: dept, core: core)
        case "readExcel": {
            let sheets = try XCTUnwrap(step["sheets"] as? [[String: Any]])
            let tables = try sheets.map { sheet in
                XLSXWriter.Sheet(name: try XCTUnwrap(sheet["name"] as? String), rows: try XCTUnwrap(sheet["rows"] as? [[String]]))
            }
            let read = try await core.readTableFile(name: string("fileName"), bytes: XLSXWriter.workbook(tables))
            let grids = try JSONDecoder().decode([ImportSheet].self, from: read).map(\.grid)
            let goldenGrids = try XCTUnwrap(try result()["grids"] as? [[[String]]], "\(op): no pinned grids")
            XCTAssertEqual(grids, goldenGrids, "\(op): the two writers' tables read back to the same grid")
            let sources = JSONInput.array([.object([
                ("kind", .string("workbook")),
                ("fileName", .string(try string("fileName"))),
                ("sheets", .array(tables.indices.map { i in
                    .object([("sheetName", .string(tables[i].name)), ("grid", .array(grids[i].map { .strings($0) }))])
                })),
            ])]).data
            let decided = try await importCore.rotaFilesInit(sources: sources,
                                                             department: try ImportCore.departmentJSON(of: state, dept: dept),
                                                             existingMonths: files.compactMap(\.rota.month))
            try checkFiles(decided.files, decided.errors, golden: result(), step: op)
            files.append(contentsOf: decided.files)
            return state
        }
        case "readPdf": {
            let script = try XCTUnwrap(JSONSerialization.jsonObject(with: try Fixture.data("import-script.json")) as? [String: Any])
            let pdf = try XCTUnwrap(Data(base64Encoded: try XCTUnwrap(script["pdf"] as? String)))
            let snapshot = try XCTUnwrap(DepartmentSnapshot.active(in: state))
            let rotas = try await importCore.readRotaPdf(name: "june-2026.pdf", bytes: pdf,
                                                        grades: snapshot.grades.map { (name: $0.name, isResident: $0.isResident) })
            let goldenRotas = try JSONSerialization.data(withJSONObject: try XCTUnwrap(try result()["rotas"]), options: [.sortedKeys])
            XCTAssertEqual(try canonical(rotas), goldenRotas, "\(op): the core's pdf.js reads byte-identical to Node's")
            let sources = JSONInput.array([.object([
                ("kind", .string("pdf")),
                ("fileName", .string("june-2026.pdf")),
                ("rotas", .raw(rotas)),
            ])]).data
            let decided = try await importCore.rotaFilesInit(sources: sources,
                                                             department: try ImportCore.departmentJSON(of: state, dept: dept),
                                                             existingMonths: files.compactMap(\.rota.month))
            try checkFiles(decided.files, decided.errors, golden: result(), step: op)
            files.append(contentsOf: decided.files)
            return state
        }
        case "reviewInit": {
            let initial = try await importCore.reviewInit(files: files,
                                                          department: try ImportCore.departmentJSON(of: state, dept: dept),
                                                          presetId: try XCTUnwrap(ImportCore.presetID(of: state, dept: dept)))
            try checkReview(initial, golden: result(), step: op)
            review = initial
            return state
        }
        case "reviewHelpers", "reviewHelpersEdited": {
            let helpers = try await importCore.reviewHelpers(state: try XCTUnwrap(edited ?? review, "\(op): no review"),
                                                             department: try ImportCore.departmentJSON(of: state, dept: dept),
                                                             presetId: try XCTUnwrap(ImportCore.presetID(of: state, dept: dept)))
            try checkHelpers(helpers, golden: result(), step: op)
            return state
        }
        case "editReview": {
            let editsData = try JSONSerialization.data(withJSONObject: try XCTUnwrap(step["edits"]))
            let edits = try JSONDecoder().decode(ImportReviewEdits.self, from: editsData)
            var current = try XCTUnwrap(review, "\(op): no review")
            for mode in edits.nameModes { current.slotChoices.mutate(mode.header) { $0.nameMode = mode.mode } }
            for count in edits.counts { current.slotChoices.mutate(count.header) { $0.weekdayCount = count.weekdayCount } }
            for grade in edits.slotGrades { current.slotChoices.mutate(grade.header) { $0.gradeId = grade.gradeId } }
            let recollected = try await importCore.reviewHelpers(state: current,
                                                                 department: try ImportCore.departmentJSON(of: state, dept: dept),
                                                                 presetId: try XCTUnwrap(ImportCore.presetID(of: state, dept: dept)))
            current.people = recollected.people
            for grade in edits.personGrades { current.people.mutate(grade.key) { $0.gradeId = grade.gradeId } }
            current.people.mutate(edits.merge.from) { $0.mergedIntoKey = edits.merge.into }
            current.unitNameMap[edits.mapUnit.key] = edits.mapUnit.to
            current.attachmentEnds["\(edits.attachmentEnd.residentKey)|\(edits.attachmentEnd.consultantKey)|\(edits.attachmentEnd.from)"] = edits.attachmentEnd.end
            try checkReview(current, golden: result(), key: "review", step: op)
            edited = current
            return state
        }
        case "buildPlan": {
            plan = try await importCore.buildPlan(state, dept, review: try XCTUnwrap(edited, "\(op): no edited review"))
            let goldenPlan = try JSONSerialization.data(withJSONObject: try XCTUnwrap(try result()["plan"]), options: [.sortedKeys])
            XCTAssertEqual(try canonical(plan), goldenPlan, "\(op): plan")
            return state
        }
        case "applyAll", "applyKept": {
            let applied = try await importCore.applyRotaImport(state, dept, plan: plan, warnings: [])
            let pinned = try XCTUnwrap(try result()["warnings"] as? [String], "\(op): no pinned warnings")
            XCTAssertEqual(applied.warnings, pinned, "\(op): warnings")
            return applied.state
        }
        default:
            throw ParityScriptError.message("unknown op \(op)")
        }
    }

    /// The doctor-import path: paste, detect the columns, review as scripted, Confirm.
    @MainActor private func importDoctors(_ step: [String: Any], state: Data, dept: String, core: SetupCore) async throws -> Data {
        let paste = try XCTUnwrap(step["paste"] as? String)
        let grid = try await core.readPastedText(paste)
        var columns = try await core.detectColumns(header: grid.first ?? [])
        columns.name = 0
        columns.grade = 1
        columns.phone = 2
        columns.unit = 3
        columns.headerRow = true
        let rows = try await core.buildRows(state, dept, grid: grid, columns: columns)
        return try await core.applyDoctorImport(state, dept, rows: rows)
    }

    // MARK: Pinned results

    /// Canonical JSON: key order normalised, so values compare byte for byte
    /// whatever order each side's structs serialise in.
    private func canonical(_ data: Data) throws -> Data {
        try JSONSerialization.data(withJSONObject: JSONSerialization.jsonObject(with: data), options: [.sortedKeys])
    }

    private func decoded<T: Decodable>(_ value: Any) throws -> T {
        try JSONDecoder().decode(T.self, from: JSONSerialization.data(withJSONObject: value))
    }

    private func checkFiles(_ files: [RotaReviewFile], _ errors: [RotaFileError], golden: [String: Any], step: String) throws {
        let goldenFiles: [RotaReviewFile] = try decoded(try XCTUnwrap(golden["files"], "\(step): no pinned files"))
        XCTAssertEqual(files, goldenFiles, "\(step): files")
        let goldenErrors: [RotaFileError] = try decoded(try XCTUnwrap(golden["errors"], "\(step): no pinned errors"))
        XCTAssertEqual(errors, goldenErrors, "\(step): errors")
    }

    private func checkReview(_ review: RotaReviewState, golden: [String: Any], key: String = "review", step: String) throws {
        let pinned: RotaReviewState = try decoded(try XCTUnwrap(golden[key], "\(step): no pinned review"))
        XCTAssertEqual(review, pinned, "\(step): review")
    }

    private func checkHelpers(_ helpers: RotaReviewHelpers, golden: [String: Any], step: String) throws {
        let pinned: RotaReviewHelpers = try decoded(try XCTUnwrap(golden["helpers"], "\(step): no pinned helpers"))
        XCTAssertEqual(helpers, pinned, "\(step): helpers")
    }
}
