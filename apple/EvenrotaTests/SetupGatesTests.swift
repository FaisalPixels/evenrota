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
