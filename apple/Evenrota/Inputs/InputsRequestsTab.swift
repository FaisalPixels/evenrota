// The Day-off Requests tab (the web's DayOffRequests.tsx): the month's
// requests with their gates. Approving runs, in order: the monthly cap
// (blocks, changes nothing), then the unfillable check in the core (a
// dialog with "Approve anyway" / "Cancel"), and only then persists — with
// the request re-read from the store first, so one deleted or changed
// while the check ran is never approved (206y step 14). While the check
// runs every Approve is disabled, and the checked row's Decline, Reset
// and Delete too.
import SwiftUI

/// One deadline of the month (the web's DeadlineEditor): a date picker
/// with the countdown badge and Clear. Shared by the Requests tab's top
/// and the Deadlines tab.
struct InputsDeadlineEditor: View {
    let dept: DepartmentSnapshot
    let model: InputsModel
    let field: String // 'requestDeadline' or 'dueDate'

    private var value: String? {
        field == "requestDeadline" ? model.view?.requestDeadline : model.view?.dueDate
    }

    private var countdown: CountdownParts? {
        field == "requestDeadline" ? model.view?.requestDeadlineCountdown : model.view?.dueDateCountdown
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
                InputsDateField(label: field == "requestDeadline" ? String(localized: .inputsDeadlinesRequestDeadline) : String(localized: .inputsDeadlinesDueDate),
                                iso: Binding(
                                    get: { value ?? "" },
                                    set: { set($0) }
                                ), identifier: "inputs.deadline.\(field)",
                                emptyLabel: value == nil ? String(localized: .setupDoctorNotSet) : nil)
                if let countdown {
                    InputsBadge(text: Text(verbatim: InputsWords.countdown(countdown)),
                                kind: countdown.variant == "hard" ? .hard : countdown.variant == "strict" ? .strict : .muted)
                }
                // Keep the action row's space when there is nothing to clear,
                // without leaving a disabled control in the accessibility tree.
                HStack {
                    if value != nil {
                        Button {
                            set(nil)
                        } label: {
                            Text(.inputsDeadlinesClear)
                        }
                        .buttonStyle(SetupButtonStyle())
                        .accessibilityIdentifier("inputs.deadline.\(field).clear")
                    }
                    Spacer(minLength: 0)
                }
                .frame(minHeight: 44, alignment: .leading)
            }
            SetupHint(field == "requestDeadline" ? Text(.inputsDeadlinesRequestDeadlineHint) : Text(.inputsDeadlinesDueDateHint))
        }
        .accessibilityElement(children: .contain)
    }

    /// Nil clears the field entirely — never an empty string.
    private func set(_ next: String?) {
        let core = model.core
        let deptId = dept.id
        let month = model.month
        let field = field
        model.send("inputs.deadline.\(field)") { state in
            try await core.setDeadline(state, deptId, month: month, field: field, value: next)
        }
    }
}

struct InputsRequestsTab: View {
    let dept: DepartmentSnapshot
    let model: InputsModel
    let state: Data
    @State private var draft: Draft?
    @State private var lateOk = false
    @State private var notice: String?
    /// The request whose unfillable check is running; its row's actions are disabled meanwhile.
    @State private var checkingId: String?
    @State private var approvalTask: Task<Void, Never>?
    @State private var pendingApproval: PendingApproval?

    struct Draft: Equatable {
        var doctorId = ""
        var date = ""
        var note = ""
    }

    struct PendingApproval: Equatable {
        let request: RequestRef
        let unfillable: [UnfillableSlotView]
    }

    private var view: InputsViewData? { model.view }

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
            InputsDeadlineEditor(dept: dept, model: model, field: "requestDeadline")
            HStack {
                Button {
                    draft = Draft(doctorId: view?.doctors.first?.id ?? "", date: view?.monthStart ?? "\(model.month)-01", note: "")
                    lateOk = false
                } label: {
                    Text(.inputsRequestsAdd)
                }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("inputs.requests.add")
                Spacer(minLength: 0)
            }
            if let notice {
                Text(verbatim: notice)
                    .font(.system(Tokens.TextStyle.sm, weight: .medium))
                    .foregroundStyle(Color("Hard"))
                    .padding(Tokens.Spacing.base * 2)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Color("Surface2"), in: RoundedRectangle(cornerRadius: Tokens.Radius.lg))
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("inputs.requests.notice")
            }
            requestsList
            if checkingId != nil {
                SetupHint(Text(.inputsRequestsChecking))
                    .accessibilityIdentifier("inputs.requests.checking")
            }
            if let draft { formCard(draft) }
            if let pending = pendingApproval {
                unfillableDialog(pending)
            }
        }
        .modifier(KeyboardDoneBar())
        .onDisappear {
            approvalTask?.cancel()
            approvalTask = nil
            checkingId = nil
            pendingApproval = nil
        }
    }

    // MARK: The list

    @ViewBuilder private var requestsList: some View {
        let rows = view?.requests ?? []
        if rows.isEmpty {
            SetupHint(Text(.inputsRequestsNone(model.month)))
        } else {
            SetupCard(identifier: "inputs.requests.rows") {
                ForEach(rows) { row in
                    requestRow(row)
                    Divider().overlay(Color("Line"))
                }
            }
        }
    }

    private func requestRow(_ row: RequestRow) -> some View {
        let checkingThis = checkingId == row.id
        return VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
            HStack(spacing: Tokens.Spacing.base * 2) {
                Text(verbatim: row.doctorName)
                    .font(.system(Tokens.TextStyle.base, weight: .medium))
                    .foregroundStyle(Color("Text"))
                Spacer(minLength: 0)
                InputsBadge(text: Text(verbatim: InputsWords.status(row.status)),
                            kind: row.status == "approved" ? .ok : row.status == "declined" ? .hard : .muted)
            }
            HStack(spacing: Tokens.Spacing.base * 2) {
                if let shown = InputsWords.shortDate(row.date) {
                    Text(verbatim: shown)
                        .font(.system(Tokens.TextStyle.base))
                        .foregroundStyle(Color("Text"))
                } else {
                    InputsBadge(text: Text(.inputsInvalidDate), kind: .hard)
                }
                if let note = row.note, !note.isEmpty {
                    Text(verbatim: note)
                        .font(.system(Tokens.TextStyle.base))
                        .foregroundStyle(Color("Muted"))
                }
                Spacer(minLength: 0)
                if row.status == "pending" {
                    Button {
                        approve(row.ref)
                    } label: {
                        if checkingId != nil { ProgressView().controlSize(.small) } else { Text(.inputsRequestsApprove) }
                    }
                    .buttonStyle(SetupButtonStyle(kind: .primary))
                    .disabled(checkingId != nil)
                    .accessibilityIdentifier("inputs.requests.approve.\(row.id)")
                    Button {
                        setStatus(row.ref, "declined")
                    } label: {
                        Text(.inputsRequestsDecline)
                    }
                    .buttonStyle(SetupButtonStyle())
                    .disabled(checkingThis)
                    .accessibilityIdentifier("inputs.requests.decline.\(row.id)")
                } else {
                    Button {
                        setStatus(row.ref, "pending")
                    } label: {
                        Text(.inputsRequestsReset)
                    }
                    .buttonStyle(SetupButtonStyle())
                    .disabled(checkingThis)
                    .accessibilityIdentifier("inputs.requests.reset.\(row.id)")
                }
                Button {
                    remove(row.ref)
                } label: {
                    Text(.inputsDelete)
                }
                .buttonStyle(SetupButtonStyle())
                .disabled(checkingThis)
                .accessibilityIdentifier("inputs.requests.delete.\(row.id)")
            }
        }
        .padding(.vertical, Tokens.Spacing.base)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text(verbatim: "\(row.doctorName), \(row.date), \(InputsWords.status(row.status))\(row.note.map { ", \($0)" } ?? "")"))
    }

    // MARK: The add form

    private func formCard(_ draft: Draft) -> some View {
        SetupCard(identifier: "inputs.requests.form") {
            SetupHeading(Text(.inputsRequestsAddTitle))
            SetupPicker(label: String(localized: .inputsRequestsDoctor), selection: Binding(
                get: { draft.doctorId },
                set: { self.draft?.doctorId = $0 }
            ), options: (view?.doctors ?? []).map { ($0.id, $0.name) }, identifier: "inputs.requests.form.doctor")
            InputsDateField(label: String(localized: .inputsColDate), iso: Binding(
                get: { draft.date },
                set: { self.draft?.date = $0 }
            ), identifier: "inputs.requests.form.date", range: monthRange)
            SetupFormField(label: String(localized: .inputsColNote), text: Binding(
                get: { draft.note },
                set: { self.draft?.note = $0 }
            ), identifier: "inputs.requests.form.note")
            if view?.deadlinePassed == true {
                Text(.inputsRequestsDeadlinePassed(model.view?.requestDeadline.map { SetupWords.date($0) } ?? ""))
                    .font(.system(Tokens.TextStyle.sm, weight: .medium))
                    .foregroundStyle(Color("Text"))
                    .fixedSize(horizontal: false, vertical: true)
                SetupToggle(on: $lateOk, identifier: "inputs.requests.form.late") {
                    Text(.inputsRequestsAddLate)
                }
            }
            HStack {
                Button {
                    save(draft)
                } label: {
                    Text(.inputsSave)
                }
                .buttonStyle(SetupButtonStyle(kind: .primary))
                .disabled(view?.deadlinePassed == true && !lateOk)
                .accessibilityIdentifier("inputs.requests.save")
                Button {
                    self.draft = nil
                    lateOk = false
                } label: {
                    Text(.inputsCancel)
                }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("inputs.requests.cancel")
            }
        }
    }

    /// The month's own days, so the form cannot leave the month.
    private var monthRange: ClosedRange<Date>? {
        guard let start = SetupClock.date(fromISO: view?.monthStart ?? ""),
              let end = SetupClock.date(fromISO: view?.monthEnd ?? "") else { return nil }
        return start...end
    }

    private func save(_ draft: Draft) {
        let core = model.core
        let deptId = dept.id
        let doctorId = draft.doctorId
        let date = draft.date
        let note = draft.note
        Task {
            await model.run { state in try await core.addDayOffRequest(state, deptId, doctorId: doctorId, date: date, note: note) }
            self.draft = nil
            lateOk = false
        }
    }

    // MARK: The approve flow

    /// Decline and Reset (the plain row buttons); Delete goes straight to the store.
    private func setStatus(_ request: RequestRef, _ status: String) {
        let core = model.core
        let deptId = dept.id
        model.send { state in
            let result = try await core.setRequestStatus(state, deptId, request: request, status: status, snapshot: nil)
            guard case .success(let next) = result else { return state }
            return next
        }
    }

    private func remove(_ request: RequestRef) {
        let core = model.core
        let deptId = dept.id
        let id = request.id
        model.send { state in try await core.removeDayOffRequest(state, deptId, id: id) }
    }

    /// The approved count the cap message quotes, for the request's own
    /// month — the month's requests the view already holds.
    private func approvedCount(_ request: RequestRef) -> Int {
        (view?.requests ?? []).filter { $0.doctorId == request.doctorId && $0.status == "approved" }.count
    }

    private func approve(_ request: RequestRef) {
        notice = nil
        let core = model.core
        let deptId = dept.id
        let month = model.month
        checkingId = request.id
        approvalTask = Task {
            defer { checkingId = nil; approvalTask = nil }
            // 1. The monthly cap: at the cap, nothing changes.
            let gate = (try? await core.canApprove(state, deptId, request: request)) ?? true
            guard !Task.isCancelled else { return }
            if !gate {
                notice = String(localized: .inputsRequestsCapReached(
                    view?.doctorName(request.doctorId) ?? request.doctorId, approvedCount(request), view?.requestCap ?? 0))
                return
            }
            // 2. The unfillable check, in the worker.
            let unfillable = (try? await core.dayOffUnfillable(state, deptId, month: month, request: request)) ?? []
            #if DEBUG
            // UI tests hold the real check's result before it can be applied,
            // so navigation cancellation is tested without a timing race.
            if UserDefaults.standard.bool(forKey: "EvenrotaInputsHoldApproval") {
                do { try await Task.sleep(for: .seconds(60)) } catch { return }
            }
            #endif
            guard !Task.isCancelled else { return }
            // 3. The check ran while the store could change: re-read the
            //    request before anything is applied.
            if !requestIsCurrent(request) {
                notice = String(localized: .inputsRequestsChangedDuringCheck)
                return
            }
            if unfillable.isEmpty {
                approveIfCurrent(request)
            } else {
                pendingApproval = PendingApproval(request: request, unfillable: unfillable)
            }
        }
    }

    /// True when the request is still in the store exactly as the snapshot
    /// knows it: not deleted, same status and dates.
    private func requestIsCurrent(_ snapshot: RequestRef) -> Bool {
        guard let current = view?.requests.first(where: { $0.id == snapshot.id }) else { return false }
        return current.status == snapshot.status && current.date == snapshot.date
    }

    /// Applies the approval only when the request is still exactly the
    /// snapshot the check approved; the core re-checks the cap against the
    /// record it is writing.
    private func approveIfCurrent(_ snapshot: RequestRef) {
        let core = model.core
        let deptId = dept.id
        let name = view?.doctorName(snapshot.doctorId) ?? snapshot.doctorId
        Task {
            let applied = await model.run { state -> Data in
                let result = try await core.setRequestStatus(state, deptId, request: snapshot, status: "approved", snapshot: snapshot)
                switch result {
                case .success(let next):
                    return next
                case .failure(let reason):
                    if reason == .cap {
                        let cap = self.view?.requestCap ?? 0
                        let count = (self.view?.requests ?? []).filter { $0.doctorId == snapshot.doctorId && $0.status == "approved" }.count
                        self.notice = String(localized: .inputsRequestsCapReached(name, count, cap))
                    } else {
                        self.notice = String(localized: .inputsRequestsChangedDuringCheck)
                    }
                    return state
                }
            }
            _ = applied
        }
    }

    // MARK: The unfillable dialog

    private func unfillableDialog(_ pending: PendingApproval) -> some View {
        SetupCard(identifier: "inputs.requests.dialog") {
            SetupHeading(Text(.inputsRequestsUnfillableTitle))
            ForEach(pending.unfillable, id: \.slotId) { slot in
                if slot.reasons.isEmpty {
                    Text(.inputsRequestsUnfillableEmpty(view?.slotName(slot.slotId) ?? slot.slotId, SetupWords.date(slot.date)))
                        .font(.system(Tokens.TextStyle.sm))
                        .foregroundStyle(Color("Text"))
                        .fixedSize(horizontal: false, vertical: true)
                } else {
                    // The reasons are the engine's own words, verbatim
                    // through the core (206y §18(iv), held until the
                    // Arabic plan).
                    Text(.inputsRequestsUnfillableLine(view?.slotName(slot.slotId) ?? slot.slotId, SetupWords.date(slot.date), slot.reasons.joined(separator: "; ")))
                        .font(.system(Tokens.TextStyle.sm))
                        .foregroundStyle(Color("Text"))
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            HStack {
                Button {
                    let request = pending.request
                    pendingApproval = nil
                    // Re-read at confirm time too: the request may have
                    // changed or gone while the dialog was open.
                    approveIfCurrent(request)
                } label: {
                    Text(.inputsRequestsApproveAnyway)
                }
                .buttonStyle(SetupButtonStyle(kind: .primary))
                .accessibilityIdentifier("inputs.requests.approveAnyway")
                Button {
                    pendingApproval = nil
                } label: {
                    Text(.inputsCancel)
                }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("inputs.requests.dialogCancel")
            }
        }
    }
}
