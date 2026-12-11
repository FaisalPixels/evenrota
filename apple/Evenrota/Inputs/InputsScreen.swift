// The Monthly Inputs section (plan 209): the web's InputsScreen.tsx
// mirrored — the month header with its arrows (shiftMonth in the core, so
// the arithmetic never moves to Swift), then the five tabs. Every edit
// autosaves through plan 205's store, as the setup screens do; the screens
// hold only what the Scheduler typed (drafts), never department data.
//
// The section opens on today's month; "Finish setup" sends it the first
// month instead, through SectionRouter (206b note 6's promised landing).
// Explicit cross-section navigation carries the selected month.
import SwiftUI

/// Cross-section navigation: Setup's "Finish setup" asks the shell to show
/// Monthly Inputs, at the record's first month.
@MainActor @Observable
final class SectionRouter {
    enum RotaAction { case generate, publish }
    var rotaAction: (kind: RotaAction, route: RotaExportRoute)?
    /// The section to switch to (consumed by RootView).
    var switchTo: AppSection?
    /// A month Monthly Inputs should adopt on first appear (nil: today's).
    var inputsMonth: String?
    var rotaMonth: String?
    var fairnessMonth: String?
    var compareMonth: String?
    var setupStep: SetupStep?
    var lastSetupOverviewStep: SetupStep = .department
}

/// One window's monthly-inputs screens: the current month, the web
/// helpers' view of it, and the coalescing edit queue (the SetupModel
/// pattern: typing coalesces per field; a late answer for an older
/// document is dropped).
@MainActor @Observable
final class InputsModel {
    typealias Transform = @MainActor (Data) async throws -> Data
    typealias ViewLoader = @MainActor (Data, String, String) async throws -> InputsViewData

    @ObservationIgnored let core: InputsCore
    @ObservationIgnored private let loadView: ViewLoader
    @ObservationIgnored private(set) weak var session: DocumentSession?

    /// The month on screen (YYYY-MM), kept through navigation.
    private(set) var month: String
    /// The web helpers' view of the department for `month`.
    private(set) var view: InputsViewData?
    /// The last failure to load the current month's overview.
    private(set) var viewError: String?
    /// The last edit the core refused, shown above the tabs.
    private(set) var editError: String?
    /// The formatted Training-Year range for the Balances heading.
    private(set) var trainingYearText: String?

    @ObservationIgnored private var cachedState: Data?
    private var viewState: Data?
    @ObservationIgnored private var viewRequestGeneration = 0
    @ObservationIgnored private var cachedSnapshot: DepartmentSnapshot?
    @ObservationIgnored private var pending: [String: Transform] = [:]
    @ObservationIgnored private var running: Set<String> = []

    init(core: InputsCore = InputsCore(), month: String? = nil, clock: SetupClock = SetupClock(),
         loadView: ViewLoader? = nil) {
        self.core = core
        self.month = month ?? String(clock.today().prefix(7))
        self.loadView = loadView ?? { state, departmentId, month in
            try await core.inputsView(state, departmentId, month: month)
        }
    }

    func attach(_ session: DocumentSession) {
        self.session = session
    }

    func adopt(month: String) { self.month = month }

    func currentView(for state: Data?) -> InputsViewData? {
        guard state == viewState, view?.month == month else { return nil }
        return view
    }

    /// The active department as the screens read it; cached per document text.
    func snapshot(of state: Data?) -> DepartmentSnapshot? {
        guard let state else { return nil }
        if state != cachedState {
            cachedState = state
            cachedSnapshot = DepartmentSnapshot.active(in: state)
        }
        return cachedSnapshot
    }

    /// Re-reads the tabs' view after the document or the month changed.
    func refreshView(_ state: Data?) async {
        viewRequestGeneration &+= 1
        let requestGeneration = viewRequestGeneration
        let currentMonth = month
        viewError = nil

        guard let state, let dept = DepartmentSnapshot.active(in: state) else {
            view = nil
            viewState = nil
            return
        }
        do {
            let next = try await loadView(state, dept.id, currentMonth)
            guard !Task.isCancelled, viewRequestGeneration == requestGeneration,
                  session?.state == state, month == currentMonth else { return }
            let trainingYear = try? await core.dateRange(from: next.trainingYearRange.from, to: next.trainingYearRange.to)
            guard !Task.isCancelled, viewRequestGeneration == requestGeneration,
                  session?.state == state, month == currentMonth else { return }
            view = next
            viewState = state
            viewError = nil
            trainingYearText = trainingYear
        } catch {
            guard !Task.isCancelled, viewRequestGeneration == requestGeneration,
                  session?.state == state, month == currentMonth else { return }
            viewError = Self.failed(error)
        }
    }

    // MARK: Edits (the SetupModel pattern)

    @discardableResult
    func run(_ transform: @escaping Transform) async -> Bool {
        guard let session else { return false }
        do {
            let applied = try await session.edit(transform)
            if applied {
                editError = nil
            } else if editError == nil {
                editError = String(localized: .setupNotSaved)
            }
            return applied
        } catch {
            if error is DocumentSession.EditDropped {
                editError = String(localized: .setupNotSaved)
            } else {
                editError = Self.failed(error)
            }
            return false
        }
    }

    func send(_ key: String? = nil, _ transform: @escaping Transform) {
        guard let key else {
            Task { await run(transform) }
            return
        }
        pending[key] = transform
        guard !running.contains(key) else { return }
        running.insert(key)
        Task {
            defer { running.remove(key) }
            while let next = pending.removeValue(forKey: key) {
                await run(next)
            }
        }
    }

    /// Waits for every queued edit (tests, and before leaving a screen).
    func settle() async {
        await session?.editsSettled()
    }

    func clearError() { editError = nil }

    private static func failed(_ error: any Error) -> String {
        if case EngineError.engine(let message) = error { return message }
        return String(describing: error)
    }
}

enum InputsTab: String, CaseIterable, Identifiable {
    case leave, requests, preferences, holidays, deadlines

    var id: String { rawValue }

    var symbol: String {
        switch self {
        case .leave: "beach.umbrella"
        case .requests: "bubble.left"
        case .preferences: "slider.horizontal.3"
        case .holidays: "calendar"
        case .deadlines: "clock"
        }
    }

    var title: Text {
        switch self {
        case .leave: Text(.inputsTabLeave)
        case .requests: Text(.inputsTabRequests)
        case .preferences: Text(.inputsTabPreferences)
        case .holidays: Text(.inputsTabHolidays)
        case .deadlines: Text(.inputsTabDeadlines)
        }
    }
}

/// Words the monthly-inputs screens share: the web's own label maps, kept
/// out of the core (the 206b callHoursEnd split).
enum InputsWords {
    static func leaveType(_ type: String) -> String {
        switch type {
        case "annual": String(localized: .inputsLeaveTypeAnnual)
        case "eid": String(localized: .inputsLeaveTypeEid)
        case "conference": String(localized: .inputsLeaveTypeConference)
        case "emergency": String(localized: .inputsLeaveTypeEmergency)
        case "sick": String(localized: .inputsLeaveTypeSick)
        case "maternity": String(localized: .inputsLeaveTypeMaternity)
        default: String(localized: .inputsLeaveTypeOther)
        }
    }

    static func status(_ status: String) -> String {
        switch status {
        case "approved": String(localized: .inputsRequestsStatusApproved)
        case "declined": String(localized: .inputsRequestsStatusDeclined)
        default: String(localized: .inputsRequestsStatusPending)
        }
    }

    static func kind(_ kind: String) -> String {
        switch kind {
        case "want-date": String(localized: .inputsPreferencesKindWantDate)
        case "avoid-weekday": String(localized: .inputsPreferencesKindAvoidWeekday)
        case "want-slot": String(localized: .inputsPreferencesKindWantSlot)
        case "avoid-slot": String(localized: .inputsPreferencesKindAvoidSlot)
        default: String(localized: .inputsPreferencesKindAvoidDate)
        }
    }

    static func strength(_ weight: Int) -> String {
        switch weight {
        case 1: String(localized: .inputsPreferencesStrengthLight)
        case 3: String(localized: .inputsPreferencesStrengthStrong)
        default: String(localized: .inputsPreferencesStrengthNormal)
        }
    }

    /// A department-set entitlement has no Preset citation: say so instead.
    static func source(_ source: String) -> String {
        source.isEmpty ? String(localized: .inputsLeaveEntitlementDepartment) : source
    }

    /// The month header's title: the catalogue's month name and the year.
    static func monthTitle(_ month: String) -> String {
        let year = Int(month.prefix(4)) ?? 0
        let number = Int(month.suffix(2)) ?? 1
        return "\(SetupWords.month(number)) \(String(year))"
    }

    /// A countdown badge's words: "in 3 days", "today", "2 days ago".
    static func countdown(_ parts: CountdownParts) -> String {
        if parts.days > 0 { return String(localized: .inputsDeadlinesIn(parts.days)) }
        if parts.days == 0 { return String(localized: .inputsDeadlinesToday) }
        return String(localized: .inputsDeadlinesPassed(-parts.days))
    }

    /// A date as the Scheduler's device shows dates, or nil for a stored
    /// date that is not a real calendar date.
    static func shortDate(_ iso: String) -> String? {
        isValidISODate(iso) ? SetupWords.date(iso) : nil
    }

    /// The engine's isISODate, mirrored for the badge decision: a real
    /// YYYY-MM-DD calendar date (not blank, not 2026-02-30).
    static func isValidISODate(_ text: String) -> Bool {
        SetupClock.date(fromISO: text, in: TimeZone(identifier: "UTC") ?? .current) != nil
    }
}

struct InputsScreen: View {
    @Environment(DocumentSession.self) private var session
    @Environment(SectionRouter.self) private var router
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @State private var model = InputsModel()
    @State private var tab: InputsTab?

    var body: some View {
        let dept = model.snapshot(of: session.state)
        ScrollView {
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
                Wordmark(foreground: Color("HomeOnCanvas"))
                VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
                    Text(.navigationInputs)
                        .font(.largeTitle.weight(.semibold))
                        .accessibilityAddTraits(.isHeader)
                    Text(.inputsOverviewSubtitle)
                        .font(.subheadline)
                        .foregroundStyle(Color("HomeOnCanvas"))
                }
                DocumentBanners()
                if session.status == .ready, dept != nil {
                    monthHeader
                    if let error = model.editError ?? (tab == nil ? nil : model.viewError) {
                        SetupCard {
                            SetupError(text: Text(verbatim: error)).accessibilityIdentifier("inputs.editError")
                        }
                    }
                    if tab == nil {
                        overview
                    } else {
                        tabsRow
                        tabContent(dept)
                            .padding(Tokens.Spacing.base * 4)
                            .cardSurface()
                            .accessibilityElement(children: .contain)
                            .accessibilityIdentifier("inputs.card")
                    }
                    Button {
                        router.rotaMonth = model.month
                        router.switchTo = .rota
                    } label: {
                        Label { Text(.inputsGoToRota) } icon: { Image(systemName: "calendar") }
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(SetupButtonStyle(kind: .primary))
                    .accessibilityIdentifier("inputs.goToRota")
                } else if session.status == .loading {
                    ProgressView().tint(Color("HomeHighlight"))
                } else if session.status == .ready {
                    noDepartment
                }
            }
            .frame(maxWidth: 640, alignment: .leading)
            .padding(Tokens.Spacing.base * 4)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .scrollDismissesKeyboard(.interactively)
        .brandScreen()
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("screen.monthlyInputs")
        .navigationTitle(Text(.sectionMonthlyInputs))
        .navigationBarTitleDisplayMode(.inline)
        .onAppear {
            model.attach(session)
            // "Finish setup" sends the record's first month; otherwise the
            // section opens on today's month, as the web's currentMonth does.
            if let pending = router.inputsMonth {
                router.inputsMonth = nil
                model.adopt(month: pending)
            }
        }
        .onChange(of: router.inputsMonth) { _, month in
            if let month {
                model.adopt(month: month)
                router.inputsMonth = nil
            }
        }
        .task(id: session.state) { await model.refreshView(session.state) }
        .onChange(of: model.month) { _, _ in
            Task { await model.refreshView(session.state) }
        }
    }

    /// No department yet: say why the screen is empty and where to go.
    private var noDepartment: some View {
        SetupCard(identifier: "inputs.noDepartment") {
            SetupHeading(Text(.inputsNoDepartmentTitle))
            SetupHint(Text(.inputsNoDepartmentHint))
            Button {
                router.switchTo = .setup
            } label: {
                Text(.goToSetup)
            }
            .buttonStyle(SetupButtonStyle(kind: .primary))
            .accessibilityIdentifier("inputs.goToSetup")
        }
    }

    // MARK: The month header

    private var monthHeader: some View {
        Group {
            if dynamicTypeSize.isAccessibilitySize {
                VStack(spacing: Tokens.Spacing.base * 2) {
                    monthTitle
                    HStack {
                        monthButton(-1)
                        Spacer(minLength: Tokens.Spacing.base * 2)
                        monthButton(1)
                    }
                }
            } else {
                HStack(spacing: Tokens.Spacing.base * 2) {
                    monthButton(-1)
                    monthTitle
                    monthButton(1)
                }
            }
        }
        .padding(Tokens.Spacing.base * 2)
        .cardSurface()
    }

    private var monthTitle: some View {
        Text(verbatim: InputsWords.monthTitle(model.month))
            .font(.headline)
            .foregroundStyle(Color("Text"))
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity)
            .accessibilityAddTraits(.isHeader)
            .accessibilityIdentifier("inputs.monthTitle")
    }

    private func monthButton(_ delta: Int) -> some View {
        Button {
            shift(delta)
        } label: {
            Image(systemName: delta < 0 ? "chevron.backward" : "chevron.forward")
                .font(.body.weight(.semibold))
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .foregroundStyle(Color("Text"))
        .accessibilityLabel(Text(delta < 0 ? .inputsMonthPrev : .inputsMonthNext))
        .accessibilityIdentifier(delta < 0 ? "inputs.month.prev" : "inputs.month.next")
    }

    private func shift(_ delta: Int) {
        let core = model.core
        let from = model.month
        Task {
            if let next = try? await core.shiftMonth(from, delta) {
                model.adopt(month: next)
            }
        }
    }

    // MARK: The tabs

    @ViewBuilder private var overview: some View {
        if let view = model.currentView(for: session.state) {
            VStack(spacing: Tokens.Spacing.base * 3) {
                ForEach(InputsTab.allCases) { candidate in
                    overviewCard(candidate, view: view)
                }
            }
        } else if let error = model.viewError {
            SetupCard(identifier: "inputs.overview.loadError") {
                SetupError(text: Text(verbatim: error))
                    .accessibilityIdentifier("inputs.overview.error")
                Button {
                    Task { await model.refreshView(session.state) }
                } label: {
                    Label { Text(.rotaRefresh) } icon: { Image(systemName: "arrow.clockwise") }
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(SetupButtonStyle(kind: .primary))
                .accessibilityIdentifier("inputs.overview.retry")
            }
        } else {
            ProgressView().tint(Color("HomeHighlight"))
                .frame(maxWidth: .infinity)
                .accessibilityIdentifier("inputs.overview.loading")
        }
    }

    private func overviewCard(_ candidate: InputsTab, view: InputsViewData) -> some View {
        Button { tab = candidate } label: {
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
                HStack(alignment: .top, spacing: Tokens.Spacing.base * 3) {
                    Image(systemName: candidate.symbol)
                        .font(.body.weight(.medium))
                        .frame(width: 40, height: 40)
                        .foregroundStyle(Color("HomeOnHighlight"))
                        .background(Color("HomeHighlight"), in: Circle())
                        .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
                        candidate.title.font(.headline)
                        scope(candidate).font(.caption).foregroundStyle(Color("Muted"))
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    Image(systemName: "chevron.forward")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(Color("Muted"))
                        .padding(.top, Tokens.Spacing.base * 2)
                        .accessibilityHidden(true)
                }
                if candidate != .deadlines {
                    Text(.inputsOverviewEntries(entryCount(candidate, view: view)))
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(Color("Muted"))
                }
                if !dynamicTypeSize.isAccessibilitySize {
                    overviewRows(candidate, view: view)
                }
            }
            .fixedSize(horizontal: false, vertical: true)
            .padding(Tokens.Spacing.base * 4)
            .frame(maxWidth: .infinity, alignment: .leading)
            .cardSurface()
            .contentShape(RoundedRectangle(cornerRadius: Tokens.Radius.xl3))
        }
        .buttonStyle(.plain)
        .accessibilityHint(Text(.inputsOverviewOpenHint))
        .accessibilityIdentifier("inputs.tab.\(candidate.id)")
    }

    private func scope(_ candidate: InputsTab) -> Text {
        switch candidate {
        case .leave, .requests, .deadlines: Text(.inputsOverviewSelectedMonth)
        case .preferences: Text(.inputsOverviewAllPreferences)
        case .holidays: Text(.inputsOverviewAllHolidays)
        }
    }

    private func entryCount(_ candidate: InputsTab, view: InputsViewData) -> Int {
        switch candidate {
        case .leave: view.leaves.count
        case .requests: view.requests.count
        case .preferences: view.preferences.count
        case .holidays: view.holidays.count
        case .deadlines: 0
        }
    }

    @ViewBuilder private func overviewRows(_ candidate: InputsTab, view: InputsViewData) -> some View {
        switch candidate {
        case .leave:
            ForEach(view.leaves.prefix(2)) { row in
                overviewRow(Text(verbatim: row.doctorName), detail: dateRange(row.from, row.to))
            }
        case .requests:
            ForEach(view.requests.prefix(2)) { row in
                overviewRow(Text(verbatim: row.doctorName), detail: Text(verbatim: "\(date(row.date)) · \(InputsWords.status(row.status))"))
            }
        case .preferences:
            ForEach(view.preferences.prefix(2)) { row in
                overviewRow(Text(verbatim: row.doctorName), detail: Text(verbatim: InputsWords.kind(row.kind)))
            }
        case .holidays:
            ForEach(view.holidays.prefix(2)) { row in
                overviewRow(Text(verbatim: row.name), detail: dateRange(row.from, row.to))
            }
        case .deadlines:
            overviewRow(Text(.inputsDeadlinesRequestDeadline), detail: deadline(view.requestDeadline))
            overviewRow(Text(.inputsDeadlinesDueDate), detail: deadline(view.dueDate))
        }
    }

    private func overviewRow(_ title: Text, detail: Text) -> some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
            Divider().overlay(Color("Line"))
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .firstTextBaseline, spacing: Tokens.Spacing.base * 3) {
                    title.fixedSize()
                    Spacer(minLength: 0)
                    detail.foregroundStyle(Color("Muted")).fixedSize()
                }
                VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
                    title
                    detail.foregroundStyle(Color("Muted"))
                }
            }
            .font(.subheadline)
        }
    }

    private func date(_ iso: String) -> String {
        InputsWords.shortDate(iso) ?? String(localized: .inputsInvalidDate)
    }

    private func dateRange(_ from: String, _ to: String) -> Text {
        Text(verbatim: "\(date(from)) – \(date(to))")
    }

    private func deadline(_ iso: String?) -> Text {
        if let iso { Text(verbatim: date(iso)) } else { Text(.inputsOverviewNotSet) }
    }

    private var tabsRow: some View {
        Group {
            if dynamicTypeSize.isAccessibilitySize {
                VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
                    overviewButton
                    tabMenu
                }
            } else {
                HStack(spacing: Tokens.Spacing.base * 2) {
                    overviewButton
                    Spacer(minLength: 0)
                    tabMenu
                }
            }
        }
    }

    private var overviewButton: some View {
        Button { tab = nil } label: {
            Label { Text(.inputsOverview) } icon: { Image(systemName: "square.grid.2x2") }
        }
        .buttonStyle(SetupButtonStyle())
        .accessibilityIdentifier("inputs.overview")
    }

    private var tabMenu: some View {
        Menu {
            ForEach(InputsTab.allCases) { candidate in
                Button { tab = candidate } label: {
                    Label { candidate.title } icon: { Image(systemName: candidate.symbol) }
                }
                .accessibilityAddTraits(tab == candidate ? [.isSelected] : [])
                .accessibilityIdentifier("inputs.tab.\(candidate.id)")
            }
        } label: {
            HStack(spacing: Tokens.Spacing.base * 2) {
                tab?.title.fixedSize(horizontal: false, vertical: true)
                Image(systemName: "chevron.up.chevron.down").accessibilityHidden(true)
            }
            .accessibilityHidden(true)
        }
        .buttonStyle(SetupButtonStyle(kind: .primary))
        .accessibilityLabel(tab?.title ?? Text(.inputsOverview))
        .accessibilityIdentifier("inputs.tabs.menu")
    }

    @ViewBuilder
    private func tabContent(_ dept: DepartmentSnapshot?) -> some View {
        if let dept, let state = session.state, let tab {
            switch tab {
            case .leave: InputsLeaveTab(dept: dept, model: model, state: state)
            case .requests: InputsRequestsTab(dept: dept, model: model, state: state)
            case .preferences: InputsPreferencesTab(dept: dept, model: model, state: state)
            case .holidays: InputsHolidaysTab(dept: dept, model: model, state: state)
            case .deadlines: InputsDeadlinesTab(dept: dept, model: model, state: state)
            }
        }
    }
}

#Preview {
    NavigationStack { InputsScreen() }
        .environment(DocumentSession())
        .environment(SectionRouter())
}
