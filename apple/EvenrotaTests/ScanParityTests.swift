// Boxes-to-rotas parity, independent of each OS's recognition model.
import Foundation
import XCTest
@testable import Evenrota

private struct ScanScript: Decodable {
    struct Grade: Decodable { let name: String; let isResident: Bool }
    struct Case: Decodable { let name: String; let pages: [ScanPdfPage] }
    let initialState: String
    let grades: [Grade]
    let cases: [Case]
}
private struct ScanGoldens: Decodable {
    struct Result: Decodable {
        let name: String
        let rotas: String
        let files: RotaFilesInitReply
        let review: RotaReviewState
        let helpers: RotaReviewHelpers
    }
    let results: [Result]
}

final class ScanParityTests: XCTestCase {
    @MainActor func testScanBoxesFilesReviewAndHelpersMatchNode() async throws {
        let script = try JSONDecoder().decode(ScanScript.self, from: Fixture.data("scan-script.json"))
        let golden = try JSONDecoder().decode(ScanGoldens.self, from: Fixture.data("scan-goldens.json"))
        let state = Data(script.initialState.utf8)
        let dept = try XCTUnwrap(DepartmentSnapshot.active(in: state))
        let department = try ImportCore.departmentJSON(of: state, dept: dept.id)
        let core = ImportCore(engine: { await SharedEngine.get() })
        XCTAssertEqual(script.cases.count, golden.results.count)
        for (index, source) in script.cases.enumerated() {
            let expected = golden.results[index]
            XCTAssertEqual(source.name, expected.name)
            // Call the actual Swift source method. Dropping its grades member
            // changes the Attending Units fixture and fails these exact bytes.
            let rotas = try await core.readRotaBoxes(pages: source.pages, grades: script.grades.map { ($0.name, $0.isResident) })
            XCTAssertEqual(rotas, Data(expected.rotas.utf8), source.name)
            let decided = try await core.rotaFilesInit(sources: JSONInput.array([.object([
                ("kind", .string("pdf")), ("fileName", .string(source.name)), ("rotas", .raw(rotas)),
            ])]).data, department: department, existingMonths: [])
            XCTAssertEqual(decided.files, expected.files.files, source.name)
            XCTAssertEqual(decided.errors, expected.files.errors, source.name)
            let review = try await core.reviewInit(files: decided.files, department: department, presetId: "generic")
            XCTAssertEqual(review, expected.review, source.name)
            let helpers = try await core.reviewHelpers(state: review, department: department, presetId: "generic")
            XCTAssertEqual(helpers, expected.helpers, source.name)
        }
        TestResults.record("scan-parity", ["cases": script.cases.count, "byteIdenticalRotas": script.cases.count])
    }

    @MainActor func testArabicScanApplyUsesTheInjectedClockInBothTimeZones() async throws {
        let script = try JSONDecoder().decode(ScanScript.self, from: Fixture.data("scan-script.json"))
        let pages = try XCTUnwrap(script.cases.first(where: { $0.name == "two-month-arabic" })).pages
        var appliedStates: [Data] = []
        for zone in ["Asia/Riyadh", "America/New_York"] {
            let setup = SetupCore(engine: { await SharedEngine.get() }, ids: SequenceIds())
            setup.clock = SetupClock(instant: Date(timeIntervalSince1970: 1_779_269_400), timeZone: try XCTUnwrap(TimeZone(identifier: zone)))
            let core = ImportCore(core: setup)
            let state = try await setup.createDepartment(DocumentSession.emptyState, name: "Scan Arabic", presetId: "generic")
            let dept = try XCTUnwrap(DepartmentSnapshot.active(in: state))
            let department = try ImportCore.departmentJSON(of: state, dept: dept.id)
            let rotas = try await core.readRotaBoxes(pages: pages, grades: [])
            let decided = try await core.rotaFilesInit(sources: JSONInput.array([.object([
                ("kind", .string("pdf")), ("fileName", .string("Arabic scan")), ("rotas", .raw(rotas)),
            ])]).data, department: department, existingMonths: [])
            XCTAssertEqual(decided.files.map(\.rota.month), ["2026-06", "2026-07"])
            var review = try await core.reviewInit(files: decided.files, department: department, presetId: "generic")
            XCTAssertEqual(review.people.map(\.name), ["ليلى"])
            let grade = try XCTUnwrap(dept.grades.first(where: { !$0.isResident })?.id)
            for i in review.people.indices { review.people[i].gradeId = grade }
            for i in review.slotChoices.indices { review.slotChoices[i].gradeId = grade }
            let plan = try await core.buildPlan(state, dept.id, review: review)
            let applied = try await core.applyRotaImport(state, dept.id, plan: plan, warnings: [])
            XCTAssertEqual(DepartmentSnapshot.active(in: applied.state)?.doctors.map(\.name), ["ليلى"])
            XCTAssertEqual(ImportCoreTests.draftCounts(in: applied.state, dept: dept.id).sorted(), [8, 9])
            appliedStates.append(applied.state)
        }
        XCTAssertEqual(appliedStates[0], appliedStates[1], "injected clock produces byte-identical scan imports in both time zones")
    }

    @MainActor func testMarkerScanCreatesNoPeopleSlotsUnitsOrCallsBeforeOrAfterConfirm() async throws {
        let script = try JSONDecoder().decode(ScanScript.self, from: Fixture.data("scan-script.json"))
        let pages = try XCTUnwrap(script.cases.first(where: { $0.name == "markers" })).pages
        let setup = SetupCore(engine: { await SharedEngine.get() }, ids: SequenceIds())
        let core = ImportCore(core: setup)
        let state = try await setup.createDepartment(DocumentSession.emptyState, name: "Scan markers", presetId: "generic")
        let id = try XCTUnwrap(DepartmentSnapshot.active(in: state)?.id)
        let department = try ImportCore.departmentJSON(of: state, dept: id)
        let rotas = try await core.readRotaBoxes(pages: pages, grades: [])
        let decided = try await core.rotaFilesInit(sources: JSONInput.array([.object([
            ("kind", .string("pdf")), ("fileName", .string("Scan markers")), ("rotas", .raw(rotas)),
        ])]).data, department: department, existingMonths: [])
        XCTAssertEqual(decided.files.count, 1)
        XCTAssertTrue(decided.files[0].rota.warnings.joined().contains("لا يوجد"))
        var review = try await core.reviewInit(files: decided.files, department: department, presetId: "generic")
        XCTAssertTrue(review.people.isEmpty)
        for i in review.slotChoices.indices { review.slotChoices[i].include = false }
        let before = state
        let plan = try await core.buildPlan(state, id, review: review)
        XCTAssertEqual(state, before)
        let applied = try await core.applyRotaImport(state, id, plan: plan, warnings: [])
        let snapshot = try XCTUnwrap(DepartmentSnapshot.active(in: applied.state))
        XCTAssertTrue(snapshot.doctors.isEmpty && snapshot.slots.isEmpty && snapshot.units.isEmpty)
        XCTAssertTrue(ImportCoreTests.draftCounts(in: applied.state, dept: id).allSatisfy { $0 == 0 })
    }
}
