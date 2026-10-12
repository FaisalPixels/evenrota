// The Holidays tab (the web's HolidaysTab.tsx): department-wide Holidays,
// sorted by start date, with the "Estimated" badge for the Eids. Edit and
// delete resolve by row index (206y step 17): the form holds the row's
// index, the original Holiday and the rows before it, so a Holiday deleted
// while its form was open stays deleted. The Saudi buttons (Saudi Preset
// only) fill the year from the Umm al-Qura calendar, idempotent by name
// and year, both Eids of one name in one Gregorian year included.
import SwiftUI

struct InputsHolidaysTab: View {
    let dept: DepartmentSnapshot
    let model: InputsModel
    let state: Data
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @State private var draft: HolidayDraft?

    /// The Holiday form's draft: the original row and its proof when
    /// editing (nil when adding).
    struct HolidayDraft: Equatable {
        var original: HolidayRef?
        var index: Int?
        var prefix: [HolidayRef] = []
        var name = ""
        var from = ""
        var to = ""
    }

    private var view: InputsViewData? { model.view }

    private var thisYear: Int { Int(model.month.prefix(4)) ?? 2026 }

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
            SetupHint(Text(.inputsHolidaysExplain))
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
                if view?.isSaudi == true {
                    Button {
                        addSaudi(thisYear)
                    } label: {
                        Text(.inputsHolidaysAddSaudi(thisYear))
                    }
                    .buttonStyle(SetupButtonStyle())
                    .accessibilityIdentifier("inputs.holidays.saudi.\(thisYear)")
                    Button {
                        addSaudi(thisYear + 1)
                    } label: {
                        Text(.inputsHolidaysAddSaudi(thisYear + 1))
                    }
                    .buttonStyle(SetupButtonStyle())
                    .accessibilityIdentifier("inputs.holidays.saudi.\(thisYear + 1)")
                }
                Button {
                    let first = "\(model.month)-01"
                    draft = HolidayDraft(original: nil, index: nil, name: "", from: first, to: first)
                } label: {
                    Text(.inputsHolidaysAdd)
                }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("inputs.holidays.add")
            }
            list
            if let draft { formCard(draft) }
        }
        .modifier(KeyboardDoneBar())
    }

    @ViewBuilder private var list: some View {
        let rows = view?.holidays ?? []
        if rows.isEmpty {
            SetupHint(Text(.inputsHolidaysNone))
        } else {
            SetupCard(identifier: "inputs.holidays.rows") {
                ForEach(rows) { row in
                    holidayRow(row)
                    Divider().overlay(Color("Line"))
                }
            }
        }
    }

    private func holidayRow(_ row: HolidayRow) -> some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
            // The name is verbatim: holiday equity compares it across years.
            Text(verbatim: row.name)
                .font(.body.weight(.medium))
                .foregroundStyle(Color("Text"))
                .fixedSize(horizontal: false, vertical: true)
            if row.estimated {
                InputsBadge(text: Text(.inputsHolidaysEstimated), kind: .strict)
                    .accessibilityHint(Text(.inputsHolidaysEstimatedHint))
            }
            // One set of controls keeps its accessibility identity while
            // Dynamic Type changes the layout; no alternate copy is measured.
            actionsLayout {
                rowActions(row)
            }
            if let from = InputsWords.shortDate(row.from), let to = InputsWords.shortDate(row.to) {
                // The entire range, including its separator, scales and wraps
                // as one body-text run, with unrestricted vertical growth.
                Text(verbatim: "\(from) \(SetupWords.dash) \(to)")
                    .font(.body)
                    .foregroundStyle(Color("Text"))
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("inputs.holidays.dates.\(row.index)")
            } else {
                VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
                    dateText(row.from)
                    dateText(row.to)
                }
            }
        }
        .padding(.vertical, Tokens.Spacing.base)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text(verbatim: "\(row.name), \(row.from) \(SetupWords.dash) \(row.to)\(row.estimated ? ", \(String(localized: .inputsHolidaysEstimated))" : "")"))
    }

    private var actionsLayout: AnyLayout {
        if dynamicTypeSize.isAccessibilitySize {
            AnyLayout(VStackLayout(alignment: .leading, spacing: Tokens.Spacing.base * 2))
        } else {
            AnyLayout(HStackLayout(spacing: Tokens.Spacing.base * 2))
        }
    }

    @ViewBuilder private func rowActions(_ row: HolidayRow) -> some View {
        Button {
            editDraft(row)
        } label: {
            Text(.inputsEdit).fixedSize(horizontal: false, vertical: true)
        }
        .buttonStyle(SetupButtonStyle())
        .accessibilityIdentifier("inputs.holidays.edit.\(row.index)")
        Button {
            let core = model.core
            let deptId = dept.id
            let name = row.name
            let from = row.from
            model.send { state in try await core.removeHolidayAt(state, deptId, name: name, from: from) }
        } label: {
            Text(.inputsDelete).fixedSize(horizontal: false, vertical: true)
        }
        .buttonStyle(SetupButtonStyle())
        .accessibilityIdentifier("inputs.holidays.delete.\(row.index)")
    }

    @ViewBuilder private func dateText(_ iso: String) -> some View {
        if let shown = InputsWords.shortDate(iso) {
            Text(verbatim: shown)
                .font(.body)
                .foregroundStyle(Color("Text"))
                .fixedSize(horizontal: false, vertical: true)
        } else {
            InputsBadge(text: Text(.inputsInvalidDate), kind: .hard)
        }
    }

    /// The edit draft holds the row's index, the Holiday as it was, and
    /// the rows before the index — the save's proof of whether the list
    /// shifted while the form was open.
    private func editDraft(_ row: HolidayRow) {
        let stored = view?.holidays ?? []
        let before = stored.filter { $0.index < row.index }.map { $0.ref }
        draft = HolidayDraft(original: row.ref, index: row.index, prefix: before, name: row.name, from: row.from, to: row.to)
    }

    // MARK: The form

    private func formCard(_ draft: HolidayDraft) -> some View {
        SetupCard(identifier: "inputs.holidays.form") {
            SetupHeading(draft.index == nil ? Text(.inputsHolidaysAddTitle) : Text(.inputsHolidaysEditTitle))
            SetupFormField(label: String(localized: .inputsHolidaysName), text: Binding(
                get: { draft.name }, set: { self.draft?.name = $0 }
            ), identifier: "inputs.holidays.form.name", hint: String(localized: .inputsHolidaysExplain))
            InputsDateField(label: String(localized: .inputsColFrom), iso: Binding(
                get: { draft.from }, set: { self.draft?.from = $0 }
            ), identifier: "inputs.holidays.form.from")
            InputsDateField(label: String(localized: .inputsColTo), iso: Binding(
                get: { draft.to }, set: { self.draft?.to = $0 }
            ), identifier: "inputs.holidays.form.to")
            HStack {
                Button {
                    save(draft)
                } label: {
                    Text(.inputsSave)
                }
                .buttonStyle(SetupButtonStyle(kind: .primary))
                .accessibilityIdentifier("inputs.holidays.save")
                Button {
                    self.draft = nil
                } label: {
                    Text(.inputsCancel)
                }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("inputs.holidays.cancel")
            }
        }
    }

    private func save(_ draft: HolidayDraft) {
        let core = model.core
        let deptId = dept.id
        Task {
            // A blank name or a from past its to saves nothing and the form
            // stays open, silently, exactly as the web's does.
            let next: Data?
            if let original = draft.original, let index = draft.index {
                next = try? await core.editHolidayAt(state, deptId, original: original, index: index, prefix: draft.prefix,
                                                     name: draft.name, from: draft.from, to: draft.to)
            } else {
                next = try? await core.addHoliday(state, deptId, name: draft.name, from: draft.from, to: draft.to)
            }
            if let next {
                let applied = await model.run { _ in next }
                if applied { self.draft = nil }
            }
        }
    }

    private func addSaudi(_ year: Int) {
        let core = model.core
        let deptId = dept.id
        model.send { state in try await core.addSaudiHolidays(state, deptId, year: year) }
    }
}
