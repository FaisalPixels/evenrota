// Setup step 4 (the web's SlotsStep.tsx, SlotForm.tsx and AcademicDayForm.tsx):
// the template menu, the Slot list with its order and badges, the Slot form
// (name, Grades, Call Hours, runs, Balance group, Weekend Block, Night Float,
// Counts as a Call), and the Academic Day card. Every change is one core
// operation through the window's DocumentSession; nothing is saved while the
// form sheet is open.
import SwiftUI

/// Which Slot the form edits: nil for a new one.
struct SlotFormTarget: Identifiable, Hashable {
    let slotId: String?
    var id: String { "slot.\(slotId ?? "new")" }
}

/// The template menu's label text as a UIKit label: through a Menu's UIKit
/// bridge, UIKit-exact frames keep scaling with Dynamic Type (a SwiftUI Text
/// there does not, and the iOS 27 audit's Dynamic Type check fails it) and
/// the words wrap at the largest sizes. Hidden from VoiceOver; the Menu
/// carries the label itself.
private struct MenuLabelText: UIViewRepresentable {
    var text: String

    func makeUIView(context: Context) -> UILabel {
        let label = UILabel()
        label.numberOfLines = 0
        label.lineBreakMode = .byWordWrapping
        label.textAlignment = .natural
        label.backgroundColor = .clear
        label.adjustsFontForContentSizeCategory = true
        label.font = UIFontMetrics(forTextStyle: .body)
            .scaledFont(for: .systemFont(ofSize: UIFont.labelFontSize, weight: .semibold))
        label.textColor = UIColor(named: "AccentStrong")
        return label
    }

    func updateUIView(_ view: UILabel, context: Context) {
        view.text = text
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: UILabel, context: Context) -> CGSize? {
        guard let width = proposal.width else { return nil }
        let height = uiView.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude)).height
        return CGSize(width: width, height: height)
    }
}

struct SlotsStepView: View {
    let dept: DepartmentSnapshot
    let model: SetupModel
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @State private var templates: [SlotTemplate] = []
    @State private var formTarget: SlotFormTarget?
    @State private var removing: DepartmentSnapshot.Slot?

    var body: some View {
        let core = model.core
        let id = dept.id
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
            SetupCard(identifier: "setup.slots") {
                VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) {
                    SetupHeading(Text(.setupSlotsHeading))
                    // Keep the same accessibility nodes when a text-size
                    // change stacks the actions, including during the audit.
                    let actions = dynamicTypeSize.isAccessibilitySize
                        ? AnyLayout(VStackLayout(alignment: .leading, spacing: Tokens.Spacing.base * 2))
                        : AnyLayout(HStackLayout(spacing: Tokens.Spacing.base * 2))
                    actions {
                        templateMenu
                        addButton
                    }
                }
                if dept.slots.isEmpty {
                    SetupHint(Text(.setupSlotsNone))
                } else {
                    ForEach(Array(dept.slots.enumerated()), id: \.element.id) { index, slot in
                        SlotRow(slot: slot, index: index, count: dept.slots.count, dept: dept, model: model,
                                move: { delta in
                                    model.send { state in try await core.moveSlot(state, id, index: index, delta: delta) }
                                },
                                edit: { formTarget = SlotFormTarget(slotId: slot.id) },
                                delete: { removing = slot })
                    }
                }
                SetupHint(Text(.setupSlotsOrderNote))
            }
            AcademicDayCard(dept: dept, model: model)
        }
        .task {
            if templates.isEmpty {
                templates = (try? await core.templateSlots()) ?? []
            }
        }
        .alert(Text(.setupSlotsRemoveTitle(removing?.name ?? "")), isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }), presenting: removing) { slot in
            Button(role: .destructive) {
                model.send { state in try await core.removeSlot(state, id, slotId: slot.id) }
            } label: {
                Text(.setupDoctorDeleteConfirm)
            }
            .accessibilityIdentifier("setup.slot.remove.confirm")
            Button(role: .cancel) {} label: { Text(.setupDoctorCancel) }
        } message: { _ in
            Text(.setupSlotsRemovePrompt)
        }
        .sheet(item: $formTarget) { target in
            SlotFormSheet(target: target, dept: dept, model: model)
        }
    }

    @ViewBuilder private var templateMenu: some View {
        let core = model.core
        let id = dept.id
        Menu {
            ForEach(templates, id: \.id) { template in
                Button {
                    model.send { state in try await core.addTemplateSlots(state, id, templateId: template.id) }
                } label: {
                    Text(verbatim: template.name)
                }
            }
        } label: {
            HStack(spacing: Tokens.Spacing.base * 1.5) {
                // A UIKit label like the picker's value text: a SwiftUI Text
                // in a Menu's label is bridged to UIKit without Dynamic Type
                // scaling, which the iOS 27 audit's Dynamic Type check fails.
                // This one scales and wraps to its full height; the Menu
                // announces the label itself, below.
                MenuLabelText(text: String(localized: .setupSlotsTemplate))
                    .accessibilityHidden(true)
                Image(systemName: "chevron.up.chevron.down")
                    .font(.system(Tokens.TextStyle.base, weight: .semibold))
                    .accessibilityHidden(true)
            }
            .foregroundStyle(Color("AccentStrong"))
            .padding(.vertical, Tokens.Spacing.base * 2.5)
            .padding(.horizontal, Tokens.Spacing.base * 4)
            .frame(minHeight: 44)
            .overlay {
                if dynamicTypeSize.isAccessibilitySize {
                    RoundedRectangle(cornerRadius: Tokens.Radius.lg).strokeBorder(Color("Line"))
                } else {
                    Capsule().strokeBorder(Color("Line"))
                }
            }
        }
        .accessibilityLabel(Text(.setupSlotsTemplate))
        .accessibilityIdentifier("setup.slots.template")
    }

    @ViewBuilder private var addButton: some View {
        Button {
            formTarget = SlotFormTarget(slotId: nil)
        } label: {
            // Bare, like the people step's Add doctor button: any fixedSize
            // on a button's label trips the audit's Dynamic Type check on
            // iOS 27, which then reports the button itself.
            Text(.setupSlotsAdd)
        }
        .buttonStyle(SetupButtonStyle(kind: .primary))
        .accessibilityIdentifier("setup.slots.add")
    }
}

/// One Slot in the step's list: the web's table row, as label–value lines.
struct SlotRow: View {
    let slot: DepartmentSnapshot.Slot
    let index: Int
    let count: Int
    let dept: DepartmentSnapshot
    let model: SetupModel
    var move: (Int) -> Void
    var edit: () -> Void
    var delete: () -> Void
    @State private var readings: [String: String] = [:]

    private var groups: [(key: String, start: String, hours: Double)] {
        var out = [(key: "weekday", start: slot.weekdayHours.start, hours: slot.weekdayHours.hours)]
        if let weekend = slot.weekendHours { out.append((key: "weekend", start: weekend.start, hours: weekend.hours)) }
        if let holiday = slot.holidayHours { out.append((key: "holiday", start: holiday.start, hours: holiday.hours)) }
        return out
    }

    private var hoursKey: String {
        groups.map { "\($0.key)=\($0.start)/\($0.hours)" }.joined(separator: ";")
    }

    /// The web's hoursText: the weekday reading, then weekend and holiday
    /// only when they differ, joined by " / ".
    private var hoursText: String? {
        guard let weekday = readings["weekday"] else { return nil }
        var parts = [weekday]
        if let weekend = readings["weekend"], weekend != parts[0] { parts.append(weekend) }
        if let holiday = readings["holiday"], holiday != parts[0], parts.count < 2 || holiday != parts[1] {
            parts.append(holiday)
        }
        return parts.joined(separator: " / ")
    }

    private var gradeNames: [String] {
        slot.gradeIds.map { dept.grade($0)?.name ?? $0 }
    }

    /// The web's identity suffix in full words (plan 220b): nothing for an
    /// in-house primary, otherwise "home · backup for Night".
    private var identityText: String? {
        var parts: [String] = []
        if slot.presence == "home" { parts.append(String(localized: .slotIdentityHome)) }
        let tier = slot.tier == "backup" || slot.tier == "escalation" ? slot.tier! : "primary"
        if tier != "primary" {
            let primary = slot.primarySlotId.flatMap { id in dept.slots.first { $0.id == id } }
            parts.append(primary.map { String(localized: tier == "backup" ? .slotIdentityBackupFor($0.name) : .slotIdentityEscalationFor($0.name)) }
                         ?? String(localized: tier == "backup" ? .slotIdentityBackup : .slotIdentityEscalation))
        }
        return parts.isEmpty ? nil : parts.joined(separator: " · ")
    }

    private var runsOn: String {
        guard let weekdays = slot.weekdays, weekdays.count != 7 else {
            return String(localized: .setupSlotRunsEveryDay)
        }
        return weekdays.map { String(SetupWords.weekday($0).prefix(3)) }.joined(separator: ", ")
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 1.5) {
            HStack(spacing: Tokens.Spacing.base * 2) {
                Text(verbatim: slot.name)
                    .font(.system(Tokens.TextStyle.base, weight: .semibold))
                    .foregroundStyle(Color("Text"))
                    .accessibilityAddTraits(.isHeader)
                ForEach(badges, id: \.self) { badge in
                    Text(verbatim: badge)
                        .font(.system(Tokens.TextStyle.sm, weight: .semibold))
                        .foregroundStyle(Color("AccentStrong"))
                        .padding(.vertical, Tokens.Spacing.base)
                        .padding(.horizontal, Tokens.Spacing.base * 2.5)
                        .background(Color("Surface2"), in: Capsule())
                }
            }
            line(String(localized: .setupColGrade), gradeLine)
            if let identity = identityText {
                Text(verbatim: identity)
                    .font(.system(Tokens.TextStyle.sm))
                    .foregroundStyle(Color("Muted"))
                    .fixedSize(horizontal: false, vertical: true)
            }
            // The reading arrives from the core just after the row; nothing
            // is shown before it, so a half reading never stands as the value.
            if let hoursText { line(String(localized: .setupSlotCallHours), hoursText) }
            line(String(localized: .setupSlotStaffing), staffingText)
            line(String(localized: .setupSlotRunsOn), runsOn)
            if let cycle = slot.cycle {
                line(String(localized: .setupSlotCycle), String(localized: .setupSlotCycleSummary(String(cycle.onDays), String(cycle.offDays), cycle.anchorDate)))
                if !cycle.phases.isEmpty {
                    Text(.setupSlotCycleLinesSummary(cycle.phases.map { "\(dept.doctor($0.doctorId)?.name ?? $0.doctorId) \($0.line + 1)" }.joined(separator: ", ")))
                        .font(.system(Tokens.TextStyle.sm)).foregroundStyle(Color("Muted"))
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            if let gap = slot.callGapMinDays { line(String(localized: .setupSlotGap), String(gap)) }
            if let cap = slot.maxConsecutiveNights { line(String(localized: .setupSlotNightCap), String(cap)) }
            ViewThatFits(in: .horizontal) {
                HStack(spacing: Tokens.Spacing.base * 3) { buttons }
                VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) { buttons }
            }
        }
        .padding(Tokens.Spacing.base * 3)
        .frame(maxWidth: .infinity, alignment: .leading)
        .overlay(RoundedRectangle(cornerRadius: Tokens.Radius.lg).strokeBorder(Color("Line")))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("setup.slot.\(slot.id)")
        .task(id: hoursKey) { await loadReadings() }
    }

    private var staffingText: String {
        var text = String(slot.count?.weekday ?? 1)
        if let weekend = slot.count?.weekend { text += "; " + String(localized: .setupSlotCountWeekend) + " " + String(weekend) }
        if let holiday = slot.count?.holiday { text += "; " + String(localized: .setupSlotCountHoliday) + " " + String(holiday) }
        return text
    }

    private var badges: [String] {
        var out: [String] = []
        if slot.weekendBlock { out.append(String(localized: .setupSlotWeekendBlock)) }
        if slot.nightFloat != nil { out.append(String(localized: .setupSlotNightFloat)) }
        if let group = slot.balanceGroup { out.append(String(localized: .setupSlotBalanceBadge(group))) }
        return out
    }

    private var gradeLine: String {
        guard let first = gradeNames.first else { return SetupWords.dash }
        guard gradeNames.count > 1 else { return first }
        return first + " · " + String(localized: .setupSlotFallback(gradeNames.dropFirst().joined(separator: ", ")))
    }

    private func line(_ label: String, _ value: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: Tokens.Spacing.base * 2) {
            Text(verbatim: label).foregroundStyle(Color("Muted"))
            Text(verbatim: value).foregroundStyle(Color("Text"))
                .fixedSize(horizontal: false, vertical: true)
        }
        .font(.system(Tokens.TextStyle.sm))
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder private var buttons: some View {
        Button(action: { move(-1) }) {
            Text(verbatim: "↑").font(.system(Tokens.TextStyle.base, weight: .semibold))
        }
        .buttonStyle(SetupButtonStyle())
        .disabled(index == 0)
        .accessibilityLabel(Text(.setupSlotMoveUp))
        .accessibilityIdentifier("setup.slot.\(slot.id).moveUp")
        Button(action: { move(1) }) {
            Text(verbatim: "↓").font(.system(Tokens.TextStyle.base, weight: .semibold))
        }
        .buttonStyle(SetupButtonStyle())
        .disabled(index == count - 1)
        .accessibilityLabel(Text(.setupSlotMoveDown))
        .accessibilityIdentifier("setup.slot.\(slot.id).moveDown")
        Button(action: edit) {
            Text(.setupPeopleEditDoctor)
        }
        .buttonStyle(SetupButtonStyle())
        .accessibilityLabel(Text(.setupSlotEditLabel(slot.name)))
        .accessibilityIdentifier("setup.slot.\(slot.id).edit")
        Button(action: delete) {
            Text(.setupPeopleDeleteDoctor)
        }
        .buttonStyle(SetupButtonStyle(kind: .danger))
        .accessibilityLabel(Text(.setupSlotDeleteLabel(slot.name)))
        .accessibilityIdentifier("setup.slot.\(slot.id).delete")
    }

    private func loadReadings() async {
        let core = model.core
        var next = readings
        for group in groups where next[group.key] == nil {
            next[group.key] = await SlotHoursText.reading(start: group.start, hours: group.hours, core: core)
        }
        readings = next
    }
}

/// The add/edit Slot form (the web's SlotForm.tsx): local state seeded from
/// the Slot edited, saved once through slotFromForm then upsertSlot.
struct SlotFormSheet: View {
    let target: SlotFormTarget
    let dept: DepartmentSnapshot
    let model: SetupModel
    @Environment(\.dismiss) private var dismiss
    @State private var fields = SlotFormFields()
    @State private var gradeIdToAdd = ""
    @State private var nameError: String?
    @State private var gradeError = false
    @State private var hoursError = (weekday: false, weekend: false, holiday: false)
    @State private var countsError = (weekday: false, weekend: false, holiday: false)
    @State private var timesError = (weekday: false, weekend: false, holiday: false)
    @State private var cycleError: String?
    @State private var preview: [SetupCore.CyclePreviewSegment] = []
    @State private var overrideError: String?
    @State private var linkError = false
    @State private var saving = false
    @State private var seeded = false

    private var editing: DepartmentSnapshot.Slot? { target.slotId.flatMap { id in dept.slots.first { $0.id == id } } }
    private var maxContinuousHours: Double { dept.rules["maxContinuousHours"]?.hours ?? 24 }
    private var groupSuggestions: [String] {
        var seen: [String] = []
        for slot in dept.slots {
            if let group = slot.balanceGroup, !seen.contains(group) { seen.append(group) }
        }
        return seen
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
                    if let editError = model.editError {
                        SetupError(text: Text(verbatim: editError)).accessibilityIdentifier("setup.slot.editError")
                    }
                    SetupCard(identifier: "setup.slot.form") {
                        SetupFormField(label: String(localized: .setupSlotName), text: $fields.name, identifier: "setup.slot.name",
                                       error: nameError)
                            .onChange(of: fields.name) { nameError = nil }
                        gradesSection
                    }
                    SetupCard { callTypeSection }
                    SetupCard { staffingSection }
                    SetupCard { hoursSection }
                    SetupCard { overridesSection }
                    SetupCard { runsSection }
                    SetupCard { balanceSection }
                    SetupCard { burdenSection }
                    SetupCard { nightFloatSection }
                    SetupCard { cycleSection }
                    HStack {
                        Spacer()
                        Button { dismiss() } label: { Text(.setupDoctorCancel) }
                            .buttonStyle(SetupButtonStyle())
                            .disabled(saving)
                            .accessibilityIdentifier("setup.slot.cancel")
                        Button(action: save) { Text(.setupDoctorSave) }
                            .buttonStyle(SetupButtonStyle(kind: .primary))
                            .disabled(saving)
                            .accessibilityIdentifier("setup.slot.save")
                    }
                }
                .tint(Color("AccentStrong"))
                .padding(Tokens.Spacing.base * 4)
            }
            .scrollDismissesKeyboard(.interactively)
            .formScreen()
            .navigationTitle(Text(target.slotId == nil ? .setupSlotsAdd : .setupSlotsEditTitle))
            .navigationBarTitleDisplayMode(.inline)
            .modifier(KeyboardDoneBar())
        }
        .onAppear(perform: seed)
        .onChange(of: fields) { cycleError = nil }
        .task(id: fields) {
            guard let state = model.session?.state else { return }
            let draft = fields
            let rows = (try? await model.core.cyclePreview(state, dept.id, slotId: target.slotId, form: draft)) ?? []
            if !Task.isCancelled && fields == draft { preview = rows }
        }
        .interactiveDismissDisabled(saving)
    }

    // MARK: Seeding (the web form's initial state)

    private func seed() {
        guard !seeded else { return }
        seeded = true
        var f = SlotFormFields()
        if let slot = editing {
            f.name = slot.name
            f.gradeIds = slot.gradeIds
            f.weekdayHours = .init(start: slot.weekdayHours.start, hours: SetupNumber.text(slot.weekdayHours.hours))
            f.weekendDifferent = slot.weekendHours != nil
            f.weekendHours = .init(start: slot.weekendHours?.start ?? "07:00", hours: slot.weekendHours.map { SetupNumber.text($0.hours) } ?? "24")
            f.holidayDifferent = slot.holidayHours != nil
            f.holidayHours = .init(start: slot.holidayHours?.start ?? "07:00", hours: slot.holidayHours.map { SetupNumber.text($0.hours) } ?? "24")
            f.runsOn = slot.weekdays ?? [0, 1, 2, 3, 4, 5, 6]
            f.balanceGroup = slot.balanceGroup ?? ""
            f.burdenClass = slot.burdenClass ?? ""
            f.weekendBlock = slot.weekendBlock
            f.nightFloat = slot.nightFloat != nil
            f.blockLength = slot.nightFloat?.blockLength.map(String.init) ?? ""
            f.restDaysBefore = slot.nightFloat?.restDaysBefore.map(String.init) ?? "0"
            f.restDaysAfter = slot.nightFloat?.restDaysAfter.map(String.init) ?? "2"
            f.releasedFromDayWork = slot.nightFloat?.releasedFromDayWork ?? true
            f.countsAsCall = slot.countsAsCall ?? (slot.nightFloat == nil)
        } else {
            f.weekdayHours = .init(start: "07:00", hours: "24")
            f.weekendHours = .init(start: "07:00", hours: "24")
            f.holidayHours = .init(start: "07:00", hours: "24")
            f.runsOn = [0, 1, 2, 3, 4, 5, 6]
            f.restDaysBefore = "0"
            f.restDaysAfter = "2"
        }
        f.callGapOverride = editing?.callGapMinDays != nil
        f.callGapMinDays = editing?.callGapMinDays.map(String.init) ?? ""
        f.nightCapOverride = editing?.maxConsecutiveNights != nil
        f.maxConsecutiveNights = editing?.maxConsecutiveNights.map(String.init) ?? ""
        f.inheritedCallGap = dept.rules["callGap"]?.minDays ?? 3
        f.inheritedNightCap = dept.rules["maxConsecutiveNights"]?.max ?? 4
        f.seedCycle(editing?.cycle)
        f.seedStaffing(editing?.count)
        f.seedIdentity(editing)
        fields = f
    }

    // MARK: Sections

    /// Presence and call tier (plan 220b): Swift collects the choice; the
    /// shared core's slotFromForm validates and writes it.
    ///
    /// Stacked full width like every other SetupPicker in the app,
    /// at every text size (round 5). These were the app's only
    /// side-by-side SetupPickers: each renders its visible label
    /// accessibility-hidden above its Menu and carries the label on
    /// the Menu itself, and side by side the accessibility audit
    /// reported text it could not associate with any element
    /// (element ?, infinite frame) on a screen where the whole
    /// card sat in content. Side by side also squeezed each
    /// picker to a width its value clips in at accessibility sizes
    /// - the round-2 stacking. One full-width picker above the
    /// other keeps each hidden label directly above its own Menu,
    /// exactly as in every picker screen that audits clean, and
    /// keeps the same accessibility nodes at every size. (The web
    /// form wraps its two selects in a flex row on a wide page
    /// with native label association; the Apple form is a
    /// single-column card stack, where full width is the pattern.)
    @ViewBuilder private var callTypeSection: some View {
        SetupHeading(Text(.setupSlotCallType))
        SetupPicker(label: String(localized: .setupSlotPresence), selection: $fields.presence,
                    options: [("inHouse", String(localized: .setupSlotPresenceInHouse)), ("home", String(localized: .setupSlotPresenceHome))],
                    identifier: "setup.slot.presence")
        SetupPicker(label: String(localized: .setupSlotTier), selection: tierBinding,
                    options: [("primary", String(localized: .setupSlotTierPrimary)), ("backup", String(localized: .setupSlotTierBackup)), ("escalation", String(localized: .setupSlotTierEscalation))],
                    identifier: "setup.slot.tier")
        if fields.tier != "primary" {
            SetupPicker(label: String(localized: .setupSlotPrimaryLink), selection: $fields.primarySlotId,
                        options: [("", String(localized: .setupSlotPrimaryLinkNone))]
                            + dept.slots.filter { ($0.tier ?? "primary") == "primary" && $0.id != editing?.id }.map { ($0.id, $0.name) },
                        identifier: "setup.slot.primaryLink")
            SetupHint(Text(.setupSlotPrimaryLinkHint))
        }
        if linkError { SetupError(text: Text(.setupSlotPrimaryLinkError)) }
    }

    /// Choosing primary tier clears the link, exactly as the web form does.
    private var tierBinding: Binding<String> {
        Binding(get: { fields.tier }, set: {
            fields.tier = $0
            if $0 == "primary" { fields.primarySlotId = "" }
            linkError = false
        })
    }

    @ViewBuilder private var overridesSection: some View {
        SetupLabel(Text(.setupSlotOverrides))
        SetupToggle(on: Binding(get: { fields.callGapOverride ?? false }, set: { fields.callGapOverride = $0 }), identifier: "setup.slot.gapOverride") { Text(.setupSlotGapOverride) }
        if fields.callGapOverride == true {
            SetupFormField(label: String(localized: .setupSlotGap), text: Binding(get: { fields.callGapMinDays ?? "" }, set: { fields.callGapMinDays = $0; overrideError = nil }), identifier: "setup.slot.gap", keyboard: .numberPad, shortTitle: SetupNumber.text(fields.inheritedCallGap ?? 3))
        }
        SetupHint(Text(.setupSlotGapHint))
        SetupToggle(on: Binding(get: { fields.nightCapOverride ?? false }, set: { fields.nightCapOverride = $0 }), identifier: "setup.slot.nightOverride") { Text(.setupSlotNightOverride) }
        if fields.nightCapOverride == true {
            SetupFormField(label: String(localized: .setupSlotNightCap), text: Binding(get: { fields.maxConsecutiveNights ?? "" }, set: { fields.maxConsecutiveNights = $0; overrideError = nil }), identifier: "setup.slot.nightCap", keyboard: .numberPad, shortTitle: SetupNumber.text(fields.inheritedNightCap ?? 4))
        }
        SetupHint(Text(.setupSlotNightHint))
        if let overrideError { SetupError(text: Text(verbatim: overrideError)) }
    }

    @ViewBuilder private var gradesSection: some View {
        SetupLabel(Text(.setupSlotGrades))
        SetupHint(Text(.setupSlotGradesHint))
        if gradeError { SetupError(text: Text(.setupSlotGradesRequired)) }
        ForEach(Array(fields.gradeIds.enumerated()), id: \.element) { index, gradeId in
            HStack(spacing: Tokens.Spacing.base * 2) {
                Text(verbatim: index == 0 ? gradeName(gradeId) : String(localized: .setupSlotFallback(gradeName(gradeId))))
                    .font(.system(Tokens.TextStyle.base, weight: index == 0 ? .medium : .regular))
                    .foregroundStyle(Color("Text"))
                    .frame(maxWidth: .infinity, alignment: .leading)
                Button { moveGrade(index: index, delta: -1) } label: {
                    Text(verbatim: "↑").font(.system(Tokens.TextStyle.base, weight: .semibold))
                }
                .buttonStyle(SetupButtonStyle())
                .disabled(index == 0)
                .accessibilityLabel(Text(.setupSlotMoveUp))
                .accessibilityIdentifier("setup.slot.grade.\(gradeId).moveUp")
                Button { moveGrade(index: index, delta: 1) } label: {
                    Text(verbatim: "↓").font(.system(Tokens.TextStyle.base, weight: .semibold))
                }
                .buttonStyle(SetupButtonStyle())
                .disabled(index == fields.gradeIds.count - 1)
                .accessibilityLabel(Text(.setupSlotMoveDown))
                .accessibilityIdentifier("setup.slot.grade.\(gradeId).moveDown")
                Button {
                    fields.gradeIds.removeAll { $0 == gradeId }
                    gradeError = false
                } label: {
                    Text(.setupSlotGradesRemove)
                }
                .buttonStyle(SetupButtonStyle())
                .accessibilityLabel(Text(.setupSlotGradesRemoveLabel(gradeName(gradeId))))
                .accessibilityIdentifier("setup.slot.grade.\(gradeId).remove")
            }
        }
        HStack(alignment: .bottom, spacing: Tokens.Spacing.base * 2) {
            SetupPicker(label: String(localized: .setupSlotGradesAdd), selection: $gradeIdToAdd,
                        options: [("", String(localized: .setupSlotGradesPick))]
                            + dept.grades.filter { !fields.gradeIds.contains($0.id) }.map { ($0.id, $0.name) },
                        identifier: "setup.slot.grades.add")
            Button {
                fields.gradeIds.append(gradeIdToAdd)
                gradeIdToAdd = ""
                gradeError = false
            } label: {
                Text(.setupSlotGradesAddButton)
            }
            .buttonStyle(SetupButtonStyle())
            .disabled(gradeIdToAdd.isEmpty)
            .accessibilityIdentifier("setup.slot.grades.addButton")
        }
    }

    private func countText(_ keyPath: WritableKeyPath<SlotFormFields, String?>) -> Binding<String> {
        Binding(get: { fields[keyPath: keyPath] ?? "" }, set: { fields[keyPath: keyPath] = $0 })
    }
    private func countToggle(_ keyPath: WritableKeyPath<SlotFormFields, Bool?>) -> Binding<Bool> {
        Binding(get: { fields[keyPath: keyPath] ?? false }, set: { fields[keyPath: keyPath] = $0 })
    }
    @ViewBuilder private var staffingSection: some View {
        SetupHeading(Text(.setupSlotStaffing))
        SetupFormField(label: String(localized: .setupSlotCountWeekday), text: countText(\.weekdayCount), identifier: "setup.slot.count.weekday", shortTitle: String(localized: .setupSlotCountNumber), error: countsError.weekday ? String(localized: .setupSlotCountInvalid) : nil, accessibilityLabel: String(localized: .setupSlotCountWeekday))
        Toggle(isOn: countToggle(\.weekendCountDifferent)) {
            Text(.setupSlotCountWeekendDifferent)
                .font(.system(Tokens.TextStyle.base))
                .foregroundStyle(Color("Text"))
                .fixedSize(horizontal: false, vertical: true)
        }
        .tint(Color("Accent"))
        .accessibilityIdentifier("setup.slot.count.weekendDifferent")
        if fields.weekendCountDifferent == true {
            SetupFormField(label: String(localized: .setupSlotCountWeekend), text: countText(\.weekendCount), identifier: "setup.slot.count.weekend", shortTitle: String(localized: .setupSlotCountNumber), error: countsError.weekend ? String(localized: .setupSlotCountInvalid) : nil, accessibilityLabel: String(localized: .setupSlotCountWeekend))
        }
        Toggle(isOn: countToggle(\.holidayCountDifferent)) {
            Text(.setupSlotCountHolidayDifferent)
                .font(.system(Tokens.TextStyle.base))
                .foregroundStyle(Color("Text"))
                .fixedSize(horizontal: false, vertical: true)
        }
        .tint(Color("Accent"))
        .accessibilityIdentifier("setup.slot.count.holidayDifferent")
        if fields.holidayCountDifferent == true {
            SetupFormField(label: String(localized: .setupSlotCountHoliday), text: countText(\.holidayCount), identifier: "setup.slot.count.holiday", shortTitle: String(localized: .setupSlotCountNumber), error: countsError.holiday ? String(localized: .setupSlotCountInvalid) : nil, accessibilityLabel: String(localized: .setupSlotCountHoliday))
        }
        SetupHint(Text(.setupSlotCountHint))
    }

    private func gradeName(_ id: String) -> String { dept.grade(id)?.name ?? id }

    private func moveGrade(index: Int, delta: Int) {
        let target = index + delta
        guard target >= 0, target < fields.gradeIds.count else { return }
        fields.gradeIds.swapAt(index, target)
    }

    @ViewBuilder private var hoursSection: some View {
        SetupLabel(Text(.setupSlotCallHours))
        SlotHoursGroup(label: String(localized: .setupSlotHoursWeekday), draft: $fields.weekdayHours,
                       hoursError: hoursError.weekday, timesError: timesError.weekday,
                       limit: maxContinuousHours, model: model, identifier: "setup.slot.hours.weekday",
                       onEdit: { hoursError.weekday = false; timesError.weekday = false })
        SetupToggle(on: $fields.weekendDifferent, identifier: "setup.slot.weekendDifferent") {
            Text(.setupSlotWeekendDifferent)
        }
        if fields.weekendDifferent {
            SlotHoursGroup(label: String(localized: .setupSlotHoursWeekend), draft: $fields.weekendHours,
                           hoursError: hoursError.weekend, timesError: timesError.weekend,
                           limit: maxContinuousHours, model: model, identifier: "setup.slot.hours.weekend",
                           onEdit: { hoursError.weekend = false; timesError.weekend = false })
        }
        SetupToggle(on: $fields.holidayDifferent, identifier: "setup.slot.holidayDifferent") {
            Text(.setupSlotHolidayDifferent)
        }
        if fields.holidayDifferent {
            SlotHoursGroup(label: String(localized: .setupSlotHoursHoliday), draft: $fields.holidayHours,
                           hoursError: hoursError.holiday, timesError: timesError.holiday,
                           limit: maxContinuousHours, model: model, identifier: "setup.slot.hours.holiday",
                           onEdit: { hoursError.holiday = false; timesError.holiday = false })
        }
    }

    @ViewBuilder private var runsSection: some View {
        WeekdayChips(label: String(localized: .setupSlotRunsOn), selected: fields.runsOn, identifier: "setup.slot.runsOn") {
            fields.runsOn = $0
        }
        SetupHint(Text(.setupSlotRunsOnHint))
    }

    @ViewBuilder private var burdenSection: some View {
        SetupFormField(label: String(localized: .setupSlotBurdenClass), text: $fields.burdenClass,
                       identifier: "setup.slot.burdenClass", hint: String(localized: .setupSlotBurdenClassHint))
        if !dept.burdenClasses.isEmpty {
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
                ForEach(dept.burdenClasses, id: \.self) { suggestion in
                    Button {
                        fields.burdenClass = suggestion
                    } label: {
                        Text(verbatim: suggestion)
                            .font(.system(Tokens.TextStyle.sm, weight: .medium))
                            .foregroundStyle(Color("AccentStrong"))
                            .padding(.vertical, Tokens.Spacing.base * 1.5)
                            .padding(.horizontal, Tokens.Spacing.base * 3)
                            .frame(minHeight: 44)
                            .overlay(Capsule().strokeBorder(Color("Line")))
                            .contentShape(Capsule())
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("setup.slot.burdenClass.suggestion")
                }
            }
        }
    }

    @ViewBuilder private var balanceSection: some View {
        SetupFormField(label: String(localized: .setupSlotBalanceGroup), text: $fields.balanceGroup,
                       identifier: "setup.slot.balanceGroup", hint: String(localized: .setupSlotBalanceGroupHint))
        if !groupSuggestions.isEmpty {
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
                ForEach(groupSuggestions, id: \.self) { suggestion in
                    Button {
                        fields.balanceGroup = suggestion
                    } label: {
                        Text(verbatim: suggestion)
                            .font(.system(Tokens.TextStyle.sm, weight: .medium))
                            .foregroundStyle(Color("AccentStrong"))
                            .padding(.vertical, Tokens.Spacing.base * 1.5)
                            .padding(.horizontal, Tokens.Spacing.base * 3)
                            .frame(minHeight: 44)
                            .overlay(Capsule().strokeBorder(Color("Line")))
                            .contentShape(Capsule())
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("setup.slot.balanceGroup.suggestion")
                }
            }
        }
        SetupToggle(on: $fields.weekendBlock, identifier: "setup.slot.weekendBlock") {
            Text(.setupSlotWeekendBlock)
        }
        SetupHint(Text(.setupSlotWeekendBlockHint))
    }

    @ViewBuilder private var nightFloatSection: some View {
        SetupToggle(on: Binding(get: { fields.nightFloat }, set: { toggleNightFloat($0) }), identifier: "setup.slot.nightFloat") {
            Text(.setupSlotNightFloat)
        }
        if fields.nightFloat {
            SetupFormField(label: String(localized: .setupSlotBlockLength), text: $fields.blockLength,
                           identifier: "setup.slot.blockLength", keyboard: .numberPad,
                           hint: String(localized: .setupSlotBlockLengthHint))
            SetupFormField(label: String(localized: .setupSlotRestBefore), text: Binding(
                get: { fields.restDaysBefore }, set: { fields.restDaysBefore = NumberText.digits($0) }
            ), identifier: "setup.slot.restBefore", keyboard: .numberPad)
            SetupFormField(label: String(localized: .setupSlotRestAfter), text: Binding(
                get: { fields.restDaysAfter }, set: { fields.restDaysAfter = NumberText.digits($0) }
            ), identifier: "setup.slot.restAfter", keyboard: .numberPad)
            SetupToggle(on: $fields.releasedFromDayWork, identifier: "setup.slot.releasedFromDayWork") {
                Text(.setupSlotReleasedFromDayWork)
            }
            SetupHint(Text(.setupSlotReleasedFromDayWorkHint))
        }
        SetupToggle(on: $fields.countsAsCall, identifier: "setup.slot.countsAsCall") {
            Text(.setupSlotCountsAsCall)
        }
        SetupHint(Text(.setupSlotCountsAsCallHint))
    }

    @ViewBuilder private var cycleSection: some View {
        SetupToggle(on: countToggle(\.cycleEnabled), identifier: "setup.slot.cycle") { Text(.setupSlotCycle) }
        if fields.cycleEnabled == true {
            SetupHint(Text(.setupSlotCycleHint))
            SetupFormField(label: String(localized: .setupSlotCycleAnchor), text: countText(\.cycleAnchorDate), identifier: "setup.slot.cycle.anchor", hint: String(localized: .setupSlotCycleAnchorHint))
            SetupFormField(label: String(localized: .setupSlotCycleOn), text: countText(\.cycleOnDays), identifier: "setup.slot.cycle.on", keyboard: .numberPad)
            SetupFormField(label: String(localized: .setupSlotCycleOff), text: countText(\.cycleOffDays), identifier: "setup.slot.cycle.off", keyboard: .numberPad)
            SetupHint(Text(.setupSlotCycleTileHint))
            SetupPicker(label: String(localized: .setupSlotCycleFairness), selection: Binding(get: { fields.cycleFairnessUnit ?? "calls" }, set: { fields.cycleFairnessUnit = $0 }),
                        options: [("calls", String(localized: .setupSlotCycleCalls)), ("blocks", String(localized: .setupSlotCycleBlocks))], identifier: "setup.slot.cycle.fairness")
            SetupHint(Text(.setupSlotCyclePhaseHint))
            ForEach(Array((fields.cyclePhases ?? []).indices), id: \.self) { index in
                VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
                    SetupPicker(label: String(localized: .setupSlotCycleDoctor), selection: phaseText(index, \.doctorId),
                                options: [("", String(localized: .setupSlotCyclePickDoctor))] + dept.doctors.map { ($0.id, $0.name) }, identifier: "setup.slot.cycle.phase.\(index).doctor")
                    SetupFormField(label: String(localized: .setupSlotCycleLine), text: phaseText(index, \.line), identifier: "setup.slot.cycle.phase.\(index).line", keyboard: .numberPad)
                    Button { fields.cyclePhases?.remove(at: index) } label: { Text(.setupSlotCycleRemovePhase) }
                        .buttonStyle(SetupButtonStyle(kind: .danger))
                        .accessibilityIdentifier("setup.slot.cycle.phase.\(index).remove")
                }
            }
            Button { fields.cyclePhases = (fields.cyclePhases ?? []) + [.init()] } label: { Text(.setupSlotCycleAddPhase) }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("setup.slot.cycle.addPhase")
            if !preview.isEmpty {
                SetupHeading(Text(.setupSlotCyclePreview))
                ForEach(preview, id: \.start) { segment in
                    VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
                        Text(verbatim: String(localized: .setupSlotCycleLine) + " \(segment.line + 1)").font(.system(Tokens.TextStyle.sm))
                        Text(verbatim: "\(segment.start) – \(segment.end)").font(.system(Tokens.TextStyle.sm))
                    }.foregroundStyle(Color("Text")).fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        if let cycleError { SetupError(text: Text(verbatim: cycleError)).accessibilityIdentifier("setup.slot.cycle.error") }
    }

    private func phaseText(_ index: Int, _ keyPath: WritableKeyPath<SlotFormFields.CyclePhaseDraft, String>) -> Binding<String> {
        Binding(get: { fields.cyclePhases?.indices.contains(index) == true ? fields.cyclePhases![index][keyPath: keyPath] : "" },
                set: { if fields.cyclePhases?.indices.contains(index) == true { fields.cyclePhases![index][keyPath: keyPath] = $0; cycleError = nil } })
    }

    private func toggleNightFloat(_ on: Bool) {
        fields.nightFloat = on
        fields.countsAsCall = !on
    }

    // MARK: Save

    private func save() {
        let form = fields
        let slotId = target.slotId
        let core = model.core
        saving = true
        let failure = SlotFormFailure()
        Task {
            let applied = await model.run { state in
                switch try await core.saveSlot(state, dept.id, slotId: slotId, form: form) {
                case .success(let next): return next
                case .failure(let error):
                    failure.error = error
                    return state
                }
            }
            saving = false
            switch failure.error {
            case .nameRequired: nameError = String(localized: .setupSlotNameRequired)
            case .nameTaken: nameError = String(localized: .setupSlotNameTaken)
            case .gradesRequired: gradeError = true
            case .hours(let bad): hoursError = (bad.weekday, bad.weekend, bad.holiday)
            case .cycle(let reason):
                switch reason {
                case "anchor": cycleError = String(localized: .setupSlotCycleErrorAnchor)
                case "days": cycleError = String(localized: .setupSlotCycleErrorDays)
                case "tile": cycleError = String(localized: .setupSlotCycleErrorTile)
                case "unit": cycleError = String(localized: .setupSlotCycleErrorUnit)
                case "conflict": cycleError = String(localized: .setupSlotCycleErrorConflict)
                default: cycleError = String(localized: .setupSlotCycleErrorPhases)
                }
            case .rulesOverride: overrideError = String(localized: .setupSlotOverrideInvalid)
            case .link: linkError = true
            case .counts(let bad): countsError = (bad.weekday, bad.weekend, bad.holiday)
            case .times(let bad): timesError = (bad.weekday, bad.weekend, bad.holiday)
            case nil: if applied { dismiss() }
            }
        }
    }

    @MainActor private final class SlotFormFailure {
        var error: SlotFormError?
    }
}

/// One Call Hours group of the Slot form (the web's HoursInputs): start and
/// length, the reading the core's arithmetic produces, whether it creates a
/// Post-call Day, the continuous-duty warning, and the inline errors.
struct SlotHoursGroup: View {
    let label: String
    @Binding var draft: SlotFormFields.HoursDraft
    var hoursError: Bool
    var timesError: Bool
    var limit: Double
    let model: SetupModel
    var identifier: String
    var onEdit: () -> Void
    @State private var reading: String?
    @State private var postCall: Bool?
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    private var hoursValue: Double { Double(draft.hours) ?? 0 }

    /// The start and hours controls stack at accessibility sizes, as the
    /// other Setup rows do: side by side, the hours field is squeezed to a
    /// width its largest Dynamic Type text clips in.
    private var rowLayout: AnyLayout {
        dynamicTypeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: Tokens.Spacing.base * 2))
            : AnyLayout(HStackLayout(spacing: Tokens.Spacing.base * 3))
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
            SetupLabel(Text(verbatim: label))
            rowLayout {
                VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
                    SetupLabel(Text(.setupSlotStart))
                        .accessibilityHidden(true)
                    DatePicker(selection: Binding(
                        get: { SetupTime.date(draft.start.isEmpty ? "07:00" : draft.start) },
                        set: { draft.start = SetupTime.hhmm($0); onEdit() }
                    ), displayedComponents: .hourAndMinute) { Text(verbatim: label) }
                        .labelsHidden()
                        .accessibilityLabel(Text(verbatim: "\(label), \(String(localized: .setupSlotStart))"))
                        .accessibilityIdentifier("\(identifier).start")
                }
                VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
                    SetupFormField(label: String(localized: .setupSlotHours), text: Binding(
                        get: { draft.hours }, set: { draft.hours = NumberText.decimal($0); onEdit() }
                    ), identifier: "\(identifier).hours", keyboard: .decimalPad,
                    error: hoursError ? String(localized: .setupSlotHoursRequired) : nil, showsLabel: false,
                    accessibilityLabel: "\(label), \(String(localized: .setupSlotHours))")
                }
            }
            if timesError { SetupError(text: Text(.setupSlotTimeInvalid)) }
            if let reading {
                Text(verbatim: reading)
                    .font(.system(Tokens.TextStyle.sm))
                    .foregroundStyle(Color("Muted"))
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let postCall {
                Text(postCall ? .setupSlotPostCallYes : .setupSlotPostCallNo)
                    .font(.system(Tokens.TextStyle.sm))
                    .foregroundStyle(postCall ? Color("Hard") : Color("Muted"))
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if hoursValue > limit {
                SetupError(text: Text(.setupSlotOverLimit(label, SetupNumber.text(hoursValue), SetupNumber.text(limit))))
            }
        }
        .padding(Tokens.Spacing.base * 3)
        .overlay(RoundedRectangle(cornerRadius: Tokens.Radius.lg).strokeBorder(Color("Line")))
        .task(id: "\(draft.start)/\(draft.hours)") { await load() }
    }

    private func load() async {
        // Debounced: every keystroke re-arms the task, so fast typing makes
        // one pair of core calls, not one per key. Without it the overlapping
        // requests back up behind the save that follows.
        try? await Task.sleep(nanoseconds: 400_000_000)
        if Task.isCancelled { return }
        let core = model.core
        let start = draft.start.isEmpty ? "07:00" : draft.start
        reading = await SlotHoursText.reading(start: start, hours: hoursValue, core: core)
        postCall = await SlotHoursText.createsPostCallDay(start: start, hours: hoursValue, core: core)
    }
}

/// The Academic Day card (the web's AcademicDayForm.tsx), below the Slots
/// card on the same step. Every edit is one operation; the card has no Save
/// button, as on the web.
struct AcademicDayCard: View {
    let dept: DepartmentSnapshot
    let model: SetupModel
    @State private var listTarget = "also"
    @State private var pick = ""

    private var academic: DepartmentSnapshot.AcademicDay? { dept.academicDay }
    private var residentGrades: [DepartmentSnapshot.Grade] { dept.grades.filter(\.isResident) }
    private var released: [String] { academic?.releasedGradeIds ?? residentGrades.map(\.id) }

    var body: some View {
        let core = model.core
        let id = dept.id
        SetupCard(identifier: "setup.academic") {
            // Each label owns the card width, including during the audit's
            // Dynamic Type probe. Keep one heading and one live switch.
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
                SetupHeading(Text(.setupAcademicHeading))
                SetupToggle(on: Binding(
                    get: { academic != nil },
                    set: { on in model.send { state in try await core.setAcademicDayEnabled(state, id, on: on) } }
                ), identifier: "setup.academic.toggle") {
                    Text(.setupAcademicToggle)
                }
            }
            SetupHint(Text(.setupAcademicDefinition))
            SetupHint(Text(.setupAcademicHolidayNote))
            if let academic {
                SetupPicker(label: String(localized: .setupAcademicWeekday), selection: Binding(
                    get: { String(academic.weekday) },
                    set: { raw in if let day = Int(raw) { model.send("academic.weekday") { state in
                        try await core.patchAcademicDay(state, id, change: .object([("weekday", .int(day))]))
                    } } }
                ), options: (0..<7).map { (String($0), SetupWords.weekday($0)) }, identifier: "setup.academic.weekday")
                HStack(spacing: Tokens.Spacing.base * 3) {
                    timePicker(label: String(localized: .setupAcademicStart), value: academic.start, identifier: "setup.academic.start") { start in
                        model.send("academic.start") { state in
                            try await core.patchAcademicDay(state, id, change: .object([("start", .string(start))]))
                        }
                    }
                    timePicker(label: String(localized: .setupAcademicEnd), value: academic.end, identifier: "setup.academic.end") { end in
                        model.send("academic.end") { state in
                            try await core.patchAcademicDay(state, id, change: .object([("end", .string(end))]))
                        }
                    }
                }
                VStack(alignment: .leading, spacing: Tokens.Spacing.base * 1.5) {
                    SetupLabel(Text(.setupAcademicReleasedGrades))
                    ForEach(residentGrades) { grade in
                        SetupToggle(on: Binding(
                            get: { released.contains(grade.id) },
                            set: { on in model.send { state in try await core.setAcademicGradeReleased(state, id, gradeId: grade.id, on: on) } }
                        ), identifier: "setup.academic.grade.\(grade.id)") {
                            Text(verbatim: grade.name)
                        }
                    }
                }
                SetupPicker(label: String(localized: .setupAcademicDoctorList), selection: $listTarget,
                            options: [("also", String(localized: .setupAcademicAlsoReleased)),
                                      ("not", String(localized: .setupAcademicNotReleased))],
                            identifier: "setup.academic.doctorList")
                    .onChange(of: listTarget) { pick = "" }
                doctorPicker(academic: academic, core: core, id: id)
                SetupToggle(on: Binding(
                    get: { academic.noCallDayBefore },
                    // The web writes `on || undefined`: unticking removes the key.
                    set: { on in model.send { state in try await core.patchAcademicDay(state, id, change: .object([("noCallDayBefore", on ? .bool(true) : .null)])) } }
                ), identifier: "setup.academic.noCallDayBefore") {
                    Text(.setupAcademicNoCallDayBefore)
                }
            }
        }
    }

    @ViewBuilder private func timePicker(label: String, value: String, identifier: String, commit: @escaping (String) -> Void) -> some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
            SetupLabel(Text(verbatim: label))
            DatePicker(selection: Binding(
                get: { SetupTime.date(value) },
                set: { commit(SetupTime.hhmm($0)) }
            ), displayedComponents: .hourAndMinute) { Text(verbatim: label) }
                .labelsHidden()
                .accessibilityLabel(Text(verbatim: label))
                .accessibilityIdentifier(identifier)
        }
    }

    @ViewBuilder private func doctorPicker(academic: DepartmentSnapshot.AcademicDay, core: SetupCore, id: String) -> some View {
        let also = listTarget == "also"
        let list = also ? "alsoReleased" : "notReleased"
        let label = also ? String(localized: .setupAcademicAlsoReleased) : String(localized: .setupAcademicNotReleased)
        let hint = also ? String(localized: .setupAcademicAlsoReleasedHint) : String(localized: .setupAcademicNotReleasedHint)
        let selected = also ? academic.alsoReleased : academic.notReleased
        // As on the web: every doctor for Also released; everyone not already
        // Also released for Not released.
        let doctors = also ? dept.doctors : dept.doctors.filter { !(academic.alsoReleased.contains($0.id)) }
        let remaining = doctors.filter { !selected.contains($0.id) }
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 1.5) {
            SetupLabel(Text(verbatim: label))
            SetupHint(Text(verbatim: hint))
            ForEach(selected, id: \.self) { doctorId in
                HStack(spacing: Tokens.Spacing.base * 2) {
                    Text(verbatim: dept.doctor(doctorId)?.name ?? doctorId)
                        .font(.system(Tokens.TextStyle.base))
                        .foregroundStyle(Color("Text"))
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Button {
                        model.send { state in try await core.removeAcademicDoctor(state, id, list: list, doctorId: doctorId) }
                    } label: {
                        Text(.setupAcademicRemove)
                    }
                    .buttonStyle(SetupButtonStyle())
                    .accessibilityLabel(Text(.setupAcademicRemoveLabel(dept.doctor(doctorId)?.name ?? doctorId)))
                    .accessibilityIdentifier("setup.academic.\(listTarget).\(doctorId)")
                }
            }
            HStack(alignment: .bottom, spacing: Tokens.Spacing.base * 2) {
                SetupPicker(label: String(localized: .setupAcademicPickDoctor), selection: $pick,
                            options: [("", String(localized: .setupAcademicPickDoctor))]
                                + remaining.map { ($0.id, $0.name) },
                            identifier: "setup.academic.pick")
                Button {
                    model.send { state in try await core.addAcademicDoctor(state, id, list: list, doctorId: pick) }
                    pick = ""
                } label: {
                    Text(.setupAcademicAdd)
                }
                .buttonStyle(SetupButtonStyle())
                .disabled(pick.isEmpty)
                .accessibilityIdentifier("setup.academic.add")
            }
        }
    }
}
