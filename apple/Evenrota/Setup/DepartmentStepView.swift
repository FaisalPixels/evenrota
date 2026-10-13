// Setup step 1 (the web's DepartmentStep.tsx): the department's name, its
// Preset (read-only, with Re-apply behind a confirmation), weekend days, the
// Training Year's start month, the Unit word, and Grades. Every change is the
// web's operation, run in the core.
import SwiftUI

struct DepartmentStepView: View {
    let dept: DepartmentSnapshot
    let model: SetupModel
    @State private var newGradeName = ""
    @State private var reapplyOpen = false

    var body: some View {
        let core = model.core
        let id = dept.id
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
            SetupCard {
                SetupTextField(label: String(localized: .setupDepartmentName), value: dept.name, identifier: "setup.department.name", shortTitle: String(localized: .setupDepartmentShortName)) { name in
                    model.send("department.name") { state in try await core.setDepartmentName(state, id, name: name) }
                }
                VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
                    SetupLabel(Text(.setupDepartmentPreset))
                    Text(verbatim: SetupWords.preset(dept.presetId))
                        .font(.system(Tokens.TextStyle.base))
                        .foregroundStyle(Color("Text"))
                        .accessibilityIdentifier("setup.department.preset")
                }
                Button {
                    reapplyOpen = true
                } label: {
                    Text(.setupDepartmentReapply)
                }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("setup.department.reapply")
                if let notes = model.view?.presetNotes, !notes.isEmpty {
                    VStack(alignment: .leading, spacing: Tokens.Spacing.base * 1.5) {
                        SetupLabel(Text(.setupDepartmentNotesHeading))
                        ForEach(notes, id: \.self) { note in
                            HStack(alignment: .firstTextBaseline, spacing: Tokens.Spacing.base * 2) {
                                Text(verbatim: "•").accessibilityHidden(true)
                                Text(verbatim: note).fixedSize(horizontal: false, vertical: true)
                            }
                            .font(.system(Tokens.TextStyle.sm))
                            .foregroundStyle(Color("Muted"))
                        }
                    }
                    .padding(Tokens.Spacing.base * 3)
                    .background(Color("Surface2"), in: RoundedRectangle(cornerRadius: Tokens.Radius.lg))
                }
                WeekdayChips(label: String(localized: .setupDepartmentWeekend), selected: dept.weekendDays, identifier: "setup.department.weekend") { days in
                    model.send("department.weekend") { state in try await core.setWeekendDays(state, id, weekendDays: days) }
                }
                SetupPicker(
                    label: String(localized: .setupDepartmentTrainingYear),
                    selection: Binding(get: { String(dept.trainingYearStartMonth) }, set: { value in
                        guard let month = Int(value) else { return }
                        model.send("department.trainingYear") { state in try await core.setTrainingYearStartMonth(state, id, month: month) }
                    }),
                    options: (1...12).map { (String($0), SetupWords.month($0)) },
                    identifier: "setup.department.trainingYear"
                )
                SetupPicker(
                    label: String(localized: .setupDepartmentUnitLabel(dept.unitLabel)),
                    selection: Binding(get: { dept.unitLabel }, set: { value in
                        model.send("department.unitLabel") { state in try await core.setUnitLabel(state, id, unitLabel: value) }
                    }),
                    options: (model.view?.unitLabels ?? [dept.unitLabel]).map { ($0, $0) },
                    identifier: "setup.department.unitLabel"
                )
            }

            SetupCard(identifier: "setup.department.sessionHours") {
                SetupHeading(Text(.setupDepartmentSessionHours))
                SetupHint(Text(.setupDepartmentSessionHoursHint))
                ForEach(["orDay", "opdAm", "opdPm", "academicDay"], id: \.self) { key in
                    SessionHoursDraftField(key: key, value: dept.sessionHours[key].map(SetupNumber.text) ?? "", deptId: dept.id, model: model).id("\(dept.id):\(key)")
                }
            }

            SetupCard {
                SetupHeading(Text(.setupDepartmentGrades))
                ForEach(dept.grades) { grade in
                    gradeRow(grade)
                }
                SetupFormField(label: String(localized: .setupDepartmentGradeName), text: $newGradeName, identifier: "setup.grade.new")
                Button {
                    let name = newGradeName
                    guard !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
                    newGradeName = ""
                    model.send { state in try await core.addGrade(state, id, name: name) }
                } label: {
                    Text(.setupDepartmentGradeAdd)
                }
                .buttonStyle(SetupButtonStyle(kind: .primary))
                .disabled(newGradeName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                .accessibilityIdentifier("setup.grade.add")
            }
        }
        .alert(Text(.setupDepartmentReapplyTitle), isPresented: $reapplyOpen) {
            Button(role: .destructive) {
                model.send { state in try await core.reapplyPreset(state, id) }
            } label: {
                Text(.setupDepartmentReapplyConfirm)
            }
            .accessibilityIdentifier("setup.department.reapply.confirm")
            Button(role: .cancel) {} label: { Text(.setupDepartmentReapplyCancel) }
        } message: {
            Text(verbatim: reapplyMessage)
        }
    }

    /// The prompt, and the doctors whose Grade the Preset does not have (the web's "losing" list).
    private var reapplyMessage: String {
        var text = String(localized: .setupDepartmentReapplyPrompt(SetupWords.preset(dept.presetId)))
        let presetGrades = Set(model.view?.presetGradeIds ?? [])
        let losing = dept.doctors.filter { !presetGrades.contains($0.gradeId) }
        if model.view != nil, !losing.isEmpty {
            text += "\n\n" + String(localized: .setupDepartmentReapplyLosing) + "\n" + losing.map { "• \($0.name)" }.joined(separator: "\n")
        }
        return text
    }

    @ViewBuilder private func gradeRow(_ grade: DepartmentSnapshot.Grade) -> some View {
        let core = model.core
        let id = dept.id
        let users = model.view?.gradeUsers[grade.id] ?? []
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
            SetupTextField(label: String(localized: .setupDepartmentGradeName), value: grade.name, identifier: "setup.grade.\(grade.id).name") { name in
                model.send("grade.\(grade.id)") { state in try await core.renameGrade(state, id, gradeId: grade.id, name: name) }
            }
            Toggle(isOn: Binding(get: { grade.isResident }, set: { on in
                model.send { state in try await core.setGradeResident(state, id, gradeId: grade.id, isResident: on) }
            })) {
                Text(.setupDepartmentGradeResident)
                    .font(.system(Tokens.TextStyle.base))
                    .foregroundStyle(Color("Text"))
            }
            .tint(Color("Accent"))
            .accessibilityIdentifier("setup.grade.\(grade.id).resident")
            ViewThatFits(in: .horizontal) {
                HStack(spacing: Tokens.Spacing.base * 3) { removeGrade(grade, users: users) }
                VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) { removeGrade(grade, users: users) }
            }
        }
        .padding(Tokens.Spacing.base * 3)
        .overlay(RoundedRectangle(cornerRadius: Tokens.Radius.lg).strokeBorder(Color("Line")))
    }

    @ViewBuilder private func removeGrade(_ grade: DepartmentSnapshot.Grade, users: [String]) -> some View {
        let core = model.core
        let id = dept.id
        Button {
            model.send { state in try await core.removeGrade(state, id, gradeId: grade.id) }
        } label: {
            Text(.setupDepartmentGradeRemove)
        }
        .buttonStyle(SetupButtonStyle(kind: .danger))
        // A Grade in use cannot be removed (the operation refuses too), and says why.
        .disabled(model.view == nil || !users.isEmpty)
        .accessibilityLabel(Text(.setupDepartmentGradeRemoveLabel(grade.name)))
        .accessibilityIdentifier("setup.grade.\(grade.id).remove")
        if !users.isEmpty {
            Text(.setupDepartmentGradeUsedBy(users.joined(separator: ", ")))
                .font(.system(Tokens.TextStyle.sm))
                .foregroundStyle(Color("Muted"))
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("setup.grade.\(grade.id).usedBy")
        }
    }
}


/// Collects a raw draft; all numeric parsing/range validation remains in the shared core.
private struct SessionHoursDraftField: View {
    let key: String
    let value: String
    let deptId: String
    let model: SetupModel
    @State private var draft = ""
    @State private var seeded = false
    @State private var error: String?

    private var label: String {
        switch key {
        case "orDay": String(localized: .setupDepartmentSessionHoursOrDay)
        case "opdAm": String(localized: .setupDepartmentSessionHoursOpdAm)
        case "opdPm": String(localized: .setupDepartmentSessionHoursOpdPm)
        default: String(localized: .setupDepartmentSessionHoursAcademicDay)
        }
    }

    var body: some View {
        SetupFormField(label: label, text: $draft, identifier: "setup.department.sessionHours.\(key)", keyboard: .decimalPad,
                       shortTitle: String(localized: .setupDepartmentSessionHoursShort), error: error, accessibilityLabel: label)
        .onAppear { if !seeded { draft = value; seeded = true } }
        .onChange(of: value) { old, next in if draft == old { draft = next } }
        .task(id: draft) {
            guard seeded else { return }
            if draft == value { error = nil; return }
            let raw = draft
            do {
                let problem = try await model.core.sessionHoursInputProblem(raw)
                guard !Task.isCancelled, draft == raw else { return }
                error = problem == nil ? nil : String(localized: .setupDepartmentSessionHoursError)
                if problem == nil {
                    model.send("department.sessionHours.\(key)") { state in
                        try await model.core.setSessionHours(state, deptId, key: key, raw: raw)
                    }
                }
            } catch {
                guard !Task.isCancelled else { return }
                self.error = String(describing: error)
            }
        }
    }
}
