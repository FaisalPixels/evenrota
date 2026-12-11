import EvenrotaSubscriptions
import SwiftUI

struct RotaScreen: View {
    @Environment(DocumentSession.self) private var session
    @Environment(SectionRouter.self) private var router
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @ScaledMetric(relativeTo: .body) private var actionHintSize = 11
    @Environment(RotaModel.self) private var model
    @State private var today = SetupClock().today()
    @State private var selectedCell: RotaCellSelection?
    @State private var generation: RotaGenerationChoice?
    @State private var paywall = false
    @State private var showBoundary = false
    @State private var pendingBoundary: String?
    @State private var showDiscard = false
    @State private var discardToken: String?
    @State private var publication: PublicationRoute?
    @State private var exportRoute: RotaExportRoute?

    private enum PublicationRoute: String, Identifiable {
        case publish, history
        var id: String { rawValue }
    }

    private struct RefreshKey: Equatable {
        let state: Data?
        let month: String
        let editing: Bool
        let epoch: Int
        let today: String
    }

    var body: some View {
        let department = session.state.flatMap { DepartmentSnapshot.active(in: $0) }
        ScrollViewReader { proxy in
        ScrollView {
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) {
                Wordmark(foreground: Color("HomeOnCanvas"))
                DocumentBanners()
                if session.status == .ready, let department {
                    monthHeader(department.name)
                    if let error = model.error {
                        SetupCard {
                            SetupError(text: Text(verbatim: error))
                                .accessibilityIdentifier("rota.error")
                            Button { Task { await model.refresh() } } label: { Text(.rotaRefresh) }
                                .buttonStyle(SetupButtonStyle())
                                .accessibilityIdentifier("rota.refresh")
                        }
                    }
                    if let view = model.view {
                        summaries(view)
                        if session.generation.job == nil {
                            primaryActions(view) { proxy.scrollTo("rota.calls", anchor: .top) }
                        }
                        if !view.neverGenerated {
                            RotaWeekOverview(view: view, today: today) { selectedCell = $0 }
                        }
                        if view.openingBalance.appliesToMonth && ["ok", "skipped"].contains(view.openingBalance.state) {
                            openingBalanceSummary(view)
                        }
                        controls(view)
                        publicationControls(view)
                        SetupCard(identifier: "rota.insights") {
                            Button {
                                router.fairnessMonth = model.month
                                router.switchTo = .fairness
                            } label: { Label { Text(.sectionFairness) } icon: { Image(systemName: "chart.bar") } }
                                .buttonStyle(SetupButtonStyle())
                                .accessibilityIdentifier("rota.fairness")
                            Button {
                                router.compareMonth = model.month
                                router.switchTo = .compare
                            } label: { Label { Text(.sectionCompare) } icon: { Image(systemName: "rectangle.on.rectangle") } }
                                .buttonStyle(SetupButtonStyle())
                                .accessibilityIdentifier("rota.compare")
                        }
                        RotaMonthView(view: view) { selectedCell = $0 }
                            .id("rota.calls")
                    } else if model.isRefreshing {
                        ProgressView().tint(Color("HomeHighlight")).accessibilityLabel(Text(.rotaLoading))
                    }
                } else if session.status == .loading {
                    ProgressView().tint(Color("HomeHighlight"))
                } else if session.status == .ready {
                    SetupCard(identifier: "rota.noDepartment") {
                        SetupHeading(Text(.rotaNoDepartment))
                        SetupHint(Text(.rotaNoDepartmentHint))
                        Button { router.switchTo = .setup } label: { Text(.goToSetup) }
                            .buttonStyle(SetupButtonStyle(kind: .primary))
                            .accessibilityIdentifier("rota.goToSetup")
                    }
                }
            }
            .frame(maxWidth: 640, alignment: .leading)
            .padding(Tokens.Spacing.base * 4)
            .padding(.bottom, Tokens.Spacing.base * 8)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        }
        .brandScreen()
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("screen.rota")
        .navigationTitle(Text(.sectionRota))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .navigationBar)
        .onAppear {
            model.attach(session)
            adoptTarget()
            today = SetupClock().today()
        }
        .onChange(of: router.rotaMonth) { _, _ in adoptTarget() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { today = SetupClock().today() }
        }
        .task(id: RefreshKey(state: session.state, month: model.month, editing: model.editing,
                             epoch: session.loadEpoch, today: today)) {
            model.attach(session)
            await model.refresh()
            if !Task.isCancelled { adoptHomeAction() }
        }
        .onDisappear {
            router.rotaAction = nil
            model.endPresentation()
        }
        .confirmationDialog(Text(.rotaDiscardTitle), isPresented: $showDiscard, titleVisibility: .visible) {
            Button(role: .destructive) {
                guard discardToken == model.view?.token else { return }
                Task { await model.discardChanges() }
            } label: { Text(.rotaDiscard) }
            Button(role: .cancel) {} label: { Text(.rotaDismiss) }
        } message: {
            Text(.rotaDiscardHint)
        }
        .proPaywall(isPresented: $paywall, pro: session.pro)
        .sheet(item: $selectedCell, onDismiss: { model.clearProposal() }) { cell in
            RotaCallSheet(model: model, selection: cell)
        }
        .sheet(item: $exportRoute) { route in
            RotaExportSheet(route: route, rota: model)
        }
        .sheet(item: $publication, onDismiss: { model.clearPublication() }) { route in
            RotaPublicationSheet(model: model, history: route == .history)
        }
        .sheet(isPresented: $showBoundary, onDismiss: {
            if let from = pendingBoundary {
                pendingBoundary = nil
                chooseGeneration(mode: "partial", from: from)
            }
        }) {
            if let view = model.view {
                RotaBoundarySheet(dates: view.dates) { from in
                    pendingBoundary = from
                    showBoundary = false
                }
            }
        }
        .sheet(item: $generation) { choice in
            NavigationStack {
                ScrollView {
                    VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
                        SetupHeading(Text(.rotaReplaceDraft))
                        SetupHint(Text(.rotaReplaceDraftHint))
                        Button {
                            generation = nil
                            guard session.state == choice.state, model.month == choice.month else { return }
                            guard session.pro.allows(.generate) else {
                                paywall = true
                                return
                            }
                            model.startGeneration(mode: choice.mode, seed: choice.seed, from: choice.from)
                        } label: { Text(.rotaConfirmGenerate) }
                        .buttonStyle(SetupButtonStyle(kind: .primary))
                        .disabled(!model.canGenerate || session.state != choice.state || model.month != choice.month)
                        .accessibilityIdentifier("rota.confirmGenerate")
                    }
                    .tint(Color("AccentStrong"))
                    .padding(Tokens.Spacing.base * 4)
                }
                .formScreen()
                .navigationTitle(Text(.rotaGenerate))
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button { generation = nil } label: { Text(.rotaDismiss) }
                            .accessibilityIdentifier("rota.dismissGenerate")
                    }
                }
            }
        }
    }

    private func adoptTarget() {
        guard let month = router.rotaMonth else { return }
        model.adopt(month: month)
        router.rotaMonth = nil
    }

    private func adoptHomeAction() {
        guard let request = router.rotaAction else { return }
        router.rotaAction = nil
        guard request.route.matches(session, month: model.month), let view = model.view else { return }
        switch request.kind {
        case .generate:
            guard model.canGenerate, !view.published, view.validationError == nil else { return }
            chooseGeneration(mode: "full")
        case .publish:
            guard model.canPublish else { return }
            reviewPublication()
        }
    }

    private func reviewPublication() {
        if session.pro.allows(.publish) { publication = .publish } else { paywall = true }
    }

    private func publicationControls(_ view: RotaViewData) -> some View {
        SetupCard(identifier: "rota.publication") {
            Button {
                router.inputsMonth = model.month
                router.switchTo = .monthlyInputs
            } label: {
                Label { Text(.sectionMonthlyInputs) } icon: { Image(systemName: "slider.horizontal.3") }
            }
            .buttonStyle(SetupButtonStyle())
            .accessibilityIdentifier("rota.inputs")
            Button {
                exportRoute = RotaExportRoute(session: session, month: model.month)
            } label: { Text(.rotaExport) }
            .buttonStyle(SetupButtonStyle())
            .disabled(model.isEditing || session.conflict || SolveLease.shared.isBusy)
            .accessibilityIdentifier("rota.export")
            if view.published {
                Button { publication = .history } label: { Text(.rotaRevisionHistory) }
                    .buttonStyle(SetupButtonStyle())
                    .disabled(model.isEditing || SolveLease.shared.isBusy)
                    .accessibilityIdentifier("rota.publication.history")
            }
        }
    }

    private func monthHeader(_ department: String) -> some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
            Text(.sectionRota)
                .font(.caption.weight(.medium))
                .textCase(.uppercase)
                .tracking(2)
                .foregroundStyle(Color("HomeOnCanvas"))
            let layout = dynamicTypeSize.isAccessibilitySize
                ? AnyLayout(VStackLayout(alignment: .leading, spacing: Tokens.Spacing.base))
                : AnyLayout(HStackLayout(alignment: .center, spacing: Tokens.Spacing.base))
            layout {
                Text(verbatim: InputsWords.monthTitle(model.month))
                    .font(.title.weight(.semibold))
                    .foregroundStyle(Color("HomeOnCanvas"))
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityAddTraits(.isHeader)
                    .accessibilityIdentifier("rota.monthTitle")
                HStack(spacing: 0) {
                    monthButton(-1, symbol: "chevron.backward", label: .inputsMonthPrev, id: "previous")
                    monthButton(1, symbol: "chevron.forward", label: .inputsMonthNext, id: "next")
                }
            }
            Text(verbatim: department)
                .font(.caption)
                .foregroundStyle(Color("HomeOnCanvas"))
                .fixedSize(horizontal: false, vertical: true)
            if let view = model.view {
                Text(view.published ? (view.editing ? .rotaWorkingCopy : .rotaPublished) : .rotaDraft)
                    .font(.subheadline)
                    .foregroundStyle(Color("HomeOnCanvas"))
                    .accessibilityIdentifier("rota.publicationState")
            }
        }
    }

    private func monthButton(_ delta: Int, symbol: String, label: LocalizedStringResource, id: String) -> some View {
        Button { Task { await model.shiftMonth(delta) } } label: {
            Image(systemName: symbol)
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .foregroundStyle(Color("HomeHighlight"))
        .accessibilityLabel(Text(label))
        .accessibilityIdentifier("rota.month.\(id)")
        .disabled(model.isShifting || model.isEditing)
    }

    @ViewBuilder private func summaries(_ view: RotaViewData) -> some View {
        if let validationError = view.validationError {
            SetupCard {
                Label {
                    Text("rotaSetupNeedsAttention")
                        .font(.headline)
                } icon: {
                    Image(systemName: "exclamationmark.triangle")
                }
                .foregroundStyle(Color("Hard"))
                Text(verbatim: validationError)
                    .font(.subheadline)
                    .foregroundStyle(Color("Text"))
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("rota.validationError")
                Button {
                    router.setupStep = .department
                    router.switchTo = .setup
                } label: { Text(.goToSetup) }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("rota.validationError.repair")
            }
        }
        if view.openingBalance.appliesToMonth && !["ok", "skipped"].contains(view.openingBalance.state) {
            openingBalanceSummary(view)
        }
        if let due = view.dueDate {
            SetupCard(identifier: "rota.dueDate") {
                SetupHeading(Text(.rotaDueDate))
                Text(verbatim: InputsWords.shortDate(due.date) ?? due.date)
                if due.days > 0 {
                    Text(.inputsDeadlinesIn(due.days))
                } else if due.days == 0 {
                    Text(.inputsDeadlinesToday)
                } else {
                    Text(.inputsDeadlinesPassed(-due.days))
                }
            }
        }
    }

    private func openingBalanceSummary(_ view: RotaViewData) -> some View {
        VStack {
            Button {
                router.setupStep = .opening
                router.switchTo = .setup
            } label: {
                HStack(spacing: Tokens.Spacing.base * 2) {
                    Image(systemName: "info.circle")
                    Text(view.openingBalance.state == "ok" ? .rotaOpeningResolved :
                        view.openingBalance.state == "skipped" ? .rotaOpeningSkipped : .rotaOpeningMissing)
                        .font(.subheadline)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Image(systemName: "chevron.forward")
                }
                .frame(minHeight: 44)
                .padding(.horizontal, Tokens.Spacing.base * 3)
                .padding(.vertical, Tokens.Spacing.base)
                .cardSurface()
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityHint(Text(.rotaOpeningReview))
            .accessibilityIdentifier("rota.openingBalance.fix")
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("rota.openingBalance")
    }

    private func primaryActions(_ view: RotaViewData, editCalls: @escaping () -> Void) -> some View {
        let layout = dynamicTypeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: Tokens.Spacing.base * 2))
            : AnyLayout(HStackLayout(alignment: .top, spacing: Tokens.Spacing.base * 2))
        return layout {
            actionTile("rotaTileGenerate", subtitle: "rotaTileGenerateHint", symbol: "play", primary: true,
                       enabled: model.canGenerate && view.validationError == nil && (!view.published || view.editing)) {
                if view.published { showBoundary = true }
                else { chooseGeneration(mode: "full") }
            }
            .accessibilityIdentifier("rota.generate")
            actionTile("rotaTileEdit", subtitle: "rotaTileEditHint", symbol: "square.and.pencil",
                       enabled: view.actions.canMakeChanges ? model.canGenerate : model.canEdit) {
                if view.actions.canMakeChanges {
                    Task { await model.makeChanges() }
                } else {
                    editCalls()
                }
            }
            .accessibilityIdentifier(view.actions.canMakeChanges ? "rota.makeChanges" : "rota.edit")
            actionTile("rotaTilePublish", subtitle: "rotaTilePublishHint", symbol: "square.and.arrow.up",
                       enabled: model.canPublish) {
                reviewPublication()
            }
            .accessibilityIdentifier("rota.publication.review")
        }
    }

    private func actionTile(_ title: LocalizedStringKey, subtitle: LocalizedStringKey, symbol: String,
                            primary: Bool = false, enabled: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
                Image(systemName: symbol)
                    .font(.body.weight(.medium))
                    .frame(height: 24)
                    .accessibilityHidden(true)
                Text(title).font(.subheadline.weight(.semibold))
                Text(subtitle).font(.system(size: actionHintSize))
            }
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, minHeight: 70, alignment: .leading)
            .padding(Tokens.Spacing.base * 3)
            .foregroundStyle(Color(!enabled ? "Muted" : primary ? "HomeOnHighlight" : "Text"))
            .background(Color(!enabled ? "Surface2" : primary ? "HomeHighlight" : "Surface"),
                        in: RoundedRectangle(cornerRadius: Tokens.Radius.xl2, style: .continuous))
            .contentShape(RoundedRectangle(cornerRadius: Tokens.Radius.xl2, style: .continuous))
        }
        .buttonStyle(.plain)
        .disabled(!enabled)
    }

    private func controls(_ view: RotaViewData) -> some View {
        SetupCard(identifier: view.neverGenerated ? "rota.toolbar.neverGenerated" : "rota.toolbar.generated") {
            if let job = session.generation.job {
                RotaJobStatus(job: job, cancel: { session.generation.cancel() })
                if job.request.month != model.month || job.request.departmentId != view.departmentId {
                    Button {
                        guard job.request.departmentId == view.departmentId else { return }
                        model.adopt(month: job.request.month)
                    } label: { Text(.rotaRunningMonth(InputsWords.monthTitle(job.request.month))) }
                    .buttonStyle(SetupButtonStyle())
                    .disabled(job.request.departmentId != view.departmentId)
                    .accessibilityIdentifier("rota.runningMonth")
                }
            } else {
                outcome(view)
                if SolveLease.shared.isBusy { SetupHint(Text(.rotaEngineBusy)) }
                if (!view.neverGenerated || view.published) && view.validationError == nil && (!view.published || view.actions.canEdit) {
                    DisclosureGroup {
                        if !view.published {
                            Button { chooseGeneration(mode: "full", another: true) } label: { Text(.rotaAnotherVersion) }
                                .buttonStyle(SetupButtonStyle())
                                .disabled(!model.canGenerate)
                                .accessibilityIdentifier("rota.anotherVersion")
                        }
                        if view.actions.canEdit && (!view.neverGenerated || view.published) {
                            Button { showBoundary = true } label: { Text(.rotaRegenerateFrom) }
                                .buttonStyle(SetupButtonStyle())
                                .disabled(!model.canGenerate)
                                .accessibilityIdentifier("rota.regenerateFrom")
                        }
                    } label: {
                        Text("rotaMoreActions")
                            .font(.subheadline.weight(.medium))
                    }
                }
            }
            if view.actions.canEdit {
                Button { Task { await model.undo() } } label: { Text(.rotaUndo) }
                    .buttonStyle(SetupButtonStyle())
                    .disabled(!model.canUndo)
                    .accessibilityIdentifier("rota.undo")
            }
            if view.actions.canDiscardChanges {
                Button {
                    discardToken = view.token
                    showDiscard = true
                } label: { Text(.rotaDiscard) }
                .buttonStyle(SetupButtonStyle())
                .disabled(!model.canEdit)
                .accessibilityIdentifier("rota.discard")
            }
            if view.neverGenerated {
                SetupHint(Text(.rotaNeverGenerated))
            } else if view.capacity.assigned == 0 {
                SetupHint(Text(.rotaGeneratedEmpty))
            }
            Text(.rotaMissingPlaces(view.capacity.missingPlaces))
                .font(.body.weight(.medium))
                .accessibilityIdentifier("rota.shortages")
            if let status = model.lastGenerationStatus {
                Text(verbatim: RotaWords.generationStatus(status))
                    .font(.footnote)
                    .accessibilityIdentifier("rota.lastGeneration")
            }
        }
    }

    @ViewBuilder private func outcome(_ view: RotaViewData) -> some View {
        if let request = session.generation.retryRequest,
           request.departmentId == view.departmentId, request.month == view.month {
            switch session.generation.lastOutcome {
            case .refused(let refusal) where refusal.code == ProAccess.refusalCode:
                SetupError(text: Text("proRequiredGenerate"))
                Button { paywall = true } label: { Text("proSeePlans") }
                    .buttonStyle(SetupButtonStyle())
                    .accessibilityIdentifier("rota.proPlans")
            case .refused(let refusal):
                SetupError(text: Text(verbatim: refusal.message ?? String(localized: .rotaGenerationRefused)))
            case .error(let message, let retryable):
                SetupError(text: Text(verbatim: message))
                if retryable {
                    Button { session.generation.retry() } label: { Text(.rotaRetry) }
                        .buttonStyle(SetupButtonStyle())
                        .disabled(!model.canGenerate || request.editing != model.editing)
                        .accessibilityIdentifier("rota.retry")
                }
            default: EmptyView()
            }
        }
    }

    private func chooseGeneration(mode: String, another: Bool = false, from: String? = nil) {
        guard model.canGenerate, let view = model.view, let state = session.state else { return }
        guard session.pro.allows(.generate) else {
            paywall = true
            return
        }
        let oldSeed = model.lastGenerationSeed ?? 1
        let seed = another ? (oldSeed >= 9_007_199_254_740_991 ? 1 : oldSeed + 1) : oldSeed
        if view.capacity.assigned > 0 {
            generation = RotaGenerationChoice(month: model.month, mode: mode, seed: seed, from: from, state: state)
        } else {
            model.startGeneration(mode: mode, seed: seed, from: from)
        }
    }
}

private struct RotaGenerationChoice: Identifiable {
    let id = UUID()
    let month: String
    let mode: String
    let seed: Int
    let from: String?
    let state: Data
}

private struct RotaJobStatus: View {
    let job: GenerationCoordinator.Job
    let cancel: () -> Void
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
            if !reduceMotion { ProgressView().accessibilityHidden(true) }
            Text(label).font(.headline).accessibilityIdentifier("rota.status")
            Text(job.startedAt, style: .timer)
                .monospacedDigit()
                .accessibilityLabel(Text(.rotaElapsed))
            Button(action: cancel) { Text(.rotaCancelGeneration) }
                .buttonStyle(SetupButtonStyle())
                .disabled(isCancelling)
                .accessibilityIdentifier("rota.cancel")
        }
    }

    private var isCancelling: Bool {
        if case .cancelling = job.phase { return true }
        return false
    }

    private var label: LocalizedStringResource {
        switch job.phase {
        case .preparing: .rotaPreparing
        case .solving: .rotaSolving
        case .committing: .rotaApplying
        case .cancelling: .rotaCancelling
        }
    }
}

private struct RotaBoundarySheet: View {
    let dates: [RotaDate]
    let choose: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var selected = Date()

    private var range: ClosedRange<Date>? {
        guard let first = dates.first.flatMap({ SetupClock.date(fromISO: $0.date) }),
              let last = dates.last.flatMap({ SetupClock.date(fromISO: $0.date) }) else { return nil }
        return first...last
    }

    var body: some View {
        NavigationStack {
            Form {
                Text(.rotaBoundaryHint)
                    .listRowBackground(Color("Surface"))
                if let range {
                    DatePicker(selection: $selected, in: range, displayedComponents: .date) {
                        Text(.rotaBoundary)
                    }
                    .tint(Color("AccentStrong"))
                    .accessibilityIdentifier("rota.boundary")
                    .listRowBackground(Color("Surface"))
                    Button { choose(SetupClock.isoDate(selected)) } label: { Text(.rotaConfirmGenerate) }
                        .buttonStyle(SetupButtonStyle(kind: .primary))
                        .accessibilityIdentifier("rota.boundary.confirm")
                        .listRowBackground(Color("Surface"))
                }
            }
            .scrollContentBackground(.hidden)
            .formScreen()
            .navigationTitle(Text(.rotaRegenerateFrom))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button { dismiss() } label: { Text(.rotaDismiss) }
                }
            }
            .onAppear {
                if let range { selected = min(max(Date(), range.lowerBound), range.upperBound) }
            }
        }
    }
}
