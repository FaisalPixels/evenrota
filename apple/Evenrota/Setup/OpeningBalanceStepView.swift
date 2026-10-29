// Setup step 6 (the web's OpeningBalanceStep.tsx): the first month, the
// previous month's last days (required), the year-to-date totals, last year's
// Holidays, Skip for now and Finish setup. Everything is read from
// openingBalanceView and written through the operations; the numbers go
// through NumberText, as every other numeric setup field does.
import SwiftUI

struct OpeningBalanceStepView: View {
    let dept: DepartmentSnapshot
    let model: SetupModel
    /// The whole document: cells, totals and Holidays live on the record, so
    /// the department snapshot alone does not change when they do.
    let state: Data
    @Environment(\.dismiss) private var dismiss
    @Environment(SectionRouter.self) private var router
    @State private var view: OpeningBalanceView?
    @State private var defaultedDept: String?
    @State private var monthSel = 1
    @State private var yearSel = 2026

    private var years: [Int] { Array(2020...2040) }

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
            firstMonthCard
            if let view {
                if view.imported {
                    importedCard(view)
                } else {
                    previousMonthCard(view)
                }
                totalsCard(view)
                holidaysCard(view)
                if view.skipped {
                    skippedWarning(view)
                }
                HStack {
                    Button {
                        model.send { state in try await model.core.skipOpeningBalance(state, dept.id) }
                    } label: {
                        Text(.openingSkip)
                    }
                    .buttonStyle(SetupButtonStyle())
                    .accessibilityIdentifier("setup.opening.skip")
                    Spacer(minLength: Tokens.Spacing.base * 2)
                    Button {
                        Task {
                            let applied = await model.run { state in try await model.core.completeSetup(state, dept.id) }
                            if applied {
                                // 206b note 6's promised landing: setup ends
                                // at Monthly Inputs, at the record's first
                                // month.
                                router.switchTo = .monthlyInputs
                                router.inputsMonth = view.firstMonth
                                dismiss()
                            }
                        }
                    } label: {
                        Text(.openingFinish)
                    }
                    .buttonStyle(SetupButtonStyle(kind: .primary))
                    .disabled(!view.resolved)
                    .accessibilityIdentifier("setup.opening.finish")
                }
            }
        }
        .task(id: state) { await load() }
    }

    private func load() async {
        let core = model.core
        guard let next = try? await core.openingBalanceView(state, dept.id) else { return }
        view = next
        // The wheels follow the stored month; they commit when the Scheduler
        // moves them, so a cleared field stays cleared.
        if let first = next.firstMonth {
            monthSel = Int(first.suffix(2)) ?? monthSel
            yearSel = Int(first.prefix(4)) ?? yearSel
        }
        // A fresh record gets today's month once (the web's effect, 206y step
        // 9): untouched means no history, no months, nothing skipped, nothing
        // imported and nothing typed.
        if next.firstMonth == nil, defaultedDept != dept.id,
           !next.skipped, !next.imported, next.cells.isEmpty, next.totals.isEmpty, next.holidaysWorked.isEmpty {
            defaultedDept = dept.id
            await model.run { state in try await core.ensureFirstMonth(state, dept.id) }
            if let current = model.session?.state,
               let reloaded = try? await core.openingBalanceView(current, dept.id) {
                view = reloaded
                if let first = reloaded.firstMonth {
                    monthSel = Int(first.suffix(2)) ?? monthSel
                    yearSel = Int(first.prefix(4)) ?? yearSel
                }
            }
        }
    }

    // MARK: First month

    @ViewBuilder private var firstMonthCard: some View {
        SetupCard(identifier: "setup.opening.firstMonth") {
            SetupHeading(Text(.openingFirstMonth))
            // Stacked, full width, like every other picker on the setup
            // screens: side by side, the two narrow pickers tripped the
            // accessibility audit's text detector (an element-less
            // "potentially inaccessible text" that no element covers; the
            // stacked shape samples cleanly).
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) {
                SetupPicker(label: String(localized: .openingFirstMonthMonth), selection: Binding(
                    get: { String(monthSel) },
                    set: {
                        if let month = Int($0) {
                            monthSel = month
                            commitFirstMonth()
                        }
                    }
                ), options: (1...12).map { (String($0), SetupWords.month($0)) }, identifier: "setup.opening.month")
                SetupPicker(label: String(localized: .openingFirstMonthYear), selection: Binding(
                    get: { String(yearSel) },
                    set: {
                        if let year = Int($0) {
                            yearSel = year
                            commitFirstMonth()
                        }
                    }
                ), options: years.map { (String($0), String($0)) }, identifier: "setup.opening.year")
                Button {
                    let core = model.core
                    model.send("opening.firstMonth") { state in try await core.setFirstMonth(state, dept.id, month: nil) }
                } label: {
                    Text(.openingFirstMonthClear)
                }
                .buttonStyle(SetupButtonStyle())
                .disabled(view?.firstMonth == nil)
                .accessibilityIdentifier("setup.opening.clear")
            }
            SetupHint(Text(.openingFirstMonthHint))
        }
    }

    private func commitFirstMonth() {
        let core = model.core
        let month = String(format: "%04d-%02d", yearSel, monthSel)
        model.send("opening.firstMonth") { state in try await core.setFirstMonth(state, dept.id, month: month) }
    }

    // MARK: Previous month's last days

    private func weekdayDate(_ iso: String) -> String {
        if let day = SetupTime.weekdayOf(iso) {
            return "\(SetupWords.weekdayShort(day)) \(iso)"
        }
        return iso
    }

    @ViewBuilder private func previousMonthCard(_ view: OpeningBalanceView) -> some View {
        SetupCard(identifier: "setup.opening.previous") {
            SetupHeading(Text(.openingPreviousMonth))
            SetupHint(Text(.openingPreviousMonthWhy))
            if view.dates.isEmpty {
                SetupHint(Text(.openingFirstMonthHint))
            } else {
                ForEach(view.dates, id: \.self) { date in
                    VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
                        Text(verbatim: weekdayDate(date))
                            .font(.system(Tokens.TextStyle.base, weight: .semibold))
                            .foregroundStyle(Color("Text"))
                        ForEach(view.slots, id: \.id) { slot in
                            if let cell = view.listCells.first(where: { $0.date == date && $0.slotId == slot.id }) {
                                if cell.required <= 1 && cell.holders.count <= 1 {
                                    SetupPicker(label: slot.name, selection: Binding(get: { cell.holders.first?.doctorId ?? "" }, set: { setCell(date: date, slotId: slot.id, doctorId: $0) }),
                                        options: [("", String(localized: .openingNobody))] + slot.doctorIds.compactMap { id in dept.doctor(id).map { ($0.id, $0.name) } }, identifier: "setup.opening.cell.\(date).\(slot.id)")
                                } else {
                                VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
                                    Text(verbatim: slot.name).font(.system(Tokens.TextStyle.sm, weight: .semibold))
                                    ForEach(cell.holders, id: \.doctorId) { call in
                                        SetupPicker(label: dept.doctor(call.doctorId)?.name ?? call.doctorId,
                                            selection: Binding(get: { call.doctorId }, set: { setCell(date: date, slotId: slot.id, doctorId: $0, replaceDoctorId: call.doctorId) }),
                                            options: [("", String(localized: .staffingRemove))] + ([call.doctorId] + cell.doctorIds).compactMap { id in dept.doctor(id).map { ($0.id, $0.name) } },
                                            identifier: "setup.opening.cell.\(date).\(slot.id).\(call.doctorId)")
                                    }
                                    if cell.canAdd {
                                        SetupPicker(label: String(localized: .staffingAdd), selection: Binding(get: { "" }, set: { if !$0.isEmpty { setCell(date: date, slotId: slot.id, doctorId: $0, mode: "add") } }),
                                            options: [("", String(localized: .openingNobody))] + cell.doctorIds.compactMap { id in dept.doctor(id).map { ($0.id, $0.name) } },
                                            identifier: "setup.opening.cell.\(date).\(slot.id)")
                                    } else { SetupHint(Text(.staffingCapacity)) }
                                }
                                }
                            }
                        }
                    }
                    .padding(Tokens.Spacing.base * 3)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .overlay(RoundedRectangle(cornerRadius: Tokens.Radius.lg).strokeBorder(Color("Line")))
                }
            }
        }
    }

    private func setCell(date: String, slotId: String, doctorId: String, replaceDoctorId: String? = nil, mode: String? = nil) {
        let core = model.core
        model.send("opening.cell.\(date).\(slotId)") { state in
            try await core.setOpeningCell(state, dept.id, date: date, slotId: slotId, doctorId: doctorId, replaceDoctorId: replaceDoctorId, mode: mode)
        }
    }

    @ViewBuilder private func importedCard(_ view: OpeningBalanceView) -> some View {
        SetupCard(identifier: "setup.opening.previous") {
            SetupHeading(Text(.openingPreviousMonth))
            SetupHint(Text(.openingPreviousMonthWhy))
            SetupHint(Text(.openingFromRota(monthWords(view.previousMonth))))
            ForEach(view.dates, id: \.self) { date in
                VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
                    Text(verbatim: weekdayDate(date))
                        .font(.system(Tokens.TextStyle.base, weight: .semibold))
                        .foregroundStyle(Color("Text"))
                    ForEach(view.slots, id: \.id) { slot in
                        HStack(spacing: Tokens.Spacing.base * 2) {
                            Text(verbatim: slot.name)
                                .font(.system(Tokens.TextStyle.sm))
                                .foregroundStyle(Color("Muted"))
                                .frame(maxWidth: 140, alignment: .leading)
                            Text(verbatim: importedName(view, date: date, slotId: slot.id))
                                .font(.system(Tokens.TextStyle.sm))
                                .foregroundStyle(Color("Text"))
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                        .accessibilityElement(children: .combine)
                    }
                }
                .padding(Tokens.Spacing.base * 3)
                .frame(maxWidth: .infinity, alignment: .leading)
                .overlay(RoundedRectangle(cornerRadius: Tokens.Radius.lg).strokeBorder(Color("Line")))
            }
        }
    }

    private func importedName(_ view: OpeningBalanceView, date: String, slotId: String) -> String {
        view.importedCalls.filter { $0.date == date && $0.slotId == slotId }.map { dept.doctor($0.doctorId)?.name ?? $0.doctorId }.joined(separator: "\n")
    }

    // MARK: Totals

    @ViewBuilder private func totalsCard(_ view: OpeningBalanceView) -> some View {
        SetupCard(identifier: "setup.opening.totals") {
            HStack(spacing: Tokens.Spacing.base * 2) {
                SetupHeading(Text(.openingTotals))
                Spacer(minLength: Tokens.Spacing.base * 2)
                Text(view.carryOver ? .openingCarryOverOn : .openingCarryOverOff)
                    .font(.system(Tokens.TextStyle.sm, weight: .semibold))
                    .foregroundStyle(Color("AccentStrong"))
                    .padding(.vertical, Tokens.Spacing.base)
                    .padding(.horizontal, Tokens.Spacing.base * 2.5)
                    .background(Color("Surface2"), in: Capsule())
                    .accessibilityIdentifier("setup.opening.carryOver")
            }
            if let trainingYearStart = view.trainingYearStart {
                SetupHint(Text(.openingTotalsHint(trainingYearStart)))
            }
            ForEach(view.totalsDoctors, id: \.id) { doctor in
                VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
                    Text(verbatim: doctor.name)
                        .font(.system(Tokens.TextStyle.base, weight: .semibold))
                        .foregroundStyle(Color("Text"))
                    let saved = view.totals.first { $0.doctorId == doctor.id }
                    OpeningTotalField(label: String(localized: .openingTotalsCalls), value: saved?.total,
                                      identifier: "setup.opening.total.\(doctor.id).total") {
                        setTotal(doctorId: doctor.id, field: "total", raw: $0)
                    }
                    OpeningTotalField(label: String(localized: .openingTotalsWeekends), value: saved?.weekend,
                                      identifier: "setup.opening.total.\(doctor.id).weekend") {
                        setTotal(doctorId: doctor.id, field: "weekend", raw: $0)
                    }
                    OpeningTotalField(label: String(localized: .openingTotalsHolidays), value: saved?.holiday,
                                      identifier: "setup.opening.total.\(doctor.id).holiday") {
                        setTotal(doctorId: doctor.id, field: "holiday", raw: $0)
                    }
                }
                .padding(Tokens.Spacing.base * 3)
                .frame(maxWidth: .infinity, alignment: .leading)
                .overlay(RoundedRectangle(cornerRadius: Tokens.Radius.lg).strokeBorder(Color("Line")))
                // A containment element first: a bare container identifier
                // propagates down and replaces the fields' own identifiers
                // (plan 206b walk finding).
                .accessibilityElement(children: .contain)
                .accessibilityIdentifier("setup.opening.total.\(doctor.id)")
            }
        }
    }

    private func setTotal(doctorId: String, field: String, raw: String) {
        let core = model.core
        model.send("opening.total.\(doctorId).\(field)") { state in
            try await core.setOpeningTotal(state, dept.id, doctorId: doctorId, field: field, raw: raw)
        }
    }

    // MARK: Holidays

    @ViewBuilder private func holidaysCard(_ view: OpeningBalanceView) -> some View {
        SetupCard(identifier: "setup.opening.holidays") {
            SetupHeading(Text(.openingHolidays))
            SetupHint(Text(.openingHolidaysHint))
            if view.holidayNames.isEmpty {
                SetupHint(Text(.openingHolidaysNone))
            } else {
                ForEach(view.holidayNames, id: \.self) { name in
                    VStack(alignment: .leading, spacing: Tokens.Spacing.base * 1.5) {
                        Text(verbatim: name)
                            .font(.system(Tokens.TextStyle.base, weight: .medium))
                            .foregroundStyle(Color("Text"))
                            .accessibilityAddTraits(.isHeader)
                        ForEach(dept.doctors) { doctor in
                            SetupToggle(on: Binding(
                                get: { view.holidaysWorked.contains { $0.holidayName == name && $0.doctorId == doctor.id } },
                                set: { toggleHoliday(holidayName: name, doctorId: doctor.id, on: $0) }
                            ), identifier: "setup.opening.holiday.\(doctor.id)") {
                                Text(verbatim: doctor.name)
                            }
                        }
                    }
                    .accessibilityElement(children: .contain)
                    .accessibilityLabel(Text(.openingHolidaysGroup(name)))
                }
            }
        }
    }

    private func toggleHoliday(holidayName: String, doctorId: String, on: Bool) {
        let core = model.core
        model.send { state in try await core.setHolidayWorked(state, dept.id, holidayName: holidayName, doctorId: doctorId, on: on) }
    }

    /// "April 2026", never the stored month key (the web pass's finding 7).
    private func monthWords(_ month: String?) -> String {
        month.map(InputsWords.monthTitle) ?? ""
    }

    @ViewBuilder private func skippedWarning(_ view: OpeningBalanceView) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: Tokens.Spacing.base * 2) {
            Image(systemName: "exclamationmark.triangle")
                .foregroundStyle(Color("Hard"))
                .accessibilityHidden(true)
            Text(.openingSkippedWarning(monthWords(view.firstMonth)))
                .font(.system(Tokens.TextStyle.sm))
                .foregroundStyle(Color("Text"))
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(Tokens.Spacing.base * 3)
        .frame(maxWidth: .infinity, alignment: .leading)
        .overlay(RoundedRectangle(cornerRadius: Tokens.Radius.lg).strokeBorder(Color("Line")))
        .accessibilityIdentifier("setup.opening.skippedWarning")
    }
}

/// One year-to-date total: the saved value, edited as typed (the web writes
/// setOpeningTotal on every change).
struct OpeningTotalField: View {
    let label: String
    var value: Double?
    var identifier: String
    var commit: (String) -> Void

    var body: some View {
        // The wrapping caption already names the total. An empty numeric
        // field need not repeat that long caption as a single-line placeholder;
        // the field itself still announces the full label to VoiceOver.
        SetupTextField(label: label, value: value.map(SetupNumber.text) ?? "", identifier: identifier,
                       keyboard: .decimalPad, shortTitle: "") { raw in
            commit(NumberText.decimal(raw))
        }
    }
}
