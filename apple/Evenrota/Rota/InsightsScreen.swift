import EvenrotaSubscriptions
import SwiftUI

struct InsightsScreen: View {
    let mode: InsightsModel.Mode
    @Environment(DocumentSession.self) private var session
    @Environment(SectionRouter.self) private var router
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var model: InsightsModel
    @State private var year = false
    @State private var grade = ""
    @State private var confirm = false
    @State private var paywall = false
    @State private var confirmedId: UUID?

    init(mode: InsightsModel.Mode) {
        self.mode = mode
        _model = State(initialValue: InsightsModel(mode: mode))
    }

    private struct RefreshKey: Equatable {
        let state: Data?
        let epoch: Int
        let month: String
        let active: Bool
        let ready: Bool
    }

    private var section: AppSection { mode == .fairness ? .fairness : .compare }

    @ViewBuilder private var insightCards: some View {
        Wordmark(foreground: Color("HomeOnCanvas"))
        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
            Text(section.title).font(.largeTitle.weight(.semibold))
                .accessibilityAddTraits(.isHeader)
            Text(LocalizedStringKey(mode == .fairness ? "fairnessOverviewSubtitle" : "compareOverviewSubtitle"))
                .font(.subheadline)
        }
        DocumentBanners()
        if let department = session.state.flatMap({ DepartmentSnapshot.active(in: $0) }) {
            if mode == .fairness {
                fairnessMonthHeader(department.name)
            } else {
            SetupCard(identifier: "insights.month") {
                SetupHeading(Text(verbatim: department.name))
                Text(verbatim: model.month).font(.title2).monospacedDigit()
                    .accessibilityIdentifier("insights.month.value")
                monthNavigationLayout {
                    Button { Task { await model.shift(-1) } } label: {
                        Text(.inputsMonthPrev).fixedSize(horizontal: false, vertical: true)
                    }
                    .accessibilityIdentifier("insights.month.previous")
                    Button { Task { await model.shift(1) } } label: {
                        Text(.inputsMonthNext).fixedSize(horizontal: false, vertical: true)
                    }
                    .accessibilityIdentifier("insights.month.next")
                }
                .buttonStyle(SetupButtonStyle())
                .disabled(model.isApplying || confirm)
            }
            }
            if model.failed {
                SetupCard {
                    SetupError(text: Text("insightsFailed"))
                    Button { Task { await model.refresh() } } label: { Text(.rotaRefresh) }
                        .buttonStyle(SetupButtonStyle())
                }
                .id("insights.failed")
            }
            if model.isLoading { ProgressView().tint(Color("HomeHighlight")).accessibilityLabel(Text("insightsLoading")) }
            if model.isCurrent(session) {
                if let fairness = model.fairness { fairnessContent(fairness) }
                if let comparison = model.comparison { compareContent(comparison) }
            }
            if model.isSolving {
                ProgressView().tint(Color("HomeHighlight")).accessibilityLabel(Text("compareSolving"))
                Button { model.cancel() } label: { Text(.rotaCancelGeneration) }
                    .buttonStyle(SetupButtonStyle())
                    .accessibilityIdentifier("compare.cancel")
            }
        } else if session.status == .ready {
            SetupCard {
                SetupHint(Text(.rotaNoDepartmentHint))
                Button { router.switchTo = .setup } label: { Text(.goToSetup) }
                    .buttonStyle(SetupButtonStyle(kind: .primary))
            }
        }
    }

    private var monthNavigationLayout: AnyLayout {
        dynamicTypeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: Tokens.Spacing.base * 2))
            : AnyLayout(HStackLayout(spacing: Tokens.Spacing.base * 2))
    }

    private func fairnessMonthHeader(_ department: String) -> some View {
        Group {
            if dynamicTypeSize.isAccessibilitySize {
                VStack(spacing: Tokens.Spacing.base * 2) {
                    fairnessMonthTitle(department)
                    HStack {
                        fairnessMonthButton(-1)
                        Spacer(minLength: Tokens.Spacing.base * 2)
                        fairnessMonthButton(1)
                    }
                }
            } else {
                HStack(spacing: Tokens.Spacing.base * 2) {
                    fairnessMonthButton(-1)
                    fairnessMonthTitle(department)
                    fairnessMonthButton(1)
                }
            }
        }
        .buttonStyle(.plain)
        .padding(Tokens.Spacing.base * 2)
        .cardSurface()
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("insights.month")
    }

    private func fairnessMonthTitle(_ department: String) -> some View {
        VStack(alignment: .center, spacing: Tokens.Spacing.base) {
            Text(verbatim: department).font(.caption).foregroundStyle(Color("Muted"))
            Text(verbatim: model.month).font(.headline).monospacedDigit()
                .accessibilityIdentifier("insights.month.value")
        }
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity)
    }

    private func fairnessMonthButton(_ direction: Int) -> some View {
        let previous = direction < 0
        return Button { Task { await model.shift(direction) } } label: {
            Image(systemName: previous ? "chevron.backward" : "chevron.forward")
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .accessibilityLabel(Text(previous ? .inputsMonthPrev : .inputsMonthNext))
        .accessibilityIdentifier(previous ? "insights.month.previous" : "insights.month.next")
    }

    private var cardStack: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
            insightCards
        }
    }

    private var scrollingContent: some View {
        ScrollViewReader { proxy in
            ScrollView {
                cardStack
                    .frame(maxWidth: 640, alignment: .leading)
                    .padding(Tokens.Spacing.base * 4)
                    .padding(.bottom, Tokens.Spacing.base * 8)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .accessibilityIdentifier("screen.\(section.id)")
            .onChange(of: model.proposal != nil) { _, hasProposal in
                guard hasProposal else { return }
                reveal("compare.useDraft", announcement: String(localized: "compareProposalReady"), with: proxy)
            }
            .onChange(of: model.failed) { _, failed in
                guard failed else { return }
                reveal("insights.failed", announcement: String(localized: "insightsFailed"), with: proxy)
            }
        }
    }

    private func reveal(_ id: String, announcement: String, with proxy: ScrollViewProxy) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) {
            if reduceMotion {
                var transaction = Transaction()
                transaction.disablesAnimations = true
                withTransaction(transaction) { proxy.scrollTo(id, anchor: .bottom) }
            } else {
                withAnimation { proxy.scrollTo(id, anchor: .bottom) }
            }
            AccessibilityNotification.Announcement(announcement).post()
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            scrollingContent
                .clipped()
            if session.state.flatMap({ DepartmentSnapshot.active(in: $0) }) != nil {
                Button {
                    router.rotaMonth = model.month
                    router.switchTo = .rota
                } label: {
                    Text(.sectionRota)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("insights.rota.label")
                }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("insights.rota")
                .padding(Tokens.Spacing.base * 4)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .brandScreen()
        .navigationTitle(Text(section.title))
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { model.attach(session); adoptTarget() }
        .onChange(of: router.fairnessMonth) { _, _ in if mode == .fairness { adoptTarget() } }
        .onChange(of: router.compareMonth) { _, _ in if mode == .compare { adoptTarget() } }
        .task(id: RefreshKey(state: session.state, epoch: session.loadEpoch,
                            month: model.month, active: scenePhase == .active,
                            ready: session.status == .ready && !session.conflict)) {
            if scenePhase == .active && session.status == .ready && !session.conflict {
                model.attach(session)
                await model.refresh()
            } else {
                model.close()
            }
        }
        .onChange(of: session.state.flatMap { DepartmentSnapshot.active(in: $0)?.id }) { _, _ in grade = "" }
        .onDisappear { model.close() }
        .proPaywall(isPresented: $paywall, pro: session.pro)
        .confirmationDialog(Text("compareUseDraft"), isPresented: $confirm, titleVisibility: .visible) {
            Button(role: .destructive) {
                guard let confirmedId else { return }
                guard session.pro.allows(.applyGeneratedProposal) else {
                    paywall = true
                    return
                }
                Task {
                    await model.useDraft(confirmedId: confirmedId)
                    if model.applied {
                        router.rotaMonth = model.month
                        router.switchTo = .rota
                    }
                }
            } label: { Text("compareUseDraft") }
                .accessibilityIdentifier("compare.confirm")
            Button(role: .cancel) {} label: { Text(.rotaDismiss) }
        } message: {
            Text("compareUseDraftHint")
        }
    }

    private func adoptTarget() {
        let target = mode == .fairness ? router.fairnessMonth : router.compareMonth
        if let target { model.adopt(target) }
        if mode == .fairness { router.fairnessMonth = nil } else { router.compareMonth = nil }
    }

    @ViewBuilder private func fairnessContent(_ data: FairnessData) -> some View {
        SetupCard(identifier: "fairness.summary") {
            Text(verbatim: data.revisionLabel ?? String(localized: .rotaDraft)).font(.headline)
            Toggle(isOn: $year) { Text("fairnessTrainingYear") }
                .accessibilityIdentifier("fairness.trainingYear")
            Picker(selection: $grade) {
                Text("insightsAllGrades").tag("")
                ForEach(data.grades) { Text(verbatim: $0.name).tag($0.id) }
            } label: { Text("insightsGrade") }
                .accessibilityIdentifier("fairness.grade")
            if year, let first = data.months.first {
                Text(verbatim: "\(first) – \(data.month)").font(.subheadline).monospacedDigit()
            }
        }
        let distributions = data.distributions(trainingYear: year, grade: grade)
        if distributions.isEmpty {
            SetupCard { SetupHint(Text("fairnessEmpty")) }
        } else {
            let spacing = Tokens.Spacing.base * 3
            let rowLayout = dynamicTypeSize >= .xxxLarge
                ? AnyLayout(VStackLayout(alignment: .leading, spacing: spacing))
                : AnyLayout(HStackLayout(alignment: .top, spacing: spacing))
            VStack(alignment: .leading, spacing: spacing) {
                ForEach(Array(stride(from: 0, to: distributions.count, by: 2)), id: \.self) { start in
                    rowLayout {
                        ForEach(distributions[start..<min(start + 2, distributions.count)]) { distribution in
                            distributionCard(distribution, weekendUnit: data.weekendUnit)
                                .frame(minWidth: 0, maxWidth: .infinity, alignment: .leading)
                        }
                    }
                }
            }
        }
        SetupCard(identifier: "fairness.source") {
            Label { Text("fairnessOverviewReadOnly") } icon: { Image(systemName: "info.circle") }
                .font(.headline)
            SetupHint(Text("fairnessSource"))
            Text(LocalizedStringKey(data.carryOver ? "fairnessCarryOn" : "fairnessCarryOff")).font(.footnote)
            Text(LocalizedStringKey(FairnessWeekendUnit(rawValue: data.weekendUnit)?.explanationKey
                                   ?? "fairnessWeekendUnknown")).font(.footnote)
        }
        if year {
            ForEach(data.year.filter { grade.isEmpty || $0.gradeId == grade }) { row in
                SetupCard(identifier: "fairness.year.\(row.id)") {
                    SetupHeading(Text(verbatim: row.doctorName))
                    counts(row.ytd)
                    DisclosureGroup {
                        ForEach(row.months) { month in
                            Text(verbatim: month.month).font(.headline).monospacedDigit()
                            counts(month.counts)
                            Divider()
                        }
                    } label: { Text("fairnessMonths") }
                }
            }
        } else {
            ForEach(data.rows.filter { grade.isEmpty || $0.gradeId == grade }) { row in
                SetupCard(identifier: "fairness.doctor.\(row.id)") {
                    SetupHeading(Text(verbatim: row.doctorName))
                        .accessibilityIdentifier("fairness.doctor.\(row.id).heading")
                    metric(Text("fairnessAvailableDays"), row.availableDays)
                    ForEach(row.measures) { measure in
                        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
                            metric(measureLabel(measure.id), measure.value)
                            if let band = measure.band {
                                Text("fairnessBand").font(.caption)
                                Text(verbatim: "\(number(band.lo))–\(number(band.hi))").monospacedDigit()
                                if let status = measure.status { Text(LocalizedStringKey("fairnessBand_" + status)).font(.caption) }
                            }
                            if let exposure = measure.exposure { metric(Text("fairnessExposure"), exposure) }
                        }
                    }
                    DisclosureGroup {
                        ForEach(row.slots) { metric(Text(verbatim: $0.name), $0.count) }
                        ForEach(row.balanceGaps, id: \.group) { gap in
                            Text(verbatim: gap.group).font(.headline)
                            Text(LocalizedStringKey(gap.uneven ? "fairnessUneven" : "fairnessEven")).font(.footnote)
                            ForEach(gap.counts.keys.sorted(), id: \.self) { slot in
                                metric(Text(verbatim: row.slots.first { $0.id == slot }?.name ?? slot), gap.counts[slot] ?? 0)
                            }
                        }
                    } label: { Text("fairnessSlots") }
                }
            }
        }
    }

    private func distributionCard(_ distribution: FairnessDistribution, weekendUnit: String) -> some View {
        SetupCard(identifier: "fairness.distribution.\(distribution.id)") {
            Group {
                if distribution.id == "total" {
                    Text("fairnessOverviewTotalUnits")
                } else if distribution.id == "weekend" {
                    Text(LocalizedStringKey(FairnessWeekendUnit(rawValue: weekendUnit)?.titleKey
                                            ?? "fairnessMeasure_weekend"))
                } else {
                    measureLabel(distribution.id)
                }
            }
            .font(.headline)
            .fixedSize(horizontal: false, vertical: true)
            Text(verbatim: distribution.total.map(number) ?? SetupWords.dash)
                .font(.largeTitle.weight(.semibold)).monospacedDigit()
                .accessibilityIdentifier("fairness.distribution.\(distribution.id).total")
            Text(LocalizedStringKey(year ? "fairnessTrainingYear" : "fairnessOverviewSelectedMonth"))
                .font(.caption).foregroundStyle(Color("Muted"))
                .fixedSize(horizontal: false, vertical: true)
            if distribution.id == "total" {
                SetupHint(Text("fairnessOverviewTotalUnitsHint"))
            }
            if distribution.total == nil {
                SetupHint(Text("fairnessOverviewIncomplete"))
            }
            if !dynamicTypeSize.isAccessibilitySize {
                DistributionChart(distribution: distribution, format: number)
                    .id(distribution.entries.map(\.id))
            }
            DisclosureGroup {
                let maximum = distribution.entries.compactMap(\.value).max() ?? 0
                ForEach(distribution.entries) { entry in
                    VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
                        Text(verbatim: entry.name).font(.subheadline)
                            .fixedSize(horizontal: false, vertical: true)
                        Text(verbatim: entry.value.map(number) ?? String(localized: "fairnessNoData"))
                            .font(.headline).monospacedDigit()
                        if let value = entry.value, maximum > 0 {
                            GeometryReader { geometry in
                                RoundedRectangle(cornerRadius: Tokens.Spacing.base)
                                    .fill(Color("AccentStrong"))
                                    .frame(width: geometry.size.width * min(1, max(0, value / maximum)))
                            }
                            .frame(height: Tokens.Spacing.base * 2)
                            .accessibilityHidden(true)
                        }
                    }
                    .accessibilityElement(children: .combine)
                    .accessibilityIdentifier("fairness.distribution.\(distribution.id).\(entry.id)")
                }
            } label: { Text("fairnessOverviewByDoctor").font(.subheadline) }
        }
    }

    private struct DistributionChart: View {
        let distribution: FairnessDistribution
        let format: (Double) -> String
        @State private var page = 0
        private let pageSize = 2

        private var lastPage: Int { max(0, (distribution.entries.count - 1) / pageSize) }
        private var identifier: String { "fairness.distribution.\(distribution.id).chart" }
        private var pagePosition: String { String(localized: "Chart page \(page + 1) of \(lastPage + 1)") }

        var body: some View {
            let entries = distribution.entries.dropFirst(page * pageSize).prefix(pageSize)
            let maximum = distribution.entries.compactMap(\.value).max() ?? 0
            VStack(spacing: Tokens.Spacing.base) {
                HStack(alignment: .top, spacing: Tokens.Spacing.base * 2) {
                    ForEach(entries) { entry in
                        VStack(spacing: Tokens.Spacing.base) {
                            Text(verbatim: entry.value.map(format) ?? SetupWords.dash)
                                .font(.caption).monospacedDigit()
                                .fixedSize(horizontal: false, vertical: true)
                            RoundedRectangle(cornerRadius: Tokens.Spacing.base)
                                .fill(Color("HomeHighlight"))
                                .frame(width: 16, height: maximum > 0
                                       ? 48 * min(1, max(0, (entry.value ?? 0) / maximum)) : 0)
                                .frame(height: 48, alignment: .bottom)
                                .accessibilityHidden(true)
                            Text(verbatim: entry.name)
                                .font(.caption2)
                                .fixedSize(horizontal: false, vertical: true)
                                .accessibilitySortPriority(1)
                        }
                        .frame(minWidth: 0, maxWidth: .infinity)
                        .accessibilityElement(children: .combine)
                        .accessibilityIdentifier("\(identifier).\(entry.id)")
                    }
                    if lastPage > 0 && entries.count < pageSize {
                        Spacer(minLength: 0).frame(maxWidth: .infinity)
                    }
                }
                if lastPage > 0 {
                    HStack(spacing: Tokens.Spacing.base) {
                        pageButton(-1).disabled(page == 0)
                        pageButton(1).disabled(page == lastPage)
                    }
                    .buttonStyle(.plain)
                }
            }
        }

        private func pageButton(_ direction: Int) -> some View {
            let previous = direction < 0
            return Button {
                page += direction
                AccessibilityNotification.Announcement(pagePosition).post()
            } label: {
                Image(systemName: previous ? "chevron.backward" : "chevron.forward")
                    .font(.caption.weight(.semibold))
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .accessibilityLabel(Text(previous ? "fairnessChartPreviousPage" : "fairnessChartNextPage"))
            .accessibilityValue(Text(verbatim: pagePosition))
            .accessibilityIdentifier("\(identifier).\(previous ? "previous" : "next")")
        }
    }

    @ViewBuilder private func counts(_ value: FairnessCounts?) -> some View {
        if let value {
            metric(measureLabel("total"), value.total)
            metric(measureLabel("weekend"), value.weekend)
            metric(measureLabel("holiday"), value.holiday)
            if let hours = value.hours { metric(measureLabel("hours"), hours) }
            if let night = value.night { metric(measureLabel("night"), night) }
            if let late = value.lateFinish { metric(measureLabel("lateFinish"), late) }
            if let home = value.home { metric(measureLabel("home"), home) }
            if let backup = value.backup { metric(measureLabel("backup"), backup) }
            ForEach((value.byBurden ?? [:]).keys.sorted(), id: \.self) { key in
                metric(Text(verbatim: key), value.byBurden?[key] ?? 0)
            }
        } else { Text("fairnessNoData").font(.footnote) }
    }

    @ViewBuilder private func compareContent(_ data: CompareData) -> some View {
        compareOverviewLayout {
            compareOverviewCard(title: "compareProposal", metrics: model.proposal?.metrics,
                                identifier: "compare.overview.proposal", generated: true)
            compareOverviewCard(title: "compareReal", metrics: data.metrics,
                                identifier: "compare.overview.recorded", generated: false)
        }
        if let proposed = model.proposal, let recorded = data.metrics {
            SetupCard(identifier: "compare.differences") {
                SetupHeading(Text("compareOverviewDifferences"))
                compareDifference("compareEmpty", proposed.metrics.empty, recorded.empty, id: "empty")
                Divider()
                compareDifference("compareStrictCost", proposed.metrics.strictCost, recorded.strictCost, id: "strictCost")
                Divider()
                compareDifference("compareShortestGap", proposed.metrics.shortestGapDays, recorded.shortestGapDays, id: "gap")
                metric(Text("compareChangedCalls"), Double(proposed.changes.count))
                SetupHint(Text("compareOverviewNoVerdict"))
            }
        }
        SetupCard(identifier: "compare.summary") {
            SetupHeading(Text("compareOverviewReview"))
            SetupHint(Text("compareCaveat"))
            if data.eligible {
                Text(LocalizedStringKey(data.imported ? "compareImported" : "comparePublished")).font(.headline)
                if let label = data.revisionLabel { Text(verbatim: label) }
                Button {
                    if session.pro.allows(.generate) { model.generate() } else { paywall = true }
                } label: { Text("compareGenerate") }
                    .buttonStyle(SetupButtonStyle(kind: .primary))
                    .disabled(!model.canGenerate || confirm)
                    .accessibilityIdentifier("compare.generate")
                if SolveLease.shared.isBusy && !model.isSolving { SetupHint(Text("compareBusy")) }
            } else { SetupHint(Text("compareRequiresPublished")) }
        }
        if let real = data.metrics {
            SetupCard(identifier: "compare.real") {
                SetupHeading(Text("compareReal"))
                metrics(real, grades: data.grades, identifier: "compare.real")
            }
        }
        if let proposed = model.proposal {
            SetupCard(identifier: "compare.proposal") {
                SetupHeading(Text("compareProposal"))
                Text(LocalizedStringKey(proposed.status == "optimal" ? "compareOptimal" : "compareTimeLimit")).font(.footnote)
                metrics(proposed.metrics, grades: data.grades, identifier: "compare.proposal")
                metric(Text("compareChangedCalls"), Double(proposed.changes.count))
                Button {
                    confirmedId = model.proposalId
                    confirm = true
                } label: { Text("compareUseDraft") }
                    .buttonStyle(SetupButtonStyle(kind: .primary))
                    .disabled(!model.canApply)
                    .accessibilityIdentifier("compare.useDraft")
                    .id("compare.useDraft")
            }
            .id("compare.proposal")
        }
    }

    private var compareOverviewLayout: AnyLayout {
        dynamicTypeSize >= .xxxLarge
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: Tokens.Spacing.base * 3))
            : AnyLayout(HStackLayout(alignment: .top, spacing: Tokens.Spacing.base * 3))
    }

    private func compareOverviewCard(title: LocalizedStringKey, metrics: CompareMetrics?,
                                     identifier: String, generated: Bool) -> some View {
        SetupCard(identifier: identifier) {
            Image(systemName: generated ? "sparkles" : "calendar")
                .font(.title2).foregroundStyle(Color("HomeOnHighlight"))
                .frame(width: 44, height: 44)
                .background(Color("HomeHighlight"), in: Circle())
                .accessibilityHidden(true)
            SetupHeading(Text(title))
            Text(verbatim: model.month).font(.subheadline).monospacedDigit()
            if let metrics {
                metric(Text("compareEmpty"), metrics.empty, identifier: "\(identifier).empty")
                metric(Text("compareStrictCost"), metrics.strictCost, identifier: "\(identifier).strictCost")
            } else {
                Text(LocalizedStringKey(generated ? "compareOverviewNotGenerated" : "compareRequiresPublished"))
                    .font(.footnote)
            }
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
    }

    private func compareDifference(_ title: LocalizedStringKey, _ generated: Double?,
                                   _ recorded: Double?, id: String) -> some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
            Text(title).font(.headline)
            compareOverviewLayout {
                compareDifferenceValue("compareProposal", measure: title, value: generated, id: "\(id).proposal")
                compareDifferenceValue("compareReal", measure: title, value: recorded, id: "\(id).recorded")
            }
        }
    }

    private func compareDifferenceValue(_ title: LocalizedStringKey, measure: LocalizedStringKey,
                                        value: Double?, id: String) -> some View {
        let displayValue = value.map { Text(verbatim: number($0)) } ?? Text("compareNoGap")
        return VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
            Text(title).font(.caption).foregroundStyle(Color("Muted"))
            if value != nil {
                displayValue.font(.title2.weight(.semibold)).monospacedDigit()
            } else {
                displayValue.font(.footnote)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
        .accessibilityLabel(Text("\(Text(measure)), \(Text(title)), \(displayValue)"))
        .accessibilityIdentifier("compare.differences.\(id).value")
    }

    @ViewBuilder private func metrics(_ data: CompareMetrics, grades: [InsightName], identifier: String) -> some View {
        metric(Text("compareEmpty"), data.empty)
        metric(Text("compareStrictCost"), data.strictCost, identifier: "\(identifier).strictCost")
        if let gap = data.shortestGapDays { metric(Text("compareShortestGap"), gap) }
        else { Text("compareNoGap").font(.footnote) }
        ranges(data.callsRange, title: measureLabel("total"), grades: grades, identifier: "\(identifier).callsRange")
        ranges(data.weekendsRange, title: measureLabel("weekend"), grades: grades, identifier: "\(identifier).weekendsRange")
        ranges(data.nightsRange, title: measureLabel("night"), grades: grades, identifier: "\(identifier).nightsRange")
        ranges(data.lateFinishRange, title: measureLabel("lateFinish"), grades: grades, identifier: "\(identifier).lateFinishRange")
        ranges(data.homeRange, title: measureLabel("home"), grades: grades, identifier: "\(identifier).homeRange")
        ranges(data.backupRange, title: measureLabel("backup"), grades: grades, identifier: "\(identifier).backupRange")
        ranges(data.burdenRanges, title: Text("fairnessBurden"), grades: [], identifier: "\(identifier).burdenRanges")
        DisclosureGroup {
            if data.breaksByRule.isEmpty { Text("compareNoBreaks") }
            ForEach(data.breaksByRule.keys.sorted(), id: \.self) { metric(Text(verbatim: $0), data.breaksByRule[$0] ?? 0) }
            Text("compareBalanceGap").font(.headline)
            ForEach(data.balanceGap.keys.sorted(), id: \.self) { metric(Text(verbatim: $0), data.balanceGap[$0] ?? 0) }
        } label: { Text("compareRuleDetails") }
    }

    @ViewBuilder private func ranges(_ values: [String: [Double]], title: Text, grades: [InsightName],
                                    identifier: String) -> some View {
        if !values.isEmpty {
            title.font(.headline).accessibilityIdentifier("\(identifier).title")
            ForEach(values.keys.sorted(), id: \.self) { key in
                VStack(alignment: .leading) {
                    Text(verbatim: grades.first { $0.id == key }?.name ?? key)
                        .accessibilityIdentifier("\(identifier).\(key).label")
                    Text(verbatim: (values[key] ?? []).map(number).joined(separator: "–")).monospacedDigit()
                        .accessibilityIdentifier("\(identifier).\(key).value")
                }.accessibilityElement(children: .combine)
            }
        }
    }

    private func metric(_ label: Text, _ value: Double, identifier: String? = nil) -> some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
            label.foregroundStyle(Color("Muted"))
                .modifier(OptionalIdentifier(identifier: identifier.map { "\($0).label" }))
            Text(verbatim: number(value)).monospacedDigit()
                .modifier(OptionalIdentifier(identifier: identifier.map { "\($0).value" }))
        }
        .accessibilityElement(children: .combine)
    }

    private func number(_ value: Double) -> String {
        value.formatted(.number.precision(.fractionLength(0...2)))
    }

    private func measureLabel(_ id: String) -> Text {
        if id.hasPrefix("burden:") { return Text(verbatim: String(id.dropFirst(7))) }
        return Text(LocalizedStringKey("fairnessMeasure_" + id))
    }
}
