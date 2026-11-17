import SwiftUI

struct RotaCallSheet: View {
    let model: RotaModel
    let selection: RotaCellSelection
    @Environment(\.dismiss) private var dismiss
    @State private var replacing: String?
    @State private var choosing = false
    @State private var reviewing = false
    @State private var reviewDescription = ""
    @State private var swapping: RotaHolder?
    @State private var recording: RotaHolder?
    @State private var doctorFilter = ""
    @State private var recordedHours = ""
    @State private var explaining = false
    @State private var explanationAttempt = UUID()

    private var slot: RotaSlot? { model.view?.slots.first { $0.id == selection.slotId } }
    private var cell: RotaCell? { slot?.cells.first { $0.date == selection.date } }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                if explaining {
                    explanationActions
                        .padding(Tokens.Spacing.base * 4)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                callContent
            }
            .formScreen()
            .navigationTitle(Text(.rotaCallDetail))
            .navigationBarTitleDisplayMode(.inline)
        }
        .task(id: explaining ? explanationAttempt : nil) {
            guard explaining else { return }
            await model.explain(target: JSONInput.object([
                ("date", .string(selection.date)), ("slotId", .string(selection.slotId))
            ]).data)
        }
        .onDisappear { model.clearProposal() }
    }

    private var callContent: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
                Button {
                    model.clearProposal()
                    dismiss()
                } label: {
                    Text(.rotaClose).fixedSize(horizontal: false, vertical: true)
                }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("rota.close")
                SetupHeading(Text(verbatim: slot?.name ?? selection.slotId))
                ForEach(Array((slot?.identityParts ?? []).enumerated()), id: \.offset) { _, part in
                    Text(verbatim: part).font(.subheadline)
                }
                Text(verbatim: RotaWords.date(selection.date)).font(.subheadline)
                if let error = model.error {
                    SetupError(text: Text(verbatim: error)).accessibilityIdentifier("rota.editError")
                }
                if explaining {
                    explanationReview
                } else if reviewing {
                    review
                } else if choosing {
                    candidateList
                } else if let source = swapping {
                    swapList(source)
                } else if let holder = recording {
                    callBackEntry(holder)
                } else if let cell, let slot {
                    details(cell, slot: slot)
                } else {
                    SetupHint(Text(.rotaContextChanged))
                }
            }
            .foregroundStyle(Color("Text"))
            .tint(Color("AccentStrong"))
            .frame(maxWidth: 640, alignment: .leading)
            .padding(Tokens.Spacing.base * 4)
            .padding(.bottom, Tokens.Spacing.base * 8)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("rota.callDetail")
    }

    private func details(_ cell: RotaCell, slot: RotaSlot) -> some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
            Text(.rotaAssigned(cell.assigned, cell.required))
            ForEach(cell.holders, id: \.doctorId) { holder in
                SetupCard {
                    Text(verbatim: holder.doctorName).font(.headline)
                        .fixedSize(horizontal: false, vertical: true)
                    if holder.pinned { Label { Text(.rotaPinned) } icon: { Image(systemName: "pin.fill") } }
                    if slot.presence == "home" {
                        if let hours = holder.callBackHours {
                            Text(.rotaCallBackHours(hours.formatted()))
                        } else {
                            Text(.rotaCallBackUnrecorded)
                        }
                    }
                    if model.view?.actions.canEdit == true && slot.missingSlot != true {
                        if cell.required > 0 {
                            Button { choose(source: holder.doctorId) } label: {
                                Text(model.view?.published == true ? .rotaFindCover : .rotaReplaceDoctor)
                            }
                                .buttonStyle(SetupButtonStyle())
                                .disabled(!model.canEdit)
                                .accessibilityIdentifier("rota.replace.\(holder.date).\(holder.slotId).\(holder.doctorId)")
                        }
                        Button {
                            prepare(action("toggle-pin", source: holder.doctorId),
                                    summary: String(localized: holder.pinned ? .rotaUnpinSummary(holder.doctorName) : .rotaPinSummary(holder.doctorName)))
                        } label: { Text(holder.pinned ? .rotaUnpin : .rotaPin) }
                        .buttonStyle(SetupButtonStyle())
                        .disabled(!model.canEdit)
                        .accessibilityIdentifier("rota.pin.\(holder.date).\(holder.slotId).\(holder.doctorId)")
                        if model.view?.published == true && cell.required > 0 {
                            Button {
                                model.clearProposal()
                                doctorFilter = ""
                                swapping = holder
                            } label: { Text(.rotaSwap) }
                            .buttonStyle(SetupButtonStyle())
                            .disabled(!model.canEdit)
                            .accessibilityIdentifier("rota.swap.\(holder.date).\(holder.slotId).\(holder.doctorId)")
                        }
                        if slot.presence == "home" {
                            Button {
                                model.clearProposal()
                                recordedHours = holder.callBackHours.map { String($0) } ?? ""
                                recording = holder
                            } label: { Text(.rotaRecordCallBack) }
                            .buttonStyle(SetupButtonStyle())
                            .disabled(!model.canEdit)
                            .accessibilityIdentifier("rota.callBackHours.\(holder.date).\(holder.slotId).\(holder.doctorId)")
                        }
                        Button {
                            prepare(action("remove-one", source: holder.doctorId),
                                    summary: String(localized: .rotaRemoveSummary(holder.doctorName)))
                        } label: { Text(.rotaRemoveCall) }
                        .buttonStyle(SetupButtonStyle())
                        .disabled(!model.canEdit)
                        .accessibilityIdentifier("rota.remove.\(holder.date).\(holder.slotId).\(holder.doctorId)")
                    }
                }
            }
            if model.view?.actions.canEdit == true && slot.missingSlot != true {
                if cell.assigned < cell.required {
                    Button { choose(source: nil) } label: { Text(.rotaAddDoctor) }
                        .buttonStyle(SetupButtonStyle(kind: .primary))
                        .disabled(!model.canEdit)
                        .accessibilityIdentifier("rota.add.\(cell.date).\(slot.id)")
                    if model.view?.published == false {
                        Button {
                            model.clearProposal()
                            explaining = true
                        } label: { Text(.rotaExplain) }
                        .buttonStyle(SetupButtonStyle())
                        .disabled(!model.canEdit)
                        .accessibilityIdentifier("rota.explain")
                    }
                }
                if cell.assigned > 1 {
                    Button {
                        prepare(action("remove-all"), summary: String(localized: .rotaRemoveAll(cell.assigned)))
                    } label: { Text(.rotaRemoveAll(cell.assigned)) }
                        .buttonStyle(SetupButtonStyle())
                        .disabled(!model.canEdit)
                        .accessibilityIdentifier("rota.removeAll.\(cell.date).\(slot.id)")
                }
            }
            if !cell.breaks.isEmpty {
                SetupHeading(Text(.rotaValidation))
                RotaBreakList(breaks: cell.breaks)
            }
        }
    }

    @ViewBuilder private var explanationReview: some View {
        SetupHeading(Text(.rotaExplain))
        SetupHint(Text(.rotaExplanationHint))
        if model.isExplaining {
            ProgressView().accessibilityLabel(Text(.rotaLoading))
        } else if let result = model.explanationPreview {
            if let message = result.message {
                SetupHint(Text(verbatim: message))
                    .accessibilityIdentifier("rota.explanation.message")
            }
            ForEach(Array(result.newlyEmpty.enumerated()), id: \.offset) { _, vacancy in
                SetupCard {
                    Text(.rotaExplanationNewShortage).font(.headline)
                    Text(verbatim: RotaWords.date(vacancy.date))
                    Text(verbatim: vacancy.slotName)
                    Text(.rotaMissingPlaces(vacancy.missing))
                    Text(.rotaExplanationAdditionalMissing(vacancy.additionalMissing))
                }
                .accessibilityIdentifier("rota.explanation.shortage.\(vacancy.date).\(vacancy.slotId)")
            }
            ForEach(Array(result.changes.enumerated()), id: \.offset) { _, change in
                SetupCard {
                    Text(verbatim: RotaWords.date(change.date)).font(.headline)
                    Text(verbatim: change.slotName)
                    Text(verbatim: change.fromName ?? String(localized: .rotaUnassigned))
                    Image(systemName: "arrow.down").accessibilityHidden(true)
                    Text(verbatim: change.toName ?? String(localized: .rotaUnassigned))
                }
            }
            RotaBreakList(breaks: result.addedBreaks)
        }
        if !model.isExplaining && model.explanationPreview == nil {
            Button {
                model.clearProposal()
                explanationAttempt = UUID()
            } label: { Text(.rotaRetry) }
            .buttonStyle(SetupButtonStyle())
            .accessibilityIdentifier("rota.explanation.retry")
        }
    }

    private var explanationActions: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
            if !model.isExplaining, model.explanationPreview?.accepted == true {
                Button {
                    Task {
                        if await model.applyPreview() { explaining = false }
                    }
                } label: { Text(.rotaApplyChange) }
                .buttonStyle(SetupButtonStyle(kind: .primary))
                .disabled(!model.canEdit || model.preview?.accepted != true)
                .accessibilityIdentifier("rota.explanation.apply")
            }
            Button {
                model.clearProposal()
                explaining = false
            } label: { Text(.rotaDismiss) }
            .buttonStyle(SetupButtonStyle())
            .accessibilityIdentifier("rota.explanation.dismiss")
        }
    }

    @ViewBuilder private var candidateList: some View {
        SetupHeading(Text(model.candidates?.coverMode == true ? .rotaFindCover : .rotaChooseDoctor))
        if model.isLoadingCandidates {
            ProgressView().accessibilityLabel(Text(.rotaLoading))
        } else if let candidates = model.candidates, candidates.ok {
            ForEach(Array(candidates.groups.enumerated()), id: \.offset) { _, group in
                if !group.candidates.isEmpty {
                    SetupHeading(Text(verbatim: RotaWords.candidateStatus(group.status)))
                    ForEach(group.candidates, id: \.doctorId) { candidate in
                        Button {
                            let oldName = cell?.holders.first(where: { $0.doctorId == replacing })?.doctorName ?? ""
                            let summary = replacing == nil
                                ? String(localized: .rotaAddSummary(candidate.doctorName))
                                : String(localized: .rotaReplaceSummary(oldName, candidate.doctorName))
                            prepare(action(replacing == nil ? "add" : "replace",
                                           source: replacing, doctor: candidate.doctorId), summary: summary)
                        } label: {
                            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
                                Text(verbatim: candidate.doctorName).font(.headline)
                                ForEach(Array(candidate.reasons.enumerated()), id: \.offset) { _, reason in
                                    Text(verbatim: reason).font(.subheadline)
                                }
                                if let total = candidate.fairnessTotal, candidates.coverMode == true {
                                    Text(.rotaFairnessTotal(total)).font(.footnote)
                                }
                            }
                            .fixedSize(horizontal: false, vertical: true)
                            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                        }
                        .buttonStyle(SetupButtonStyle())
                        .disabled(!model.canEdit || candidate.status == "busy" || candidate.status == "blocked")
                        .accessibilityIdentifier("rota.candidate.\(candidate.doctorId)")
                    }
                }
            }
            if candidates.candidates.isEmpty { SetupHint(Text(.rotaNoCandidates)) }
        } else {
            Button { choose(source: replacing) } label: { Text(.rotaRetry) }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("rota.candidates.retry")
        }
        Button { model.clearProposal(); choosing = false } label: { Text(.rotaDismiss) }
            .buttonStyle(SetupButtonStyle())
    }

    @ViewBuilder private var review: some View {
        SetupHeading(Text(.rotaReviewChange))
        Text(verbatim: reviewDescription).font(.headline)
            .fixedSize(horizontal: false, vertical: true)
        SetupHint(Text(.rotaReviewChangeHint))
        if model.isPreviewing || model.isEditing {
            ProgressView()
        } else if let preview = model.preview {
            if preview.addedBreaks.isEmpty {
                SetupHint(Text(.rotaNoNewBreaks))
            } else {
                RotaBreakList(breaks: preview.addedBreaks)
            }
            if preview.accepted {
                Button {
                    Task {
                        if await model.applyPreview() {
                            reviewing = false
                            choosing = false
                            swapping = nil
                            recording = nil
                        }
                    }
                } label: { Text(.rotaApplyChange) }
                .buttonStyle(SetupButtonStyle(kind: .primary))
                .disabled(!model.canEdit)
                .accessibilityIdentifier("rota.apply")
            }
        } else {
            SetupHint(Text(.rotaContextChanged))
        }
        Button {
            model.clearProposal()
            reviewing = false
            choosing = false
            swapping = nil
            recording = nil
        } label: { Text(.rotaDismiss) }
        .buttonStyle(SetupButtonStyle())
        .accessibilityIdentifier("rota.edit.cancel")
    }

    private func swapList(_ source: RotaHolder) -> some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) {
            SetupHeading(Text(.rotaSwap))
            Text(verbatim: source.doctorName).font(.headline)
            SetupHint(Text(.rotaSwapHint))
            TextField(text: $doctorFilter) { Text(.rotaFilterDoctor) }
                .textFieldStyle(.roundedBorder)
                .accessibilityIdentifier("rota.swap.filter")
            if !(model.view?.slots ?? []).contains(where: { targetSlot in
                targetSlot.holders.contains(where: { isSwapTarget($0, source: source) })
            }) {
                SetupHint(Text(.rotaNoSwapTargets))
            }
            ForEach(model.view?.slots ?? [], id: \.id) { targetSlot in
                ForEach(targetSlot.holders.filter { isSwapTarget($0, source: source) }, id: \.identityKey) { target in
                    Button {
                        let input = JSONInput.object([
                            ("type", .string("swap")),
                            ("a", identity(source)), ("b", identity(target)),
                        ]).data
                        prepare(input, summary: String(localized: .rotaSwapSummary(
                            source.doctorName, RotaWords.date(source.date), slot?.name ?? source.slotId,
                            target.doctorName, RotaWords.date(target.date), targetSlot.name)))
                    } label: {
                        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
                            Text(verbatim: target.doctorName).font(.headline)
                            Text(verbatim: RotaWords.date(target.date))
                            Text(verbatim: targetSlot.name)
                        }
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                    }
                    .buttonStyle(SetupButtonStyle())
                    .disabled(!model.canEdit)
                    .accessibilityIdentifier("rota.swap.target.\(target.date).\(target.slotId).\(target.doctorId)")
                }
            }
            Button { swapping = nil; model.clearProposal() } label: { Text(.rotaDismiss) }
                .buttonStyle(SetupButtonStyle())
        }
    }

    private func isSwapTarget(_ target: RotaHolder, source: RotaHolder) -> Bool {
        target.doctorId != source.doctorId &&
            !(target.date == source.date && target.slotId == source.slotId) &&
            (doctorFilter.isEmpty || target.doctorName.localizedStandardContains(doctorFilter))
    }

    private func callBackEntry(_ holder: RotaHolder) -> some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) {
            SetupHeading(Text(.rotaRecordCallBack))
            Text(verbatim: holder.doctorName).font(.headline)
            SetupHint(Text(.rotaCallBackEntryHint))
            TextField(text: $recordedHours) { Text(.rotaHoursInput) }
                .keyboardType(.decimalPad)
                .textFieldStyle(.roundedBorder)
                .accessibilityIdentifier("rota.callBack.input")
            Button {
                let input = JSONInput.object([
                    ("type", .string("set-call-back")), ("cell", identity(holder)),
                    ("raw", .string(recordedHours)),
                ]).data
                prepare(input, summary: String(localized: .rotaRecordCallBack))
            } label: { Text(.rotaReviewChange) }
            .buttonStyle(SetupButtonStyle(kind: .primary))
            .disabled(!model.canEdit)
            .accessibilityIdentifier("rota.callBack.review")
            Button { recording = nil; model.clearProposal() } label: { Text(.rotaDismiss) }
                .buttonStyle(SetupButtonStyle())
        }
    }

    private func identity(_ holder: RotaHolder) -> JSONInput {
        .object([("date", .string(holder.date)), ("slotId", .string(holder.slotId)),
                 ("doctorId", .string(holder.doctorId))])
    }

    private func choose(source: String?) {
        replacing = source
        choosing = true
        reviewing = false
        let input = action(source == nil ? "add" : "replace", source: source, doctor: "")
        Task { await model.loadCandidates(action: input) }
    }

    private func prepare(_ input: Data, summary: String) {
        reviewDescription = summary
        reviewing = true
        Task { await model.prepareEdit(action: input) }
    }

    private func action(_ type: String, source: String? = nil, doctor: String? = nil) -> Data {
        var cell: [(String, JSONInput)] = [
            ("date", .string(selection.date)), ("slotId", .string(selection.slotId)),
        ]
        if let source { cell.append(("doctorId", .string(source))) }
        var fields: [(String, JSONInput)] = [("type", .string(type)), ("cell", .object(cell))]
        if let doctor { fields.append(("doctorId", .string(doctor))) }
        return JSONInput.object(fields).data
    }
}
