// The doctor form (the web's DoctorForm.tsx), for consultants on step 2 and
// residents on step 3: name, Grade, Unit, phone, active dates, OR Days and
// OPD Sessions with one-off changes, the per-doctor Exception, and for
// residents the Training Level, Attachments (with "This month" / "This
// quarter" from dates.ts and the inherited-sessions summary) and extra
// sessions. Save runs the web's doctorFromForm and upsert in the core.
// Phone numbers are kept as typed.
import SwiftUI

struct DoctorFormSheet: View {
    let target: DoctorFormTarget
    let dept: DepartmentSnapshot
    let model: SetupModel
    @Environment(\.dismiss) private var dismiss
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @State private var fields = DoctorFormFields()
    @State private var nameError = false
    @State private var gradeError = false
    @State private var fteError = false
    @State private var saving = false
    @State private var seeded = false

    private var grades: [DepartmentSnapshot.Grade] { dept.grades.filter { $0.isResident == target.resident } }
    private var consultants: [DepartmentSnapshot.Doctor] { dept.consultants }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
                    if let editError = model.editError {
                        SetupError(text: Text(verbatim: editError)).accessibilityIdentifier("doctor.editError")
                    }
                    SetupCard(identifier: "doctor.form") { main }
                    if target.resident {
                        SetupCard { attachments }
                        SetupDisclosure(title: String(localized: .setupDoctorExtraSessions), identifier: "doctor.extraSessions") {
                            SetupHint(Text(.setupDoctorExtraSessionsHint))
                            sessionEditor
                        }
                    } else {
                        SetupCard { sessionEditor }
                    }
                    SetupDisclosure(title: String(localized: .setupDoctorOneOff), identifier: "doctor.oneOff") { oneOff }
                    SetupDisclosure(title: String(localized: .setupDoctorException), identifier: "doctor.exception") { exception }
                    actionLayout {
                        if !dynamicTypeSize.isAccessibilitySize { Spacer() }
                        cancelButton.buttonStyle(SetupButtonStyle())
                        saveButton.buttonStyle(SetupButtonStyle(kind: .primary))
                    }
                }
                // Leave a real scroll gutter outside control hit targets.
                // Narrow edge drags must scroll, never save or open a section.
                .padding(.vertical, Tokens.Spacing.base * 4)
                .padding(.horizontal, Tokens.Spacing.base * 10)
                .contentShape(Rectangle())
            }
            .scrollDismissesKeyboard(.immediately)
            .modifier(KeyboardDoneBar())
            .background(Color("Canvas"))
            .navigationTitle(Text(title))
            .navigationBarTitleDisplayMode(.inline)
            .modifier(KeyboardDoneBar())
        }
        .onAppear(perform: seed)
        .interactiveDismissDisabled(saving)
    }

    // Resize the same controls during Dynamic Type changes.
    private var actionLayout: AnyLayout {
        dynamicTypeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .trailing, spacing: Tokens.Spacing.base * 2))
            : AnyLayout(HStackLayout(spacing: Tokens.Spacing.base * 2))
    }

    private var title: LocalizedStringResource {
        switch (target.resident, target.doctorId == nil) {
        case (false, true): .setupPeopleAddDoctorTitle
        case (false, false): .setupPeopleEditDoctorTitle
        case (true, true): .setupResidentsAddTitle
        case (true, false): .setupResidentsEditTitle
        }
    }

    private var cancelButton: some View {
        Button {
            dismiss()
        } label: {
            Text(.setupDoctorCancel)
        }
        .disabled(saving)
        .accessibilityIdentifier("doctor.cancel")
    }

    private var saveButton: some View {
        Button(action: save) {
            Text(.setupDoctorSave)
        }
        .disabled(saving)
        .accessibilityIdentifier("doctor.save")
    }

    // MARK: Seeding from the doctor being edited (the web form's initial state)

    private func seed() {
        guard !seeded else { return }
        seeded = true
        var f = DoctorFormFields()
        f.resident = target.resident
        f.contractedFraction = "1"
        let initial = target.doctorId.flatMap(dept.doctor)
        let known = Set(grades.map(\.id))
        if let doc = initial {
            f.name = doc.name
            // A doctor whose Grade no longer exists starts with none chosen.
            f.gradeId = known.contains(doc.gradeId) ? doc.gradeId : ""
            f.unitId = doc.unitId ?? ""
            f.phone = doc.phone ?? ""
            f.contractedFraction = doc.contractedFraction.map(SetupNumber.text) ?? "1"
            f.activeFrom = doc.activeFrom ?? ""
            f.activeTo = doc.activeTo ?? ""
            f.trainingLevel = doc.trainingLevel.map(String.init) ?? ""
            f.orWeekdays = doc.orWeekdays
            f.orDates = doc.orDates
            f.orCancelled = doc.orCancelled
            f.clinics = doc.clinics.map { .init(weekday: $0.weekday, part: $0.part) }
            f.clinicDates = doc.clinicDates.map { .init(date: $0.date, part: $0.part) }
            f.clinicCancelled = doc.clinicCancelled
            f.maxCalls = doc.maxCallsPerMonth.map(String.init) ?? ""
            f.maxWeekends = doc.maxWeekendsPerMonth.map(String.init) ?? ""
            f.blockedWeekdays = doc.blockedWeekdays
            f.excludedSlotIds = doc.excludedSlotIds
            if target.resident {
                f.attachments = dept.attachments.filter { $0.residentId == doc.id }.map { .init(consultantId: $0.consultantId, from: $0.from, to: $0.to) }
            }
        } else {
            f.gradeId = grades.first?.id ?? ""
        }
        fields = f
    }

    // MARK: Sections

    @ViewBuilder private var main: some View {
        SetupFormField(label: String(localized: .setupDoctorName), text: $fields.name, identifier: "doctor.name",
                       error: nameError ? String(localized: .setupDoctorNameRequired) : nil)
            .onChange(of: fields.name) { nameError = false }
        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
            SetupPicker(label: String(localized: .setupDoctorGrade), selection: $fields.gradeId,
                        options: (fields.gradeId.isEmpty ? [("", String(localized: .setupDoctorGradeChoose))] : []) + grades.map { ($0.id, $0.name) },
                        identifier: "doctor.grade")
                .onChange(of: fields.gradeId) { gradeError = false }
            if gradeError { SetupError(text: Text(.setupDoctorGradeRequired)) }
        }
        SetupPicker(label: model.view?.unitLabel ?? dept.unitLabel, selection: $fields.unitId,
                    options: [("", SetupWords.dash)] + dept.units.map { ($0.id, $0.name) }, identifier: "doctor.unit")
        if target.resident {
            SetupPicker(label: String(localized: .setupDoctorTrainingLevel), selection: $fields.trainingLevel,
                        options: [("", String(localized: .setupDoctorTrainingLevelBlank))] + (1...5).map { (String($0), String(localized: .setupDoctorTrainingLevelR($0))) },
                        identifier: "doctor.level")
        }
        SetupFormField(label: String(localized: .setupDoctorPhone), text: $fields.phone, identifier: "doctor.phone",
                       keyboard: .phonePad, hint: String(localized: .setupDoctorPhoneHint))
        SetupFormField(label: String(localized: .setupDoctorFte), text: Binding(
            get: { fields.contractedFraction ?? "1" },
            set: { fields.contractedFraction = $0; fteError = false }
        ), identifier: "doctor.fte", keyboard: .decimalPad, shortTitle: String(localized: .setupDoctorFteShort),
           hint: String(localized: .setupDoctorFteHint), error: fteError ? String(localized: .setupDoctorFteError) : nil,
           accessibilityLabel: String(localized: .setupDoctorFte))
        OptionalDateRow(label: String(localized: .setupDoctorActiveFrom), iso: $fields.activeFrom, identifier: "doctor.activeFrom")
        OptionalDateRow(label: String(localized: .setupDoctorActiveTo), iso: $fields.activeTo, identifier: "doctor.activeTo")
        SetupHint(Text(.setupDoctorActiveHint))
    }

    /// OR Days and OPD Sessions (the web's SessionEditor).
    @ViewBuilder private var sessionEditor: some View {
        WeekdayChips(label: String(localized: .setupDoctorOrDays), selected: fields.orWeekdays, identifier: "doctor.orDays") { fields.orWeekdays = $0 }
        SetupHint(Text(.setupDoctorOrDaysHint))
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
            SetupLabel(Text(.setupDoctorClinics))
            SetupHint(Text(.setupDoctorClinicsHint))
            ForEach(fields.clinics.indices, id: \.self) { i in
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .bottom, spacing: Tokens.Spacing.base * 2) { clinicRow(i) }
                    VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) { clinicRow(i) }
                }
            }
            Button {
                fields.clinics.append(.init(weekday: 0, part: "am"))
            } label: {
                Text(.setupDoctorClinicsAdd)
            }
            .buttonStyle(SetupButtonStyle())
            .accessibilityIdentifier("doctor.clinics.add")
        }
    }

    @ViewBuilder private func clinicRow(_ i: Int) -> some View {
        SetupPicker(label: String(localized: .setupDoctorClinicsWeekday), selection: Binding(
            get: { i < fields.clinics.count ? String(fields.clinics[i].weekday) : "0" },
            set: { if i < fields.clinics.count, let day = Int($0) { fields.clinics[i].weekday = day } }
        ), options: (0..<7).map { (String($0), SetupWords.weekday($0)) }, identifier: "doctor.clinics.\(i).weekday")
        partPicker(Binding(
            get: { i < fields.clinics.count ? fields.clinics[i].part : "am" },
            set: { if i < fields.clinics.count { fields.clinics[i].part = $0 } }
        ), identifier: "doctor.clinics.\(i).part")
        Button {
            if i < fields.clinics.count { fields.clinics.remove(at: i) }
        } label: {
            Text(.setupDoctorClinicsRemove)
        }
        .buttonStyle(SetupButtonStyle())
        .accessibilityLabel(Text(verbatim: "\(String(localized: .setupDoctorClinicsRemove)): \(i < fields.clinics.count ? SetupWords.clinic(weekday: fields.clinics[i].weekday, part: fields.clinics[i].part) : "")"))
        .accessibilityIdentifier("doctor.clinics.\(i).remove")
    }

    private func partPicker(_ selection: Binding<String>, identifier: String) -> some View {
        SetupPicker(label: String(localized: .setupDoctorClinicsPart), selection: selection,
                    options: [("am", SetupWords.part("am")), ("pm", SetupWords.part("pm"))], identifier: identifier)
    }

    /// One-off changes: extra and cancelled OR Days and OPD Sessions.
    @ViewBuilder private var oneOff: some View {
        DateListEditor(label: String(localized: .setupDoctorOneOffOrDates), dates: $fields.orDates, identifier: "doctor.orDates")
        DateListEditor(label: String(localized: .setupDoctorOneOffOrCancelled), dates: $fields.orCancelled, identifier: "doctor.orCancelled")
        ExtraClinicList(clinicDates: $fields.clinicDates, partPicker: partPicker)
        DateListEditor(label: String(localized: .setupDoctorOneOffClinicCancelled), dates: $fields.clinicCancelled, identifier: "doctor.clinicCancelled")
    }

    /// The Exception: monthly maximums, weekdays never on call, Slots never filled.
    @ViewBuilder private var exception: some View {
        SetupHint(Text(.setupDoctorExceptionHint))
        SetupFormField(label: String(localized: .setupDoctorExceptionMaxCalls), text: Binding(
            get: { fields.maxCalls }, set: { fields.maxCalls = NumberText.digits($0) }
        ), identifier: "doctor.maxCalls", keyboard: .numberPad, shortTitle: String(localized: .setupDoctorExceptionMaxCallsShort))
        SetupFormField(label: String(localized: .setupDoctorExceptionMaxWeekends), text: Binding(
            get: { fields.maxWeekends }, set: { fields.maxWeekends = NumberText.digits($0) }
        ), identifier: "doctor.maxWeekends", keyboard: .numberPad, shortTitle: String(localized: .setupDoctorExceptionMaxWeekendsShort))
        WeekdayChips(label: String(localized: .setupDoctorExceptionBlockedWeekdays), selected: fields.blockedWeekdays, identifier: "doctor.blocked") {
            fields.blockedWeekdays = $0
        }
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 1.5) {
            SetupLabel(Text(.setupDoctorExceptionExcludedSlots))
            if dept.slots.isEmpty {
                SetupHint(Text(.setupDoctorExceptionExcludedSlotsNone))
            } else {
                ForEach(dept.slots) { slot in
                    Toggle(isOn: Binding(
                        get: { fields.excludedSlotIds.contains(slot.id) },
                        set: { on in
                            // Ticked order, as the web's checkboxes keep it.
                            fields.excludedSlotIds = on ? fields.excludedSlotIds.filter { $0 != slot.id } + [slot.id] : fields.excludedSlotIds.filter { $0 != slot.id }
                        }
                    )) {
                        Text(verbatim: slot.name).font(.system(Tokens.TextStyle.base)).foregroundStyle(Color("Text"))
                    }
                    .tint(Color("Accent"))
                    .accessibilityIdentifier("doctor.excludedSlot.\(slot.id)")
                }
            }
        }
    }

    // MARK: Attachments (residents)

    @ViewBuilder private var attachments: some View {
        SetupHeading(Text(.setupDoctorAttachments))
        SetupHint(Text(.setupDoctorAttachmentsHint))
        ForEach(fields.attachments.indices, id: \.self) { i in
            AttachmentDraftRow(index: i, fields: $fields, consultants: consultants, dept: dept, model: model)
        }
        Button {
            let core = model.core
            Task {
                guard let range = try? await core.thisMonthRange() else { return }
                fields.attachments.append(.init(consultantId: consultants.first?.id ?? "", from: range.from, to: range.to))
            }
        } label: {
            Text(.setupDoctorAttachmentsAdd)
        }
        .buttonStyle(SetupButtonStyle())
        .disabled(consultants.isEmpty)
        .accessibilityIdentifier("doctor.attachment.add")
    }

    // MARK: Save

    private func save() {
        let form = fields
        let doctorId = target.doctorId
        let core = model.core
        let id = dept.id
        saving = true
        let failure = FormFailure()
        Task {
            let applied = await model.run { state in
                switch try await core.saveDoctor(state, id, doctorId: doctorId, form: form) {
                case .success(let next): return next
                case .failure(let error):
                    failure.error = error
                    return state
                }
            }
            saving = false
            switch failure.error {
            case .nameRequired: nameError = true
            case .gradeRequired: gradeError = true
            case .fte: fteError = true
            case nil: if applied { dismiss() }
            }
        }
    }

    @MainActor private final class FormFailure {
        var error: DoctorFormError?
    }
}

/// One Attachment: consultant, From and To, the quick fills, and what the resident inherits.
struct AttachmentDraftRow: View {
    let index: Int
    @Binding var fields: DoctorFormFields
    let consultants: [DepartmentSnapshot.Doctor]
    let dept: DepartmentSnapshot
    let model: SetupModel
    @State private var summary: String?

    private var draft: DoctorFormFields.AttachmentDraft? { index < fields.attachments.count ? fields.attachments[index] : nil }

    var body: some View {
        if let draft {
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
                SetupPicker(label: String(localized: .setupDoctorAttachmentsConsultant), selection: Binding(
                    get: { draft.consultantId },
                    set: { value in if index < fields.attachments.count { fields.attachments[index].consultantId = value } }
                ), options: consultants.map { ($0.id, $0.name) } + (consultants.contains { $0.id == draft.consultantId } ? [] : [(draft.consultantId, SetupWords.dash)]),
                identifier: "doctor.attachment.\(index).consultant")
                RequiredDateRow(label: String(localized: .setupDoctorAttachmentsFrom), iso: Binding(
                    get: { draft.from }, set: { if index < fields.attachments.count { fields.attachments[index].from = $0 } }
                ), identifier: "doctor.attachment.\(index).from")
                RequiredDateRow(label: String(localized: .setupDoctorAttachmentsTo), iso: Binding(
                    get: { draft.to }, set: { if index < fields.attachments.count { fields.attachments[index].to = $0 } }
                ), identifier: "doctor.attachment.\(index).to")
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: Tokens.Spacing.base * 2) { quickFills }
                    VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) { quickFills }
                }
                if let summary {
                    Text(verbatim: summary)
                        .font(.system(Tokens.TextStyle.sm))
                        .foregroundStyle(Color("Muted"))
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("doctor.attachment.\(index).summary")
                }
            }
            .padding(Tokens.Spacing.base * 3)
            .overlay(RoundedRectangle(cornerRadius: Tokens.Radius.lg).strokeBorder(Color("Line")))
            .task(id: draft) { await loadSummary(draft) }
        }
    }

    @ViewBuilder private var quickFills: some View {
        Button { fill(quarter: false) } label: { Text(.setupDoctorAttachmentsThisMonth) }
            .buttonStyle(SetupButtonStyle())
            .accessibilityIdentifier("doctor.attachment.\(index).thisMonth")
        Button { fill(quarter: true) } label: { Text(.setupDoctorAttachmentsThisQuarter) }
            .buttonStyle(SetupButtonStyle())
            .accessibilityIdentifier("doctor.attachment.\(index).thisQuarter")
        Button {
            if index < fields.attachments.count { fields.attachments.remove(at: index) }
        } label: {
            Text(.setupDoctorAttachmentsRemove)
        }
        .buttonStyle(SetupButtonStyle(kind: .danger))
        .accessibilityIdentifier("doctor.attachment.\(index).remove")
    }

    /// "This month" / "This quarter" on today's local date (dates.ts, in the core).
    private func fill(quarter: Bool) {
        let core = model.core
        let i = index
        Task {
            guard let range = try? await (quarter ? core.thisQuarterRange() : core.thisMonthRange()), i < fields.attachments.count else { return }
            fields.attachments[i].from = range.from
            fields.attachments[i].to = range.to
        }
    }

    /// The inherited sessions summary (the web's inheritedSummary), for a complete Attachment.
    private func loadSummary(_ draft: DoctorFormFields.AttachmentDraft) async {
        guard !draft.consultantId.isEmpty, !draft.from.isEmpty, !draft.to.isEmpty,
              dept.doctor(draft.consultantId) != nil, let state = model.session?.state else {
            summary = nil
            return
        }
        let text = try? await model.core.inheritedSummary(state, dept.id, consultantId: draft.consultantId, from: draft.from, to: draft.to)
        if !Task.isCancelled { summary = text }
    }
}

/// Extra OPD Sessions: dated, morning or afternoon (the web's ExtraClinicList).
struct ExtraClinicList<PartPicker: View>: View {
    @Binding var clinicDates: [DoctorFormFields.ClinicDate]
    let partPicker: (Binding<String>, String) -> PartPicker
    @State private var draft = Date()

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 1.5) {
            SetupLabel(Text(.setupDoctorOneOffClinicDates))
            ForEach(clinicDates.indices, id: \.self) { i in
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .bottom, spacing: Tokens.Spacing.base * 2) { row(i) }
                    VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) { row(i) }
                }
            }
            ViewThatFits(in: .horizontal) {
                HStack(spacing: Tokens.Spacing.base * 2) { adder }
                VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) { adder }
            }
        }
    }

    @ViewBuilder private func row(_ i: Int) -> some View {
        Text(verbatim: i < clinicDates.count ? SetupWords.date(clinicDates[i].date) : "")
            .font(.system(Tokens.TextStyle.base))
            .foregroundStyle(Color("Text"))
        partPicker(Binding(
            get: { i < clinicDates.count ? clinicDates[i].part : "am" },
            set: { if i < clinicDates.count { clinicDates[i].part = $0 } }
        ), "doctor.clinicDates.\(i).part")
        Button {
            if i < clinicDates.count { clinicDates.remove(at: i) }
        } label: {
            Text(.setupDoctorClinicsRemove)
        }
        .buttonStyle(SetupButtonStyle())
        .accessibilityLabel(Text(.dateListRemoveLabel(i < clinicDates.count ? SetupWords.date(clinicDates[i].date) : "")))
    }

    @ViewBuilder private var adder: some View {
        DatePicker(selection: $draft, displayedComponents: .date) { Text(.setupDoctorOneOffClinicDates) }
            .labelsHidden()
            .accessibilityLabel(Text(.setupDoctorOneOffClinicDates))
            .accessibilityIdentifier("doctor.clinicDates.draft")
        Button {
            // Morning by default, kept in date order (the web's add()).
            clinicDates = (clinicDates + [.init(date: SetupClock.isoDate(draft), part: "am")]).sorted { $0.date < $1.date }
        } label: {
            Text(.dateListAdd)
        }
        .buttonStyle(SetupButtonStyle())
        .accessibilityLabel(Text(verbatim: "\(String(localized: .dateListAdd)): \(String(localized: .setupDoctorOneOffClinicDates))"))
        .accessibilityIdentifier("doctor.clinicDates.add")
    }
}
