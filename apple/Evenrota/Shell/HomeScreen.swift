import SwiftUI

struct HomeScreen: View {
    @Environment(DocumentSession.self) private var session
    @Environment(SectionRouter.self) private var router
    @Environment(RotaModel.self) private var rota
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @ScaledMetric(relativeTo: .body) private var actionHintSize = 11
    @State private var summary: RotaViewData?
    @State private var summaryRoute: RotaExportRoute?
    @State private var summaryFailed = false
    @State private var today = SetupClock().today()

    private struct RefreshKey: Equatable {
        let state: Data?
        let epoch: Int
        let month: String
        let today: String
    }

    private var department: DepartmentSnapshot? {
        session.state.flatMap(DepartmentSnapshot.active(in:))
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
                Wordmark(foreground: Color("HomeOnCanvas"))
                DocumentBanners()
                if session.status == .ready {
                    if let department {
                        monthHeading(department)
                        if let summary {
                            dueDate(summary)
                            preparation(department)
                            workload(summary)
                            quickActions
                        } else if summaryFailed {
                            card {
                                Text(.insightsFailed)
                                Button { Task { await refresh() } } label: { Text(.rotaRefresh) }
                                    .buttonStyle(SetupButtonStyle())
                            }
                        } else {
                            ProgressView().tint(Color("HomeOnCanvas"))
                                .accessibilityLabel(Text(.rotaLoading))
                        }
                    } else {
                        nextStep
                    }
                    shortcuts
                    storage
                } else if session.status == .loading {
                    ProgressView()
                        .tint(Color("HomeOnCanvas"))
                        .frame(maxWidth: .infinity)
                } else {
                    primaryAction(.sectionSettings, symbol: "slider.horizontal.3", target: .settings)
                }
            }
            .frame(maxWidth: 640, alignment: .leading)
            .padding(.horizontal, Tokens.Spacing.base * 4)
            .padding(.bottom, Tokens.Spacing.base * 8)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.top, Tokens.Spacing.base * 4)
        .brandScreen()
        .navigationTitle(Text(.sectionHome))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .navigationBar)
        .accessibilityIdentifier("screen.home")
        .onAppear { today = SetupClock().today() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { today = SetupClock().today() }
        }
        .task(id: RefreshKey(state: session.state, epoch: session.loadEpoch, month: rota.month, today: today)) {
            await refresh()
        }
    }

    private func refresh() async {
        summary = nil
        summaryRoute = nil
        summaryFailed = false
        guard let route = RotaExportRoute(session: session, month: rota.month) else { return }
        do {
            let next = try await RotaCore(engine: session.engine).view(route.state, departmentId: route.departmentId,
                month: route.month, editing: false, today: today)
            guard !Task.isCancelled, route.matches(session, month: rota.month) else { return }
            summary = next
            summaryRoute = route
        } catch {
            guard !Task.isCancelled, route.matches(session, month: rota.month) else { return }
            summaryFailed = true
        }
    }

    private func monthHeading(_ department: DepartmentSnapshot) -> some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
            Text(.sectionHome).font(.caption.weight(.semibold)).textCase(.uppercase).tracking(2)
            Text(verbatim: InputsWords.monthTitle(rota.month))
                .font(.largeTitle.weight(.semibold))
                .accessibilityAddTraits(.isHeader)
                .accessibilityIdentifier("home.monthTitle")
            if let summary {
                Text(summary.published ? .rotaPublished : .rotaDraft)
                    .font(.headline)
            }
            Text(verbatim: department.name)
                .font(.subheadline)
                .accessibilityIdentifier("home.departmentName")
        }
        .foregroundStyle(Color("HomeOnCanvas"))
        .fixedSize(horizontal: false, vertical: true)
    }

    private func dueDate(_ summary: RotaViewData) -> some View {
        card {
            Label { Text(.rotaDueDate) } icon: { Image(systemName: "calendar") }
                .font(.caption.weight(.semibold)).textCase(.uppercase).tracking(2)
                .foregroundStyle(Color("Muted"))
            if summary.published {
                Text(.rotaPublished).font(.title2.weight(.semibold))
                Button { navigate(.rota) } label: { Text("homeReviewRota") }
                    .buttonStyle(SetupButtonStyle())
            } else if let due = summary.dueDate {
                Group {
                    if due.days > 0 { Text(.inputsDeadlinesIn(due.days)) }
                    else if due.days == 0 { Text(.inputsDeadlinesToday) }
                    else { Text(.inputsDeadlinesPassed(-due.days)) }
                }
                .font(.title.weight(.semibold))
                Text(verbatim: InputsWords.shortDate(due.date) ?? due.date).font(.subheadline)
            } else {
                Text("homeNoDueDate").font(.title2.weight(.semibold))
                Button { navigate(.monthlyInputs) } label: { Text("homeReviewDeadlines") }
                    .buttonStyle(SetupButtonStyle())
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityIdentifier("home.dueDate")
    }

    private func preparation(_ department: DepartmentSnapshot) -> some View {
        card {
            Text("homePreparation").font(.caption.weight(.semibold)).textCase(.uppercase).tracking(2)
                .foregroundStyle(Color("Muted"))
            preparationRow(.homeDoctors, value: Text(department.doctors.count, format: .number), symbol: "person.2", target: .setup)
                .accessibilityIdentifier("home.doctorCount")
            Divider()
            preparationRow(.homeSlots, value: Text(department.slots.count, format: .number), symbol: "calendar", target: .setup)
                .accessibilityIdentifier("home.slotCount")
            Divider()
            Button { navigate(.monthlyInputs) } label: {
                Label { Text(.goToMonthlyInputs) } icon: { Image(systemName: "checklist") }
                    .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("home.goToInputs")
            Text("homePreparationHint").font(.caption).foregroundStyle(Color("Muted"))
        }
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityIdentifier("home.nextStep")
    }

    private func preparationRow(_ title: LocalizedStringResource, value: Text, symbol: String, target: AppSection) -> some View {
        let layout = dynamicTypeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: Tokens.Spacing.base * 2))
            : AnyLayout(HStackLayout(spacing: Tokens.Spacing.base * 3))
        return Button { navigate(target) } label: {
            layout {
                Label { Text(title) } icon: { Image(systemName: symbol) }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .fixedSize(horizontal: false, vertical: true)
                HStack {
                    value.font(.headline).monospacedDigit()
                    if dynamicTypeSize.isAccessibilitySize { Spacer(minLength: 0) }
                    Image(systemName: "chevron.forward").font(.caption).accessibilityHidden(true)
                }
            }
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func workload(_ summary: RotaViewData) -> some View {
        card {
            Text(String(localized: "homeFairnessSummary").localizedUppercase)
                .font(.caption.weight(.semibold)).kerning(2)
                .foregroundStyle(Color("Muted"))
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityAddTraits(.isHeader)
                .accessibilityIdentifier("home.fairnessHeading")
            if summary.neverGenerated && !summary.published {
                Text("homeNotGenerated").font(.title2.weight(.semibold))
                Text("homeFairnessAfterGeneration").font(.subheadline).foregroundStyle(Color("Muted"))
            } else {
                Text("homeReviewWorkload").font(.title2.weight(.semibold))
                Label {
                    Text(.rotaAssigned(summary.capacity.assigned, summary.capacity.required))
                } icon: { Image(systemName: "person.2") }
                .font(.subheadline)
                Text("homeFairnessHint").font(.subheadline).foregroundStyle(Color("Muted"))
            }
            Button { navigate(.fairness) } label: {
                Label { Text(.sectionFairness) } icon: { Image(systemName: "arrow.right") }
            }
            .buttonStyle(SetupButtonStyle())
            .accessibilityIdentifier("home.goToFairness")
        }
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityIdentifier("home.fairness")
    }

    private var quickActions: some View {
        let layout = dynamicTypeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: Tokens.Spacing.base * 2))
            : AnyLayout(HStackLayout(alignment: .top, spacing: Tokens.Spacing.base * 2))
        let current = summaryRoute?.matches(session, month: rota.month) == true
        let unlocked = current && !SolveLease.shared.isBusy
        return VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) {
            Text(String(localized: "homeQuickActions").localizedUppercase)
                .font(.caption.weight(.semibold)).kerning(2)
                .foregroundStyle(Color("HomeOnCanvas"))
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityAddTraits(.isHeader)
                .accessibilityIdentifier("home.quickActionsHeading")
            layout {
                quickAction("rotaTileGenerate", hint: "rotaTileGenerateHint", symbol: "play", primary: true,
                            enabled: unlocked && summary?.published == false && summary?.validationError == nil) {
                    openRotaAction(.generate)
                }
                .accessibilityIdentifier("home.generate")
                quickAction("homeReviewRota", hint: "homeReviewRotaHint", symbol: "list.bullet.rectangle", enabled: current) {
                    navigate(.rota)
                }
                .accessibilityIdentifier("home.goToRota")
                quickAction("rotaTilePublish", hint: "rotaTilePublishHint", symbol: "square.and.arrow.up",
                            enabled: unlocked && summary?.published == false && summary?.actions.canPublish == true) {
                    openRotaAction(.publish)
                }
                .accessibilityIdentifier("home.publish")
            }
        }
    }

    private func quickAction(_ title: LocalizedStringKey, hint: LocalizedStringKey, symbol: String,
                             primary: Bool = false, enabled: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
                Image(systemName: symbol).font(.title3).accessibilityHidden(true)
                Text(title).font(.subheadline.weight(.semibold))
                Text(hint).font(.system(size: actionHintSize))
            }
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, minHeight: 96, alignment: .leading)
            .padding(Tokens.Spacing.base * 3)
            .foregroundStyle(Color(!enabled ? "Muted" : primary ? "HomeOnHighlight" : "Text"))
            .background(Color(!enabled ? "Surface2" : primary ? "HomeHighlight" : "HomeSurface"),
                        in: RoundedRectangle(cornerRadius: Tokens.Radius.xl2, style: .continuous))
        }
        .buttonStyle(HomePressStyle())
        .disabled(!enabled)
    }

    private func openRotaAction(_ action: SectionRouter.RotaAction) {
        guard let route = summaryRoute, route.matches(session, month: rota.month) else { return }
        router.rotaAction = (action, route)
        navigate(.rota)
    }

    private func navigate(_ target: AppSection) {
        if target == .rota { router.rotaMonth = rota.month }
        if target == .monthlyInputs { router.inputsMonth = rota.month }
        if target == .fairness { router.fairnessMonth = rota.month }
        router.switchTo = target
    }

    private var nextStep: some View {
        card {
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 5) {
                if let department {
                    VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
                        Text(.homeYourDepartment)
                            .font(.system(Tokens.TextStyle.sm, weight: .medium))
                            .foregroundStyle(Color("Muted"))
                        Text(verbatim: department.name)
                            .font(.system(Tokens.TextStyle.xl2, design: .rounded, weight: .semibold))
                            .accessibilityAddTraits(.isHeader)
                            .accessibilityIdentifier("home.departmentName")
                            .fixedSize(horizontal: false, vertical: true)
                    }

                    let layout = dynamicTypeSize.isAccessibilitySize
                        ? AnyLayout(VStackLayout(alignment: .leading, spacing: Tokens.Spacing.base * 3))
                        : AnyLayout(HStackLayout(alignment: .top, spacing: Tokens.Spacing.base * 6))
                    layout {
                        count(department.doctors.count, title: .homeDoctors, symbol: "person.2", id: "home.doctorCount")
                        count(department.slots.count, title: .homeSlots, symbol: "calendar", id: "home.slotCount")
                    }
                    Text(.homeContinueHint)
                        .font(.system(Tokens.TextStyle.sm))
                        .foregroundStyle(Color("Muted"))
                        .fixedSize(horizontal: false, vertical: true)
                    primaryAction(.goToMonthlyInputs, symbol: "calendar.badge.plus", target: .monthlyInputs)
                        .accessibilityIdentifier("home.goToInputs")
                } else {
                    if !dynamicTypeSize.isAccessibilitySize {
                        Image(systemName: "calendar.badge.plus")
                            .font(.system(Tokens.TextStyle.xl4, weight: .medium))
                            .foregroundStyle(Color("HomeOnHighlight"))
                            .padding(Tokens.Spacing.base * 4)
                            .background(Color("HomeHighlight"), in: RoundedRectangle(cornerRadius: Tokens.Radius.xl2, style: .continuous))
                            .accessibilityHidden(true)
                    }
                    Text(.homeGetStartedTitle)
                        .font(.system(Tokens.TextStyle.xl2, design: .rounded, weight: .semibold))
                        .accessibilityAddTraits(.isHeader)
                        .fixedSize(horizontal: false, vertical: true)
                    primaryAction(.goToSetup, symbol: "plus", target: .setup)
                        .accessibilityIdentifier("home.goToSetup")
                    Text(.homeGetStartedHint)
                        .font(.system(Tokens.TextStyle.sm))
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("home.nextStep")
        }
        .accessibilityIdentifier("section.card")
    }

    private var shortcuts: some View {
        let layout = dynamicTypeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: Tokens.Spacing.base * 3))
            : AnyLayout(HStackLayout(alignment: .top, spacing: Tokens.Spacing.base * 3))
        return layout {
            if department != nil {
                shortcut(.sectionSetup, symbol: "slider.horizontal.3", target: .setup)
                    .accessibilityIdentifier("home.goToSetup")
            }
            shortcut(.homeManageBackups, symbol: "square.and.arrow.up", target: .settings)
                .accessibilityIdentifier("home.goToBackups")
        }
    }

    private var storage: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
            card {
                Label {
                    Text(.storedOnThisDeviceOnly)
                } icon: {
                    Image(systemName: "lock.shield")
                }
                .font(.system(Tokens.TextStyle.sm, weight: .semibold))
                .accessibilityAddTraits(.isHeader)
                if !session.saveFailed {
                    SaveStatusLabel()
                }
                LastBackupLabel()
            }
            Text(.homeReviewReminder)
                .font(.system(Tokens.TextStyle.sm))
                .foregroundStyle(Color("HomeOnCanvas"))
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, Tokens.Spacing.base)
        }
    }

    private func count(_ value: Int, title: LocalizedStringResource, symbol: String, id: String) -> some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
            Text(value, format: .number)
                .font(.system(Tokens.TextStyle.xl4, design: .rounded, weight: .bold))
                .monospacedDigit()
            Label { Text(title) } icon: { Image(systemName: symbol) }
                .font(.system(Tokens.TextStyle.sm))
                .foregroundStyle(Color("Muted"))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier(id)
    }

    private func primaryAction(
        _ title: LocalizedStringResource,
        symbol: String,
        target: AppSection
    ) -> some View {
        Button {
            navigate(target)
        } label: {
            Group {
                if dynamicTypeSize.isAccessibilitySize {
                    Text(title)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .fixedSize(horizontal: false, vertical: true)
                } else {
                    HStack(spacing: Tokens.Spacing.base * 3) {
                        Label { Text(title) } icon: { Image(systemName: symbol) }
                            .fixedSize(horizontal: false, vertical: true)
                        Spacer(minLength: 0)
                        Image(systemName: "arrow.forward")
                            .accessibilityHidden(true)
                    }
                    .fixedSize(horizontal: false, vertical: true)
                }
            }
            .font(.system(Tokens.TextStyle.base, weight: .semibold))
            .padding(.horizontal, Tokens.Spacing.base * 4)
            .padding(.vertical, Tokens.Spacing.base * 3)
            .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
            .foregroundStyle(Color("HomeOnHighlight"))
            .background(Color("HomeHighlight"), in: RoundedRectangle(cornerRadius: actionRadius, style: .continuous))
            .contentShape(RoundedRectangle(cornerRadius: actionRadius, style: .continuous))
        }
        .buttonStyle(HomePressStyle())
    }

    private var actionRadius: CGFloat {
        dynamicTypeSize.isAccessibilitySize ? Tokens.Radius.xl2 : Tokens.Radius.xl4
    }

    private func shortcut(_ title: LocalizedStringResource, symbol: String, target: AppSection) -> some View {
        Button {
            navigate(target)
        } label: {
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) {
                Image(systemName: symbol)
                    .font(.system(Tokens.TextStyle.xl, weight: .medium))
                    .accessibilityHidden(true)
                HStack(alignment: .firstTextBaseline, spacing: Tokens.Spacing.base * 2) {
                    Text(title)
                        .fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 0)
                    Image(systemName: "chevron.forward")
                        .font(.system(Tokens.TextStyle.sm, weight: .semibold))
                        .accessibilityHidden(true)
                }
                .font(.system(Tokens.TextStyle.base, weight: .semibold))
            }
            .padding(Tokens.Spacing.base * 4)
            .frame(maxWidth: .infinity, minHeight: 104, alignment: .leading)
            .foregroundStyle(Color("Text"))
            .background(Color("HomeSurface"), in: RoundedRectangle(cornerRadius: Tokens.Radius.xl2, style: .continuous))
            .contentShape(RoundedRectangle(cornerRadius: Tokens.Radius.xl2, style: .continuous))
        }
        .buttonStyle(HomePressStyle())
    }

    private func card<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
            content()
        }
        .foregroundStyle(Color("Text"))
        .padding(Tokens.Spacing.base * 5)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color("HomeSurface"), in: RoundedRectangle(cornerRadius: Tokens.Radius.xl3, style: .continuous))
        .accessibilityElement(children: .contain)
    }
}

private struct HomePressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.opacity(configuration.isPressed ? 0.75 : 1)
    }
}
