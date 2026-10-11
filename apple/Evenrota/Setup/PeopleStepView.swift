// Setup step 2 (the web's PeopleStep.tsx): the department's Units, and its
// non-resident doctors with OR Days and OPD Sessions. Step 3 (ResidentsStep.tsx)
// lists the residents with their Training Level and current Attachment.
import SwiftUI

/// Which doctor the form edits: nil for a new one.
struct DoctorFormTarget: Identifiable, Hashable {
    let doctorId: String?
    let resident: Bool
    var id: String { "\(resident ? "resident" : "doctor").\(doctorId ?? "new")" }
}

struct PeopleStepView: View {
    let dept: DepartmentSnapshot
    let model: SetupModel
    @State private var unitToRemove: DepartmentSnapshot.Unit?
    @State private var formTarget: DoctorFormTarget?
    @State private var deleting: DepartmentSnapshot.Doctor?
    @State private var importOpen = false

    var body: some View {
        let core = model.core
        let id = dept.id
        let unitWord = model.view?.unitLabel ?? dept.unitLabel
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
            SetupCard {
                SetupHeading(Text(verbatim: model.view?.unitLabelPlural ?? dept.unitLabel))
                SetupHint(Text(.setupPeopleUnitsHint))
                ForEach(dept.units) { unit in
                    VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
                        SetupTextField(label: unitWord, value: unit.name, identifier: "setup.unit.\(unit.id).name") { name in
                            model.send("unit.\(unit.id)") { state in try await core.renameUnit(state, id, unitId: unit.id, name: name) }
                        }
                        Button {
                            unitToRemove = unit
                        } label: {
                            Text(.setupPeopleRemoveUnit)
                        }
                        .buttonStyle(SetupButtonStyle(kind: .danger))
                        .accessibilityLabel(Text(.setupPeopleRemoveUnitLabel(unit.name)))
                        .accessibilityIdentifier("setup.unit.\(unit.id).remove")
                    }
                }
                Button {
                    model.send { state in try await core.addUnit(state, id) }
                } label: {
                    Text(.setupPeopleAddUnit(unitWord))
                }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("setup.unit.add")
            }

            SetupCard {
                SetupHeading(Text(.setupPeopleDoctors))
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: Tokens.Spacing.base * 3) { doctorButtons }
                    VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) { doctorButtons }
                }
                let doctors = dept.consultants
                if doctors.isEmpty {
                    SetupHint(Text(.setupPeopleNoDoctors))
                } else {
                    ForEach(doctors) { doctor in
                        DoctorRow(doctor: doctor, dept: dept, model: model, resident: false,
                                  edit: { formTarget = DoctorFormTarget(doctorId: doctor.id, resident: false) },
                                  delete: { deleting = doctor })
                    }
                }
            }
        }
        .alert(Text(.setupPeopleRemoveUnitTitle(unitWord)), isPresented: Binding(get: { unitToRemove != nil }, set: { if !$0 { unitToRemove = nil } }), presenting: unitToRemove) { unit in
            Button(role: .destructive) {
                model.send { state in try await core.removeUnit(state, id, unitId: unit.id) }
            } label: {
                Text(.setupPeopleRemoveUnitConfirm)
            }
            .accessibilityIdentifier("setup.unit.remove.confirm")
            Button(role: .cancel) {} label: { Text(.setupDoctorCancel) }
        } message: { unit in
            Text(.setupPeopleRemoveUnitPrompt(unitWord, dept.doctors.filter { $0.unitId == unit.id }.count))
        }
        .deleteDoctorAlert($deleting, dept: dept, model: model)
        .sheet(item: $formTarget) { target in
            DoctorFormSheet(target: target, dept: dept, model: model)
        }
        .sheet(isPresented: $importOpen) {
            ImportDoctorsSheet(departmentId: dept.id, model: model)
        }
    }

    @ViewBuilder private var doctorButtons: some View {
        Button {
            importOpen = true
        } label: {
            Text(.importDoctorsButton)
        }
        .buttonStyle(SetupButtonStyle())
        .accessibilityIdentifier("setup.importDoctors")
        Button {
            formTarget = DoctorFormTarget(doctorId: nil, resident: false)
        } label: {
            Text(.setupPeopleAddDoctor)
        }
        .buttonStyle(SetupButtonStyle(kind: .primary))
        .accessibilityIdentifier("setup.doctor.add")
    }
}

struct ResidentsStepView: View {
    let dept: DepartmentSnapshot
    let model: SetupModel
    @State private var formTarget: DoctorFormTarget?
    @State private var deleting: DepartmentSnapshot.Doctor?
    @State private var importOpen = false

    var body: some View {
        SetupCard {
            SetupHeading(Text(.setupResidentsHeading))
            ViewThatFits(in: .horizontal) {
                HStack(spacing: Tokens.Spacing.base * 3) { buttons }
                VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) { buttons }
            }
            let residents = dept.residents
            if residents.isEmpty {
                SetupHint(Text(.setupResidentsNone))
            } else {
                ForEach(residents) { doctor in
                    DoctorRow(doctor: doctor, dept: dept, model: model, resident: true,
                              edit: { formTarget = DoctorFormTarget(doctorId: doctor.id, resident: true) },
                              delete: { deleting = doctor })
                }
            }
        }
        .deleteDoctorAlert($deleting, dept: dept, model: model)
        .sheet(item: $formTarget) { target in
            DoctorFormSheet(target: target, dept: dept, model: model)
        }
        .sheet(isPresented: $importOpen) {
            ImportDoctorsSheet(departmentId: dept.id, model: model)
        }
    }

    @ViewBuilder private var buttons: some View {
        Button {
            importOpen = true
        } label: {
            Text(.importDoctorsButton)
        }
        .buttonStyle(SetupButtonStyle())
        .accessibilityIdentifier("setup.importDoctors")
        Button {
            formTarget = DoctorFormTarget(doctorId: nil, resident: true)
        } label: {
            Text(.setupResidentsAdd)
        }
        .buttonStyle(SetupButtonStyle(kind: .primary))
        .accessibilityIdentifier("setup.resident.add")
    }
}

/// One doctor in a step's list: the web's table row, as label–value lines.
struct DoctorRow: View {
    let doctor: DepartmentSnapshot.Doctor
    let dept: DepartmentSnapshot
    let model: SetupModel
    let resident: Bool
    var edit: () -> Void
    var delete: () -> Void

    var body: some View {
        let unitWord = model.view?.unitLabel ?? dept.unitLabel
        let grade = dept.grade(doctor.gradeId)
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 1.5) {
            Text(verbatim: doctor.name)
                .font(.system(Tokens.TextStyle.base, weight: .semibold))
                .foregroundStyle(Color("Text"))
                .accessibilityAddTraits(.isHeader)
            if let grade {
                line(String(localized: .setupColGrade), grade.name)
            } else if resident {
                line(String(localized: .setupColGrade), doctor.gradeId)
            } else {
                HStack(spacing: Tokens.Spacing.base * 2) {
                    Text(.setupColGrade).foregroundStyle(Color("Muted"))
                    Text(.setupDoctorGradeMissing)
                        .fontWeight(.semibold)
                        .foregroundStyle(Color("Hard"))
                }
                .font(.system(Tokens.TextStyle.sm))
                .accessibilityElement(children: .combine)
            }
            if resident {
                line(String(localized: .setupColTrainingLevel), doctor.trainingLevel.map { String(localized: .setupDoctorTrainingLevelR($0)) } ?? SetupWords.dash)
            }
            line(unitWord, dept.unit(doctor.unitId)?.name ?? SetupWords.dash)
            line(String(localized: .setupColPhone), doctor.phone ?? SetupWords.dash)
            if resident {
                line(String(localized: .setupColAttachment), attachmentText)
            } else {
                line(String(localized: .setupColOrDays), doctor.orWeekdays.map(SetupWords.weekdayShort).joined(separator: ", ").nonEmpty ?? SetupWords.dash)
                line(String(localized: .setupColClinics), doctor.clinics.map { SetupWords.clinic(weekday: $0.weekday, part: $0.part) }.joined(separator: ", ").nonEmpty ?? SetupWords.dash)
            }
            ViewThatFits(in: .horizontal) {
                HStack(spacing: Tokens.Spacing.base * 3) { buttons }
                VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) { buttons }
            }
        }
        .padding(Tokens.Spacing.base * 3)
        .frame(maxWidth: .infinity, alignment: .leading)
        .overlay(RoundedRectangle(cornerRadius: Tokens.Radius.lg).strokeBorder(Color("Line")))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("setup.doctor.\(doctor.id)")
    }

    /// "Dr {consultant}, {range}" for the Attachment covering today, else the earliest.
    private var attachmentText: String {
        guard let current = model.view?.currentAttachments[doctor.id] else { return SetupWords.dash }
        let consultant = dept.doctor(current.consultantId)?.name ?? current.consultantId
        return String(localized: .setupResidentsAttachmentCell(consultant, current.range))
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
        Button(action: edit) {
            Text(.setupPeopleEditDoctor)
        }
        .buttonStyle(SetupButtonStyle())
        .accessibilityLabel(Text(.setupPeopleEditDoctorLabel(doctor.name)))
        .accessibilityIdentifier("setup.doctor.\(doctor.id).edit")
        Button(action: delete) {
            Text(.setupPeopleDeleteDoctor)
        }
        .buttonStyle(SetupButtonStyle(kind: .danger))
        .accessibilityLabel(Text(.setupPeopleDeleteDoctorLabel(doctor.name)))
        .accessibilityIdentifier("setup.doctor.\(doctor.id).delete")
    }
}

extension String {
    var nonEmpty: String? { isEmpty ? nil : self }
}

extension View {
    /// The web's DoctorDeleteDialog: what goes with the doctor, before anything happens.
    func deleteDoctorAlert(_ deleting: Binding<DepartmentSnapshot.Doctor?>, dept: DepartmentSnapshot, model: SetupModel) -> some View {
        let core = model.core
        let id = dept.id
        return alert(
            Text(.setupDoctorDeleteTitle(deleting.wrappedValue?.name ?? "")),
            isPresented: Binding(get: { deleting.wrappedValue != nil }, set: { if !$0 { deleting.wrappedValue = nil } }),
            presenting: deleting.wrappedValue
        ) { doctor in
            Button(role: .destructive) {
                model.send { state in try await core.deleteDoctor(state, id, doctorId: doctor.id) }
            } label: {
                Text(.setupDoctorDeleteConfirm)
            }
            .accessibilityIdentifier("setup.doctor.delete.confirm")
            Button(role: .cancel) {} label: { Text(.setupDoctorCancel) }
        } message: { doctor in
            Text(verbatim: DeleteDoctorText.message(doctor, dept: dept, ranges: model.view?.attachmentRanges ?? []))
        }
    }
}

enum DeleteDoctorText {
    static func message(_ doctor: DepartmentSnapshot.Doctor, dept: DepartmentSnapshot, ranges: [String]) -> String {
        func name(_ id: String) -> String { dept.doctor(id)?.name ?? id }
        func range(_ index: Int) -> String {
            index < ranges.count ? ranges[index] : "\(dept.attachments[index].from) – \(dept.attachments[index].to)"
        }
        let indexed = Array(dept.attachments.enumerated())
        let lines = indexed.filter { $0.element.residentId == doctor.id }.map {
            String(localized: .setupDoctorDeleteAsResident(name($0.element.consultantId), range($0.offset)))
        } + indexed.filter { $0.element.consultantId == doctor.id }.map {
            String(localized: .setupDoctorDeleteAsConsultant(name($0.element.residentId), range($0.offset)))
        }
        if lines.isEmpty { return String(localized: .setupDoctorDeleteNoAttachments) }
        return String(localized: .setupDoctorDeletePrompt) + "\n" + lines.map { "• \($0)" }.joined(separator: "\n")
    }
}
