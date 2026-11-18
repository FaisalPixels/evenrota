import SwiftUI
import UniformTypeIdentifiers

struct RotaPublicationSheet: View {
    let model: RotaModel
    let history: Bool
    @Environment(DocumentSession.self) private var session
    @Environment(\.dismiss) private var dismiss
    @State private var note = ""
    @State private var backup: BackupDocument?
    @State private var exporting = false
    @State private var deliveryFailed = false
    @State private var delivered = false
    @State private var publishing = false
    @State private var openedEpoch: Int?
    @State private var openedDepartment: String?
    @State private var openedMonth: String?

    private var contextMatches: Bool {
        openedEpoch == session.loadEpoch &&
            openedDepartment == session.state.flatMap { DepartmentSnapshot.active(in: $0)?.id } &&
            openedMonth == model.month
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
                    if !contextMatches {
                        SetupHint(Text(.rotaPublicationChanged))
                    } else if let backup {
                        backupResult(backup)
                    } else if model.isLoadingPublication {
                        ProgressView().accessibilityLabel(Text(.rotaLoading))
                    } else {
                        if let error = model.error { SetupError(text: Text(verbatim: error)) }
                        if history, let result = model.revisionHistory {
                            revisions(result)
                        } else if !history, let review = model.publicationPreview {
                            publication(review)
                        } else {
                            SetupHint(Text(.rotaPublicationChanged))
                        }
                        if !publishing {
                            Button { Task { await model.reviewPublication(history: history) } } label: { Text(.rotaRefresh) }
                                .buttonStyle(SetupButtonStyle())
                                .accessibilityIdentifier("rota.publication.refresh")
                        }
                    }
                    Button { dismiss() } label: { Text(.rotaClose) }
                        .buttonStyle(SetupButtonStyle())
                        .disabled(publishing)
                        .accessibilityIdentifier("rota.publication.close")
                }
                .tint(Color("AccentStrong"))
                .padding(Tokens.Spacing.base * 4)
            }
            .modifier(KeyboardDoneBar())
            .formScreen()
            .navigationTitle(Text(history ? .rotaRevisionHistory : .rotaPublishReview))
            .navigationBarTitleDisplayMode(.inline)
            .interactiveDismissDisabled(publishing)
            .task {
                openedEpoch = session.loadEpoch
                openedDepartment = session.state.flatMap { DepartmentSnapshot.active(in: $0)?.id }
                openedMonth = model.month
                await model.reviewPublication(history: history)
            }
            .fileExporter(isPresented: $exporting, document: backup, contentType: .json,
                          defaultFilename: backup?.fileName) { result in
                guard contextMatches, let backup else { return }
                switch result {
                case .success:
                    delivered = true
                    deliveryFailed = false
                    session.markBackup(at: backup.exportedAt)
                case .failure(let error):
                    let error = error as NSError
                    deliveryFailed = !(error.domain == NSCocoaErrorDomain && error.code == NSUserCancelledError)
                }
            }
        }
    }

    private func publication(_ review: RotaPublishPreview) -> some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) {
            SetupHeading(Text(.rotaRevisionNumber(review.number)))
            SetupHint(Text(.rotaPublishHint))
            Text(.rotaPublicationMissing(review.missingPlaces, review.affectedCells))
            Text(.rotaPublicationBreaks(review.hardCount, review.strictCount))
            RotaBreakList(breaks: review.breaks)
            if let followingMonth = review.followingMonth, !followingMonth.breaks.isEmpty {
                SetupHeading(Text(.rotaPublicationFollowingMonth(followingMonth.month)))
                RotaBreakList(breaks: followingMonth.breaks)
            }
            if !review.first {
                if review.accepted && review.changes.isEmpty {
                    SetupHint(Text(.rotaPublicationCallBackHoursOnly))
                } else {
                    SetupHeading(Text(.rotaPublicationChanges))
                    changes(review.changes)
                    SetupHeading(Text(.rotaPublicationDoctors))
                    ForEach(review.affectedDoctors, id: \.id) { doctor in
                        Text(verbatim: doctor.name)
                    }
                }
            }
            VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
                SetupLabel(Text(.rotaPublicationNote))
                    .accessibilityIdentifier("rota.publication.noteLabel")
                TextField(text: $note,
                          prompt: Text(.rotaPublicationNote).foregroundStyle(Color("Muted")),
                          axis: .vertical) { Text(.rotaPublicationNote) }
                    .textFieldStyle(.plain)
                    .foregroundStyle(Color("Text"))
                    .padding(.horizontal, Tokens.Spacing.base * 3)
                    .padding(.vertical, Tokens.Spacing.base * 2.5)
                    .frame(minHeight: 44)
                    .background(Color("Canvas"), in: RoundedRectangle(cornerRadius: Tokens.Radius.lg))
                    .overlay(RoundedRectangle(cornerRadius: Tokens.Radius.lg).strokeBorder(Color("Line")))
                    .disabled(publishing)
                    .accessibilityIdentifier("rota.publication.note")
            }
            if !model.canApplyPublication && !publishing {
                SetupHint(Text(.rotaPublicationChanged))
            }
            Button {
                publishing = true
                Task {
                    let made = await model.publish(note: note)
                    if contextMatches { backup = made }
                    publishing = false
                }
            } label: { Text(.rotaPublishConfirm) }
            .buttonStyle(SetupButtonStyle(kind: .primary))
            .disabled(!model.canApplyPublication || publishing)
            .accessibilityIdentifier("rota.publication.confirm")
        }
    }

    private func backupResult(_ file: BackupDocument) -> some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) {
            SetupHeading(Text(.rotaPublicationComplete))
            SaveStatusLabel()
            SetupHint(Text(.rotaPublicationBackupHint))
            if deliveryFailed {
                SetupError(text: Text(.rotaPublicationBackupFailed))
                    .accessibilityIdentifier("rota.publication.backup.failed")
            }
            if delivered {
                Text(.rotaPublicationBackupSaved)
                    .accessibilityIdentifier("rota.publication.backup.saved")
            }
            Button {
                deliveryFailed = false
                exporting = true
            } label: { Text(.backupExport) }
            .buttonStyle(SetupButtonStyle(kind: .primary))
            .accessibilityIdentifier("rota.publication.backup")
        }
    }

    private func revisions(_ result: RotaRevisionHistory) -> some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) {
            if result.revisions.isEmpty { SetupHint(Text(.rotaRevisionHistoryEmpty)) }
            ForEach(result.revisions, id: \.number) { revision in
                DisclosureGroup {
                    VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
                        Text(verbatim: BackupDates.date(from: revision.publishedAt)?
                            .formatted(date: .abbreviated, time: .shortened) ?? revision.publishedAt)
                        if let note = revision.note { Text(verbatim: note) }
                        if let source = revision.importedFrom { Text(verbatim: source) }
                        changes(revision.changes)
                        if let callBackHoursChanges = revision.callBackHoursChanges, !callBackHoursChanges.isEmpty {
                            VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
                                Text(.rotaCallBackHoursHistoryHeading).font(.headline)
                                ForEach(Array(callBackHoursChanges.enumerated()), id: \.offset) { _, change in
                                    Text(.rotaCallBackHoursHistoryChange(
                                        change.slotName,
                                        RotaWords.date(change.date),
                                        change.doctorName,
                                        callBackHoursValue(change.before),
                                        callBackHoursValue(change.after)
                                    ))
                                }
                            }
                        }
                        ForEach(Array(revision.holders.enumerated()), id: \.offset) { _, call in
                            VStack(alignment: .leading) {
                                Text(verbatim: RotaWords.date(call.date))
                                Text(verbatim: call.slotName).font(.headline)
                                Text(verbatim: call.doctorName)
                                if let hours = call.callBackHours {
                                    Text(.rotaCallBackHours(hours.formatted()))
                                }
                            }
                            .padding(.vertical, Tokens.Spacing.base)
                        }
                    }
                } label: {
                    Text(.rotaRevisionNumber(revision.number))
                        .font(.headline)
                        .padding(.vertical, Tokens.Spacing.base * 2)
                }
                .accessibilityIdentifier("rota.revision.\(revision.number)")
            }
        }
    }

    private func callBackHoursValue(_ hours: Double?) -> String {
        hours?.formatted() ?? String(localized: .rotaCallBackHoursHistoryNotRecorded)
    }

    private func changes(_ changes: [RotaPublicationChange]) -> some View {
        ForEach(Array(changes.enumerated()), id: \.offset) { _, change in
            VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
                Text(verbatim: RotaWords.date(change.date))
                Text(verbatim: change.slotName).font(.headline)
                Text(change.kind == "cover" ? .rotaFindCover : change.kind == "swap" ? .rotaSwap : .rotaPublicationAssignment)
                    .font(.caption)
                Text(.rotaPublicationFrom(change.fromName ?? String(localized: .rotaUnassigned)))
                Text(.rotaPublicationTo(change.toName ?? String(localized: .rotaUnassigned)))
            }
        }
    }
}
