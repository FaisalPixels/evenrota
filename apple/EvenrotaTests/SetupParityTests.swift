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

/// A malformed parity-script literal (the test bug, never the app).
private enum ParityScriptError: Error { case message(String) }

final class SetupParityTests: XCTestCase {

    /// No schema migration is asserted here: this is the current-reader cycle editor round trip.
    @MainActor func testCycleSlotUsesSharedDraftsPreviewAndRefusalBeforeIds() async throws {
        let engine = await SharedEngine.get()
        let ids = SequenceIds(prefix: "cycle-")
        let core = SetupCore(engine: { engine }, ids: ids)
        var state = try await core.addSampleDepartment(DocumentSession.emptyState)
        let dept = try XCTUnwrap(DepartmentSnapshot.active(in: state))
        let slot = try XCTUnwrap(dept.slots.first)
        var form = SlotFormFields()
        form.name = "نهار ٣ ۴"; form.gradeIds = slot.gradeIds
        form.weekdayHours = .init(start: "08:00", hours: "12")
        form.runsOn = [0,1,2,3,4,5,6]; form.restDaysBefore = "0"; form.restDaysAfter = "2"
        form.cycleEnabled = true; form.cycleAnchorDate = "2026-03-29"
        form.cycleOnDays = "٧"; form.cycleOffDays = "۷"
        form.cyclePhases = [.init(doctorId: "c1", line: "١"), .init(doctorId: "c2", line: "۲")]
        form.cycleFairnessUnit = "blocks"
        let rows = try await core.cyclePreview(state, dept.id, slotId: slot.id, form: form)
        XCTAssertEqual(rows.count, 5)
        XCTAssertEqual(rows.last, .init(line: 0, start: "2026-03-29", end: "2026-04-04"))
        let used = ids.used
        switch try await core.saveSlot(state, dept.id, slotId: slot.id, form: form) {
        case .success(let next): state = next
        case .failure(let error): XCTFail("\(error)"); return
        }
        let stored = try XCTUnwrap(DepartmentSnapshot.active(in: state)?.slots.first)
        let cycle = try XCTUnwrap(stored.cycle)
        XCTAssertEqual(cycle.anchorDate, "2026-03-29")
        XCTAssertEqual(cycle.onDays, 7); XCTAssertEqual(cycle.offDays, 7)
        XCTAssertEqual(cycle.phases, [.init(doctorId: "c1", line: 0), .init(doctorId: "c2", line: 1)])
        XCTAssertEqual(cycle.fairnessUnit, "blocks")
        form.seedCycle(cycle)
        XCTAssertEqual(form.cyclePhases?.map(\.line), ["1", "2"])
        switch try await core.saveSlot(state, dept.id, slotId: slot.id, form: form) {
        case .success(let next): XCTAssertEqual(next, state, "re-edit preserves every byte")
        case .failure(let error): XCTFail("\(error)")
        }
        let window = DocumentSession(store: DocumentStore(directory: try StoreFolder.make()), engine: { engine })
        await window.load(); await window.replaceState(state)
        let exported = try window.makeBackup()
        let reopened = try await BackupFile.read(exported.contents, using: engine)
        XCTAssertEqual(reopened.state, state, "current schema read keeps cycle bytes")
        // The refusals below save a new Slot, so its name must be free: the
        // shared core judges the name before the cycle draft, as the web's
        // own order test pins.
        let slotName = form.name
        form.name = "دورة ٧"
        for bad in ["", "0", "-1", "4"] {
            form.cycleOnDays = bad; form.cycleOffDays = "3"
            switch try await core.saveSlot(state, dept.id, slotId: nil, form: form) {
            case .success: XCTFail("invalid cycle was saved")
            case .failure(let error):
                guard case .cycle = error else { XCTFail("wrong refusal: \(error)"); continue }
            }
            XCTAssertEqual(ids.used, used, "refusal consumed no id")
            XCTAssertEqual(DepartmentSnapshot.active(in: state)?.slots.first?.cycle, cycle)
        }
        form.seedCycle(cycle); form.nightFloat = true
        switch try await core.saveSlot(state, dept.id, slotId: nil, form: form) {
        case .success: XCTFail("Night Float conflict saved")
        case .failure(let error): XCTAssertEqual(error, .cycle("conflict"))
        }
        form.nightFloat = false; form.cycleEnabled = false; form.name = slotName
        switch try await core.saveSlot(state, dept.id, slotId: slot.id, form: form) {
        case .success(let next): XCTAssertNil(DepartmentSnapshot.active(in: next)?.slots.first?.cycle)
        case .failure(let error): XCTFail("\(error)")
        }
        XCTAssertEqual(ids.used, used)
    }

    @MainActor func testEveryConfigurableRuleHasAnAppleRow() async throws {
        let core = SetupCore(engine: { await SharedEngine.get() })
        let expected = Set(try await core.rulesCatalog().filter { !$0.structural }.map(\.id))
        let rows = RulesStepView.groups.flatMap { $0.rows }
        XCTAssertTrue(expected.isSubset(of: Set(rows)), "Missing Apple rows: \(expected.subtracting(Set(rows)))")
        XCTAssertEqual(rows.filter { expected.contains($0) }.count, expected.count)
    }

    /// Plan 222b: every rule a pack diff can set has an Apple row, so the
    /// preview never names a rule the Rules step cannot show.
    @MainActor func testEveryPackRuleHasAnAppleRow() async throws {
        let core = SetupCore(engine: { await SharedEngine.get() })
        let state = try await core.createDepartment(DocumentSession.emptyState, name: "Pack coverage", presetId: "generic")
        let dept = try XCTUnwrap(DepartmentSnapshot.active(in: state))
        let rows = Set(RulesStepView.groups.flatMap { $0.rows })
        for packId in ["eu-wtd", "eng-tcs", "acgme-general", "acgme-em"] {
            let diff = try await core.rulePackDiff(state, dept.id, packId: packId)
            XCTAssertFalse(diff.isEmpty, "\(packId) previews no rows")
            for row in diff where row.rowKind == "setting" {
                let rule = try XCTUnwrap(row.rule, "\(packId)/\(row.provisionId) sets no rule")
                XCTAssertTrue(rows.contains(rule), "Apple row missing pack rule \(rule)")
            }
        }
    }

    @MainActor func testShiftPresetAndOverridesUseSharedCoreAndPreserveOnReedit() async throws {
        let ids = SequenceIds(prefix: "shift-")
        let core = SetupCore(engine: { await SharedEngine.get() }, ids: ids)
        for preset in ["emergency-3x8h", "medicine-2x12h"] {
            var state = try await core.createDepartment(DocumentSession.emptyState, name: "Shift department", presetId: preset)
            let dept = try XCTUnwrap(DepartmentSnapshot.active(in: state))
            XCTAssertEqual(dept.slots.count, preset == "emergency-3x8h" ? 3 : 2)
            XCTAssertTrue(dept.slots.allSatisfy { $0.weekdayHours.hours == (preset == "emergency-3x8h" ? 8 : 12) })
            let slot = try XCTUnwrap(dept.slots.last)
            var form = SlotFormFields()
            form.name = "ليل ٣ ۴"; form.gradeIds = slot.gradeIds
            form.weekdayHours = .init(start: slot.weekdayHours.start, hours: SetupNumber.text(slot.weekdayHours.hours))
            form.runsOn = [0,1,2,3,4,5,6]; form.restDaysBefore = "0"; form.restDaysAfter = "2"
            form.callGapOverride = true; form.callGapMinDays = "٣"
            form.nightCapOverride = true; form.maxConsecutiveNights = "۲"
            form.inheritedCallGap = 1; form.inheritedNightCap = 4
            switch try await core.saveSlot(state, dept.id, slotId: slot.id, form: form) {
            case .success(let next): state = next
            case .failure(let error): XCTFail("\(error)"); return
            }
            let edited = try XCTUnwrap(DepartmentSnapshot.active(in: state)?.slots.last)
            XCTAssertEqual(edited.callGapMinDays, 3); XCTAssertEqual(edited.maxConsecutiveNights, 2)
            let original = state
            form.name = edited.name
            switch try await core.saveSlot(state, dept.id, slotId: slot.id, form: form) {
            case .success(let next): XCTAssertEqual(next, original)
            case .failure(let error): XCTFail("\(error)")
            }
            let used = ids.used
            form.name = "New Night"; form.callGapMinDays = ""
            switch try await core.saveSlot(state, dept.id, slotId: nil, form: form) {
            case .success: XCTFail("Blank enabled override must refuse")
            case .failure(let error): XCTAssertEqual(error, .rulesOverride)
            }
            XCTAssertEqual(ids.used, used)
            form.name = edited.name
            form.callGapOverride = false; form.nightCapOverride = false
            switch try await core.saveSlot(state, dept.id, slotId: slot.id, form: form) {
            case .success(let next):
                let cleared = try XCTUnwrap(DepartmentSnapshot.active(in: next)?.slots.last)
                XCTAssertNil(cleared.callGapMinDays); XCTAssertNil(cleared.maxConsecutiveNights)
            case .failure(let error): XCTFail("\(error)")
            }
        }
    }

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
            do {
                state = try await apply(step, op: op, to: state, core: core)
            } catch {
                XCTFail("step \(index) (\(op)): \(error)")
                break
            }
            let golden = Data(try XCTUnwrap(expected[index]["state"] as? String).utf8)
            XCTAssertEqual(expected[index]["op"] as? String, op)
            if state == golden {
                identical += 1
            } else {
                XCTFail("step \(index) (\(op)): the AppState differs from the web's.\n apple: \(String(decoding: state, as: UTF8.self))\n   web: \(String(decoding: golden, as: UTF8.self))")
                break
            }
            XCTAssertEqual(ids.used, expected[index]["idsUsed"] as? Int, "step \(index) (\(op)): ids used")
            // The set-up checks after every step: setupView's checkProblems
            // must read exactly what the web's SetupChecks reads.
            let dept = try XCTUnwrap(DepartmentSnapshot.active(in: state)?.id, "step \(index) (\(op)): no active department")
            let problems = try await core.setupView(state, dept).checkProblems
            XCTAssertEqual(problems, expected[index]["checks"] as? [String], "step \(index) (\(op)): setup checks")
        }
        TestResults.record("setup-parity", ["steps": steps.count, "byteIdentical": identical, "idsUsed": ids.used, "bytes": state.count])
    }

    // MARK: The script, through the Swift side

    @MainActor private func apply(_ step: [String: Any], op: String, to state: Data, core: SetupCore) async throws -> Data {
        let dept = DepartmentSnapshot.active(in: state)?.id ?? ""
        func string(_ key: String) throws -> String { try XCTUnwrap(step[key] as? String, "\(op): \(key)") }
        func int(_ key: String) throws -> Int { try XCTUnwrap(step[key] as? Int, "\(op): \(key)") }
        func bool(_ key: String) throws -> Bool { try XCTUnwrap(step[key] as? Bool, "\(op): \(key)") }
        switch op {
        case "createDepartment": return try await core.createDepartment(state, name: string("name"), presetId: string("presetId"))
        case "setDepartmentName": return try await core.setDepartmentName(state, dept, name: string("name"))
        case "setSessionHours": return try await core.setSessionHours(state, dept, key: string("key"), raw: string("raw"))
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
        case "addTemplateSlots": return try await core.addTemplateSlots(state, dept, templateId: string("templateId"))
        case "saveSlot":
            let form = try Self.slotFields(try XCTUnwrap(step["form"] as? [String: Any]))
            switch try await core.saveSlot(state, dept, slotId: step["slotId"] as? String, form: form) {
            case .success(let next): return next
            case .failure: return state // the form shows its error; nothing is saved
            }
        case "moveSlot": return try await core.moveSlot(state, dept, index: int("index"), delta: int("delta"))
        case "upsertSlot":
            // The screens only reach upsertSlot through their forms; the
            // script carries the raw Slot, sent with its keys in the script's
            // order (JSON.parse keeps insertion order, so the order decides
            // the state's bytes).
            let slot = try Self.orderedSlotJSON(try XCTUnwrap(step["slot"] as? [String: Any]))
            return try await core.call(.upsertSlot, [("state", .raw(state)), ("departmentId", .string(dept)), ("input", .object([("slot", .raw(slot))]))])
        case "removeSlot": return try await core.removeSlot(state, dept, slotId: string("slotId"))
        case "setAcademicDayEnabled": return try await core.setAcademicDayEnabled(state, dept, on: bool("on"))
        case "patchAcademicDay":
            return try await core.patchAcademicDay(state, dept, change: try Self.orderedChangeJSON(
                try XCTUnwrap(step["change"] as? [String: Any]), order: ["weekday", "start", "end", "releasedGradeIds", "alsoReleased", "notReleased", "noCallDayBefore"]))
        case "setAcademicGradeReleased":
            return try await core.setAcademicGradeReleased(state, dept, gradeId: string("gradeId"), on: bool("on"))
        case "addAcademicDoctor": return try await core.addAcademicDoctor(state, dept, list: string("list"), doctorId: string("doctorId"))
        case "removeAcademicDoctor": return try await core.removeAcademicDoctor(state, dept, list: string("list"), doctorId: string("doctorId"))
        case "patchRule":
            return try await core.patchRule(state, dept, id: string("id"), change: try Self.orderedChangeJSON(
                try XCTUnwrap(step["change"] as? [String: Any]), order: ["strength", "weight", "minDays", "hours", "preferredGapDays", "maxAverage", "windowDays", "byGrade", "byTrainingLevel", "parts", "gradeIds", "carryOver", "total", "weekend", "holiday"]))
        case "setRuleGradeLimit":
            return try await core.setRuleGradeLimit(state, dept, rule: string("rule"), gradeId: string("gradeId"), value: step["value"] as? Double)
        case "setTrainingLevelLimit":
            return try await core.setTrainingLevelLimit(state, dept, key: string("key"), value: step["value"] as? Double)
        case "setClinicPostCallPart": return try await core.setClinicPostCallPart(state, dept, part: string("part"), on: bool("on"))
        case "resetRulesToPreset": return try await core.resetRulesToPreset(state, dept)
        case "ensureFirstMonth": return try await core.ensureFirstMonth(state, dept)
        case "setFirstMonth": return try await core.setFirstMonth(state, dept, month: step["month"] as? String)
        case "setOpeningCell": return try await core.setOpeningCell(state, dept, date: string("date"), slotId: string("slotId"), doctorId: step["doctorId"] as? String ?? "", replaceDoctorId: step["replaceDoctorId"] as? String, mode: step["mode"] as? String)
        case "setOpeningTotal":
            return try await core.setOpeningTotal(state, dept, doctorId: string("doctorId"), field: string("field"), raw: string("raw"))
        case "setHolidayWorked":
            return try await core.setHolidayWorked(state, dept, holidayName: string("holidayName"), doctorId: string("doctorId"), on: bool("on"))
        case "skipOpeningBalance": return try await core.skipOpeningBalance(state, dept)
        case "completeSetup": return try await core.completeSetup(state, dept)
        case "seedMonth": return try Self.seedMonth(step, state: state)
        default:
            XCTFail("unknown step \(op)")
            return state
        }
    }

    /// The `seedMonth` fixture: no setup operation writes a MonthRecord, so
    /// both runners perform the same text replacement, and the month's keys
    /// stay in the script's fixed order on both sides.
    private static func seedMonth(_ step: [String: Any], state: Data) throws -> Data {
        let text = String(decoding: state, as: UTF8.self)
        guard text.contains("\"months\":{}") else {
            XCTFail("seedMonth: the record already has months")
            return state
        }
        func callJSON(_ call: [String: Any]) throws -> String {
            "{\"date\":\(quoted(try XCTUnwrap(call["date"] as? String))),"
                + "\"slotId\":\(quoted(try XCTUnwrap(call["slotId"] as? String))),"
                + "\"doctorId\":\(quoted(try XCTUnwrap(call["doctorId"] as? String)))}"
        }
        let calls = { (key: String) throws -> String in
            try (step[key] as? [[String: Any]] ?? []).map(callJSON).joined(separator: ",")
        }
        let revisions = try (step["revisions"] as? [[String: Any]] ?? []).map { revision -> String in
            "{\"calls\":[\(try (revision["calls"] as? [[String: Any]] ?? []).map(callJSON).joined(separator: ","))],\"changes\":[]}"
        }.joined(separator: ",")
        let kinds = (step["pendingKinds"] as? [String: String] ?? [:]).sorted(by: { $0.key < $1.key })
            .map { "\(quoted($0.key)):\(quoted($0.value))" }.joined(separator: ",")
        let month = try XCTUnwrap(step["month"] as? String)
        let replacement = "\"months\":{\(quoted(month)):"
            + "{\"month\":\(quoted(month)),\"draft\":[\(try calls("draft"))],\"pinned\":[\(try calls("pinned"))],"
            + "\"revisions\":[\(revisions)],\"pendingKinds\":{\(kinds)}}}"
        guard let range = text.range(of: "\"months\":{}") else {
            XCTFail("seedMonth: months block not found")
            return state
        }
        return Data(text.replacingCharacters(in: range, with: replacement).utf8)
    }

    private static func quoted(_ text: String) -> String {
        String(decoding: JSONText.quoted(text), as: UTF8.self)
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

    /// A script scalar: a string, number or bool as JSONInput (null is handled by the caller).
    static func scalarJSON(_ value: Any, key: String) throws -> JSONInput {
        if let text = value as? String { return .string(text) }
        if let number = value as? NSNumber {
            if CFGetTypeID(number) == CFBooleanGetTypeID() { return .bool(number.boolValue) }
            if number.doubleValue == Double(number.intValue) { return .int(number.intValue) }
            return .raw(Data(String(number.doubleValue).utf8))
        }
        throw ParityScriptError.message("scalarJSON: \(key) is not a scalar (\(value))")
    }

    /// A patch object with its members in the script's fixed order (a spread
    /// keeps insertion order, so the order decides the state's bytes). JSON
    /// null members stay null: the core reads them as omitted keys.
    static func orderedChangeJSON(_ change: [String: Any], order: [String]) throws -> JSONInput {
        var members: [(String, JSONInput)] = []
        for key in order {
            guard let value = change[key] else { continue }
            if value is NSNull { members.append((key, .null)) } else { members.append((key, try scalarJSON(value, key: key))) }
        }
        let extra = Set(change.keys).subtracting(order)
        if !extra.isEmpty { throw ParityScriptError.message("orderedChangeJSON: no order for \(extra.sorted())") }
        return .object(members)
    }

    /// A raw Slot with its keys in the script literal's order (id, name,
    /// gradeIds, hours, then the optionals in the operation's order).
    static func orderedSlotJSON(_ slot: [String: Any]) throws -> Data {
        func hoursJSON(_ hours: [String: Any]) throws -> String {
            var parts: [String] = []
            for group in ["weekday", "weekend", "holiday"] {
                guard let draft = hours[group] as? [String: Any] else { continue }
                let start = try XCTUnwrap(draft["start"] as? String, "slot hours \(group)")
                let length = draft["hours"]
                let lengthText: String
                if let n = length as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID() {
                    lengthText = n.doubleValue == Double(n.intValue) ? String(n.intValue) : String(n.doubleValue)
                } else {
                    throw ParityScriptError.message("orderedSlotJSON: hours.\(group).hours is not a number")
                }
                parts.append("\"\(group)\":{\"start\":\(quoted(start)),\"hours\":\(lengthText)}")
            }
            return "{\(parts.joined(separator: ","))}"
        }
        var out = "{"
        out += "\"id\":\(quoted(try XCTUnwrap(slot["id"] as? String)))"
        out += ",\"name\":\(quoted(try XCTUnwrap(slot["name"] as? String)))"
        let gradeIds = try XCTUnwrap(slot["gradeIds"] as? [String])
        out += ",\"gradeIds\":[\(gradeIds.map(quoted).joined(separator: ","))]"
        out += ",\"hours\":\(try hoursJSON(try XCTUnwrap(slot["hours"] as? [String: Any])))"
        if let weekdays = slot["weekdays"] as? [Int] {
            out += ",\"weekdays\":[\(weekdays.map(String.init).joined(separator: ","))]"
        }
        if let group = slot["balanceGroup"] as? String { out += ",\"balanceGroup\":\(quoted(group))" }
        if let block = slot["weekendBlock"] as? Bool, block { out += ",\"weekendBlock\":true" }
        if let counts = slot["countsAsCall"] as? Bool { out += ",\"countsAsCall\":\(counts ? "true" : "false")" }
        let known = ["id", "name", "gradeIds", "hours", "weekdays", "balanceGroup", "weekendBlock", "nightFloat", "countsAsCall"]
        let extra = Set(slot.keys).subtracting(known)
        if !extra.isEmpty { throw ParityScriptError.message("orderedSlotJSON: no order for \(extra.sorted())") }
        if slot["nightFloat"] != nil { throw ParityScriptError.message("orderedSlotJSON: nightFloat not needed by the script") }
        return Data((out + "}").utf8)
    }

    /// The Slot form's fields from the script (the web's SlotFormInput without `initial` and `otherSlots`).
    static func slotFields(_ form: [String: Any]) throws -> SlotFormFields {
        func hours(_ key: String) throws -> SlotFormFields.HoursDraft {
            let draft = try XCTUnwrap(form[key] as? [String: Any], "slot form: \(key)")
            return .init(start: draft["start"] as? String ?? "", hours: draft["hours"] as? String ?? "")
        }
        var f = SlotFormFields()
        f.name = form["name"] as? String ?? ""
        f.gradeIds = form["gradeIds"] as? [String] ?? []
        f.weekdayHours = try hours("weekdayHours")
        f.weekendDifferent = form["weekendDifferent"] as? Bool ?? false
        f.weekendHours = try hours("weekendHours")
        f.holidayDifferent = form["holidayDifferent"] as? Bool ?? false
        f.holidayHours = try hours("holidayHours")
        f.runsOn = form["runsOn"] as? [Int] ?? []
        f.balanceGroup = form["balanceGroup"] as? String ?? ""
        f.weekendBlock = form["weekendBlock"] as? Bool ?? false
        f.nightFloat = form["nightFloat"] as? Bool ?? false
        f.blockLength = form["blockLength"] as? String ?? ""
        f.restDaysBefore = form["restDaysBefore"] as? String ?? ""
        f.restDaysAfter = form["restDaysAfter"] as? String ?? ""
        f.releasedFromDayWork = form["releasedFromDayWork"] as? Bool ?? true
        f.countsAsCall = form["countsAsCall"] as? Bool ?? true
        f.callGapOverride = form["callGapOverride"] as? Bool
        f.callGapMinDays = form["callGapMinDays"] as? String
        f.nightCapOverride = form["nightCapOverride"] as? Bool
        f.maxConsecutiveNights = form["maxConsecutiveNights"] as? String
        f.inheritedCallGap = form["inheritedCallGap"] as? Double
        f.inheritedNightCap = form["inheritedNightCap"] as? Double
        f.weekdayCount = form["weekdayCount"] as? String
        f.weekendCountDifferent = form["weekendCountDifferent"] as? Bool
        f.weekendCount = form["weekendCount"] as? String
        f.holidayCountDifferent = form["holidayCountDifferent"] as? Bool
        f.holidayCount = form["holidayCount"] as? String
        return f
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
        f.contractedFraction = form["contractedFraction"] as? String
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
