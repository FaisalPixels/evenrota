// The Setup section (plans 206 and 206b): the web's set-up wizard
// (SetupWizard.tsx) — a numbered stepper, "Step n of 6" and a progress bar
// (plan 019). On iPad and the Mac the steps are a list beside the step (or a
// row above it when the window is narrow); on iPhone they are a list that
// pushes each step. The set-up checks sit below Back and Next on every step.
import SwiftUI
import UIKit

enum SetupStep: Int, CaseIterable, Identifiable, Hashable {
    case department, people, residents, slots, rules, opening

    /// The web's ?step= ids.
    var id: String {
        switch self {
        case .department: "department"
        case .people: "people"
        case .residents: "residents"
        case .slots: "slots"
        case .rules: "rules"
        case .opening: "opening"
        }
    }

    func title(units: String) -> String {
        switch self {
        case .department: String(localized: .setupStepDepartment)
        case .people: String(localized: .setupStepPeople(units))
        case .residents: String(localized: .setupStepResidents)
        case .slots: String(localized: .setupStepSlots)
        case .rules: String(localized: .setupStepRules)
        case .opening: String(localized: .setupStepOpening)
        }
    }

    var previous: SetupStep? { SetupStep(rawValue: rawValue - 1) }
    var next: SetupStep? { SetupStep(rawValue: rawValue + 1) }
}

struct SetupScreen: View {
    @Environment(DocumentSession.self) private var session
    @Environment(SectionRouter.self) private var router
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @State private var model = SetupModel()
    /// The step on screen (iPad and the Mac).
    @State private var current: SetupStep = .department
    /// The pushed step (iPhone).
    @State private var pushed: SetupStep?
    @State private var width: CGFloat = 0

    var body: some View {
        let dept = model.snapshot(of: session.state)
        Group {
            if horizontalSizeClass == .compact {
                ScrollView {
                    VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
                        Wordmark(foreground: Color("HomeOnCanvas"))
                        DocumentBanners()
                        header(dept)
                        if let error = model.editError {
                            SetupCard {
                                SetupError(text: Text(verbatim: error)).accessibilityIdentifier("setup.editError")
                            }
                        }
                        content(dept)
                    }
                    .frame(maxWidth: 640, alignment: .leading)
                    .padding(.horizontal, Tokens.Spacing.base * 4)
                    .padding(.bottom, Tokens.Spacing.base * 4)
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .padding(.top, Tokens.Spacing.base * 4)
                .scrollDismissesKeyboard(.interactively)
            } else {
                // iPad and the Mac keep the stepper on screen while the step
                // scrolls beside (or below) it, so tall steps never push the
                // stepper out of the window.
                VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
                    Wordmark(foreground: Color("HomeOnCanvas"))
                    DocumentBanners()
                    header(dept)
                    if let error = model.editError {
                        SetupCard {
                            SetupError(text: Text(verbatim: error)).accessibilityIdentifier("setup.editError")
                        }
                    }
                    content(dept)
                        .frame(maxHeight: .infinity, alignment: .top)
                }
                .frame(maxWidth: 1100, alignment: .leading)
                .padding(Tokens.Spacing.base * 4)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
            }
        }
        .brandScreen()
        .navigationTitle(Text(.sectionSetup))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(horizontalSizeClass == .compact && pushed == nil ? .hidden : .visible, for: .navigationBar)
        .onAppear {
            model.attach(session)
            adoptTarget()
        }
        .onChange(of: router.setupStep) { _, _ in adoptTarget() }
        .task(id: session.state) { await model.refreshView(session.state) }
        .navigationDestination(item: $pushed) { step in
            SetupPhoneStepView(step: step, model: model, move: openStep)
        }
    }

    private func openStep(_ step: SetupStep) {
        current = step
        pushed = step
    }

    private func adoptTarget() {
        guard let step = router.setupStep else { return }
        router.setupStep = nil
        current = step
        pushed = step
    }

    private func header(_ dept: DepartmentSnapshot?) -> some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
            Text(.sectionSetup)
                .font(.system(Tokens.TextStyle.sm, weight: .semibold))
                .textCase(.uppercase)
                .foregroundStyle(Color("HomeHighlight"))
                .accessibilityAddTraits(.isHeader)
                .accessibilityIdentifier("screen.setup")
            if horizontalSizeClass == .compact {
                Text(.sectionSetup)
                    .font(.largeTitle.weight(.semibold))
                    .foregroundStyle(Color("HomeOnCanvas"))
                Text("setupOverviewSubtitle")
                    .font(.body)
                    .foregroundStyle(Color("HomeOnCanvas"))
                    .fixedSize(horizontal: false, vertical: true)
            } else if let dept {
                Text(verbatim: dept.name)
                    .font(.system(Tokens.TextStyle.xl2, design: .rounded, weight: .semibold))
                    .foregroundStyle(Color("HomeOnCanvas"))
                    .accessibilityIdentifier("setup.departmentName")
            }
        }
    }

    @ViewBuilder
    private func content(_ dept: DepartmentSnapshot?) -> some View {
        switch session.status {
        case .loading:
            ProgressView().tint(Color("HomeHighlight"))
        case .failed:
            EmptyView() // the banner says why; Settings can restore a backup
        case .ready:
            if let dept {
                if horizontalSizeClass == .compact {
                    SetupOverview(dept: dept, model: model, current: current, openStep: openStep)
                } else if width >= 760 {
                    HStack(alignment: .top, spacing: Tokens.Spacing.base * 6) {
                        stepList(dept, compact: false)
                            .frame(width: 250)
                        ScrollView { stepCard(dept) }
                            .scrollDismissesKeyboard(.interactively)
                            .accessibilityElement(children: .contain)
                            .accessibilityIdentifier("section.card")
                    }
                } else {
                    VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
                        stepList(dept, compact: false)
                        ScrollView { stepCard(dept) }
                            .scrollDismissesKeyboard(.interactively)
                            .accessibilityElement(children: .contain)
                            .accessibilityIdentifier("section.card")
                    }
                }
            } else {
                NewDepartmentCard(model: model, firstDepartment: DepartmentSnapshot.departmentCount(in: session.state ?? Data()) == 0)
            }
        }
    }

    private func stepCard(_ dept: DepartmentSnapshot) -> some View {
        SetupStepContent(step: current, dept: dept, model: model, state: session.state ?? Data()) { current = $0 }
            .id(current)
    }

    /// The numbered stepper. iPhone: each row pushes its step.
    private func stepList(_ dept: DepartmentSnapshot, compact: Bool) -> some View {
        let units = model.view?.unitLabelPlural ?? dept.unitLabel
        return SetupCard(identifier: compact ? "section.card" : "setup.steps") {
            SetupLabel(Text(.setupStepsNav))
                .accessibilityAddTraits(.isHeader)
            ForEach(SetupStep.allCases) { step in
                let isCurrent = !compact && step == current
                let done = !compact && step.rawValue < current.rawValue
                Button {
                    if compact { pushed = step } else { current = step }
                } label: {
                    HStack(spacing: Tokens.Spacing.base * 3) {
                        ZStack {
                            Circle().fill(Color(isCurrent ? "Accent" : done ? "AccentSoft" : "Surface"))
                            Circle().strokeBorder(Color(isCurrent || done ? "Accent" : "Line"))
                            if done {
                                Image(systemName: "checkmark").font(.system(Tokens.TextStyle.sm, weight: .bold))
                                    .foregroundStyle(Color("AccentStrong"))
                            } else {
                                Text(verbatim: "\(step.rawValue + 1)").font(.system(Tokens.TextStyle.sm, weight: .semibold))
                                    .foregroundStyle(Color(isCurrent ? "OnAccent" : "Text"))
                            }
                        }
                        .frame(width: 30, height: 30)
                        Text(verbatim: step.title(units: units))
                            .font(.system(Tokens.TextStyle.base, weight: .medium))
                            .foregroundStyle(Color(isCurrent ? "AccentStrong" : "Text"))
                        if compact {
                            Spacer()
                            Image(systemName: "chevron.forward")
                                .foregroundStyle(Color("Muted"))
                                .accessibilityHidden(true)
                        }
                    }
                    .padding(.vertical, Tokens.Spacing.base * 2)
                    .padding(.horizontal, Tokens.Spacing.base * 2)
                    .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                    .background(isCurrent ? Color("AccentSoft") : Color.clear, in: RoundedRectangle(cornerRadius: Tokens.Radius.lg))
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(isCurrent ? [.isSelected] : [])
                .accessibilityIdentifier("setup.step.\(step.id)")
            }
        }
    }
}

private struct SetupOverview: View {
    let dept: DepartmentSnapshot
    let model: SetupModel
    let current: SetupStep
    var openStep: (SetupStep) -> Void
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @State private var doctorImportOpen = false
    @State private var rotaImportOpen = false

    private var units: String { model.view?.unitLabelPlural ?? dept.unitLabel }
    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
            if !dynamicTypeSize.isAccessibilitySize {
                HStack(spacing: Tokens.Spacing.base) {
                    ForEach(SetupStep.allCases) { step in
                        Button { openStep(step) } label: {
                            Text(step.rawValue + 1, format: .number)
                                .font(.headline)
                                .frame(maxWidth: .infinity, minHeight: 44)
                                .foregroundStyle(Color(step == current ? "OnAccent" : "HomeOnCanvas"))
                                .background(step == current ? Color("Accent") : .clear, in: Circle())
                                .overlay(Circle().strokeBorder(Color("HomeOnCanvas").opacity(0.5)))
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(Text(verbatim: step.title(units: units)))
                        .accessibilityAddTraits(step == current ? [.isSelected] : [])
                        .accessibilityIdentifier("setup.shortcut.\(step.id)")
                    }
                }
            }

            stepCard(.department, title: "setupOverviewDepartment", symbol: "building.2") {
                Text(verbatim: dept.name)
                    .font(.headline)
                    .accessibilityIdentifier("setup.departmentName")
                Text(verbatim: SetupWords.preset(dept.presetId))
                    .font(.subheadline)
                    .foregroundStyle(Color("Muted"))
            }

            SetupCard(identifier: "setup.overview.people") {
                cardHeading("setupOverviewPeople", symbol: "person.2")
                let gradeLayout = dynamicTypeSize.isAccessibilitySize
                    ? AnyLayout(VStackLayout(alignment: .leading, spacing: Tokens.Spacing.base * 3))
                    : AnyLayout(HStackLayout(alignment: .top, spacing: Tokens.Spacing.base * 3))
                ForEach(Array(stride(from: 0, to: dept.grades.count, by: 2)), id: \.self) { start in
                    gradeLayout {
                        ForEach(Array(dept.grades.dropFirst(start).prefix(2))) { grade in
                            VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
                                Text(dept.doctors.filter { $0.gradeId == grade.id }.count, format: .number)
                                    .font(.title2.weight(.semibold)).monospacedDigit()
                                Text(verbatim: grade.name).font(.subheadline)
                                    .foregroundStyle(Color("Muted"))
                            }
                            .fixedSize(horizontal: false, vertical: true)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .accessibilityElement(children: .combine)
                            .accessibilityIdentifier("setup.overview.grade.\(grade.id)")
                        }
                    }
                }
                let layout = dynamicTypeSize.isAccessibilitySize
                    ? AnyLayout(VStackLayout(alignment: .leading, spacing: Tokens.Spacing.base * 2))
                    : AnyLayout(HStackLayout(spacing: Tokens.Spacing.base * 4))
                layout {
                    stepLink(.people)
                    stepLink(.residents)
                }
            }

            stepCard(.slots, title: .setupStepSlots, symbol: "calendar") {
                Text(dept.slots.count, format: .number)
                    .font(.title2.weight(.semibold)).monospacedDigit()
                    .accessibilityIdentifier("setup.overview.slotCount")
                ForEach(dept.slots) { slot in
                    Text(verbatim: slot.name).font(.subheadline)
                        .foregroundStyle(Color("Muted"))
                }
            }

            stepCard(.rules, title: .setupStepRules, symbol: "doc.text") {
                Text("setupOverviewRulesHint").font(.subheadline)
                    .foregroundStyle(Color("Muted"))
                let layout = dynamicTypeSize.isAccessibilitySize
                    ? AnyLayout(VStackLayout(alignment: .leading, spacing: Tokens.Spacing.base * 2))
                    : AnyLayout(HStackLayout(spacing: Tokens.Spacing.base * 3))
                layout {
                    Text(.setupRulesStrengthHard)
                    Text(.setupRulesStrengthStrict)
                    Text(.setupRulesStrengthSoft)
                }
                .font(.body.weight(.medium))
            }

            SetupCard(identifier: "setup.overview.imports") {
                cardHeading("setupOverviewImports", symbol: "square.and.arrow.down")
                Button { doctorImportOpen = true } label: {
                    actionLabel(Text(.importDoctorsButton))
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("setup.overview.importDoctors")
                Button { rotaImportOpen = true } label: {
                    actionLabel(Text(.importRotaSettingsLink))
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("setup.overview.importRota")
                Text("setupOverviewImportsHint").font(.subheadline)
                    .foregroundStyle(Color("Muted"))
                    .fixedSize(horizontal: false, vertical: true)
            }

            stepCard(.opening, title: .setupStepOpening, symbol: "clock.arrow.circlepath") {
                Text("setupOverviewOpeningHint").font(.subheadline)
                    .foregroundStyle(Color("Muted"))
            }

            Button { openStep(current) } label: {
                Label { Text("setupOverviewContinue") } icon: { Image(systemName: "arrow.forward") }
                    .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(SetupButtonStyle(kind: .primary))
            .accessibilityIdentifier("setup.overview.continue")
        }
        .foregroundStyle(Color("Text"))
        .sheet(isPresented: $doctorImportOpen) {
            ImportDoctorsSheet(departmentId: dept.id, model: model)
        }
        .sheet(isPresented: $rotaImportOpen) {
            ImportRotaSheet(departmentId: dept.id, model: model)
        }
    }

    private func cardHeading(_ title: LocalizedStringResource, symbol: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: Tokens.Spacing.base * 3) {
            if !dynamicTypeSize.isAccessibilitySize {
                Image(systemName: symbol).font(.title2)
                    .foregroundStyle(Color("AccentStrong"))
                    .accessibilityHidden(true)
            }
            Text(dynamicTypeSize.isAccessibilitySize ? String(localized: title) : String(localized: title).localizedUppercase)
                .font(.caption.weight(.semibold))
                .kerning(dynamicTypeSize.isAccessibilitySize ? 0 : 2)
                .foregroundStyle(Color("Muted"))
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityAddTraits(.isHeader)
        }
    }

    private func stepCard<Content: View>(_ step: SetupStep, title: LocalizedStringResource, symbol: String,
                                         @ViewBuilder content: @escaping () -> Content) -> some View {
        Button { openStep(step) } label: {
            SetupCard {
                HStack(alignment: .top, spacing: Tokens.Spacing.base * 3) {
                    cardHeading(title, symbol: symbol)
                    if !dynamicTypeSize.isAccessibilitySize {
                        Image(systemName: "chevron.forward").font(.body)
                            .foregroundStyle(Color("Muted")).accessibilityHidden(true)
                    }
                }
                VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2, content: content)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("setup.step.\(step.id)")
    }

    private func stepLink(_ step: SetupStep) -> some View {
        Button { openStep(step) } label: {
            actionLabel(Text(verbatim: step.title(units: units)))
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("setup.step.\(step.id)")
    }

    private func actionLabel(_ title: Text) -> some View {
        HStack(spacing: Tokens.Spacing.base * 3) {
            title.font(.body.weight(.medium))
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
            if !dynamicTypeSize.isAccessibilitySize {
                Image(systemName: "chevron.forward").accessibilityHidden(true)
            }
        }
        .frame(minHeight: 44)
        .contentShape(Rectangle())
    }
}

/// A pushed phone step owns its document observation. Reading state only
/// inside navigationDestination's builder can leave the destination holding
/// an older department after a sheet saves and dismisses (iOS 27).
private struct SetupPhoneStepView: View {
    let step: SetupStep
    let model: SetupModel
    var move: (SetupStep) -> Void
    @Environment(DocumentSession.self) private var session

    var body: some View {
        if let state = session.state, let dept = model.snapshot(of: state) {
            ScrollView {
                SetupStepContent(step: step, dept: dept, model: model, state: state, move: move)
                    .frame(maxWidth: 640, alignment: .leading)
                    .padding(Tokens.Spacing.base * 4)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .scrollDismissesKeyboard(.interactively)
            .brandScreen()
            .navigationTitle(Text(verbatim: step.title(units: model.view?.unitLabelPlural ?? dept.unitLabel)))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar(.visible, for: .navigationBar)
            .task(id: state) { await model.refreshView(state) }
        }
    }
}

/// One step: "Step n of 6", its title, the progress bar, the step itself,
/// Back / Next, and the set-up checks below them (every step, as on the web).
struct SetupStepContent: View {
    let step: SetupStep
    let dept: DepartmentSnapshot
    let model: SetupModel
    /// The whole document, for the Opening Balance step (its cells live on
    /// the record, which the department snapshot does not show changing).
    let state: Data
    var move: (SetupStep) -> Void

    var body: some View {
        let units = model.view?.unitLabelPlural ?? dept.unitLabel
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
            SetupCard {
                titleRow(units)
                ProgressView(value: Double(step.rawValue + 1), total: Double(SetupStep.allCases.count))
                    .tint(Color("Accent"))
                    .accessibilityHidden(true)
            }
            switch step {
            case .department: DepartmentStepView(dept: dept, model: model)
            case .people: PeopleStepView(dept: dept, model: model)
            case .residents: ResidentsStepView(dept: dept, model: model)
            case .slots: SlotsStepView(dept: dept, model: model)
            case .rules: RulesStepView(dept: dept, model: model, state: state)
            case .opening: OpeningBalanceStepView(dept: dept, model: model, state: state)
            }
            Divider().overlay(Color("Line"))
            HStack {
                Button {
                    if let previous = step.previous { move(previous) }
                } label: {
                    Label { Text(.setupBack) } icon: { Image(systemName: "arrow.backward") }
                }
                .buttonStyle(SetupButtonStyle())
                .disabled(step.previous == nil)
                .accessibilityIdentifier("setup.back")
                Spacer(minLength: Tokens.Spacing.base * 2)
                Button {
                    if let next = step.next { move(next) }
                } label: {
                    Label { Text(.setupNext) } icon: { Image(systemName: "arrow.forward") }
                        .labelStyle(TrailingIconLabelStyle())
                }
                .buttonStyle(SetupButtonStyle(kind: .primary))
                .disabled(step.next == nil)
                .accessibilityIdentifier("setup.next")
            }
            // The set-up checks on every step, already readable; hidden until
            // the view loads so a half state never reads "no problems".
            if let problems = model.view?.checkProblems {
                SetupChecksCard(problems: problems)
            }
        }
        .modifier(KeyboardDoneBar())
    }

    @ViewBuilder private func titleRow(_ units: String) -> some View {
        Text(.setupStepOf(step.rawValue + 1, SetupStep.allCases.count))
            .font(.system(Tokens.TextStyle.sm, weight: .semibold))
            .foregroundStyle(Color("Text"))
            .padding(.vertical, Tokens.Spacing.base)
            .padding(.horizontal, Tokens.Spacing.base * 2.5)
            .background(Color("Surface2"), in: Capsule())
            .accessibilityIdentifier("setup.stepOf")
        Text(verbatim: step.title(units: units))
            .font(.system(Tokens.TextStyle.xl, design: .rounded, weight: .semibold))
            .foregroundStyle(Color("Text"))
            .accessibilityAddTraits(.isHeader)
            .accessibilityIdentifier("setup.stepTitle")
    }
}

/// "Next →": the text first, the arrow after it (both mirror right to left).
struct TrailingIconLabelStyle: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: Tokens.Spacing.base * 1.5) {
            configuration.title
            configuration.icon
        }
    }
}

/// No department yet: create one from a Preset, or try the sample (the web's Home cards).
/// On first launch there is nothing to choose, so the card says so plainly;
/// the sample sits in its own group, with what it is.
struct NewDepartmentCard: View {
    let model: SetupModel
    /// No department exists at all (rather than none being active).
    var firstDepartment = false
    @State private var name = ""
    @State private var presetId = "generic"
    @State private var working = false
    @State private var nameError = false

    var body: some View {
        SetupCard(identifier: "section.card") {
            if firstDepartment {
                SetupHeading(Text(.setupFirstDepartmentTitle))
            } else {
                SetupHeading(Text(.setupNoDepartmentTitle))
                SetupHint(Text(.setupNoDepartmentDescription))
                Divider().overlay(Color("Line"))
                SetupHeading(Text(.homeNewDepartmentHeading))
            }
            SetupHint(Text(.homeNewDepartmentHint))
            SetupFormField(label: String(localized: .homeNewDepartmentName), text: $name, identifier: "newDepartment.name",
                           error: nameError ? String(localized: .setupDepartmentNameRequired) : nil)
                .onChange(of: name) { nameError = false }
            SetupPicker(label: String(localized: .homeNewDepartmentPreset), selection: $presetId,
                        options: [("saudi-scfhs", SetupWords.preset("saudi-scfhs")), ("generic", SetupWords.preset("generic")), ("emergency-3x8h", String(localized: .presetEmergencyStarting)), ("medicine-2x12h", String(localized: .presetMedicineStarting))],
                        identifier: "newDepartment.preset")
            createButton
            Divider().overlay(Color("Line"))
            SetupHint(Text(.setupSampleHint))
            sampleButton
        }
    }

    private var createButton: some View {
        Button {
            let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmed.isEmpty else {
                // The web's required field: an enabled submit with an inline
                // error, never a disabled button (whose long label the
                // accessibility audit flags as unclippable).
                nameError = true
                return
            }
            // End name entry before starting the shared-core operation. On
            // compact screens the keyboard covers the creation controls.
            UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
            working = true
            let core = model.core
            let preset = presetId
            Task {
                await model.run { state in try await core.createDepartment(state, name: trimmed, presetId: preset) }
                working = false
            }
        } label: {
            Text(.homeNewDepartmentCreate)
        }
        .buttonStyle(SetupButtonStyle(kind: .primary))
        .disabled(working)
        .accessibilityIdentifier("newDepartment.create")
    }

    private var sampleButton: some View {
        Button {
            working = true
            let core = model.core
            Task {
                await model.run { state in try await core.addSampleDepartment(state) }
                working = false
            }
        } label: {
            Text(.homeTrySample)
        }
        .buttonStyle(SetupButtonStyle())
        .disabled(working)
        .accessibilityIdentifier("newDepartment.sample")
    }
}
