// The Deadlines tab (the web's DeadlinesPanel.tsx): both deadlines of the
// month and the department's request cap. The cap is a local draft
// committed on blur or Return, so typing 0 (in any digit family) saves a
// real 0 and clearing saves "no cap" (null) — never the reverse. The
// digits pass through NumberText, as every other numeric field does.
import SwiftUI

struct InputsDeadlinesTab: View {
    let dept: DepartmentSnapshot
    let model: InputsModel
    let state: Data

    var body: some View {
        SetupCard(identifier: "inputs.deadlines") {
            SetupHeading(Text(.inputsDeadlinesHeading))
                .accessibilityIdentifier("inputs.deadlines.heading")
            InputsDeadlineEditor(dept: dept, model: model, field: "requestDeadline")
            Divider().overlay(Color("Line"))
            InputsDeadlineEditor(dept: dept, model: model, field: "dueDate")
            Divider().overlay(Color("Line"))
            RequestCapField(dept: dept, model: model)
        }
        .modifier(KeyboardDoneBar())
    }
}

/// The monthly request cap, as the web's RequestCap: what the Scheduler
/// types stays in the draft until it parses; refused text keeps the field
/// and shows the inline error, and the record does not move.
private struct RequestCapField: View {
    let dept: DepartmentSnapshot
    let model: InputsModel
    @State private var capDraft: String?
    @State private var invalid = false
    @FocusState private var focused: Bool

    private var shown: String {
        capDraft ?? (model.view?.requestCap).map { String($0) } ?? ""
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
            SetupLabel(Text(.inputsDeadlinesCap))
            TextField(String(localized: .inputsDeadlinesCapShort), text: Binding(
                get: { shown },
                set: { capDraft = $0; invalid = false }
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
            .accessibilityLabel(Text(.inputsDeadlinesCapShort))
            .accessibilityIdentifier("inputs.deadlines.cap")
            if invalid {
                SetupError(text: Text(.inputsLeaveEntitlementError))
            }
            SetupHint(Text(.inputsDeadlinesCapHint))
        }
    }

    private func commit() {
        guard let capDraft else { return }
        let raw = capDraft
        let core = model.core
        let deptId = dept.id
        Task {
            guard let result = try? await core.setRequestCap(model.session?.state ?? Data(), deptId, raw: raw) else { return }
            switch result {
            case .success(let next):
                invalid = false
                self.capDraft = nil
                if let next {
                    await model.run { _ in next }
                }
            case .failure:
                invalid = true
            }
        }
    }
}
