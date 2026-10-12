// Plan 209 step 4: the monthly-inputs parity goldens. The script in
// Fixtures/inputs-script.json (written with the goldens by
// apple/scripts/make-inputs-goldens.mts) runs here through the Swift side
// the screens use — InputsCore for the inputs kinds, SetupCore for the
// department's preparation — and the core. After every step the AppState
// must be byte-identical to what the web's own operations wrote in Node,
// and the same number of ids must have been used. Rows are resolved the
// way the screens see them (a doctor by name, a Leave by doctor and
// start, a request by doctor and date), through inputsView — never a
// second copy of the record in Swift.
//
// What the tabs derive after every step (countdowns, deadlinePassed,
// balances, entitlements, the unfillable check's answer) is compared as
// parsed JSON against the golden's `derived` record, so the
// today-dependent derivations are proven on both sides.
import Foundation
import XCTest
@testable import Evenrota

private let PARITY_MONTH = "2026-04"

final class InputsParityTests: XCTestCase {

    @MainActor func testTheInputsScriptIsByteIdenticalToTheWebsOperations() async throws {
        let script = try XCTUnwrap(JSONSerialization.jsonObject(with: try Fixture.data("inputs-script.json")) as? [String: Any])
        let goldens = try XCTUnwrap(JSONSerialization.jsonObject(with: try Fixture.data("inputs-goldens.json")) as? [String: Any])
        let steps = try XCTUnwrap(script["steps"] as? [[String: Any]])
        let expected = try XCTUnwrap(goldens["steps"] as? [[String: Any]])
        XCTAssertEqual(steps.count, expected.count)
        XCTAssertEqual(script["today"] as? String, "2026-04-15")
        let now = try XCTUnwrap(script["now"] as? String)

        let ids = SequenceIds()
        // The goldens' fixed "today" (2026-04-15, noon Riyadh) and "now".
        let clock = SetupClock(instant: Date(timeIntervalSince1970: 1_776_243_600), timeZone: try XCTUnwrap(TimeZone(identifier: "Asia/Riyadh")))
        XCTAssertEqual(clock.today(), "2026-04-15")
        let setup = SetupCore(engine: { await SharedEngine.get() }, ids: ids, clock: clock)
        let core = InputsCore(engine: { await SharedEngine.get() }, ids: ids, clock: clock, nowText: { now })

        var state = DocumentSession.emptyState
        var draft: LeaveDraft?
        var identical = 0
        for (index, step) in steps.enumerated() {
            let op = try XCTUnwrap(step["op"] as? String)
            do {
                state = try await apply(step, op: op, to: state, setup: setup, core: core, draft: &draft)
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
            // What the tabs derive after the step, against the web's own
            // derivations recorded in the golden.
            let dept = try XCTUnwrap(DepartmentSnapshot.active(in: state)?.id, "step \(index) (\(op)): no active department")
            let derived = try await Self.derived(state, dept: dept, core: core, step: step)
            let goldenDerived = try XCTUnwrap(expected[index]["derived"] as? NSObject)
            if !derived.isEqual(goldenDerived) {
                XCTFail("step \(index) (\(op)): the tabs' derivations differ from the web's.\n apple: \(derived)\n   web: \(goldenDerived)")
            }
        }
        TestResults.record("inputs-parity", ["steps": steps.count, "byteIdentical": identical, "idsUsed": ids.used, "bytes": state.count])
    }

    // MARK: The script, through the Swift side

    @MainActor private func apply(_ step: [String: Any], op: String, to state: Data, setup: SetupCore, core: InputsCore,
                                  draft: inout LeaveDraft?) async throws -> Data {
        let dept = DepartmentSnapshot.active(in: state)?.id ?? ""
        func string(_ key: String) throws -> String { try XCTUnwrap(step[key] as? String, "\(op): \(key)") }
        // Step 0 runs on the empty state, before any department exists, so
        // there is no view to read yet.
        if op == "createDepartment" {
            return try await setup.createDepartment(state, name: string("name"), presetId: string("presetId"))
        }
        let view = try await core.inputsView(state, dept, month: PARITY_MONTH)
        func which(_ key: String) throws -> [String: Any] { try XCTUnwrap(step[key] as? [String: Any], "\(op): \(key)") }
        func doctor(_ name: String) -> String { view.doctors.first { $0.name == name }?.id ?? "" }

        switch op {
        case "saveDoctor":
            let form = step["form"] as? [String: Any] ?? [:]
            var fields = DoctorFormFields()
            fields.resident = form["resident"] as? Bool ?? false
            fields.name = form["name"] as? String ?? ""
            fields.gradeId = form["gradeId"] as? String ?? ""
            fields.trainingLevel = form["trainingLevel"] as? String ?? ""
            switch try await setup.saveDoctor(state, dept, doctorId: nil, form: fields) {
            case .success(let next): return next
            case .failure: return state
            }
        case "addTemplateSlots": return try await setup.addTemplateSlots(state, dept, templateId: string("templateId"))
        case "setFirstMonth": return try await setup.setFirstMonth(state, dept, month: string("month"))
        case "emptyLeaveDraft":
            draft = try await core.emptyLeaveDraft(doctorId: doctor(try string("doctor")), month: PARITY_MONTH)
            return state
        case "applyLeaveFrom":
            var held = draft
            if held == nil { held = try await core.emptyLeaveDraft(doctorId: doctor("Test One"), month: PARITY_MONTH) }
            draft = try await core.applyLeaveFrom(held!, from: string("from"))
            return state
        case "saveLeaveDraft":
            guard let held = draft else { throw EngineError.badReply("saveLeaveDraft: no draft") }
            switch try await core.upsertLeave(state, dept, draft: held) {
            case .success(let next): return next
            case .failure: return state
            }
        case "upsertLeave":
            let editOf = step["editOf"] as? [String: Any]
            let editId = editOf.flatMap { original in
                view.leaves.first { $0.doctorName == (original["doctor"] as? String ?? "") && $0.from == (original["from"] as? String ?? "") }?.id
            }
            let leave = LeaveDraft(id: editId, doctorId: doctor(try string("doctor")), type: try string("type"), from: try string("from"), to: try string("to"))
            switch try await core.upsertLeave(state, dept, draft: leave) {
            case .success(let next): return next
            case .failure: return state
            }
        case "removeLeave":
            let target = try which("which")
            let id = view.leaves.first { $0.doctorName == (target["doctor"] as? String ?? "") && $0.from == (target["from"] as? String ?? "") }?.id
            return try await core.removeLeave(state, dept, id: try XCTUnwrap(id, "\(op): no such Leave"))
        case "previewLeaveBalances": return state // recorded in derived
        case "setLeaveEntitlement":
            switch try await core.setLeaveEntitlement(state, dept, type: string("type"), raw: string("raw")) {
            case .success(let next): return next ?? state
            case .failure: return state
            }
        case "addDayOffRequest":
            return try await core.addDayOffRequest(state, dept, doctorId: doctor(try string("doctor")), date: try string("date"), note: try string("note"))
        case "setRequestStatus":
            let target = try which("which")
            let row = try XCTUnwrap(view.requests.first {
                $0.doctorName == (target["doctor"] as? String ?? "") && $0.date == (target["date"] as? String ?? "")
            }, "\(op): no such request")
            let snapshot = (step["snapshot"] as? Bool ?? false) ? row.ref : nil
            switch try await core.setRequestStatus(state, dept, request: row.ref, status: string("status"), snapshot: snapshot) {
            case .success(let next): return next
            case .failure: return state
            }
        case "removeDayOffRequest":
            let target = try which("which")
            let row = try XCTUnwrap(view.requests.first {
                $0.doctorName == (target["doctor"] as? String ?? "") && $0.date == (target["date"] as? String ?? "")
            }, "\(op): no such request")
            return try await core.removeDayOffRequest(state, dept, id: row.id)
        case "dayOffUnfillable": return state // recorded in derived
        case "upsertPreference":
            let editOf = step["editOf"] as? [String: Any]
            let editId = editOf.flatMap { original in
                view.preferences.first {
                    $0.doctorName == (original["doctor"] as? String ?? "") && ($0.kind == (original["kind"] as? String ?? "") || original["kind"] == nil)
                }?.id
            }
            var preference = PreferenceDraft(id: editId, doctorId: doctor(try string("doctor")), kind: try string("kind"), date: "", weekday: 0, weight: 2)
            preference.kind = try string("kind")
            preference.date = step["date"] as? String ?? ""
            preference.weekday = step["weekday"] as? Int ?? 0
            preference.weight = step["weight"] as? Int ?? 2
            switch try await core.upsertPreference(state, dept, draft: preference) {
            case .success(let next): return next
            case .failure: return state
            }
        case "removePreference":
            let target = try which("which")
            let kind = target["kind"] as? String
            let row = try XCTUnwrap(kind.flatMap { wanted in
                view.preferences.first { $0.doctorName == (target["doctor"] as? String ?? "") && $0.kind == wanted }
            } ?? view.preferences.first { $0.doctorName == (target["doctor"] as? String ?? "") && $0.kind != "avoid-weekday" && ($0.date ?? "x") == "" },
                "\(op): no such Preference")
            return try await core.removePreference(state, dept, id: row.id)
        case "addHoliday":
            return try await core.addHoliday(state, dept, name: string("name"), from: string("from"), to: string("to")) ?? state
        case "editHolidayAt":
            let original = try which("original")
            let row = try XCTUnwrap(view.holidays.first {
                $0.name == (original["name"] as? String ?? "") && $0.from == (original["from"] as? String ?? "")
            }, "\(op): no such Holiday")
            // The rows before the index, in stored order — exactly the
            // record's own prefix, rebuilt from the sorted view's indices.
            let prefix = view.holidays.filter { $0.index < row.index }.sorted { $0.index < $1.index }.map { $0.ref }
            if step["deletedWhileOpen"] as? Bool == true {
                let deleted = try await core.removeHolidayAt(state, dept, name: row.name, from: row.from)
                return try await core.editHolidayAt(deleted, dept, original: row.ref, index: row.index, prefix: prefix,
                                                    name: string("name"), from: string("from"), to: string("to")) ?? deleted
            }
            return try await core.editHolidayAt(state, dept, original: row.ref, index: row.index, prefix: prefix,
                                                name: string("name"), from: string("from"), to: string("to")) ?? state
        case "removeHolidayAt":
            let target = try which("which")
            return try await core.removeHolidayAt(state, dept, name: target["name"] as? String ?? "", from: target["from"] as? String ?? "")
        case "addSaudiHolidays": return try await core.addSaudiHolidays(state, dept, year: try XCTUnwrap(step["year"] as? Int))
        case "setDeadline":
            return try await core.setDeadline(state, dept, month: PARITY_MONTH, field: string("field"), value: step["value"] as? String)
        case "setRequestCap":
            switch try await core.setRequestCap(state, dept, raw: string("raw")) {
            case .success(let next): return next ?? state
            case .failure: return state
            }
        case "shiftMonth": return state // recorded in derived
        case "seedBlankLeave", "seedBlankPreference":
            // The same text replacement Node performs: an old backup's
            // blank-date row, which no operation can write.
            let text = String(decoding: state, as: UTF8.self)
            let list = op == "seedBlankLeave" ? "leaves" : "preferences"
            guard text.contains("\"\(list)\":[]") else { throw EngineError.badReply("\(op): the record already has \(list).") }
            let doctorId = doctor(try string("doctor"))
            let quotedId = String(decoding: JSONText.quoted(doctorId), as: UTF8.self)
            let item = op == "seedBlankLeave"
                ? "{\"id\":\"blank-leave\",\"doctorId\":\(quotedId),\"from\":\"\",\"to\":\"\",\"type\":\"annual\"}"
                : "{\"id\":\"blank-pref\",\"doctorId\":\(quotedId),\"kind\":\"want-date\",\"date\":\"\",\"weight\":2}"
            guard let replaced = text.replaceFirst(of: "\"\(list)\":[]", with: "\"\(list)\":[\(item)]") else {
                throw EngineError.badReply("\(op): replacement failed")
            }
            return Data(replaced.utf8)
        default:
            XCTFail("unknown step \(op)")
            return state
        }
    }

    // MARK: What the tabs derive (compared against the golden's record)

    @MainActor private static func derived(_ state: Data, dept: String, core: InputsCore, step: [String: Any]) async throws -> NSObject {
        let view = try await core.inputsView(state, dept, month: PARITY_MONTH)
        let op = step["op"] as? String ?? ""
        func countdown(_ parts: CountdownParts?) -> NSObject {
            parts.map { ["days": $0.days, "variant": $0.variant] as NSDictionary } ?? NSNull()
        }
        var out: [String: NSObject] = [
            "deadlinePassed": view.deadlinePassed as NSObject,
            "requestDeadlineCountdown": countdown(view.requestDeadlineCountdown),
            "dueDateCountdown": countdown(view.dueDateCountdown),
            "requestCap": view.requestCap.map { NSNumber(value: $0) } ?? NSNull(),
            // A cleared field is absent from the month record entirely; the
            // view's nil is exactly that absence.
            "requestDeadlineAbsent": (view.requestDeadline == nil) as NSObject,
            "dueDateAbsent": (view.dueDate == nil) as NSObject,
            "balances": view.balances.map { row in
                [row.doctor ?? "", row.type, row.entitled, row.used, row.remaining, row.source, row.over] as NSArray
            } as NSArray,
            "entitlements": view.entitlements.map { [$0.type, $0.days, $0.source] as NSArray } as NSArray,
            "leaves": view.leaves.map { [$0.doctorName, $0.type, $0.from, $0.to, $0.days.map { NSNumber(value: $0) } ?? NSNull(), $0.invalid] as NSArray } as NSArray,
            "requests": view.requests.map { [$0.doctorId, $0.date, $0.status, $0.note.map { $0 as NSString } ?? NSNull(), $0.createdAt] as NSArray } as NSArray,
            "preferences": view.preferences.map {
                [$0.doctorName, $0.kind, $0.date.map { $0 as NSString } ?? NSNull(), $0.weekday.map { NSNumber(value: $0) } ?? NSNull(), $0.weight, $0.invalid] as NSArray
            } as NSArray,
            "holidays": view.holidays.map { [$0.name, $0.from, $0.to, $0.index, $0.estimated] as NSArray } as NSArray,
        ]
        if op == "previewLeaveBalances" {
            let draft = LeaveDraft(id: nil, doctorId: view.doctors.first { $0.name == (step["doctor"] as? String ?? "") }?.id ?? "",
                                   type: step["type"] as? String ?? "", from: step["from"] as? String ?? "", to: step["to"] as? String ?? "")
            let rows = try await core.previewLeaveBalances(state, dept, draft: draft)
            out["preview"] = rows.map { [$0.type, $0.entitled, $0.used, $0.remaining, $0.over] as NSArray } as NSArray
        }
        if op == "shiftMonth" {
            out["shifted"] = try await core.shiftMonth(step["month"] as? String ?? "", step["delta"] as? Int ?? 0) as NSString
        }
        if op == "dayOffUnfillable" {
            let which = step["which"] as? [String: Any] ?? [:]
            let row = try XCTUnwrap(view.requests.first {
                $0.doctorName == (which["doctor"] as? String ?? "") && $0.date == (which["date"] as? String ?? "")
            })
            let unfillable = try await core.dayOffUnfillable(state, dept, month: PARITY_MONTH, request: row.ref)
            out["unfillable"] = try JSONSerialization.jsonObject(with: JSONEncoder().encode(unfillable)) as? NSArray ?? NSArray()
        }
        return out as NSDictionary
    }
}

private extension String {
    /// The seed fixture's single replacement.
    func replaceFirst(of target: String, with replacement: String) -> String? {
        guard let range = range(of: target) else { return nil }
        return replacingCharacters(in: range, with: replacement)
    }
}
