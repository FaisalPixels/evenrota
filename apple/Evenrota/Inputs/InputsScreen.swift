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

    @ObservationIgnored let core: InputsCore
    @ObservationIgnored private(set) weak var session: DocumentSession?

    /// The month on screen (YYYY-MM), kept through navigation.
    private(set) var month: String
    /// The web helpers' view of the department for `month`.
    private(set) var view: InputsViewData?
    /// The last edit the core refused, shown above the tabs.
    private(set) var editError: String?
    /// The formatted Training-Year range for the Balances heading.
    private(set) var trainingYearText: String?

    @ObservationIgnored private var cachedState: Data?
    @ObservationIgnored private var cachedSnapshot: DepartmentSnapshot?
    @ObservationIgnored private var pending: [String: Transform] = [:]
    @ObservationIgnored private var running: Set<String> = []

    init(core: InputsCore = InputsCore(), month: String? = nil, clock: SetupClock = SetupClock()) {
        self.core = core
        self.month = month ?? String(clock.today().prefix(7))
    }

    func attach(_ session: DocumentSession) {
        self.session = session
    }

    func adopt(month: String) { self.month = month }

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
        guard let state, let dept = DepartmentSnapshot.active(in: state) else {
            view = nil
            return
        }
        do {
            let current = month
            let next = try await core.inputsView(state, dept.id, month: current)
            if !Task.isCancelled, session?.state == state, month == current {
                view = next
                trainingYearText = try? await core.dateRange(from: next.trainingYearRange.from, to: next.trainingYearRange.to)
            }
        } catch {
            if !Task.isCancelled { editError = Self.failed(error) }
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
    @State private var tab: InputsTab = .leave

    var body: some View {
        let dept = model.snapshot(of: session.state)
        ScrollView {
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
                Wordmark(foreground: Color("HomeOnCanvas"))
                DocumentBanners()
                if session.status == .ready, dept != nil {
                    monthHeader
                    Button {
                        router.rotaMonth = model.month
                        router.switchTo = .rota
                    } label: {
                        Text(.inputsGoToRota)
                    }
                    .buttonStyle(SetupButtonStyle())
                    .accessibilityIdentifier("inputs.goToRota")
                    if let error = model.editError {
                        SetupCard {
                            SetupError(text: Text(verbatim: error)).accessibilityIdentifier("inputs.editError")
                        }
                    }
                    tabsRow
                    tabContent(dept)
                        .padding(Tokens.Spacing.base * 4)
                        .cardSurface()
                        .accessibilityElement(children: .contain)
                        .accessibilityIdentifier("inputs.card")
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
        // The section's stable `screen.*` identity for the shell's walk,
        // carried by the root container with no visible text: a rendered
        // eyebrow wraps to two huge lines at AX5 and pushes the tab menu
        // under the floating tab bar (r1). Children stay individually
        // accessible, and the marker needs no department in the store.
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
                VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
                    monthTitle
                    monthButtons
                }
            } else {
                HStack(spacing: Tokens.Spacing.base * 2) {
                    monthButtons
                    monthTitle
                }
            }
        }
    }

    private var monthTitle: some View {
        Text(verbatim: InputsWords.monthTitle(model.month))
            .font(.system(Tokens.TextStyle.xl, design: .rounded, weight: .semibold))
            .foregroundStyle(Color("HomeOnCanvas"))
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityAddTraits(.isHeader)
            .accessibilityIdentifier("inputs.monthTitle")
    }

    private var monthButtons: some View {
        HStack(spacing: Tokens.Spacing.base * 2) {
            Button {
                shift(-1)
            } label: {
                Image(systemName: "chevron.backward")
                    .font(.body.weight(.semibold))
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .foregroundStyle(Color("HomeHighlight"))
            .accessibilityLabel(Text(.inputsMonthPrev))
            .accessibilityIdentifier("inputs.month.prev")
            Button {
                shift(1)
            } label: {
                Image(systemName: "chevron.forward")
                    .font(.body.weight(.semibold))
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .foregroundStyle(Color("HomeHighlight"))
            .accessibilityLabel(Text(.inputsMonthNext))
            .accessibilityIdentifier("inputs.month.next")
        }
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

    private var tabsRow: some View {
        Group {
            if dynamicTypeSize.isAccessibilitySize {
                // A native menu keeps every tab reachable without a clipped
                // horizontal activation point at the largest text sizes.
                Menu {
                    tabButtons
                } label: {
                    HStack(spacing: Tokens.Spacing.base * 2) {
                        tab.title
                            .fixedSize(horizontal: false, vertical: true)
                        Image(systemName: "chevron.up.chevron.down")
                            .accessibilityHidden(true)
                    }
                }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("inputs.tabs.menu")
            } else {
                // Wrap the complete labels, including in narrow/RTL windows;
                // no partially clipped tab is left at a scrolling edge.
                // Five navigation actions must stay in the accessibility
                // tree when the editor scrolls. A lazy grid recycles them,
                // stranding navigation queries and audit element references.
                Grid(alignment: .leading, horizontalSpacing: Tokens.Spacing.base * 2,
                     verticalSpacing: Tokens.Spacing.base * 2) {
                    GridRow { tabButton(.leave); tabButton(.requests) }
                    GridRow { tabButton(.preferences); tabButton(.holidays) }
                    GridRow { tabButton(.deadlines); Color.clear.gridCellUnsizedAxes([.horizontal, .vertical]) }
                }
            }
        }
    }

    @ViewBuilder private var tabButtons: some View {
        ForEach(InputsTab.allCases) { candidate in
            tabButton(candidate)
        }
    }

    private func tabButton(_ candidate: InputsTab) -> some View {
        Button {
            tab = candidate
        } label: {
            candidate.title
                .font(.body.weight(.medium))
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .foregroundStyle(Color(tab == candidate ? "HomeOnHighlight" : "Text"))
                .padding(.vertical, Tokens.Spacing.base * 2)
                .padding(.horizontal, Tokens.Spacing.base * 3)
                .frame(maxWidth: .infinity, minHeight: Tokens.Spacing.base * 16)
                .background(Color(tab == candidate ? "HomeHighlight" : "Surface"), in: Capsule())
                .overlay(Capsule().strokeBorder(Color(tab == candidate ? "HomeHighlight" : "Line")))
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(candidate.title)
        .accessibilityAddTraits(tab == candidate ? [.isSelected] : [])
        .accessibilityIdentifier("inputs.tab.\(candidate.id)")
    }

    @ViewBuilder
    private func tabContent(_ dept: DepartmentSnapshot?) -> some View {
        if let dept, let state = session.state {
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
