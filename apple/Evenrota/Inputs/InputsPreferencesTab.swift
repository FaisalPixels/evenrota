// The Preferences tab (the web's PreferencesTab.tsx): Soft wishes only.
// The form's kind picker swaps the date field for the weekday picker;
// strength Light/Normal/Strong maps to weight 1/2/3; invalid stored dates
// are shown as such, never crashing and never reaching the engine.
import SwiftUI

struct InputsPreferencesTab: View {
    let dept: DepartmentSnapshot
    let model: InputsModel
    let state: Data
    @State private var draft: PreferenceDraft?
    @State private var showErrors = false

    private var view: InputsViewData? { model.view }

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
            SetupHint(Text(.inputsPreferencesExplain))
            HStack {
                Spacer(minLength: 0)
                Button {
                    showErrors = false
                    draft = PreferenceDraft(id: nil, doctorId: view?.doctors.first?.id ?? "", kind: "avoid-date", date: "", weekday: 0, weight: 2)
                } label: {
                    Text(.inputsPreferencesAdd)
                }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("inputs.preferences.add")
            }
            list
            if let draft { formCard(draft) }
        }
        .modifier(KeyboardDoneBar())
    }

    @ViewBuilder private var list: some View {
        let rows = view?.preferences ?? []
        if rows.isEmpty {
            SetupHint(Text(.inputsPreferencesNone))
        } else {
            SetupCard(identifier: "inputs.preferences.rows") {
                ForEach(rows) { row in
                    preferenceRow(row)
                    Divider().overlay(Color("Line"))
                }
            }
        }
    }

    private func preferenceRow(_ row: PreferenceRow) -> some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
            HStack(spacing: Tokens.Spacing.base * 2) {
                Text(verbatim: row.doctorName)
                    .font(.system(Tokens.TextStyle.base, weight: .medium))
                    .foregroundStyle(Color("Text"))
                Text(verbatim: InputsWords.kind(row.kind))
                    .font(.system(Tokens.TextStyle.base))
                    .foregroundStyle(Color("Muted"))
                Spacer(minLength: 0)
                InputsBadge(text: Text(verbatim: InputsWords.strength(row.weight)), kind: .muted)
            }
            HStack(spacing: Tokens.Spacing.base * 2) {
                valueText(row)
                Spacer(minLength: 0)
                Button {
                    showErrors = false
                    // The row as the form holds it: both value fields, used per kind.
                    draft = PreferenceDraft(
                        id: row.id, doctorId: row.doctorId, kind: row.kind,
                        date: row.kind == "avoid-weekday" ? "" : (row.date ?? ""),
                        weekday: row.kind == "avoid-weekday" ? (row.weekday ?? 0) : 0,
                        weight: row.weight
                    )
                } label: {
                    Text(.inputsEdit)
                }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("inputs.preferences.edit.\(row.id)")
                Button {
                    let core = model.core
                    let deptId = dept.id
                    let id = row.id
                    model.send { state in try await core.removePreference(state, deptId, id: id) }
                } label: {
                    Text(.inputsDelete)
                }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("inputs.preferences.delete.\(row.id)")
            }
        }
        .padding(.vertical, Tokens.Spacing.base)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text(verbatim: "\(row.doctorName), \(InputsWords.kind(row.kind)), \(row.invalid ? String(localized: .inputsInvalidDate) : valueWords(row))"))
    }

    @ViewBuilder private func valueText(_ row: PreferenceRow) -> some View {
        if row.invalid {
            InputsBadge(text: Text(.inputsInvalidDate), kind: .hard)
        } else {
            Text(verbatim: valueWords(row))
                .font(.system(Tokens.TextStyle.base))
                .foregroundStyle(Color("Text"))
        }
    }

    /// The weekday or short date, as the web's describe().
    private func valueWords(_ row: PreferenceRow) -> String {
        if row.kind == "avoid-weekday" {
            return SetupWords.weekday(row.weekday ?? 0)
        }
        return InputsWords.shortDate(row.date ?? "") ?? String(localized: .inputsInvalidDate)
    }

    // MARK: The form

    private func formCard(_ draft: PreferenceDraft) -> some View {
        SetupCard(identifier: "inputs.preferences.form") {
            SetupHeading(draft.id == nil ? Text(.inputsPreferencesAddTitle) : Text(.inputsPreferencesEditTitle))
            SetupPicker(label: String(localized: .inputsColDoctor), selection: Binding(
                get: { draft.doctorId }, set: { self.draft?.doctorId = $0 }
            ), options: (view?.doctors ?? []).map { ($0.id, $0.name) }, identifier: "inputs.preferences.form.doctor")
            SetupPicker(label: String(localized: .inputsPreferencesKind), selection: Binding(
                get: { draft.kind }, set: { self.draft?.kind = $0 }
            ), options: [
                ("want-date", String(localized: .inputsPreferencesKindWantDate)),
                ("avoid-date", String(localized: .inputsPreferencesKindAvoidDate)),
                ("avoid-weekday", String(localized: .inputsPreferencesKindAvoidWeekday)),
            ], identifier: "inputs.preferences.form.kind")
            if draft.kind == "avoid-weekday" {
                SetupPicker(label: String(localized: .inputsPreferencesWeekday), selection: Binding(
                    get: { String(draft.weekday) }, set: { self.draft?.weekday = Int($0) ?? 0 }
                ), options: (0..<7).map { (String($0), SetupWords.weekday($0)) }, identifier: "inputs.preferences.form.weekday")
            } else {
                InputsDateField(label: String(localized: .inputsColDate), iso: Binding(
                    get: { draft.date },
                    set: { self.draft?.date = $0; showErrors = true }
                ), identifier: "inputs.preferences.form.date", error: dateError)
            }
            SetupPicker(label: String(localized: .inputsPreferencesStrength), selection: Binding(
                get: { String(draft.weight) }, set: { self.draft?.weight = Int($0) ?? 2 }
            ), options: [
                ("1", String(localized: .inputsPreferencesStrengthLight)),
                ("2", String(localized: .inputsPreferencesStrengthNormal)),
                ("3", String(localized: .inputsPreferencesStrengthStrong)),
            ], identifier: "inputs.preferences.form.strength")
            HStack {
                Button {
                    save(draft)
                } label: {
                    Text(.inputsSave)
                }
                .buttonStyle(SetupButtonStyle(kind: .primary))
                .accessibilityIdentifier("inputs.preferences.save")
                Button {
                    self.draft = nil
                } label: {
                    Text(.inputsCancel)
                }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("inputs.preferences.cancel")
            }
        }
    }

    private var dateError: String? {
        guard showErrors, let draft, draft.kind != "avoid-weekday", !InputsWords.isValidISODate(draft.date) else { return nil }
        return String(localized: .inputsErrorDate)
    }

    private func save(_ draft: PreferenceDraft) {
        let core = model.core
        let deptId = dept.id
        showErrors = true
        Task {
            guard let result = try? await core.upsertPreference(state, deptId, draft: draft) else { return }
            if case .success(let next) = result {
                let applied = await model.run { _ in next }
                if applied { self.draft = nil }
            }
        }
    }
}
