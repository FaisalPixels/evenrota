// Setup step 5 (the web's RulesStep.tsx): the grouped rules editor with
// Hard / Strict / Soft / Off, weights, per-rule parameters, Preset source
// notes, and Reset to Preset. Every edit is one core operation. Grade lists
// go through gradeSelection, so the "exactly the resident Grades means the
// key is omitted" rule stays in TypeScript.
import SwiftUI

struct RulesStepView: View {
    let dept: DepartmentSnapshot
    let model: SetupModel
    let state: Data
    @State private var catalogue: [RuleCatalogEntry] = []
    @State private var resetOpen = false

    static let groups: [(label: LocalizedStringResource, rows: [String])] = [
        (.setupRulesGroupProtected, ["orDay", "academicDay", "academicPostCall", "clinicPostCall"]),
        (.setupRulesGroupRest, ["callGap", "minRest", "maxContinuousHours", "spacing", "weeklyHours", "noQuickReturn", "postCallOff"]),
        (.setupRulesGroupRuns, ["maxConsecutiveNights", "maxConsecutiveLongShifts", "maxConsecutiveDays", "rollingHours", "dayOffPer7", "maxShiftLength"]),
        (.setupRulesGroupLimits, ["maxCallsPerMonth", "maxWeekendsPerMonth"]),
        (.setupRulesGroupBlocks, ["nightFloatBlock", "nightFloatRest", "cycleBlock", "cycleRest", "cycleRhythm", "weekendBlock"]),
        (.setupRulesGroupFairness, ["fairness", "balance", "preferences", "fallbackGrade", "holidayEquity"]),
    ]

    private var catalogued: [String: RuleCatalogEntry] {
        Dictionary(uniqueKeysWithValues: catalogue.map { ($0.id, $0) })
    }

    private var showCallout: Bool {
        dept.presetId == "saudi-scfhs" && dept.rules["academicPostCall"]?.strength == "strict"
    }

    var body: some View {
        // The reader drives the step's own ScrollView (SetupScreen owns it),
        // so the Saudi callout's link jumps to the rule's row, as the web's
        // anchor does.
        ScrollViewReader { proxy in
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
                SetupCard(identifier: "setup.rules") {
                    HStack {
                        SetupHeading(Text(.setupRulesHeading))
                        Spacer(minLength: Tokens.Spacing.base * 2)
                        Button {
                            resetOpen = true
                        } label: {
                            Text(.setupRulesReset)
                        }
                        .buttonStyle(SetupButtonStyle())
                        .accessibilityIdentifier("setup.rules.reset")
                    }
                    if showCallout {
                        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
                            HStack(alignment: .firstTextBaseline, spacing: Tokens.Spacing.base * 2) {
                                Image(systemName: "exclamationmark.triangle")
                                    .foregroundStyle(Color("Hard"))
                                    .accessibilityHidden(true)
                                Text(.setupRulesSaudiCallout)
                                    .font(.system(Tokens.TextStyle.sm))
                                    .foregroundStyle(Color("Text"))
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                            .accessibilityElement(children: .combine)
                            .accessibilityIdentifier("setup.rules.saudiCallout")
                            Button {
                                withAnimation {
                                    proxy.scrollTo("rule-academicPostCall", anchor: .top)
                                }
                            } label: {
                                Text(verbatim: catalogued["academicPostCall"]?.title ?? "academicPostCall")
                                    .font(.system(Tokens.TextStyle.sm, weight: .medium))
                            }
                            .accessibilityIdentifier("setup.rules.saudiCallout.link")
                        }
                    }
                    ForEach(Self.groups, id: \.label.key) { group in
                        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) {
                            SetupHeading(Text(group.label))
                            ForEach(visibleRows(group.rows), id: \.self) { id in
                                RuleRow(id: id, title: rowTitle(id), description: rowDescription(id), dept: dept, model: model)
                                    .id("rule-\(id)")
                            }
                        }
                    }
                }
                RulePacksSection(dept: dept, model: model, state: state, titles: rowTitlesById)
            }
        }
        .task {
            if catalogue.isEmpty {
                catalogue = (try? await model.core.rulesCatalog()) ?? []
            }
        }
        .alert(Text(.setupRulesResetTitle), isPresented: $resetOpen) {
            Button(role: .destructive) {
                let core = model.core
                let id = dept.id
                model.send { state in try await core.resetRulesToPreset(state, id) }
            } label: {
                Text(.setupRulesResetConfirm)
            }
            .accessibilityIdentifier("setup.rules.reset.confirm")
            Button(role: .cancel) {} label: { Text(.setupDoctorCancel) }
        } message: {
            Text(.setupRulesResetPrompt(SetupWords.preset(dept.presetId)))
        }
    }

    /// The group's rows that exist: the catalogue's configurable rules, plus fairness
    /// and maxContinuousHours. Structural rules never appear.
    private func visibleRows(_ rows: [String]) -> [String] {
        rows.filter { $0 == "fairness" || $0 == "maxContinuousHours" || catalogued[$0] != nil }
    }

    private func rowTitle(_ id: String) -> String {
        if id == "fairness" { return String(localized: .rulesFairnessTitle) }
        if id == "maxContinuousHours" { return String(localized: .rulesMaxContinuousHoursTitle) }
        return catalogued[id]?.title ?? id
    }

    /// Display titles by rule id for the packs preview, which groups its
    /// changed rows by rule exactly as this step names them.
    private var rowTitlesById: [String: String] {
        var titles = catalogued.mapValues { $0.title }
        titles["fairness"] = String(localized: .rulesFairnessTitle)
        titles["maxContinuousHours"] = String(localized: .rulesMaxContinuousHoursTitle)
        return titles
    }

    private func rowDescription(_ id: String) -> String {
        if id == "fairness" { return String(localized: .rulesFairnessDescription) }
        if id == "maxContinuousHours" { return String(localized: .rulesMaxContinuousHoursDescription) }
        return catalogued[id]?.description ?? ""
    }
}

/// One rule's row: title, description, source note, Strength, Weight and the
/// row's parameters.
struct RuleRow: View {
    let id: String
    let title: String
    let description: String
    let dept: DepartmentSnapshot
    let model: SetupModel

    private var isShiftRule: Bool { ["maxConsecutiveNights", "maxConsecutiveLongShifts", "maxConsecutiveDays", "noQuickReturn", "postCallOff", "rollingHours", "dayOffPer7", "maxShiftLength"].contains(id) }
    private var rule: DepartmentSnapshot.Rule? { dept.rules[id] }
    private var isCycleRule: Bool { ["cycleBlock", "cycleRest", "cycleRhythm"].contains(id) }
    private var isFairness: Bool { id == "fairness" }
    private var isContinuous: Bool { id == "maxContinuousHours" }

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
            Text(verbatim: title)
                .font(.system(Tokens.TextStyle.base, weight: .semibold))
                .foregroundStyle(Color("Text"))
                .frame(maxWidth: .infinity, alignment: .leading)
            if !description.isEmpty {
                SetupHint(Text(verbatim: description))
            }
            sourceNote
            if !isContinuous {
                strengthRow
            }
            params
        }
        .padding(Tokens.Spacing.base * 3)
        .frame(maxWidth: .infinity, alignment: .leading)
        .overlay(RoundedRectangle(cornerRadius: Tokens.Radius.lg).strokeBorder(Color("Line")))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("setup.rule.\(id)")
    }

    @ViewBuilder private var sourceNote: some View {
        if let source = isContinuous ? rule?.source : isFairness ? nil : rule?.source, !source.isEmpty {
            HStack(spacing: Tokens.Spacing.base * 2) {
                if source.hasPrefix("Unconfirmed") || source.hasPrefix("Reported") {
                    Text(.setupRulesUnconfirmed)
                        .font(.system(Tokens.TextStyle.sm, weight: .semibold))
                        .foregroundStyle(Color("Hard"))
                }
                Text(verbatim: source)
                    .font(.system(Tokens.TextStyle.sm))
                    .foregroundStyle(Color("Muted"))
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    @ViewBuilder private var strengthRow: some View {
        let strengths = isFairness ? ["soft", "off"] : ["hard", "strict", "soft", "off"]
        SetupPicker(label: String(localized: .setupRulesStrength), selection: Binding(
            get: { rule?.strength ?? (isFairness || id == "cycleRhythm" ? "soft" : isShiftRule ? "off" : "strict") },
            set: { patch(.object([("strength", .string($0))])) }
        ), options: strengths.map { ($0, strengthName($0)) }, identifier: "setup.rule.\(id).strength")
        if let strength = rule?.strength {
            SetupHint(Text(verbatim: strengthExplain(strength)))
        }
        if !isFairness {
            RuleNumberField(label: String(localized: .setupRulesWeight), value: rule?.weight ?? (isShiftRule ? 300 : isCycleRule ? (id == "cycleRhythm" ? 60 : 300) : nil),
                            hint: String(localized: .setupRulesWeightNote),
                            identifier: "setup.rule.\(id).weight", minimum: isShiftRule ? 0 : nil) { n in
                // The web writes 0 for an empty weight field.
                patch(.object([("weight", SetupNumber.json(n ?? 0))]))
            }
        }
    }

    private func strengthName(_ strength: String) -> String {
        switch strength {
        case "hard": String(localized: .setupRulesStrengthHard)
        case "strict": String(localized: .setupRulesStrengthStrict)
        case "soft": String(localized: .setupRulesStrengthSoft)
        default: String(localized: .setupRulesStrengthOff)
        }
    }

    private func strengthExplain(_ strength: String) -> String {
        switch strength {
        case "hard": String(localized: .setupRulesStrengthExplainHard)
        case "strict": String(localized: .setupRulesStrengthExplainStrict)
        case "soft": String(localized: .setupRulesStrengthExplainSoft)
        default: String(localized: .setupRulesStrengthExplainOff)
        }
    }

    private func patch(_ change: JSONInput) {
        let core = model.core
        let deptId = dept.id
        let ruleId = id
        model.send("rule.\(ruleId)") { state in try await core.patchRule(state, deptId, id: ruleId, change: change) }
    }

    // MARK: Parameters

    @ViewBuilder private var params: some View {
        switch id {
        case "callGap":
            RuleNumberField(label: String(localized: .setupRulesCallGapMinDays), value: rule?.minDays,
                            hint: String(localized: .setupRulesCallGapHint),
                            identifier: "setup.rule.callGap.minDays") { n in patch(.object([("minDays", SetupNumber.json(n ?? 3))])) }
        case "minRest":
            RuleNumberField(label: String(localized: .setupRulesMinRestHours), value: rule?.hours,
                            identifier: "setup.rule.minRest.hours") { n in patch(.object([("hours", SetupNumber.json(n ?? 0))])) }
        case "spacing":
            RuleNumberField(label: String(localized: .setupRulesSpacingPreferredGapDays), value: rule?.preferredGapDays,
                            identifier: "setup.rule.spacing.preferredGapDays") { n in patch(.object([("preferredGapDays", SetupNumber.json(n ?? 4))])) }
        case "weeklyHours":
            RuleNumberField(label: String(localized: .setupRulesWeeklyHoursMaxAverage), value: rule?.maxAverage,
                            identifier: "setup.rule.weeklyHours.maxAverage",
                            shortTitle: String(localized: .setupDepartmentSessionHoursShort)) { n in patch(.object([("maxAverage", SetupNumber.json(n ?? 80))])) }
            RuleNumberField(label: String(localized: .setupRulesWeeklyHoursWindowDays), value: rule?.windowDays,
                            identifier: "setup.rule.weeklyHours.windowDays") { n in patch(.object([("windowDays", SetupNumber.json(n ?? 28))])) }
        case "maxConsecutiveNights":
            shiftNumber(.setupRulesNightsMax, value: rule?.max ?? 4, key: "max", whole: true)
            RuleNumberField(label: String(localized: .setupRulesNightsRest), value: rule == nil ? 46 : rule?.restHoursAfter, optional: true,
                            hint: String(localized: .setupRulesNightsRestHint), identifier: "setup.rule.\(id).restHoursAfter", positive: true) { n in patch(.object([("restHoursAfter", n.map(SetupNumber.json) ?? .null)])) }
        case "maxConsecutiveLongShifts":
            shiftNumber(.setupRulesLongMax, value: rule?.max ?? 4, key: "max", whole: true)
            shiftNumber(.setupRulesLongThreshold, value: rule?.longShiftHours ?? 10, key: "longShiftHours")
            SetupHint(Text(.setupRulesLongHint))
        case "maxConsecutiveDays":
            shiftNumber(.setupRulesDaysMax, value: rule?.max ?? 7, key: "max", whole: true)
        case "noQuickReturn":
            shiftNumber(.setupRulesQuickHours, value: rule?.hours ?? 16, key: "hours")
        case "rollingHours":
            shiftNumber(.setupRulesRollingMax, value: rule?.max ?? 72, key: "max")
            RuleNumberField(label: String(localized: .setupRulesRollingWindow), value: rule?.windowHours ?? 168,
                            hint: String(localized: .setupRulesRollingHint), identifier: "setup.rule.\(id).windowHours", minimum: 24, multiple: 24) { n in patch(.object([("windowHours", SetupNumber.json(n!))])) }
        case "dayOffPer7":
            SetupPicker(label: String(localized: .setupRulesDayOffMode), selection: Binding(get: { rule?.mode ?? "each-7" }, set: { patch(.object([("mode", .string($0))])) }), options: [("each-7", String(localized: .setupRulesDayOffEach)), ("average-28", String(localized: .setupRulesDayOffAverage))], identifier: "setup.rule.dayOffPer7.mode")
            SetupHint(Text(.setupRulesDayOffHint))
        case "maxCallsPerMonth":
            SetupHint(Text(.setupRulesMaxCallsHint))
            RuleNumberField(label: String(localized: .setupRulesMaxCallsDefault), value: rule?.defaultLimit, optional: true,
                            identifier: "setup.rule.maxCallsPerMonth.default") { n in
                patch(.object([("default", n.map(SetupNumber.json) ?? .null)]))
            }
            ForEach(dept.grades) { grade in
                RuleNumberField(label: String(localized: .setupRulesMaxCallsByGrade(grade.name)),
                                value: rule?.byGrade?[grade.id], optional: true,
                                identifier: "setup.rule.maxCallsPerMonth.grade.\(grade.id)") { n in
                    setGradeEntry(rule: "maxCallsPerMonth", gradeId: grade.id, value: n)
                }
            }
            ForEach(["1", "2", "3", "4", "5"], id: \.self) { key in
                RuleNumberField(label: String(localized: .setupRulesTrainingKey(key)),
                                value: rule?.byTrainingLevel?[key], optional: true,
                                identifier: "setup.rule.maxCallsPerMonth.level.\(key)") { n in
                    setTrainingLevelEntry(key: key, value: n)
                }
            }
        case "maxWeekendsPerMonth":
            RuleNumberField(label: String(localized: .setupRulesMaxWeekendsDefault), value: rule?.defaultLimit, optional: true,
                            identifier: "setup.rule.maxWeekendsPerMonth.default") { n in
                patch(.object([("default", n.map(SetupNumber.json) ?? .null)]))
            }
            ForEach(dept.grades) { grade in
                RuleNumberField(label: String(localized: .setupRulesMaxWeekendsByGrade(grade.name)),
                                value: rule?.byGrade?[grade.id], optional: true,
                                identifier: "setup.rule.maxWeekendsPerMonth.grade.\(grade.id)") { n in
                    setGradeEntry(rule: "maxWeekendsPerMonth", gradeId: grade.id, value: n)
                }
            }
        case "orDay":
            SetupHint(Text(.setupRulesGradesHint))
            RuleGradeList(grades: dept.grades, selected: rule?.gradeIds, model: model, deptId: dept.id, ruleId: id, identifier: "setup.rule.orDay")
        case "clinicPostCall":
            SetupToggle(on: Binding(
                get: { rule?.parts?.contains("am") ?? false },
                set: { setClinicPart(part: "am", on: $0) }
            ), identifier: "setup.rule.clinicPostCall.am") {
                Text(.setupRulesClinicPartsAm)
            }
            SetupToggle(on: Binding(
                get: { rule?.parts?.contains("pm") ?? false },
                set: { setClinicPart(part: "pm", on: $0) }
            ), identifier: "setup.rule.clinicPostCall.pm") {
                Text(.setupRulesClinicPartsPm)
            }
            SetupHint(Text(.setupRulesGradesHint))
            RuleGradeList(grades: dept.grades, selected: rule?.gradeIds, model: model, deptId: dept.id, ruleId: id, identifier: "setup.rule.clinicPostCall")
        case "fairness":
            SetupToggle(on: Binding(
                get: { rule?.carryOver ?? false },
                set: { patch(.object([("carryOver", .bool($0))])) }
            ), identifier: "setup.rule.fairness.carryOver") {
                Text(.setupRulesFairnessCarryOver)
            }
            RuleNumberField(label: String(localized: .setupRulesFairnessTotal), value: rule?.total,
                            identifier: "setup.rule.fairness.total") { n in patch(.object([("total", SetupNumber.json(n ?? 0))])) }
            RuleNumberField(label: String(localized: .setupRulesFairnessWeekend), value: rule?.weekend,
                            identifier: "setup.rule.fairness.weekend") { n in patch(.object([("weekend", SetupNumber.json(n ?? 0))])) }
            RuleNumberField(label: String(localized: .setupRulesFairnessHoliday), value: rule?.holiday,
                            identifier: "setup.rule.fairness.holiday") { n in patch(.object([("holiday", SetupNumber.json(n ?? 0))])) }
            // The 221 measure weights (plan 221): optional, so an empty field
            // removes the key and a typed zero keeps it as presence.
            ForEach([("night", LocalizedStringResource.setupRulesFairnessNight),
                     ("lateFinish", LocalizedStringResource.setupRulesFairnessLateFinish),
                     ("home", LocalizedStringResource.setupRulesFairnessHome),
                     ("backup", LocalizedStringResource.setupRulesFairnessBackup)], id: \.0) { key, label in
                RuleNumberField(label: String(localized: label), value: rule?.value(forMeasure: key), optional: true,
                                identifier: "setup.rule.fairness.\(key)") { n in
                    patch(.object([(key, n.map(SetupNumber.json) ?? .null)]))
                }
            }
            FairnessLateFinishSection(dept: dept, model: model)
            SetupPicker(label: String(localized: .setupRulesFairnessWeekendUnit), selection: Binding(
                get: { rule?.weekendUnit ?? "episodes" },
                set: { unit in patch(.object([("weekendUnit", unit == "episodes" ? .null : .string(unit))])) }
            ), options: [
                ("episodes", String(localized: .setupRulesFairnessWeekendUnitEpisodes)),
                ("days", String(localized: .setupRulesFairnessWeekendUnitDays)),
                ("hours", String(localized: .setupRulesFairnessWeekendUnitHours)),
            ], identifier: "setup.rule.fairness.weekendUnit")
            SetupHint(Text(.setupRulesFairnessWeekendUnitHint))
            FairnessBurdenWeightsSection(dept: dept, model: model)
        case "maxContinuousHours":
            RuleNumberField(label: String(localized: .setupRulesMaxContinuousHours), value: rule?.hours,
                            identifier: "setup.rule.maxContinuousHours.hours") { n in patch(.object([("hours", SetupNumber.json(n ?? 24))])) }
            SetupHint(Text(.setupRulesMaxContinuousHoursNote))
        default:
            EmptyView()
        }
    }

    private func shiftNumber(_ label: LocalizedStringResource, value: Double?, key: String, whole: Bool = false) -> some View {
        RuleNumberField(label: String(localized: label), value: value, identifier: "setup.rule.\(id).\(key)", minimum: whole ? 1 : nil, positive: !whole, whole: whole) { n in patch(.object([(key, SetupNumber.json(n!))])) }
    }

    private func setGradeEntry(rule: String, gradeId: String, value: Double?) {
        let core = model.core
        let deptId = dept.id
        model.send("rule.\(rule).\(gradeId)") { state in
            try await core.setRuleGradeLimit(state, deptId, rule: rule, gradeId: gradeId, value: value)
        }
    }

    private func setTrainingLevelEntry(key: String, value: Double?) {
        let core = model.core
        let deptId = dept.id
        model.send("rule.maxCallsPerMonth.level.\(key)") { state in
            try await core.setTrainingLevelLimit(state, deptId, key: key, value: value)
        }
    }

    private func setClinicPart(part: String, on: Bool) {
        let core = model.core
        let deptId = dept.id
        model.send { state in try await core.setClinicPostCallPart(state, deptId, part: part, on: on) }
    }
}

/// A rule's number: required (an empty field commits nothing, so it can be
/// cleared for retyping) or optional (empty commits the removal at once), as
/// the web's NumberInput.
struct RuleNumberField: View {
    let label: String
    var value: Double?
    var optional = false
    var hint: String?
    var identifier: String
    /// A short built-in field title; the full visible label and VoiceOver name stay unchanged.
    var shortTitle: String?
    var minimum: Double?
    var positive = false
    var whole = false
    var multiple: Double?
    var commit: (Double?) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
            SetupTextField(label: label, value: value.map(SetupNumber.text) ?? "", identifier: identifier,
                           keyboard: .decimalPad, shortTitle: shortTitle) { raw in
                if raw.isEmpty {
                    if optional { commit(nil) }
                } else if let n = Double(NumberText.number(raw)), n.isFinite,
                          minimum.map({ n >= $0 }) ?? true,
                          !positive || n > 0,
                          !whole || (n.rounded() == n && n <= 9007199254740991),
                          multiple.map({ n.truncatingRemainder(dividingBy: $0) == 0 }) ?? true {
                    commit(n)
                }
            }
            if let hint {
                SetupHint(Text(verbatim: hint))
            }
        }
    }
}

/// The Rule-packs section of the Rules step (plan 222b): pack cards with
/// source links, a preview sheet with an explicit Apply, and the provenance
/// line. Packs never apply themselves; every write is one shared-core
/// operation, and every string comes from the String Catalog.
struct RulePacksSection: View {
    let dept: DepartmentSnapshot
    let model: SetupModel
    let state: Data
    let titles: [String: String]
    @State private var packs: [RulePackCard] = []
    @State private var preview: PackPreviewTarget?
    @State private var appliedLabels: [String: String] = [:]

    var body: some View {
        SetupCard(identifier: "setup.rules.packs") {
            SetupHeading(Text(.setupRulesPackHeading))
            SetupHint(Text(.setupRulesPackDescription))
            ForEach(packs, id: \.id) { pack in
                packCard(pack)
            }
            provenance
        }
        .task {
            if packs.isEmpty {
                packs = (try? await model.core.rulePacks()) ?? []
            }
        }
        .task(id: provenanceKey) {
            await loadAppliedLabels()
        }
        .sheet(item: $preview) { target in
            PackPreviewSheet(target: target, deptId: dept.id, model: model, titles: titles)
        }
    }

    static func packName(_ id: String) -> String {
        switch id {
        case "eu-wtd": String(localized: .setupRulesPackNameEuWtd)
        case "eng-tcs": String(localized: .setupRulesPackNameEngTcs)
        case "acgme-general": String(localized: .setupRulesPackNameAcgmeGeneral)
        case "acgme-em": String(localized: .setupRulesPackNameAcgmeEm)
        default: id
        }
    }

    static func kindLabel(_ kind: String) -> String {
        switch kind {
        case "law": String(localized: .setupRulesPackKindLaw)
        case "contract": String(localized: .setupRulesPackKindContract)
        case "recommendation": String(localized: .setupRulesPackKindRecommendation)
        default: kind
        }
    }

    private func packCard(_ pack: RulePackCard) -> some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
            Text(verbatim: Self.packName(pack.id))
                .font(.system(Tokens.TextStyle.base, weight: .semibold))
                .foregroundStyle(Color("Text"))
                .frame(maxWidth: .infinity, alignment: .leading)
            SetupHint(Text(verbatim: "\(pack.jurisdiction) — \(pack.scope)"))
            SetupHint(Text(verbatim:
                "\(String(localized: .setupRulesPackVersion(String(pack.version), pack.published))) — " +
                effectiveLine(pack)
            ))
            if let base = pack.base {
                SetupHint(Text(.setupRulesPackBase(Self.packName(base))))
            }
            if let url = URL(string: pack.sourceUrl) {
                Link(String(localized: .setupRulesPackSource(sourceText(pack))), destination: url)
                    .font(.system(Tokens.TextStyle.sm))
            }
            Button {
                openPreview(pack)
            } label: {
                Text(.setupRulesPackPreview)
            }
            .buttonStyle(SetupButtonStyle())
            .accessibilityIdentifier("setup.rules.pack.preview.\(pack.id)")
        }
        .padding(Tokens.Spacing.base * 3)
        .frame(maxWidth: .infinity, alignment: .leading)
        .overlay(RoundedRectangle(cornerRadius: Tokens.Radius.lg).strokeBorder(Color("Line")))
    }

    private func effectiveLine(_ pack: RulePackCard) -> String {
        if let to = pack.effectiveTo {
            String(localized: .setupRulesPackEffectiveRange(pack.effectiveFrom, to))
        } else {
            String(localized: .setupRulesPackEffectiveFrom(pack.effectiveFrom))
        }
    }

    private func sourceText(_ pack: RulePackCard) -> String {
        if let locator = pack.sourceLocator, !locator.isEmpty {
            "\(pack.sourceTitle) (\(locator))"
        } else {
            pack.sourceTitle
        }
    }

    private func openPreview(_ pack: RulePackCard) {
        let core = model.core
        let doc = state
        let deptId = dept.id
        Task {
            guard let rows = try? await core.rulePackDiff(doc, deptId, packId: pack.id) else { return }
            preview = PackPreviewTarget(pack: pack, rows: rows)
        }
    }

    private var provenanceKey: String {
        guard let pack = dept.rulePack else { return "none" }
        return "\(pack.id)@\(pack.version)"
    }

    /// Provision texts for the applied pack's pending list, so it reads as
    /// words rather than slugs. Falls back to the ids when unreadable.
    private func loadAppliedLabels() async {
        guard let pack = dept.rulePack else { return }
        let rows = (try? await model.core.rulePackDiff(state, dept.id, packId: pack.id)) ?? []
        appliedLabels = Dictionary(uniqueKeysWithValues: rows.map { ($0.provisionId, $0.label) })
    }

    @ViewBuilder private var provenance: some View {
        if let pack = dept.rulePack, let card = packs.first(where: { $0.id == pack.id }) {
            VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
                Text(.setupRulesPackDisclaimer(Self.packName(card.id), "v\(pack.version)", card.published))
                    .font(.system(Tokens.TextStyle.sm))
                    .foregroundStyle(Color("Text"))
                    .fixedSize(horizontal: false, vertical: true)
                if pack.modifiedAt != nil {
                    SetupHint(Text(.setupRulesPackModified))
                }
                if !pack.pending.isEmpty {
                    SetupHint(Text(.setupRulesPackPending))
                    ForEach(pack.pending, id: \.self) { id in
                        Text(verbatim: "\(appliedLabels[id] ?? id) — \(String(localized: .setupRulesPackNotAppliedHint))")
                            .font(.system(Tokens.TextStyle.sm))
                            .foregroundStyle(Color("Muted"))
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            .accessibilityIdentifier("setup.rules.pack.provenance")
        }
    }
}

/// One pack's loaded preview rows, presented as a sheet.
struct PackPreviewTarget: Identifiable {
    let pack: RulePackCard
    let rows: [PackDiffRow]
    var id: String { pack.id }
}

/// The preview sheet: the disclaimer and caution, the changed settings
/// grouped by rule with kind and citation, the provisions the pack does not
/// apply, and the explicit Apply.
struct PackPreviewSheet: View {
    let target: PackPreviewTarget
    let deptId: String
    let model: SetupModel
    let titles: [String: String]
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) {
                Text(.setupRulesPackPreviewTitle(RulePacksSection.packName(target.pack.id)))
                    .font(.system(Tokens.TextStyle.lg, weight: .semibold))
                    .foregroundStyle(Color("Text"))
                Text(.setupRulesPackDisclaimer(
                    RulePacksSection.packName(target.pack.id),
                    "v\(target.pack.version)",
                    target.pack.published
                ))
                .font(.system(Tokens.TextStyle.sm))
                .foregroundStyle(Color("Text"))
                SetupHint(Text(.setupRulesPackCaution))
                Text(.setupRulesPackChanges)
                    .font(.system(Tokens.TextStyle.base, weight: .semibold))
                    .foregroundStyle(Color("Text"))
                ForEach(grouped, id: \.rule) { group in
                    VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
                        Text(verbatim: titles[group.rule] ?? group.rule)
                            .font(.system(Tokens.TextStyle.base, weight: .semibold))
                            .foregroundStyle(Color("Text"))
                        ForEach(group.rows, id: \.provisionId) { row in
                            settingRow(row)
                        }
                    }
                }
                if !skipped.isEmpty {
                    Text(.setupRulesPackNotApplied)
                        .font(.system(Tokens.TextStyle.base, weight: .semibold))
                        .foregroundStyle(Color("Text"))
                    ForEach(skipped, id: \.provisionId) { row in
                        skippedRow(row)
                    }
                }
                HStack {
                    Spacer(minLength: Tokens.Spacing.base * 2)
                    Button(role: .cancel) { dismiss() } label: {
                        Text(.setupDoctorCancel)
                    }
                    .buttonStyle(SetupButtonStyle())
                    .accessibilityIdentifier("setup.rules.pack.preview.cancel")
                    Button {
                        let core = model.core
                        model.send("pack.\(target.pack.id)") { state in
                            try await core.applyRulePack(state, deptId, packId: target.pack.id)
                        }
                        dismiss()
                    } label: {
                        Text(.setupRulesPackApply)
                    }
                    .buttonStyle(SetupButtonStyle(kind: .primary))
                    .accessibilityIdentifier("setup.rules.pack.apply")
                }
            }
            .tint(Color("AccentStrong"))
            .padding(Tokens.Spacing.base * 4)
        }
        .formScreen()
    }

    private var grouped: [(rule: String, rows: [PackDiffRow])] {
        var order: [String] = []
        var groups: [String: [PackDiffRow]] = [:]
        for row in target.rows where row.rowKind == "setting" {
            let key = row.rule ?? ""
            if groups[key] == nil { order.append(key) }
            groups[key, default: []].append(row)
        }
        return order.map { ($0, groups[$0] ?? []) }
    }

    private var skipped: [PackDiffRow] {
        target.rows.filter { $0.rowKind != "setting" }
    }

    private func settingRow(_ row: PackDiffRow) -> some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
            Text(verbatim: "\(RulePacksSection.kindLabel(row.kind)) · \(row.status == "alreadySet" ? String(localized: .setupRulesPackAlreadySet) : String(localized: .setupRulesPackChanged))")
                .font(.system(Tokens.TextStyle.sm, weight: .semibold))
                .foregroundStyle(Color("Muted"))
            Text(verbatim: row.label)
                .font(.system(Tokens.TextStyle.sm))
                .foregroundStyle(Color("Text"))
                .fixedSize(horizontal: false, vertical: true)
            // Two lines rather than a text arrow, which never mirrors right to left.
            Text(verbatim: "\(String(localized: .setupRulesPackCurrent)): \(row.currentText)")
                .font(.system(Tokens.TextStyle.sm))
                .foregroundStyle(Color("Muted"))
                .fixedSize(horizontal: false, vertical: true)
            Text(verbatim: "\(String(localized: .setupRulesPackPackValue)): \(row.packText)")
                .font(.system(Tokens.TextStyle.sm))
                .foregroundStyle(Color("Text"))
                .fixedSize(horizontal: false, vertical: true)
            if let note = row.note, !note.isEmpty {
                SetupHint(Text(verbatim: note))
            }
            citationLink(row)
        }
    }

    private func skippedRow(_ row: PackDiffRow) -> some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
            Text(verbatim: "\(RulePacksSection.kindLabel(row.kind)) · \(String(localized: .setupRulesPackNotAppliedHint))")
                .font(.system(Tokens.TextStyle.sm, weight: .semibold))
                .foregroundStyle(Color("Muted"))
            Text(verbatim: row.label)
                .font(.system(Tokens.TextStyle.sm))
                .foregroundStyle(Color("Text"))
                .fixedSize(horizontal: false, vertical: true)
            if let reason = row.reason, !reason.isEmpty {
                SetupHint(Text(verbatim: reason))
            }
            citationLink(row)
        }
    }

    @ViewBuilder private func citationLink(_ row: PackDiffRow) -> some View {
        if let url = URL(string: row.citationUrl) {
            if let locator = row.citationLocator, !locator.isEmpty {
                Link("\(row.citationTitle) (\(locator))", destination: url)
                    .font(.system(Tokens.TextStyle.sm))
            } else {
                Link(row.citationTitle, destination: url)
                    .font(.system(Tokens.TextStyle.sm))
            }
        }
    }
}

/// A rule's Grade checkboxes; blank (the key omitted) means every resident Grade.
struct RuleGradeList: View {
    let grades: [DepartmentSnapshot.Grade]
    var selected: [String]?
    let model: SetupModel
    let deptId: String
    let ruleId: String
    var identifier: String

    private var effective: [String] { selected ?? grades.filter(\.isResident).map(\.id) }

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 1.5) {
            ForEach(grades) { grade in
                SetupToggle(on: Binding(
                    get: { effective.contains(grade.id) },
                    set: { toggle(gradeId: grade.id, on: $0) }
                ), identifier: "\(identifier).\(grade.id)") {
                    Text(verbatim: grade.name)
                }
            }
        }
    }

    private func toggle(gradeId: String, on: Bool) {
        let core = model.core
        let gradeTuples = grades.map { (id: $0.id, name: $0.name, isResident: $0.isResident) }
        Task {
            let next: [String]?
            do {
                next = try await core.gradeSelection(grades: gradeTuples, selected: selected, gradeId: gradeId, on: on)
            } catch {
                return
            }
            // Nil means exactly the resident Grades: the key is omitted.
            let gradeIds: JSONInput = next.map(JSONInput.strings) ?? .null
            model.send { state in
                try await core.patchRule(state, deptId, id: ruleId, change: .object([("gradeIds", gradeIds)]))
            }
        }
    }
}

/// The department's late-finish threshold (plan 221): a toggle plus a time
/// picker. Every write is the shared operation, so Swift holds no arithmetic
/// (§44); Q2 keeps one department-level clock, never per-Slot thresholds.
private struct FairnessLateFinishSection: View {
    let dept: DepartmentSnapshot
    let model: SetupModel

    private func commit(_ value: String?) {
        let id = dept.id
        model.send("rule.fairness.lateFinishAfter") { state in
            try await model.core.setLateFinishAfter(state, id, value: value)
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
            SetupToggle(on: Binding(
                get: { dept.lateFinishAfter != nil },
                set: { commit($0 ? "18:00" : nil) }
            ), identifier: "setup.rule.fairness.lateFinishAfter") {
                Text(.setupRulesFairnessLateFinishAfter)
            }
            if dept.lateFinishAfter != nil {
                DatePicker(selection: Binding(
                    get: { SetupTime.date(dept.lateFinishAfter ?? "18:00") },
                    set: { commit(SetupTime.hhmm($0)) }
                ), displayedComponents: .hourAndMinute) {
                    Text(.setupRulesFairnessLateFinishAfter)
                }
                .labelsHidden()
                .accessibilityLabel(Text(.setupRulesFairnessLateFinishAfter))
                .accessibilityIdentifier("setup.rule.fairness.lateFinishAfter.time")
            }
            SetupHint(Text(.setupRulesFairnessLateFinishAfterHint))
        }
    }
}

/// The fairness group's burden-class weight list (plan 221, Q3): one price
/// per class, every write through the shared setBurdenWeight operation, so
/// the stored key order matches the web's exactly. A blank or duplicate name
/// is refused and writes nothing.
private struct FairnessBurdenWeightsSection: View {
    let dept: DepartmentSnapshot
    let model: SetupModel
    @State private var name = ""
    @State private var refused = false
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    /// The class rows and the add row stack at accessibility sizes, exactly
    /// as 220b's call-type pickers do (DECISIONS §82): side by side, the
    /// class name and the Remove button are squeezed to widths their text
    /// clips in at the audit's Dynamic Type probe. AnyLayout keeps the same
    /// accessibility nodes across the size change.
    private var rowLayout: AnyLayout {
        dynamicTypeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: Tokens.Spacing.base * 2))
            : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: Tokens.Spacing.base * 3))
    }

    /// Display order is alphabetical; the stored order is decided by the
    /// shared operation alone, never by this list.
    private var weights: [(name: String, weight: Double)] {
        (dept.rules["fairness"]?.burdenWeights ?? [:])
            .map { (name: $0.key, weight: $0.value) }
            .sorted { $0.name < $1.name }
    }

    private func commit(_ name: String, _ value: Double?) {
        let id = dept.id
        model.send("rule.fairness.burden.\(name)") { state in
            try await model.core.setBurdenWeight(state, id, name: name, value: value)
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
            SetupHeading(Text(.setupRulesFairnessBurdenHeading))
            SetupHint(Text(.setupRulesFairnessBurdenHint))
            ForEach(weights, id: \.name) { entry in
                rowLayout {
                    Text(verbatim: entry.name)
                        .font(.system(Tokens.TextStyle.base))
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("setup.rule.fairness.burden.\(entry.name)")
                    RuleNumberField(label: String(localized: .setupRulesFairnessBurdenWeight), value: entry.weight,
                                    identifier: "setup.rule.fairness.burden.\(entry.name).weight") { n in
                        commit(entry.name, n ?? 0)
                    }
                    Button(role: .destructive) { commit(entry.name, nil) } label: {
                        Text(.setupRulesFairnessBurdenRemove)
                            .frame(minHeight: 44)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .foregroundStyle(Color("Hard"))
                    .accessibilityIdentifier("setup.rule.fairness.burden.\(entry.name).remove")
                }
            }
            rowLayout {
                SetupFormField(label: String(localized: .setupRulesFairnessBurdenClass), text: $name,
                               identifier: "setup.rule.fairness.burden.name",
                               error: refused ? String(localized: .setupRulesFairnessBurdenRefused) : nil)
                Button {
                    let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
                    guard !trimmed.isEmpty, !weights.contains(where: { $0.name == trimmed }) else {
                        refused = true
                        return
                    }
                    refused = false
                    name = ""
                    commit(trimmed, 0)
                } label: {
                    Text(.setupRulesFairnessBurdenAdd)
                }
                .accessibilityIdentifier("setup.rule.fairness.burden.add")
            }
            .onChange(of: name) { if refused { refused = false } }
        }
    }
}
