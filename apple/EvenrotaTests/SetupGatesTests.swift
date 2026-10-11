// Plan 206 step 4, gates a–c through the screens' own path (session edits,
// the doctor form's fields, the import review's row edits, the injected
// clock). Invented data only.
import Foundation
import XCTest
@testable import Evenrota

final class SetupGatesTests: XCTestCase {
    @MainActor private func freshWindow(in folder: URL) async -> DocumentSession {
        let engine = await SharedEngine.get()
        let window = DocumentSession(store: DocumentStore(directory: folder), engine: { engine })
        await window.load()
        return window
    }

    @MainActor private func makeCore(_ engine: EngineHost, ids: NewIdSource, clock: SetupClock) -> SetupCore {
        SetupCore(engine: { engine }, ids: ids, clock: clock)
    }

    @MainActor private func riyadhClock(_ iso: String) throws -> SetupClock {
        let zone = try XCTUnwrap(TimeZone(identifier: "Asia/Riyadh"))
        return SetupClock(instant: try XCTUnwrap(ISO8601DateFormatter().date(from: iso)), timeZone: zone)
    }

    /// Gate a: remove every removable thing, set numbers to 0, re-edit a
    /// doctor, then save, reload and compare exactly.
    @MainActor func testRemovalAndZeroAndReeditSurviveSaveAndReload() async throws {
        let folder = try StoreFolder.make()
        let engine = await SharedEngine.get()
        let window = await freshWindow(in: folder)
        let ids = SequenceIds()
        let core = makeCore(engine, ids: ids, clock: try riyadhClock("2026-04-15T09:00:00Z"))
        func edit(_ transform: @escaping SetupModel.Transform) async throws {
            let applied = try await window.edit(transform)
            XCTAssertTrue(applied, "every scripted edit lands")
        }

        try await edit { try await core.createDepartment($0, name: "Test Department A", presetId: "generic") }
        let dept = try XCTUnwrap(DepartmentSnapshot.active(in: try XCTUnwrap(window.state)))
        let consultantGrade = try XCTUnwrap(dept.grades.first { !$0.isResident }, "the generic preset has a consultant grade")
        let residentGrade = try XCTUnwrap(dept.grades.first { $0.isResident }, "the generic preset has a resident grade")

        try await edit { try await core.addUnit($0, dept.id) }
        let unitId = try XCTUnwrap(DepartmentSnapshot.active(in: try XCTUnwrap(window.state))?.units.last?.id)
        try await edit { try await core.renameUnit($0, dept.id, unitId: unitId, name: "Test Unit 1") }
        try await edit { try await core.addUnit($0, dept.id) }
        let spareUnitId = try XCTUnwrap(DepartmentSnapshot.active(in: try XCTUnwrap(window.state))?.units.last?.id)
        try await edit { try await core.addGrade($0, dept.id, name: "Test Temporary Grade") }
        let tempGradeId = try XCTUnwrap(DepartmentSnapshot.active(in: try XCTUnwrap(window.state))?.grades.last?.id)

        var consultant = DoctorFormFields()
        consultant.name = "Test Doctor A"
        consultant.gradeId = consultantGrade.id
        consultant.unitId = unitId
        consultant.phone = "0500000001"
        consultant.orWeekdays = [0]
        consultant.clinics = [.init(weekday: 0, part: "am")]
        consultant.maxCalls = "3"
        let consultantForm = consultant
        try await edit {
            switch try await core.saveDoctor($0, dept.id, doctorId: nil, form: consultantForm) {
            case .success(let next): return next
            case .failure(let error): throw error
            }
        }
        let consultantId = try XCTUnwrap(DepartmentSnapshot.active(in: try XCTUnwrap(window.state))?.doctors.first { $0.name == "Test Doctor A" }?.id)
        let month = try await core.thisMonthRange()
        var resident = DoctorFormFields()
        resident.resident = true
        resident.name = "Test Doctor B"
        resident.gradeId = residentGrade.id
        resident.phone = "0500000002"
        resident.trainingLevel = "2"
        resident.attachments = [.init(consultantId: consultantId, from: month.from, to: month.to)]
        let residentForm = resident
        try await edit {
            switch try await core.saveDoctor($0, dept.id, doctorId: nil, form: residentForm) {
            case .success(let next): return next
            case .failure(let error): throw error
            }
        }

        // Removal: the temporary grade, the spare unit, the resident.
        try await edit { try await core.removeGrade($0, dept.id, gradeId: tempGradeId) }
        try await edit { try await core.removeUnit($0, dept.id, unitId: spareUnitId) }
        let residentId = try XCTUnwrap(DepartmentSnapshot.active(in: try XCTUnwrap(window.state))?.doctors.first { $0.name == "Test Doctor B" }?.id)
        try await edit { try await core.deleteDoctor($0, dept.id, doctorId: residentId) }
        // Zero: an empty weekend and 0 caps; re-edit the consultant's name.
        try await edit { try await core.setWeekendDays($0, dept.id, weekendDays: []) }
        var reedit = consultantForm
        reedit.name = "Test Doctor A Edited"
        reedit.maxCalls = "0"
        reedit.maxWeekends = "0"
        let reeditForm = reedit
        try await edit {
            switch try await core.saveDoctor($0, dept.id, doctorId: consultantId, form: reeditForm) {
            case .success(let next): return next
            case .failure(let error): throw error
            }
        }
        // An import from pasted text, reviewed and confirmed.
        let grid = try await core.readPastedText("Name\tPhone\nTest Doctor D\t0500000004\n")
        var columns = try await core.detectColumns(header: grid.first ?? [])
        columns.name = 0
        columns.phone = 1
        var rows = try await core.buildRows(window.state ?? DocumentSession.emptyState, dept.id, grid: grid, columns: columns)
        XCTAssertEqual(rows.map(\.name), ["Test Doctor D"], "the header row is detected, one doctor reviewed")
        rows[0] = ImportRowEdit.grade(rows[0], consultantGrade.id, noGradeProblem: String(localized: .importDoctorsProblemNoGrade))
        let reviewed = rows
        try await edit { try await core.applyDoctorImport($0, dept.id, rows: reviewed) }

        let before = try XCTUnwrap(window.state)
        await window.flush()
        let version = window.saveVersion
        XCTAssertGreaterThan(version, 0)
        let reloaded = await freshWindow(in: folder)
        XCTAssertEqual(reloaded.saveVersion, version)
        // Loading migrates, so the round trip compares as values, exactly
        // (plan 205 gate a); the removals, zeros and re-edit must survive it.
        let after = try XCTUnwrap(reloaded.state)
        try assertSameJSON(after, before, "save then reload compares exactly")
        let snap = try XCTUnwrap(DepartmentSnapshot.active(in: after))
        XCTAssertFalse(snap.grades.map(\.id).contains(tempGradeId), "the temporary grade is gone")
        XCTAssertFalse(snap.units.map(\.id).contains(spareUnitId), "the spare unit is gone")
        XCTAssertFalse(snap.doctors.map(\.name).contains("Test Doctor B"), "the resident is gone")
        XCTAssertEqual(snap.weekendDays, [])
        let edited = try XCTUnwrap(snap.doctors.first { $0.id == consultantId })
        XCTAssertEqual(edited.name, "Test Doctor A Edited")
        XCTAssertEqual(edited.maxCallsPerMonth, 0)
        XCTAssertEqual(edited.maxWeekendsPerMonth, 0)
        XCTAssertTrue(snap.doctors.map(\.name).contains("Test Doctor D"), "the import landed")
    }

    /// Gate b: Arabic names, and phones in both Arabic digit families, through
    /// the doctor forms and the import. Phones are kept as typed.
    @MainActor func testArabicNamesAndBothDigitFamilies() async throws {
        let folder = try StoreFolder.make()
        let engine = await SharedEngine.get()
        let window = await freshWindow(in: folder)
        let core = makeCore(engine, ids: SequenceIds(), clock: try riyadhClock("2026-04-15T09:00:00Z"))
        func edit(_ transform: @escaping SetupModel.Transform) async throws {
            let applied = try await window.edit(transform)
            XCTAssertTrue(applied)
        }

        try await edit { try await core.createDepartment($0, name: "قسم التجربة", presetId: "generic") }
        let dept = try XCTUnwrap(DepartmentSnapshot.active(in: try XCTUnwrap(window.state)))
        let consultantGrade = try XCTUnwrap(dept.grades.first { !$0.isResident })
        let residentGrade = try XCTUnwrap(dept.grades.first { $0.isResident })

        var consultant = DoctorFormFields()
        consultant.name = "د. سارة أحمد"
        consultant.gradeId = consultantGrade.id
        consultant.phone = "٠٥٠٠٠٠٠٠٠١"
        let consultantForm = consultant
        try await edit {
            switch try await core.saveDoctor($0, dept.id, doctorId: nil, form: consultantForm) {
            case .success(let next): return next
            case .failure(let error): throw error
            }
        }
        var resident = DoctorFormFields()
        resident.resident = true
        resident.name = "د. ليلى حسن"
        resident.gradeId = residentGrade.id
        resident.phone = "۰۵۰۰۰۰۰۰۰۲"
        resident.trainingLevel = "3"
        let residentForm = resident
        try await edit {
            switch try await core.saveDoctor($0, dept.id, doctorId: nil, form: residentForm) {
            case .success(let next): return next
            case .failure(let error): throw error
            }
        }

        let grid = try await core.readPastedText("Name\tPhone\nد. عمر خالد\t٠٥٠٠٠٠٠٠٠٣\nTest Doctor E\t۰۵۰۰۰۰۰۰۰۴\n")
        var columns = try await core.detectColumns(header: grid.first ?? [])
        columns.name = 0
        columns.phone = 1
        var rows = try await core.buildRows(window.state ?? DocumentSession.emptyState, dept.id, grid: grid, columns: columns)
        XCTAssertEqual(rows.map(\.name), ["د. عمر خالد", "Test Doctor E"], "the header row is detected, two doctors reviewed")
        rows[0] = ImportRowEdit.grade(rows[0], consultantGrade.id, noGradeProblem: String(localized: .importDoctorsProblemNoGrade))
        rows[1] = ImportRowEdit.grade(rows[1], consultantGrade.id, noGradeProblem: String(localized: .importDoctorsProblemNoGrade))
        let reviewed = rows
        try await edit { try await core.applyDoctorImport($0, dept.id, rows: reviewed) }

        // The forms keep phones as typed; the shared import operation reads
        // both digit families and stores the web's normalised ASCII digits.
        XCTAssertEqual(rows[0].phone, "0500000003")
        XCTAssertEqual(rows[1].phone, "0500000004")
        let text = String(decoding: window.state ?? Data(), as: UTF8.self)
        for expected in ["د. سارة أحمد", "٠٥٠٠٠٠٠٠٠١", "د. ليلى حسن", "۰۵۰۰۰۰۰۰۰۲", "د. عمر خالد", "0500000003", "0500000004"] {
            XCTAssertTrue(text.contains(expected), "\(expected) survives the forms and the import")
        }
        let scalars = Set(text.unicodeScalars.map(\.value))
        XCTAssertTrue(scalars.contains(0x0661), "U+0660–0669 present")
        XCTAssertTrue(scalars.contains(0x06F2), "U+06F0–06F9 present")
    }

    /// Gate c: "This month" and "This quarter" under America/New_York and
    /// Asia/Riyadh, at an instant where the two zones are on different dates.
    /// 2026-03-31T22:30:00Z is 18:30 on 31 March in New York and 01:30 on
    /// 1 April in Riyadh.
    @MainActor func testThisMonthAndQuarterInNewYorkAndRiyadh() async throws {
        let engine = await SharedEngine.get()
        let instant = try XCTUnwrap(ISO8601DateFormatter().date(from: "2026-03-31T22:30:00Z"))
        let newYork = try XCTUnwrap(TimeZone(identifier: "America/New_York"))

        let nyCore = makeCore(engine, ids: SequenceIds(prefix: "ny-"),
                          clock: SetupClock(instant: instant, timeZone: newYork))
        XCTAssertEqual(nyCore.clock.today(), "2026-03-31")
        let nyMonth = try await nyCore.thisMonthRange()
        XCTAssertEqual(nyMonth.from, "2026-03-01")
        XCTAssertEqual(nyMonth.to, "2026-03-31")
        let nyQuarter = try await nyCore.thisQuarterRange()
        XCTAssertEqual(nyQuarter.from, "2026-01-01")
        XCTAssertEqual(nyQuarter.to, "2026-03-31")

        let riyadhCore = makeCore(engine, ids: SequenceIds(prefix: "ry-"),
                             clock: SetupClock(instant: instant, timeZone: try XCTUnwrap(TimeZone(identifier: "Asia/Riyadh"))))
        XCTAssertEqual(riyadhCore.clock.today(), "2026-04-01")
        let ryMonth = try await riyadhCore.thisMonthRange()
        XCTAssertEqual(ryMonth.from, "2026-04-01")
        XCTAssertEqual(ryMonth.to, "2026-04-30")
        let ryQuarter = try await riyadhCore.thisQuarterRange()
        XCTAssertEqual(ryQuarter.from, "2026-04-01")
        XCTAssertEqual(ryQuarter.to, "2026-06-30")

        // The Attachment quick-fill stores the zone's own month on each side.
        let nyAttachment = try await attachment(in: nyCore, engine: engine)
        XCTAssertEqual(nyAttachment.from, "2026-03-01")
        XCTAssertEqual(nyAttachment.to, "2026-03-31")
        let ryAttachment = try await attachment(in: riyadhCore, engine: engine)
        XCTAssertEqual(ryAttachment.from, "2026-04-01")
        XCTAssertEqual(ryAttachment.to, "2026-04-30")
    }

    /// Gate a (steps 4–6): remove every Slot — one holding Calls in a month's
    /// Draft and Pins and named in a doctor's Exception — the Academic Day
    /// and both its doctor lists, every optional rule limit, the first month
    /// and every totals field; re-edit one Slot emptying every optional key;
    /// then save, reload and compare exactly.
    @MainActor func testRemovalOfSlotsAcademicDayLimitsAndOpeningBalanceSurvivesSaveAndReload() async throws {
        let folder = try StoreFolder.make()
        let engine = await SharedEngine.get()
        let window = await freshWindow(in: folder)
        let core = makeCore(engine, ids: SequenceIds(), clock: try riyadhClock("2026-04-15T09:00:00Z"))
        func edit(_ transform: @escaping SetupModel.Transform) async throws {
            let applied = try await window.edit(transform)
            XCTAssertTrue(applied, "every scripted edit lands")
        }
        func snap() throws -> DepartmentSnapshot {
            try XCTUnwrap(DepartmentSnapshot.active(in: try XCTUnwrap(window.state)))
        }

        try await edit { try await core.createDepartment($0, name: "Test Department G", presetId: "generic") }
        var dept = try snap()
        let consultantGrade = try XCTUnwrap(dept.grades.first { !$0.isResident })
        let residentGrade = try XCTUnwrap(dept.grades.first { $0.isResident })

        var consultant = DoctorFormFields()
        consultant.name = "Test Doctor G"
        consultant.gradeId = consultantGrade.id
        let consultantForm = consultant
        try await edit {
            switch try await core.saveDoctor($0, dept.id, doctorId: nil, form: consultantForm) {
            case .success(let next): return next
            case .failure(let error): throw error
            }
        }
        var resident = DoctorFormFields()
        resident.resident = true
        resident.name = "Test Doctor H"
        resident.gradeId = residentGrade.id
        resident.trainingLevel = "1"
        let residentForm = resident
        try await edit {
            switch try await core.saveDoctor($0, dept.id, doctorId: nil, form: residentForm) {
            case .success(let next): return next
            case .failure(let error): throw error
            }
        }
        dept = try snap()
        let consultantId = try XCTUnwrap(dept.doctors.first { $0.name == "Test Doctor G" }?.id)
        let residentId = try XCTUnwrap(dept.doctors.first { $0.name == "Test Doctor H" }?.id)

        try await edit { try await core.addTemplateSlots($0, dept.id, templateId: "junior-balanced") }
        try await edit { try await core.addTemplateSlots($0, dept.id, templateId: "night-float") }
        dept = try snap()
        XCTAssertEqual(dept.slots.count, 3)
        let slotA = try XCTUnwrap(dept.slots.first?.id)

        // One Slot with every optional key, then re-edited with none.
        var full = SlotFormFields()
        full.name = "Test Full"
        full.gradeIds = [residentGrade.id]
        full.weekdayHours = .init(start: "16:00", hours: "15")
        full.weekendDifferent = true
        full.weekendHours = .init(start: "07:00", hours: "24")
        full.runsOn = [0, 1, 2, 3, 4, 5, 6]
        full.balanceGroup = "Test Group"
        full.weekendBlock = true
        full.nightFloat = true
        full.blockLength = "7"
        full.restDaysBefore = "1"
        full.restDaysAfter = "2"
        full.countsAsCall = false
        let fullForm = full
        try await edit {
            switch try await core.saveSlot($0, dept.id, slotId: nil, form: fullForm) {
            case .success(let next): return next
            case .failure(let error): throw error
            }
        }
        dept = try snap()
        let fullId = try XCTUnwrap(dept.slots.first { $0.name == "Test Full" }?.id)
        let stored = try XCTUnwrap(dept.slots.first { $0.id == fullId })
        XCTAssertEqual(stored.weekendHours?.hours, 24)
        XCTAssertEqual(stored.balanceGroup, "Test Group")
        XCTAssertTrue(stored.weekendBlock)
        XCTAssertEqual(stored.nightFloat?.blockLength, 7)
        var emptied = SlotFormFields()
        emptied.name = "Test Full"
        emptied.gradeIds = [residentGrade.id]
        emptied.weekdayHours = .init(start: "07:00", hours: "12")
        emptied.runsOn = [0, 1, 2, 3, 4, 5, 6]
        let emptiedForm = emptied
        try await edit {
            switch try await core.saveSlot($0, dept.id, slotId: fullId, form: emptiedForm) {
            case .success(let next): return next
            case .failure(let error): throw error
            }
        }
        let reedited = try XCTUnwrap(snap().slots.first { $0.id == fullId })
        XCTAssertNil(reedited.weekendHours)
        XCTAssertNil(reedited.holidayHours)
        XCTAssertNil(reedited.weekdays, "every weekday ticked means the key is omitted")
        XCTAssertNil(reedited.balanceGroup)
        XCTAssertFalse(reedited.weekendBlock)
        XCTAssertNil(reedited.nightFloat)
        XCTAssertNil(reedited.countsAsCall, "back to the default")

        // Slot A names an Exception, a history Call, and a month's Draft and
        // Pins; the month's Revision must survive its removal untouched. No
        // setup operation writes a MonthRecord, so the month is seeded as
        // literal JSON in the same fixed key order on every run.
        var excluding = consultantForm
        excluding.excludedSlotIds = [slotA]
        let excludingForm = excluding
        try await edit {
            switch try await core.saveDoctor($0, dept.id, doctorId: consultantId, form: excludingForm) {
            case .success(let next): return next
            case .failure(let error): throw error
            }
        }
        try await edit { try await core.setFirstMonth($0, dept.id, month: "2026-04") }
        try await edit { try await core.setOpeningCell($0, dept.id, date: "2026-03-30", slotId: slotA, doctorId: consultantId) }
        try await edit {
            let text = String(decoding: $0, as: UTF8.self)
            XCTAssertTrue(text.contains("\"months\":{}"), "no month exists yet")
            let call = "{\"date\":\"2026-03-30\",\"slotId\":\"\(slotA)\",\"doctorId\":\"\(consultantId)\"}"
            let revision = "{\"calls\":[{\"date\":\"2026-03-29\",\"slotId\":\"\(slotA)\",\"doctorId\":\"\(consultantId)\"}],\"changes\":[]}"
            let month = "{\"month\":\"2026-03\",\"draft\":[\(call)],\"pinned\":[\(call)],\"revisions\":[\(revision)],\"pendingKinds\":{\"2026-03-30|\(slotA)\":\"swap\"}}"
            return Data(text.replacingOccurrences(of: "\"months\":{}", with: "\"months\":{\"2026-03\":\(month)}").utf8)
        }
        try await edit { try await core.removeSlot($0, dept.id, slotId: slotA) }
        dept = try snap()
        XCTAssertFalse(dept.slots.map(\.id).contains(slotA))
        XCTAssertEqual(dept.doctor(consultantId)?.excludedSlotIds, [], "the Exception loses the Slot")
        var monthCalls = try monthRecord(in: window, month: "2026-03")
        XCTAssertEqual((monthCalls["draft"] as? [Any])?.count, 0, "the Draft loses the Slot's Calls")
        XCTAssertEqual((monthCalls["pinned"] as? [Any])?.count, 0, "the Pins lose the Slot's Calls")
        let revisions = try XCTUnwrap(monthCalls["revisions"] as? [[String: Any]])
        XCTAssertEqual(revisions.count, 1, "the published Revision is never rewritten")
        XCTAssertEqual((revisions[0]["calls"] as? [[String: Any]])?.count, 1)
        XCTAssertNotNil(monthCalls["pendingKinds"], "pendingKinds carries through untouched")

        // Every remaining Slot goes too.
        for slot in dept.slots.map(\.id) {
            let slotId = slot
            try await edit { try await core.removeSlot($0, dept.id, slotId: slotId) }
        }
        XCTAssertEqual((try snap()).slots, [])

        // The Academic Day and both its doctor lists.
        try await edit { try await core.setAcademicDayEnabled($0, dept.id, on: true) }
        try await edit { try await core.addAcademicDoctor($0, dept.id, list: "alsoReleased", doctorId: residentId) }
        try await edit { try await core.addAcademicDoctor($0, dept.id, list: "notReleased", doctorId: consultantId) }
        XCTAssertEqual((try snap()).academicDay?.alsoReleased, [residentId])
        try await edit { try await core.setAcademicDayEnabled($0, dept.id, on: false) }
        XCTAssertNil((try snap()).academicDay)

        // Every optional rule limit, set then cleared.
        try await edit { try await core.setRuleGradeLimit($0, dept.id, rule: "maxCallsPerMonth", gradeId: residentGrade.id, value: 5) }
        XCTAssertEqual((try snap()).rules["maxCallsPerMonth"]?.byGrade, [residentGrade.id: 5])
        try await edit { try await core.setRuleGradeLimit($0, dept.id, rule: "maxCallsPerMonth", gradeId: residentGrade.id, value: nil) }
        XCTAssertNil((try snap()).rules["maxCallsPerMonth"]?.byGrade)
        try await edit { try await core.setTrainingLevelLimit($0, dept.id, key: "2", value: 6) }
        XCTAssertEqual((try snap()).rules["maxCallsPerMonth"]?.byTrainingLevel, ["2": 6])
        try await edit { try await core.setTrainingLevelLimit($0, dept.id, key: "2", value: nil) }
        XCTAssertNil((try snap()).rules["maxCallsPerMonth"]?.byTrainingLevel)

        // The first month and every totals field.
        try await edit { try await core.setOpeningTotal($0, dept.id, doctorId: consultantId, field: "total", raw: "10") }
        try await edit { try await core.setHolidayWorked($0, dept.id, holidayName: "Test Holiday", doctorId: consultantId, on: true) }
        try await edit { try await core.setOpeningTotal($0, dept.id, doctorId: consultantId, field: "total", raw: "0") }
        try await edit { try await core.setHolidayWorked($0, dept.id, holidayName: "Test Holiday", doctorId: consultantId, on: false) }
        try await edit { try await core.setFirstMonth($0, dept.id, month: nil) }
        let view = try await core.openingBalanceView(try XCTUnwrap(window.state), dept.id)
        XCTAssertNil(view.firstMonth)
        XCTAssertEqual(view.totals, [])
        XCTAssertEqual(view.holidaysWorked, [])
        XCTAssertEqual(view.cells, [], "no window without a first month")

        let before = try XCTUnwrap(window.state)
        await window.flush()
        let version = window.saveVersion
        XCTAssertGreaterThan(version, 0)
        let reloaded = await freshWindow(in: folder)
        XCTAssertEqual(reloaded.saveVersion, version)
        let after = try XCTUnwrap(reloaded.state)
        try assertSameJSON(after, before, "save then reload compares exactly")
        let snapReloaded = try XCTUnwrap(DepartmentSnapshot.active(in: after))
        XCTAssertEqual(snapReloaded.slots, [])
        XCTAssertNil(snapReloaded.academicDay)
        XCTAssertNil(snapReloaded.rules["maxCallsPerMonth"]?.byGrade)
        XCTAssertNil(snapReloaded.rules["maxCallsPerMonth"]?.byTrainingLevel)
        monthCalls = try monthRecord(in: reloaded.state ?? Data(), month: "2026-03")
        XCTAssertEqual((monthCalls["draft"] as? [Any])?.count, 0)
    }

    /// Gate b (steps 4–6): Arabic Slot names, Balance groups and Holiday
    /// names pass through the forms as typed; both Arabic digit families
    /// pass through the numeric controls (NumberText.digits) into the Slot
    /// hours fields and the Opening Balance totals.
    @MainActor func testArabicSlotsGroupsHolidaysAndBothDigitFamilies() async throws {
        // The numeric controls read both digit families as 0–9.
        XCTAssertEqual(NumberText.digits("١٢"), "12")
        XCTAssertEqual(NumberText.digits("۱۲"), "12")
        XCTAssertEqual(NumberText.digits("07:00"), "0700", "only digits survive")

        let folder = try StoreFolder.make()
        let engine = await SharedEngine.get()
        let window = await freshWindow(in: folder)
        let core = makeCore(engine, ids: SequenceIds(), clock: try riyadhClock("2026-04-15T09:00:00Z"))
        func edit(_ transform: @escaping SetupModel.Transform) async throws {
            let applied = try await window.edit(transform)
            XCTAssertTrue(applied)
        }

        try await edit { try await core.createDepartment($0, name: "قسم التجربة", presetId: "generic") }
        var dept = try XCTUnwrap(DepartmentSnapshot.active(in: try XCTUnwrap(window.state)))
        let residentGrade = try XCTUnwrap(dept.grades.first { $0.isResident })

        var slot = SlotFormFields()
        slot.name = "وردية الاختبار"
        slot.gradeIds = [residentGrade.id]
        slot.weekdayHours = .init(start: "07:00", hours: NumberText.digits("١٢"))
        slot.runsOn = [0, 1, 2, 3, 4, 5, 6]
        slot.balanceGroup = "مجموعة أ"
        let slotForm = slot
        try await edit {
            switch try await core.saveSlot($0, dept.id, slotId: nil, form: slotForm) {
            case .success(let next): return next
            case .failure(let error): throw error
            }
        }
        dept = try XCTUnwrap(DepartmentSnapshot.active(in: try XCTUnwrap(window.state)))
        let saved = try XCTUnwrap(dept.slots.first)
        XCTAssertEqual(saved.name, "وردية الاختبار")
        XCTAssertEqual(saved.weekdayHours.hours, 12)
        XCTAssertEqual(saved.balanceGroup, "مجموعة أ")

        var doctor = DoctorFormFields()
        doctor.name = "Test Doctor I"
        doctor.gradeId = residentGrade.id
        let doctorForm = doctor
        try await edit {
            switch try await core.saveDoctor($0, dept.id, doctorId: nil, form: doctorForm) {
            case .success(let next): return next
            case .failure(let error): throw error
            }
        }
        dept = try XCTUnwrap(DepartmentSnapshot.active(in: try XCTUnwrap(window.state)))
        let doctorId = try XCTUnwrap(dept.doctors.first?.id)

        // Converted digits store the number; raw Arabic digits are 0, never NaN.
        try await edit { try await core.setOpeningTotal($0, dept.id, doctorId: doctorId, field: "total", raw: NumberText.digits("۱۲")) }
        var view = try await core.openingBalanceView(try XCTUnwrap(window.state), dept.id)
        XCTAssertEqual(view.totals.map(\.total), [12])
        try await edit { try await core.setOpeningTotal($0, dept.id, doctorId: doctorId, field: "total", raw: "١٢") }
        view = try await core.openingBalanceView(try XCTUnwrap(window.state), dept.id)
        XCTAssertEqual(view.totals, [], "unreadable input is 0, and a row of zeros is dropped")

        try await edit { try await core.setHolidayWorked($0, dept.id, holidayName: "عيد الفطر", doctorId: doctorId, on: true) }
        let text = String(decoding: try XCTUnwrap(window.state), as: UTF8.self)
        for expected in ["وردية الاختبار", "مجموعة أ", "عيد الفطر"] {
            XCTAssertTrue(text.contains(expected), "\(expected) survives the forms")
        }
    }

    /// Gate c (step 6): the Opening Balance window and ensureFirstMonth under
    /// America/New_York and Asia/Riyadh, at an instant where the two zones
    /// are on different dates.
    @MainActor func testOpeningBalanceWindowInNewYorkAndRiyadh() async throws {
        let engine = await SharedEngine.get()
        let instant = try XCTUnwrap(ISO8601DateFormatter().date(from: "2026-03-31T22:30:00Z"))

        let nyCore = makeCore(engine, ids: SequenceIds(prefix: "ny-"),
                              clock: SetupClock(instant: instant, timeZone: try XCTUnwrap(TimeZone(identifier: "America/New_York"))))
        var nyState = try await nyCore.createDepartment(DocumentSession.emptyState, name: "Test Zone Dept", presetId: "generic")
        let nyDept = try XCTUnwrap(DepartmentSnapshot.active(in: nyState))
        nyState = try await nyCore.ensureFirstMonth(nyState, nyDept.id)
        var nyView = try await nyCore.openingBalanceView(nyState, nyDept.id)
        XCTAssertEqual(nyView.firstMonth, "2026-03")
        // February 2026 has 28 days: its last three dates.
        XCTAssertEqual(nyView.dates, ["2026-02-26", "2026-02-27", "2026-02-28"])
        XCTAssertEqual(nyView.previousMonth, "2026-02")

        let riyadhCore = makeCore(engine, ids: SequenceIds(prefix: "ry-"),
                                  clock: SetupClock(instant: instant, timeZone: try XCTUnwrap(TimeZone(identifier: "Asia/Riyadh"))))
        var ryState = try await riyadhCore.createDepartment(DocumentSession.emptyState, name: "Test Zone Dept", presetId: "generic")
        let ryDept = try XCTUnwrap(DepartmentSnapshot.active(in: ryState))
        ryState = try await riyadhCore.ensureFirstMonth(ryState, ryDept.id)
        let ryView = try await riyadhCore.openingBalanceView(ryState, ryDept.id)
        XCTAssertEqual(ryView.firstMonth, "2026-04")
        XCTAssertEqual(ryView.dates, ["2026-03-29", "2026-03-30", "2026-03-31"])
        XCTAssertEqual(ryView.previousMonth, "2026-03")
        nyView = try await nyCore.openingBalanceView(nyState, nyDept.id)
        XCTAssertEqual(nyView.trainingYearStart, "2025-07-01", "the generic year starts in month 7 on both sides")
        XCTAssertEqual(ryView.trainingYearStart, "2025-07-01")
    }

    /// One MonthRecord of a state, as raw JSON.
    @MainActor private func monthRecord(in window: DocumentSession, month: String) throws -> [String: Any] {
        try monthRecord(in: try XCTUnwrap(window.state), month: month)
    }

    private func monthRecord(in state: Data, month: String) throws -> [String: Any] {
        let root = try XCTUnwrap(JSONSerialization.jsonObject(with: state) as? [String: Any])
        let records = try XCTUnwrap(root["departments"] as? [[String: Any]])
        let record = try XCTUnwrap(records.first)
        let months = try XCTUnwrap(record["months"] as? [String: Any])
        return try XCTUnwrap(months[month] as? [String: Any])
    }

    /// A consultant and a resident with the "This month" Attachment, through
    /// the operations: returns the stored Attachment's dates.
    @MainActor private func attachment(in core: SetupCore, engine: EngineHost) async throws -> (from: String, to: String) {
        var state = DocumentSession.emptyState
        state = try await core.createDepartment(state, name: "Test Zone Dept", presetId: "generic")
        let dept = try XCTUnwrap(DepartmentSnapshot.active(in: state))
        let consultantGrade = try XCTUnwrap(dept.grades.first { !$0.isResident })
        let residentGrade = try XCTUnwrap(dept.grades.first { $0.isResident })
        var consultant = DoctorFormFields()
        consultant.name = "Test Doctor F"
        consultant.gradeId = consultantGrade.id
        switch try await core.saveDoctor(state, dept.id, doctorId: nil, form: consultant) {
        case .success(let next): state = next
        case .failure(let error): throw error
        }
        let consultantId = try XCTUnwrap(DepartmentSnapshot.active(in: state)?.doctors.first?.id)
        let month = try await core.thisMonthRange()
        var resident = DoctorFormFields()
        resident.resident = true
        resident.name = "Test Doctor G"
        resident.gradeId = residentGrade.id
        resident.trainingLevel = "1"
        resident.attachments = [.init(consultantId: consultantId, from: month.from, to: month.to)]
        switch try await core.saveDoctor(state, dept.id, doctorId: nil, form: resident) {
        case .success(let next): state = next
        case .failure(let error): throw error
        }
        let stored = try XCTUnwrap(DepartmentSnapshot.active(in: state)?.attachments.first)
        XCTAssertEqual(stored.from, month.from)
        XCTAssertEqual(stored.to, month.to)
        return (stored.from, stored.to)
    }
}
