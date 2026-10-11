// Setup step 5 (the web's RulesStep.tsx): the grouped rules editor with
// Hard / Strict / Soft / Off, weights, per-rule parameters, Preset source
// notes, and Reset to Preset. Every edit is one core operation. Grade lists
// go through gradeSelection, so the "exactly the resident Grades means the
// key is omitted" rule stays in TypeScript.
import SwiftUI

struct RulesStepView: View {
    let dept: DepartmentSnapshot
    let model: SetupModel
    @State private var catalogue: [RuleCatalogEntry] = []
    @State private var resetOpen = false

    private let groups: [(label: LocalizedStringResource, rows: [String])] = [
        (.setupRulesGroupProtected, ["orDay", "academicDay", "academicPostCall", "clinicPostCall"]),
        (.setupRulesGroupRest, ["callGap", "minRest", "maxContinuousHours", "spacing", "weeklyHours"]),
        (.setupRulesGroupLimits, ["maxCallsPerMonth", "maxWeekendsPerMonth"]),
        (.setupRulesGroupBlocks, ["nightFloatBlock", "nightFloatRest", "weekendBlock"]),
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
                    ForEach(groups, id: \.label.key) { group in
                        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) {
                            SetupHeading(Text(group.label))
                            ForEach(visibleRows(group.rows), id: \.self) { id in
                                RuleRow(id: id, title: rowTitle(id), description: rowDescription(id), dept: dept, model: model)
                                    .id("rule-\(id)")
                            }
                        }
                    }
                }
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

    /// The group's rows that exist: the catalogue's seventeen, plus fairness
    /// and maxContinuousHours. Structural rules never appear.
    private func visibleRows(_ rows: [String]) -> [String] {
        rows.filter { $0 == "fairness" || $0 == "maxContinuousHours" || catalogued[$0] != nil }
    }

    private func rowTitle(_ id: String) -> String {
        if id == "fairness" { return String(localized: .rulesFairnessTitle) }
        if id == "maxContinuousHours" { return String(localized: .rulesMaxContinuousHoursTitle) }
        return catalogued[id]?.title ?? id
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

    private var rule: DepartmentSnapshot.Rule? { dept.rules[id] }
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
            get: { rule?.strength ?? (isFairness ? "soft" : "strict") },
            set: { patch(.object([("strength", .string($0))])) }
        ), options: strengths.map { ($0, strengthName($0)) }, identifier: "setup.rule.\(id).strength")
        if let strength = rule?.strength {
            SetupHint(Text(verbatim: strengthExplain(strength)))
        }
        if !isFairness {
            RuleNumberField(label: String(localized: .setupRulesWeight), value: rule?.weight,
                            hint: String(localized: .setupRulesWeightNote),
                            identifier: "setup.rule.\(id).weight") { n in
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
                            identifier: "setup.rule.weeklyHours.maxAverage") { n in patch(.object([("maxAverage", SetupNumber.json(n ?? 80))])) }
            RuleNumberField(label: String(localized: .setupRulesWeeklyHoursWindowDays), value: rule?.windowDays,
                            identifier: "setup.rule.weeklyHours.windowDays") { n in patch(.object([("windowDays", SetupNumber.json(n ?? 28))])) }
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
            Toggle(isOn: Binding(
                get: { rule?.parts?.contains("am") ?? false },
                set: { setClinicPart(part: "am", on: $0) }
            )) {
                Text(.setupRulesClinicPartsAm).font(.system(Tokens.TextStyle.base)).foregroundStyle(Color("Text"))
            }
            .tint(Color("Accent"))
            .accessibilityIdentifier("setup.rule.clinicPostCall.am")
            Toggle(isOn: Binding(
                get: { rule?.parts?.contains("pm") ?? false },
                set: { setClinicPart(part: "pm", on: $0) }
            )) {
                Text(.setupRulesClinicPartsPm).font(.system(Tokens.TextStyle.base)).foregroundStyle(Color("Text"))
            }
            .tint(Color("Accent"))
            .accessibilityIdentifier("setup.rule.clinicPostCall.pm")
            SetupHint(Text(.setupRulesGradesHint))
            RuleGradeList(grades: dept.grades, selected: rule?.gradeIds, model: model, deptId: dept.id, ruleId: id, identifier: "setup.rule.clinicPostCall")
        case "fairness":
            Toggle(isOn: Binding(
                get: { rule?.carryOver ?? false },
                set: { patch(.object([("carryOver", .bool($0))])) }
            )) {
                Text(.setupRulesFairnessCarryOver).font(.system(Tokens.TextStyle.base)).foregroundStyle(Color("Text"))
            }
            .tint(Color("Accent"))
            .accessibilityIdentifier("setup.rule.fairness.carryOver")
            RuleNumberField(label: String(localized: .setupRulesFairnessTotal), value: rule?.total,
                            identifier: "setup.rule.fairness.total") { n in patch(.object([("total", SetupNumber.json(n ?? 0))])) }
            RuleNumberField(label: String(localized: .setupRulesFairnessWeekend), value: rule?.weekend,
                            identifier: "setup.rule.fairness.weekend") { n in patch(.object([("weekend", SetupNumber.json(n ?? 0))])) }
            RuleNumberField(label: String(localized: .setupRulesFairnessHoliday), value: rule?.holiday,
                            identifier: "setup.rule.fairness.holiday") { n in patch(.object([("holiday", SetupNumber.json(n ?? 0))])) }
        case "maxContinuousHours":
            RuleNumberField(label: String(localized: .setupRulesMaxContinuousHours), value: rule?.hours,
                            identifier: "setup.rule.maxContinuousHours.hours") { n in patch(.object([("hours", SetupNumber.json(n ?? 24))])) }
            SetupHint(Text(.setupRulesMaxContinuousHoursNote))
        default:
            EmptyView()
        }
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
    var commit: (Double?) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
            SetupTextField(label: label, value: value.map(SetupNumber.text) ?? "", identifier: identifier, keyboard: .decimalPad) { raw in
                if raw.isEmpty {
                    if optional { commit(nil) }
                } else if let n = Double(NumberText.decimal(raw)) {
                    commit(n)
                }
            }
            if let hint {
                SetupHint(Text(verbatim: hint))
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
                Toggle(isOn: Binding(
                    get: { effective.contains(grade.id) },
                    set: { toggle(gradeId: grade.id, on: $0) }
                )) {
                    Text(verbatim: grade.name).font(.system(Tokens.TextStyle.base)).foregroundStyle(Color("Text"))
                }
                .tint(Color("Accent"))
                .accessibilityIdentifier("\(identifier).\(grade.id)")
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
