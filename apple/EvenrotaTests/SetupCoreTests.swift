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

    @MainActor func testFiniteRuleNumbersOutsideIntRangeRoundTripWithoutTrapping() throws {
        // The schema permits finite positive hours/weights beyond Swift Int.
        // Converting those with Int(value) used to trap before core validation.
        for value in [0.0, 300, -1, 1.5, 0.0000001, 1e100, Double(Int.max)] {
            XCTAssertEqual(Double(SetupNumber.text(value)), value)
            let decoded = try JSONSerialization.jsonObject(with: SetupNumber.json(value).data, options: [.fragmentsAllowed])
            XCTAssertEqual((decoded as? NSNumber)?.doubleValue, value)
        }
        XCTAssertEqual(SetupNumber.text(300), "300")
        XCTAssertEqual(SetupNumber.json(300), .int(300))
    }

    @MainActor func testRuleNumberInputPreservesSignsAndInvalidCharacters() {
        for raw in ["-1", "-١", "-۱"] {
            XCTAssertEqual(NumberText.number(raw), "-1")
            XCTAssertEqual(Double(NumberText.number(raw)), -1)
        }
        XCTAssertEqual(Double(NumberText.number("٠.۰۰۰۰۰۰۱")), 0.0000001)
        for raw in ["1x", "١..۲", "--1"] {
            XCTAssertNil(Double(NumberText.number(raw)), "malformed input is not made valid by stripping characters")
        }
    }

    /// Weekend days: a legacy all-seven department marks its Rota view
    /// invalid; after a Scheduler unticks one day the refusal is gone (PR #22
    /// native follow-up). Invented data only.
    @MainActor func testUntickingOneWeekendDayClearsTheViewRefusal() async throws {
        let core = core()
        let fixed = try await core.setWeekendDays(try Fixture.allWeekendState(), "acceptance-separate",
                                                  weekendDays: [0, 1, 2, 3, 4, 5])
        let rota = RotaCore(engine: { await SharedEngine.get() })
        let view = try await rota.view(fixed, departmentId: "acceptance-separate", month: "2026-04",
                                       editing: false, today: "2026-04-15")
        XCTAssertNil(view.validationError)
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

    /// Steps 4–6 helpers: the template menu, the Call Hours arithmetic, the
    /// rules catalogue and the Grade lists, against the web's own results.
    @MainActor func testStepHelpersMatchTheWeb() async throws {
        let core = core()
        let templates = try await core.templateSlots()
        XCTAssertEqual(templates.map(\.id), ["consultant", "senior", "junior-balanced", "night-float"])
        XCTAssertTrue(templates.allSatisfy { !$0.name.isEmpty })

        let end = try await core.callHoursEnd(start: "07:00", hours: 24)
        XCTAssertEqual(end.time, "07:00")
        XCTAssertTrue(end.nextDay)
        let postCall = try await core.createsPostCallDay(start: "07:00", hours: 24)
        XCTAssertTrue(postCall)
        // A Call ending exactly at midnight has no Post-call Day (callHours.ts).
        let midnight = try await core.createsPostCallDay(start: "00:00", hours: 24)
        XCTAssertFalse(midnight)

        // Twenty-eight configurable rules after the phase-2 catalogue merge: every RULES entry that is not
        // structural; fairness and maxContinuousHours keep their words in
        // the String Catalog.
        let catalogue = try await core.rulesCatalog()
        XCTAssertEqual(catalogue.count, 28)
        let added = ["maxConsecutiveNights", "maxConsecutiveLongShifts", "maxConsecutiveDays", "noQuickReturn", "postCallOff", "rollingHours", "dayOffPer7", "maxShiftLength", "cycleBlock", "cycleRest", "cycleRhythm"]
        XCTAssertTrue(Set(added).isSubset(of: Set(catalogue.map(\.id))), "all eleven merged configurable rules remain in the catalogue")
        XCTAssertTrue(catalogue.allSatisfy { !$0.structural })
        XCTAssertTrue(catalogue.map(\.id).contains("orDay"))
        XCTAssertFalse(catalogue.map(\.id).contains("fairness"))
        XCTAssertFalse(catalogue.map(\.id).contains("maxContinuousHours"))

        // gradeSelection: exactly the resident Grades means the key is omitted.
        let grades = [(id: "consultant", name: "Consultant", isResident: false),
                      (id: "senior", name: "Senior", isResident: true),
                      (id: "junior", name: "Junior", isResident: true)]
        let tickLast = try await core.gradeSelection(grades: grades, selected: nil, gradeId: "junior", on: true)
        XCTAssertNil(tickLast)
        let untick = try await core.gradeSelection(grades: grades, selected: nil, gradeId: "junior", on: false)
        XCTAssertEqual(untick, ["senior"])
        let tickNonResident = try await core.gradeSelection(grades: grades, selected: ["senior"], gradeId: "consultant", on: true)
        XCTAssertEqual(tickNonResident, ["consultant", "senior"], "ticking one Grade onto the selection, in department order")
    }

    /// slotFromForm's refusals come back as typed errors and save nothing.
    @MainActor func testSlotFormRefusalsSaveNothing() async throws {
        let core = core()
        var state = try await core.createDepartment(DocumentSession.emptyState, name: "Test Slots", presetId: "generic")
        var dept = try XCTUnwrap(DepartmentSnapshot.active(in: state))
        state = try await core.addTemplateSlots(state, dept.id, templateId: "consultant")
        dept = try XCTUnwrap(DepartmentSnapshot.active(in: state))
        let before = state

        let fields = { (name: String, gradeIds: [String]) -> SlotFormFields in
            var f = SlotFormFields()
            f.name = name
            f.gradeIds = gradeIds
            f.weekdayHours = .init(start: "07:00", hours: "12")
            f.runsOn = [0, 1, 2, 3, 4, 5, 6]
            return f
        }
        let refusal = { (form: SlotFormFields, error: SlotFormError, line: UInt) async throws in
            switch try await core.saveSlot(state, dept.id, slotId: nil, form: form) {
            case .success: XCTFail("saved with \(error)", line: line)
            case .failure(let got): XCTAssertEqual(got, error, line: line)
            }
        }
        try await refusal(fields("", ["senior"]), .nameRequired, #line)
        try await refusal(fields("Consultant", ["senior"]), .nameTaken, #line)
        try await refusal(fields("No Grades", []), .gradesRequired, #line)
        var noHours = fields("No Hours", ["senior"])
        noHours.weekdayHours = .init(start: "07:00", hours: "0")
        try await refusal(noHours, .hours(SlotFormGroups(weekday: true)), #line)
        var badTime = fields("Bad Time", ["senior"])
        badTime.weekdayHours = .init(start: "25:00", hours: "12")
        try await refusal(badTime, .times(SlotFormGroups(weekday: true)), #line)
        var shortTime = fields("Short Time", ["senior"])
        shortTime.weekdayHours = .init(start: "9:5", hours: "12")
        try await refusal(shortTime, .times(SlotFormGroups(weekday: true)), #line)
        XCTAssertEqual(state, before, "every refusal leaves the state alone")
    }

    /// openingBalanceView derives what OpeningBalanceStep derives: the
    /// window, the eligible doctors, the totals doctors, the hints, and
    /// whether the step is resolved or skipped.
    @MainActor func testOpeningBalanceViewDerivesTheStepsMembers() async throws {
        let core = core()
        var state = try await core.createDepartment(DocumentSession.emptyState, name: "Test Opening", presetId: "generic")
        var dept = try XCTUnwrap(DepartmentSnapshot.active(in: state))

        var view = try await core.openingBalanceView(state, dept.id)
        XCTAssertNil(view.firstMonth)
        XCTAssertEqual(view.dates, [])
        XCTAssertNil(view.previousMonth)
        XCTAssertFalse(view.imported)
        XCTAssertFalse(view.resolved)
        XCTAssertFalse(view.skipped)
        XCTAssertNil(view.trainingYearStart)

        state = try await core.setFirstMonth(state, dept.id, month: "2026-04")
        state = try await core.addTemplateSlots(state, dept.id, templateId: "senior")
        dept = try XCTUnwrap(DepartmentSnapshot.active(in: state))
        let slotId = try XCTUnwrap(dept.slots.first?.id)
        var doctor = DoctorFormFields()
        doctor.name = "Test Doctor H"
        doctor.gradeId = "senior"
        switch try await core.saveDoctor(state, dept.id, doctorId: nil, form: doctor) {
        case .success(let next): state = next
        case .failure(let error): throw error
        }
        dept = try XCTUnwrap(DepartmentSnapshot.active(in: state))
        let doctorId = try XCTUnwrap(dept.doctors.first?.id)

        view = try await core.openingBalanceView(state, dept.id)
        XCTAssertEqual(view.firstMonth, "2026-04")
        XCTAssertEqual(view.dates, ["2026-03-29", "2026-03-30", "2026-03-31"])
        XCTAssertEqual(view.previousMonth, "2026-03")
        XCTAssertEqual(view.slots.map(\.doctorIds), [[doctorId]], "the Senior slot is open to its Grade")
        XCTAssertEqual(view.totalsDoctors.map(\.id), [doctorId])
        XCTAssertEqual(view.carryOver, false)
        // The generic Training Year starts in month 7, so April 2026 counts from July 2025.
        XCTAssertEqual(view.trainingYearStart, "2025-07-01")
        XCTAssertFalse(view.resolved, "no Calls on the required dates yet")

        state = try await core.setOpeningCell(state, dept.id, date: "2026-03-30", slotId: slotId, doctorId: doctorId)
        state = try await core.setOpeningTotal(state, dept.id, doctorId: doctorId, field: "total", raw: "12")
        state = try await core.setHolidayWorked(state, dept.id, holidayName: "Test Holiday", doctorId: doctorId, on: true)
        view = try await core.openingBalanceView(state, dept.id)
        XCTAssertTrue(view.resolved)
        XCTAssertEqual(view.cells.map(\.date), ["2026-03-30"])
        XCTAssertEqual(view.totals.map(\.total), [12])
        XCTAssertEqual(view.holidaysWorked.map(\.holidayName), ["Test Holiday"])
        XCTAssertEqual(view.holidaysWorked.map(\.year), [2025], "last year relative to the first month")
    }

    /// Plan 222b: applying a pack through the shared core writes the pack's
    /// settings with provenance; a later rule edit marks it modified; reset
    /// clears it. Invented data only.
    @MainActor func testApplyRulePackWritesSettingsAndProvenance() async throws {
        let core = core()
        var state = try await core.createDepartment(DocumentSession.emptyState, name: "Pack department", presetId: "generic")
        var dept = try XCTUnwrap(DepartmentSnapshot.active(in: state))
        XCTAssertNil(dept.rulePack, "a new department carries no pack")

        let cards = try await core.rulePacks()
        XCTAssertEqual(cards.map(\.id), ["eu-wtd", "eng-tcs", "acgme-general", "acgme-em"])
        XCTAssertTrue(cards.allSatisfy { !$0.sourceTitle.isEmpty && !$0.sourceUrl.isEmpty })

        state = try await core.applyRulePack(state, dept.id, packId: "eng-tcs")
        dept = try XCTUnwrap(DepartmentSnapshot.active(in: state))
        let pack = try XCTUnwrap(dept.rulePack)
        XCTAssertEqual(pack.id, "eng-tcs")
        XCTAssertEqual(pack.version, 1)
        XCTAssertFalse(pack.appliedAt.isEmpty)
        XCTAssertNil(pack.modifiedAt)
        XCTAssertEqual(pack.pending, ["eng-weekly-48", "eng-exception-long-5", "eng-exception-days-8"])
        XCTAssertEqual(dept.rules["rollingHours"]?.max ?? -1, 72)

        let rows = try await core.rulePackDiff(state, dept.id, packId: "eng-tcs")
        XCTAssertTrue(rows.contains { $0.provisionId == "eng-rolling-72" && $0.rowKind == "setting" })
        XCTAssertTrue(rows.contains { $0.provisionId == "eng-weekly-48" && $0.rowKind == "unconfirmed" })

        state = try await core.patchRule(state, dept.id, id: "minRest", change: .object([("hours", .int(12))]))
        dept = try XCTUnwrap(DepartmentSnapshot.active(in: state))
        XCTAssertNotNil(try XCTUnwrap(dept.rulePack).modifiedAt, "a later rules write marks the pack modified")

        state = try await core.resetRulesToPreset(state, dept.id)
        dept = try XCTUnwrap(DepartmentSnapshot.active(in: state))
        XCTAssertNil(dept.rulePack, "reset clears the provenance")
    }
    /// Plan 221b: the fairness-measure controls write through the shared
    /// operations, so the stored bytes match the web's exactly — keys absent
    /// at defaults, presence kept at an explicit zero, one burden-class key
    /// order, and malformed thresholds refused with no write.
    @MainActor func testFairnessMeasureControlsWriteThroughTheSharedOperations() async throws {
        let core = core()
        var state = try await core.createDepartment(DocumentSession.emptyState, name: "Fairness measures", presetId: "generic")
        var dept = try XCTUnwrap(DepartmentSnapshot.active(in: state))
        XCTAssertNil(dept.rules["fairness"]?.night, "a default department stores no measure keys")
        XCTAssertNil(dept.lateFinishAfter)

        // The late-finish threshold: written, malformed refused, cleared to absent.
        state = try await core.setLateFinishAfter(state, dept.id, value: "18:30")
        XCTAssertEqual(DepartmentSnapshot.active(in: state)?.lateFinishAfter, "18:30")
        state = try await core.setLateFinishAfter(state, dept.id, value: "25:99")
        XCTAssertEqual(DepartmentSnapshot.active(in: state)?.lateFinishAfter, "18:30", "a malformed threshold writes nothing")
        state = try await core.setLateFinishAfter(state, dept.id, value: nil)
        XCTAssertNil(DepartmentSnapshot.active(in: state)?.lateFinishAfter)

        // The measure weights and the weekend unit, through the shared patchRule.
        state = try await core.patchRule(state, dept.id, id: "fairness", change: .object([("night", SetupNumber.json(10)), ("weekendUnit", .string("days"))]))
        var fairness = DepartmentSnapshot.active(in: state)?.rules["fairness"]
        XCTAssertEqual(fairness?.night, 10)
        XCTAssertEqual(fairness?.weekendUnit, "days")
        state = try await core.patchRule(state, dept.id, id: "fairness", change: .object([("night", SetupNumber.json(0))]))
        fairness = DepartmentSnapshot.active(in: state)?.rules["fairness"]
        XCTAssertEqual(fairness?.night, 0, "an explicit zero is presence, not absence")
        state = try await core.patchRule(state, dept.id, id: "fairness", change: .object([("night", .null), ("weekendUnit", .null)]))
        fairness = DepartmentSnapshot.active(in: state)?.rules["fairness"]
        XCTAssertNil(fairness?.night)
        XCTAssertNil(fairness?.weekendUnit, "episodes is the absent default")

        // The burden-class weights: stored order first, new classes appended,
        // the key removed when the last class goes, and a blank name refused.
        state = try await core.setBurdenWeight(state, dept.id, name: " hot ", value: 5)
        state = try await core.setBurdenWeight(state, dept.id, name: "take", value: 2)
        XCTAssertTrue(String(decoding: state, as: UTF8.self).contains("\"burdenWeights\":{\"hot\":5,\"take\":2}"), "the shared operation alone fixes the key order")
        state = try await core.setBurdenWeight(state, dept.id, name: "  ", value: 1)
        XCTAssertEqual(DepartmentSnapshot.active(in: state)?.rules["fairness"]?.burdenWeights, ["hot": 5, "take": 2], "a blank name writes nothing")
        state = try await core.setBurdenWeight(state, dept.id, name: "take", value: nil)
        state = try await core.setBurdenWeight(state, dept.id, name: "hot", value: nil)
        XCTAssertFalse(String(decoding: state, as: UTF8.self).contains("burdenWeights"), "an emptied map removes the key")

        // The Slot form's burden class rides the shared slotFromForm: trimmed
        // on save, seeded on re-edit, and cleared back to absent. The generic
        // preset ships grades but no Slots, so the Slot is made here through
        // the shared saveSlot and its grades come from the department.
        dept = try XCTUnwrap(DepartmentSnapshot.active(in: state))
        XCTAssertTrue(dept.slots.isEmpty, "the generic preset starts with no Slots")
        var form = SlotFormFields()
        form.name = "Measure duty"; form.gradeIds = dept.grades.map(\.id)
        form.weekdayHours = .init(start: "08:00", hours: "12")
        form.runsOn = [0, 1, 2, 3, 4, 5, 6]; form.restDaysBefore = "0"; form.restDaysAfter = "2"
        form.burdenClass = " hot "
        switch try await core.saveSlot(state, dept.id, slotId: nil, form: form) {
        case .success(let next): state = next
        case .failure(let error): XCTFail("\(error)"); return
        }
        XCTAssertEqual(DepartmentSnapshot.active(in: state)?.slots.last?.burdenClass, "hot")
        form.burdenClass = ""
        switch try await core.saveSlot(state, dept.id, slotId: DepartmentSnapshot.active(in: state)?.slots.last?.id, form: form) {
        case .success(let next): state = next
        case .failure(let error): XCTFail("\(error)"); return
        }
        XCTAssertNil(DepartmentSnapshot.active(in: state)?.slots.last?.burdenClass)
    }

}
