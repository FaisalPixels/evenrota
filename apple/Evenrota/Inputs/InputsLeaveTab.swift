// The Leave tab (the web's LeaveTab.tsx): the Leaves overlapping the
// month, the Balances sub-view with every resident, and the Entitlements
// editor. The add/edit form's own rules run in the core: `applyLeaveFrom`
// (to follows a from moved past it), `previewLeaveBalances` (the live
// warning — a warning, never a block) and `upsertLeave`'s refusal. An
// over-entitlement is shown in the strict colour with the entitlement's
// source, or "set by the department".
import SwiftUI

/// One deadline-free date field: a DatePicker for a real stored date; a
/// stored value that is not a real calendar date is shown as text with the
// badge (it arrives in backups; a picker cannot type one) beside the
/// picker that replaces it.
struct InputsDateField: View {
    let label: String
    @Binding var iso: String
    var identifier: String
    var error: String?
    var range: ClosedRange<Date>? = nil
    var emptyLabel: String? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
            SetupLabel(Text(verbatim: label))
                .accessibilityHidden(true)
            if iso.isEmpty, let emptyLabel {
                SetupLabel(Text(verbatim: emptyLabel))
                picker
            } else if InputsWords.isValidISODate(iso) {
                picker
            } else {
                VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
                    if !iso.isEmpty {
                        Text(verbatim: iso)
                            .font(.system(Tokens.TextStyle.base))
                            .foregroundStyle(Color("Muted"))
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    InputsBadge(text: Text(.inputsInvalidDate), kind: .hard)
                }
                picker
            }
            if let error { SetupError(text: Text(verbatim: error)) }
        }
        .accessibilityElement(children: .contain)
    }

    @ViewBuilder private var picker: some View {
        let binding = Binding(
            get: { SetupClock.date(fromISO: iso) ?? Date() },
            set: { iso = SetupClock.isoDate($0) }
        )
        if let range {
            DatePicker(selection: binding, in: range, displayedComponents: .date) { Text(verbatim: label) }
                .labelsHidden()
                .accessibilityLabel(Text(verbatim: label))
                .accessibilityIdentifier(identifier)
        } else {
            DatePicker(selection: binding, displayedComponents: .date) { Text(verbatim: label) }
                .labelsHidden()
                .accessibilityLabel(Text(verbatim: label))
                .accessibilityIdentifier(identifier)
        }
    }
}

/// A small badge, as the web's Badge: hard (the refusal colour), strict
/// (warnings) or muted (status).
struct InputsBadge: View {
    let text: Text
    var kind: Kind = .muted

    enum Kind { case hard, strict, ok, muted }

    var body: some View {
        text
            .font(.footnote.weight(.semibold))
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.horizontal, Tokens.Spacing.base * 2)
            .padding(.vertical, Tokens.Spacing.base)
            .background(Color(background), in: Capsule())
            .foregroundStyle(Color(foreground))
    }

    private var background: String {
        switch kind {
        case .hard: "Hard"
        default: "Surface2"
        }
    }

    private var foreground: String {
        switch kind {
        case .hard: "OnHard"
        case .strict: "Text"
        case .ok: "Ok"
        case .muted: "Text"
        }
    }
}

/// One table: on Apple a list of stacked rows (the columns' words in the
/// accessibility label), never a clipped grid.
struct InputsRows<Content: View>: View {
    let columns: [Text]
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
            // The column headings are the screen reader's map of the row.
            HStack(spacing: Tokens.Spacing.base * 2) {
                ForEach(columns.indices, id: \.self) { index in
                    columns[index]
                        .font(.system(Tokens.TextStyle.sm, weight: .semibold))
                        .foregroundStyle(Color("Muted"))
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .accessibilityHidden(true)
                }
            }
            content()
        }
        .accessibilityElement(children: .contain)
    }
}

struct InputsLeaveTab: View {
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    let dept: DepartmentSnapshot
    let model: InputsModel
    let state: Data
    @State private var subView: SubView = .leaves
    @State private var draft: LeaveDraft?
    @State private var showErrors = false

    enum SubView: Hashable { case leaves, balances }

    private var view: InputsViewData? { model.view }

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
            toolbar
            if subView == .balances {
                balancesCard
                entitlementsCard
            } else {
                leavesList
                if let draft { formCard(draft) }
            }
        }
        .modifier(KeyboardDoneBar())
    }

    private var toolbar: some View {
        Group {
            if dynamicTypeSize.isAccessibilitySize {
                VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
                    subViewButton(.leaves, Text(.inputsLeaveList))
                    subViewButton(.balances, Text(.inputsLeaveBalances))
                    addLeaveButton
                }
            } else {
                HStack(spacing: Tokens.Spacing.base * 2) {
                    subViewButton(.leaves, Text(.inputsLeaveList))
                    subViewButton(.balances, Text(.inputsLeaveBalances))
                    Spacer(minLength: 0)
                    addLeaveButton
                }
            }
        }
    }

    @ViewBuilder private var addLeaveButton: some View {
        if subView == .leaves {
            Button {
                addDraft()
            } label: {
                Text(.inputsLeaveAdd)
            }
            .buttonStyle(SetupButtonStyle())
            .accessibilityIdentifier("inputs.leave.add")
        }
    }

    private func subViewButton(_ candidate: SubView, _ title: Text) -> some View {
        Button {
            subView = candidate
        } label: {
            title
                .font(.system(Tokens.TextStyle.base, weight: .medium))
                .foregroundStyle(Color(subView == candidate ? "OnAccent" : "AccentStrong"))
                .padding(.vertical, Tokens.Spacing.base * 2)
                .padding(.horizontal, Tokens.Spacing.base * 3)
                .frame(minHeight: 44)
                .background(Color(subView == candidate ? "Accent" : "Surface"), in: Capsule())
                .overlay(Capsule().strokeBorder(Color(subView == candidate ? "Accent" : "Line")))
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        // Name the owning control directly, as for the main Inputs tabs.
        // Keep accessibility queries and audits anchored to the button,
        // rather than an implicit label derived from its styled Text.
        .accessibilityLabel(title)
        .accessibilityAddTraits(subView == candidate ? [.isSelected] : [])
        .accessibilityIdentifier("inputs.leave.sub.\(candidate == .leaves ? "leaves" : "balances")")
    }

    // MARK: The Leaves list

    @ViewBuilder private var leavesList: some View {
        let rows = view?.leaves ?? []
        if rows.isEmpty {
            SetupHint(Text(.inputsLeaveNone(InputsWords.monthTitle(model.month))))
        } else {
            SetupCard(identifier: "inputs.leave.rows") {
                ForEach(rows) { row in
                    leaveRow(row)
                    Divider().overlay(Color("Line"))
                }
            }
        }
    }

    private func leaveRow(_ row: LeaveRow) -> some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
            HStack(spacing: Tokens.Spacing.base * 2) {
                Text(verbatim: row.doctorName)
                    .font(.system(Tokens.TextStyle.base, weight: .medium))
                    .foregroundStyle(Color("Text"))
                Text(verbatim: InputsWords.leaveType(row.type))
                    .font(.system(Tokens.TextStyle.base))
                    .foregroundStyle(Color("Muted"))
                Spacer(minLength: 0)
                Text(verbatim: row.days.map(String.init) ?? SetupWords.dash)
                    .font(.system(Tokens.TextStyle.base))
                    .foregroundStyle(Color("Text"))
            }
            HStack(spacing: Tokens.Spacing.base * 2) {
                dateText(row.from)
                Text(verbatim: SetupWords.dash)
                dateText(row.to)
                Spacer(minLength: 0)
                Button {
                    draft = LeaveDraft(id: row.id, doctorId: row.doctorId, type: row.type, from: row.from, to: row.to)
                    showErrors = false
                } label: {
                    Text(.inputsEdit)
                }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("inputs.leave.edit.\(row.id)")
                Button {
                    let core = model.core
                    let deptId = dept.id
                    let id = row.id
                    model.send { state in try await core.removeLeave(state, deptId, id: id) }
                } label: {
                    Text(.inputsDelete)
                }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("inputs.leave.delete.\(row.id)")
            }
        }
        .padding(.vertical, Tokens.Spacing.base)
        .accessibilityElement(children: .contain)
        // The dates as the row shows them, never the stored ISO text.
        .accessibilityLabel(Text(verbatim: "\(row.doctorName), \(InputsWords.leaveType(row.type)), \(spokenDate(row.from)) \(SetupWords.dash) \(spokenDate(row.to))"))
    }

    private func spokenDate(_ iso: String) -> String {
        InputsWords.shortDate(iso) ?? String(localized: .inputsInvalidDate)
    }

    @ViewBuilder private func dateText(_ iso: String) -> some View {
        if let shown = InputsWords.shortDate(iso) {
            Text(verbatim: shown)
                .font(.system(Tokens.TextStyle.base))
                .foregroundStyle(Color("Text"))
        } else {
            InputsBadge(text: Text(.inputsInvalidDate), kind: .hard)
        }
    }

    // MARK: The add/edit form

    private func addDraft() {
        let core = model.core
        let doctor = view?.doctors.first?.id ?? ""
        let month = model.month
        Task {
            if let fresh = try? await core.emptyLeaveDraft(doctorId: doctor, month: month) {
                showErrors = false
                draft = fresh
            }
        }
    }

    private func formCard(_ draft: LeaveDraft) -> some View {
        SetupCard(identifier: "inputs.leave.form") {
            SetupHeading(draft.id == nil ? Text(.inputsLeaveAddTitle) : Text(.inputsLeaveEditTitle))
            SetupPicker(label: String(localized: .inputsLeaveDoctor), selection: binding(\.doctorId),
                        options: (view?.doctors ?? []).map { ($0.id, $0.name) }, identifier: "inputs.leave.form.doctor")
            SetupPicker(label: String(localized: .inputsLeaveType), selection: binding(\.type),
                        options: (view?.leaveTypes ?? ["annual"]).map { ($0, InputsWords.leaveType($0)) },
                        identifier: "inputs.leave.form.type")
            fromField(draft)
            toField(draft)
            if previewDraft == draft {
                balancePreview(draft, previewRows)
            }
            HStack {
                Button {
                    save(draft)
                } label: {
                    Text(.inputsSave)
                }
                .buttonStyle(SetupButtonStyle(kind: .primary))
                .accessibilityIdentifier("inputs.leave.save")
                Button {
                    self.draft = nil
                } label: {
                    Text(.inputsCancel)
                }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("inputs.leave.cancel")
            }
        }
        // The live balance preview recomputes through the core whenever the
        // draft changes (the form's live warning).
        .task(id: draft) {
            let core = model.core
            let deptId = dept.id
            let current = draft
            let rows = (try? await core.previewLeaveBalances(state, deptId, draft: current)) ?? []
            if current == self.draft {
                previewDraft = current
                previewRows = rows
            }
        }
    }

    private func binding(_ keyPath: WritableKeyPath<LeaveDraft, String>) -> Binding<String> {
        Binding(
            get: { draft?[keyPath: keyPath] ?? "" },
            set: { draft?[keyPath: keyPath] = $0 }
        )
    }

    private func fromField(_ draft: LeaveDraft) -> some View {
        InputsDateField(label: String(localized: .inputsColFrom), iso: Binding(
            get: { draft.from },
            set: { next in
                var updated = draft
                updated.from = next
                showErrors = true
                self.draft = updated
                // The web's rule, in the core: to follows a from past it.
                let core = model.core
                Task {
                    if let bumped = try? await core.applyLeaveFrom(updated, from: next) {
                        self.draft = bumped
                    }
                }
            }
        ), identifier: "inputs.leave.form.from", error: fromError)
    }

    private func toField(_ draft: LeaveDraft) -> some View {
        InputsDateField(label: String(localized: .inputsColTo), iso: binding(\.to),
                        identifier: "inputs.leave.form.to", error: toError)
    }

    private var fromError: String? {
        guard showErrors, let draft, !InputsWords.isValidISODate(draft.from) else { return nil }
        return String(localized: .inputsErrorDate)
    }

    private var toError: String? {
        guard showErrors, let draft else { return nil }
        if !InputsWords.isValidISODate(draft.to) { return String(localized: .inputsErrorDate) }
        if InputsWords.isValidISODate(draft.from) && draft.from > draft.to { return String(localized: .inputsErrorBeforeFrom) }
        return nil
    }

    private func save(_ draft: LeaveDraft) {
        let core = model.core
        let deptId = dept.id
        showErrors = true
        Task {
            guard let result = try? await core.upsertLeave(state, deptId, draft: draft) else { return }
            switch result {
            case .success(let next):
                let applied = await model.run { _ in next }
                if applied { self.draft = nil }
            case .failure:
                // The core already said which fields; the form shows them.
                break
            }
        }
    }

    // MARK: The live preview and the Balances sub-view

    @State private var previewRows: [BalanceRow] = []
    @State private var previewDraft: LeaveDraft?

    @ViewBuilder private func balancePreview(_ draft: LeaveDraft, _ rows: [BalanceRow]) -> some View {
        let name = view?.doctorName(draft.doctorId) ?? draft.doctorId
        if !rows.isEmpty {
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
                SetupLabel(Text(.inputsLeaveBalancesOf(name)))
                ForEach(rows.filter { $0.over }, id: \.type) { row in
                    Text(.inputsLeaveOverWarning(name, InputsWords.leaveType(row.type), row.used, row.entitled, InputsWords.source(row.source)))
                        .font(.system(Tokens.TextStyle.sm, weight: .medium))
                        .foregroundStyle(Color("Strict"))
                        .padding(Tokens.Spacing.base * 2)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Color("Surface2"), in: RoundedRectangle(cornerRadius: Tokens.Radius.lg))
                        .fixedSize(horizontal: false, vertical: true)
                }
                balanceTable(rows, showDoctor: false)
            }
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("inputs.leave.preview")
        }
    }

    @ViewBuilder private var balancesCard: some View {
        SetupCard(identifier: "inputs.balances") {
            SetupHeading(Text(.inputsLeaveBalancesHeading(model.trainingYearText ?? InputsWords.monthTitle(model.month))))
            let rows = view?.balances ?? []
            if rows.isEmpty {
                SetupHint(Text(.inputsLeaveBalancesNone))
            } else {
                balanceTable(rows, showDoctor: true)
            }
        }
    }

    @ViewBuilder private func balanceTable(_ rows: [BalanceRow], showDoctor: Bool) -> some View {
        ForEach(rows, id: \.self) { row in
            VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
                HStack(spacing: Tokens.Spacing.base * 2) {
                    if showDoctor, let doctor = row.doctor {
                        Text(verbatim: doctor)
                            .font(.system(Tokens.TextStyle.base, weight: .medium))
                            .foregroundStyle(Color(row.over ? "Strict" : "Text"))
                    }
                    Text(verbatim: InputsWords.leaveType(row.type))
                        .font(.system(Tokens.TextStyle.base))
                        .foregroundStyle(Color(row.over ? "Strict" : "Text"))
                    Spacer(minLength: 0)
                    Text(verbatim: "\(row.used) / \(row.entitled)")
                        .font(.system(Tokens.TextStyle.base))
                        .foregroundStyle(Color(row.over ? "Strict" : "Text"))
                    if row.over {
                        InputsBadge(text: Text(.inputsLeaveOverBadge(row.used - row.entitled)), kind: .strict)
                    }
                }
                if !row.source.isEmpty {
                    SetupHint(Text(verbatim: InputsWords.source(row.source)))
                }
            }
            .padding(.vertical, Tokens.Spacing.base)
            .accessibilityElement(children: .contain)
            .accessibilityLabel(Text(verbatim: balanceLabel(row, showDoctor: showDoctor)))
        }
    }

    private func balanceLabel(_ row: BalanceRow, showDoctor: Bool) -> String {
        var parts: [String] = []
        if showDoctor, let doctor = row.doctor { parts.append(doctor) }
        parts.append(InputsWords.leaveType(row.type))
        parts.append(String(localized: .inputsLeaveBalanceUsed))
        parts.append(String(row.used))
        parts.append(String(localized: .inputsLeaveBalanceEntitled))
        parts.append(String(row.entitled))
        return parts.joined(separator: ", ")
    }

    // MARK: The Entitlements editor

    @ViewBuilder private var entitlementsCard: some View {
        SetupCard(identifier: "inputs.entitlements") {
            SetupHeading(Text(.inputsLeaveEntitlementsHeading))
            SetupHint(Text(.inputsLeaveEntitlementsExplain))
            ForEach(view?.entitlements ?? [], id: \.type) { field in
                EntitlementFieldRow(dept: dept, model: model, field: field)
            }
        }
    }
}

/// One entitlement: the days per Training Year, committed on blur or
/// Return. Refused text stays in the field with an inline error (206y
/// step 16); an empty or unchanged value writes nothing at all.
private struct EntitlementFieldRow: View {
    let dept: DepartmentSnapshot
    let model: InputsModel
    let field: EntitlementField
    @State private var typed: String?
    @State private var invalid = false
    @FocusState private var focused: Bool

    private var shown: String { typed ?? String(field.days) }

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
            SetupLabel(Text(.inputsLeaveEntitlementLabel(InputsWords.leaveType(field.type))))
                .accessibilityHidden(true)
            TextField(String(localized: .inputsLeaveBalanceEntitled), text: Binding(
                get: { shown },
                set: { typed = $0; invalid = false }
            ))
            .keyboardType(.numbersAndPunctuation)
            .autocorrectionDisabled()
            .focused($focused)
            .font(.system(Tokens.TextStyle.base))
            .foregroundStyle(Color("Text"))
            .padding(.horizontal, Tokens.Spacing.base * 3)
            .padding(.vertical, Tokens.Spacing.base * 2.5)
            .frame(minHeight: 44)
            .background(Color("Canvas"), in: RoundedRectangle(cornerRadius: Tokens.Radius.lg))
            .overlay(RoundedRectangle(cornerRadius: Tokens.Radius.lg).strokeBorder(Color(invalid ? "Hard" : focused ? "Accent" : "Line")))
            .onSubmit { commit() }
            .onChange(of: focused) { _, isFocused in
                if !isFocused { commit() }
            }
            .accessibilityLabel(Text(.inputsLeaveEntitlementLabel(InputsWords.leaveType(field.type))))
            .accessibilityIdentifier("inputs.entitlement.\(field.type)")
            if invalid {
                SetupError(text: Text(.inputsLeaveEntitlementError))
            } else {
                SetupHint(Text(verbatim: InputsWords.source(field.source)))
            }
        }
    }

    private func commit() {
        guard let typed else { return }
        let core = model.core
        let deptId = dept.id
        let type = field.type
        let raw = typed
        Task {
            guard let result = try? await core.setLeaveEntitlement(model.session?.state ?? Data(), deptId, type: type, raw: raw) else { return }
            switch result {
            case .success(let next):
                invalid = false
                self.typed = nil
                if let next {
                    await model.run { _ in next }
                }
            case .failure:
                // Bad input is never dropped silently: it stays in the
                // field, with an inline error, until it is corrected.
                invalid = true
            }
        }
    }
}
