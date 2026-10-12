// Plan 215b: native inputs and shared staffing operations, with invented data.
import Foundation
import XCTest
@testable import Evenrota

final class StaffingTests: XCTestCase {
    @MainActor func testStaffingGenerationMatchesNodeIncludingDoctorTieBreak() async throws {
        let host = await SharedEngine.get()
        let result = try await host.generate(Fixture.data("fixture-staffing.json"))
        let object = try jsonObject(result)
        let stages = try XCTUnwrap(object["stages"] as? [[String: Any]])
        XCTAssertTrue(stages.allSatisfy { $0["status"] as? String == "optimal" })
        let calls = try XCTUnwrap(object["calls"] as? [[String: String]])
        XCTAssertEqual(calls.count, 3)
        XCTAssertTrue(calls.contains { $0["doctorId"] == "j1" })
        let canonical = try await host.canonicalResult(result.json)
        XCTAssertEqual(Data(canonical.utf8), try Fixture.data("reference-staffing.json"))
        var reversed = object
        reversed["calls"] = Array(calls.reversed())
        let reversedCanonical = try await host.canonicalResult(JSONSerialization.data(withJSONObject: reversed))
        XCTAssertEqual(Data(reversedCanonical.utf8), try Fixture.data("reference-staffing.json"))
        let served = await host.schemeLog().filter { $0.kind == .served }
        XCTAssertFalse(served.isEmpty)
        XCTAssertTrue(served.allSatisfy { $0.url.hasPrefix("evenrota-core://") })
        TestResults.record("staffing-generation", ["calls": calls.count, "optimal": true, "byteEqual": true, "loads": served.map(\.url)])
    }

    @MainActor func testAppleSlotEditPreservesCountAndRefusesZeroWithoutSpendingIds() async throws {
        let ids = SequenceIds(prefix: "staff-")
        let core = SetupCore(engine: { await SharedEngine.get() }, ids: ids)
        var state = try await core.createDepartment(DocumentSession.emptyState, name: "Invented staffing", presetId: "generic")
        let deptId = try XCTUnwrap(DepartmentSnapshot.active(in: state)?.id)
        var form = SlotFormFields()
        form.name = "Team"
        form.gradeIds = ["junior"]
        form.weekdayHours = .init(start: "07:00", hours: "8")
        form.runsOn = [0, 1, 2, 3, 4, 5, 6]
        form.weekdayCount = "٢"
        form.weekendCountDifferent = true
        form.weekendCount = "۳"
        form.holidayCountDifferent = true
        form.holidayCount = "1"
        switch try await core.saveSlot(state, deptId, slotId: nil, form: form) {
        case .success(let next): state = next
        case .failure(let error): throw error
        }
        let slot = try XCTUnwrap(DepartmentSnapshot.active(in: state)?.slots.first)
        XCTAssertEqual(slot.count, .init(weekday: 2, weekend: 3, holiday: 1))
        // The same seedStaffing + SlotFormFields mapping used by SlotFormSheet.
        var edit = form
        edit.seedStaffing(slot.count)
        edit.name = "Team renamed"
        switch try await core.saveSlot(state, deptId, slotId: slot.id, form: edit) {
        case .success(let next): state = next
        case .failure(let error): throw error
        }
        XCTAssertEqual(DepartmentSnapshot.active(in: state)?.slots.first?.count, slot.count)
        let before = state
        let idsBefore = ids.used
        edit.name = "Bad count"
        edit.weekdayCount = "0"
        switch try await core.saveSlot(state, deptId, slotId: nil, form: edit) {
        case .success: XCTFail("zero staffing was accepted")
        case .failure(let error): XCTAssertEqual(error, .counts(.init(weekday: true)))
        }
        XCTAssertEqual(state, before)
        XCTAssertEqual(ids.used, idsBefore)
        TestResults.record("staffing-count-edit", ["weekday": 2, "weekend": 3, "holiday": 1, "preserved": true, "zeroRefused": true])
    }

    @MainActor func testOpeningListsPreservePeersAcrossAddReplaceRemoveAndCapacityRefusal() async throws {
        let core = SetupCore(engine: { await SharedEngine.get() }, ids: SequenceIds())
        let backup = try await BackupFile.read(Fixture.data("backup-v3-staffing.json"), using: await SharedEngine.get())
        // The first record is the invented staffing case; the envelope's active
        // record is intentionally the second legacy case for backup compatibility.
        var root = try XCTUnwrap(JSONSerialization.jsonObject(with: backup.state) as? [String: Any])
        let records = try XCTUnwrap(root["departments"] as? [[String: Any]])
        root["activeDepartmentId"] = (records[0]["department"] as? [String: Any])?["id"]
        var state = try JSONSerialization.data(withJSONObject: root)
        let dept = try XCTUnwrap(DepartmentSnapshot.active(in: state))
        let slot = try XCTUnwrap(dept.slots.first)
        state = try await core.setFirstMonth(state, dept.id, month: "2026-07")
        let view = try await core.openingBalanceView(state, dept.id)
        let date = try XCTUnwrap(view.dates.last)
        let ids = dept.doctors.filter { slot.gradeIds.contains($0.gradeId) }.map(\.id)
        XCTAssertGreaterThanOrEqual(ids.count, 3)
        state = try await core.setOpeningCell(state, dept.id, date: date, slotId: slot.id, doctorId: ids[0], mode: "add")
        state = try await core.setOpeningCell(state, dept.id, date: date, slotId: slot.id, doctorId: ids[1], mode: "add")
        let full = try await core.openingBalanceView(state, dept.id)
        let cell = try XCTUnwrap(full.listCells.first { $0.date == date && $0.slotId == slot.id })
        XCTAssertEqual(cell.holders.map(\.doctorId), [ids[0], ids[1]])
        XCTAssertFalse(cell.canAdd)
        let refused = try await core.setOpeningCell(state, dept.id, date: date, slotId: slot.id, doctorId: ids[2], mode: "add")
        XCTAssertEqual(refused, state)
        state = try await core.setOpeningCell(state, dept.id, date: date, slotId: slot.id, doctorId: ids[2], replaceDoctorId: ids[1])
        state = try await core.setOpeningCell(state, dept.id, date: date, slotId: slot.id, doctorId: "", replaceDoctorId: ids[2])
        let after = try await core.openingBalanceView(state, dept.id)
        XCTAssertEqual(after.listCells.first { $0.date == date && $0.slotId == slot.id }?.holders.map(\.doctorId), [ids[0]])
        TestResults.record("staffing-opening", ["allHoldersVisible": true, "peerPreserved": true, "capacityRefused": true])
    }
}
