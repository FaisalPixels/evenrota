// The hospital phone directory (plan 230c): the web's ExtensionsPage carried
// to iPhone. Every change is a shared-core call through DirectoryCore; the
// screen keeps only view state (the chosen hospital, the search box, and
// which dialog is open), mirroring the page exactly.
import SwiftUI

@MainActor @Observable
final class ExtensionsModel {
    typealias Transform = @MainActor (Data) async throws -> Data

    @ObservationIgnored let core: DirectoryCore
    @ObservationIgnored private(set) weak var session: DocumentSession?

    /// The last edit the core refused, shown above the list.
    private(set) var editError: String?
    /// The search's reply, decoded. nil until the first reply lands, so the
    /// list never flashes an empty state before the worker answers.
    private(set) var results: [DirectorySnapshot.Entry]?

    @ObservationIgnored private var cachedState: Data?
    @ObservationIgnored private var cachedHospitals: [DirectorySnapshot.Hospital] = []

    init(core: DirectoryCore = DirectoryCore()) {
        self.core = core
    }

    func attach(_ session: DocumentSession) {
        self.session = session
    }

    /// The document's hospitals, cached per document text.
    func hospitals(of state: Data?) -> [DirectorySnapshot.Hospital] {
        guard let state else { return [] }
        if state != cachedState {
            cachedState = state
            cachedHospitals = DirectorySnapshot.hospitals(in: state)
        }
        return cachedHospitals
    }

    /// The core's `directorySearch` over the chosen hospital — the same
    /// matching the web page's `searchEntries` does, byte-identical output.
    func refreshSearch(_ state: Data?, hospitalId: String, query: String, includeRetired: Bool) async {
        guard let state else {
            results = nil
            return
        }
        do {
            let data = try await core.search(state, hospitalId: hospitalId, query: query, includeRetired: includeRetired)
            if !Task.isCancelled {
                results = DirectorySnapshot.entries(from: data)
            }
        } catch {
            if !Task.isCancelled { editError = Self.failed(error) }
        }
    }

    // MARK: Edits (the InputsModel pattern)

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

    func send(_ transform: @escaping Transform) {
        Task { await run(transform) }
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

/// Which modal is on screen — the web page's one `dialog` state.
enum ExtensionsSheet: Identifiable {
    case hospital(existing: DirectorySnapshot.Hospital?, thenEntry: Bool)
    case entry(existing: DirectorySnapshot.Entry?, presetType: String)

    var id: String {
        switch self {
        case .hospital(let existing, let thenEntry): "hospital-\(existing?.id ?? "new")-\(thenEntry)"
        case .entry(let existing, let presetType): "entry-\(existing?.id ?? "new")-\(presetType)"
        }
    }
}

/// A delete confirmation — the page's `deleteEntry`/`deleteHospital` dialogs.
enum ExtensionsConfirm {
    case entry(DirectorySnapshot.Entry)
    case hospital(DirectorySnapshot.Hospital)
}

private let extensionsContactTypes = ["extension", "direct", "switchboard", "pager"]

private func extensionsTypeLabel(_ type: String) -> Text {
    switch type {
    case "extension": Text(.extensionsTypeExtension)
    case "direct": Text(.extensionsTypeDirect)
    case "switchboard": Text(.extensionsTypeSwitchboard)
    default: Text(.extensionsTypePager)
    }
}

private func extensionsStatusLabel(_ status: String) -> Text {
    switch status {
    case "suggested": Text(.extensionsStatusSuggested)
    case "confirmed": Text(.extensionsStatusConfirmed)
    default: Text(.extensionsStatusRetired)
    }
}

struct ExtensionsView: View {
    @Environment(DocumentSession.self) private var session
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @State private var model = ExtensionsModel()
    /// The page's `selectedHospitalId`: a view choice, not document data —
    /// it defaults to the first hospital and is forgotten when it goes away.
    @State private var selectedHospitalId: String?
    @State private var query = ""
    @State private var showRetired = false
    @State private var sheet: ExtensionsSheet?
    @State private var confirm: ExtensionsConfirm?
    @State private var copiedId: String?
    @State private var expandedEntries: Set<String> = []

    private var hospitals: [DirectorySnapshot.Hospital] { model.hospitals(of: session.state) }

    private var hospital: DirectorySnapshot.Hospital? {
        hospitals.first(where: { $0.id == selectedHospitalId }) ?? hospitals.first
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
                Wordmark(foreground: Color("HomeOnCanvas"))
                VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
                    Text(.sectionExtensions).font(.largeTitle.weight(.semibold))
                        .accessibilityAddTraits(.isHeader)
                    Text("extensionsOverviewSubtitle").font(.subheadline)
                }
                DocumentBanners()
                if let error = model.editError {
                    SetupError(text: Text(verbatim: error)).accessibilityIdentifier("extensions.editError")
                }
                if session.status == .ready, let hospital {
                    content(hospital)
                } else if session.status == .loading {
                    ProgressView()
                } else if session.status == .ready {
                    emptyDirectory
                }
            }
            .frame(maxWidth: 640, alignment: .leading)
            .padding(Tokens.Spacing.base * 4)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .scrollDismissesKeyboard(.interactively)
        .brandScreen()
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("screen.extensions")
        .navigationTitle(Text(.sectionExtensions))
        .navigationBarTitleDisplayMode(.inline)
        .modifier(KeyboardDoneBar())
        .onAppear { model.attach(session) }
        .task(id: searchKey) {
            // A short pause lets typing coalesce before the worker runs.
            try? await Task.sleep(for: .milliseconds(150))
            guard !Task.isCancelled, let hospital else {
                await model.refreshSearch(nil, hospitalId: "", query: "", includeRetired: false)
                return
            }
            await model.refreshSearch(session.state, hospitalId: hospital.id, query: query, includeRetired: showRetired)
        }
        .sheet(item: $sheet) { present($0) }
        .alert(confirmTitle, isPresented: confirmPresented, presenting: confirm) { pending in
            Button(role: .destructive) {
                runConfirm(pending)
            } label: {
                Text(verbatim: confirmButton)
            }
            .accessibilityIdentifier("extensions.delete.confirm")
            Button(role: .cancel) { confirm = nil } label: {
                Text(.extensionsCancel)
            }
        } message: { pending in
            Text(verbatim: confirmBody(pending))
        }
    }

    /// Re-runs the search when the document, the chosen hospital or either
    /// filter changes — the page's `useMemo` on the same four inputs.
    private var searchKey: String {
        "\(session.state?.hashValue ?? 0)|\(hospital?.id ?? "")|\(query)|\(showRetired)"
    }

    private var confirmPresented: Binding<Bool> {
        Binding(get: { confirm != nil }, set: { if !$0 { confirm = nil } })
    }

    private var confirmTitle: String {
        switch confirm {
        case .entry: String(localized: .extensionsEntryDeleteTitle)
        case .hospital: String(localized: .extensionsHospitalDeleteTitle)
        case nil: ""
        }
    }

    private var confirmButton: String {
        switch confirm {
        case .entry: String(localized: .extensionsEntryDeleteConfirm)
        case .hospital: String(localized: .extensionsHospitalDeleteConfirm)
        case nil: ""
        }
    }

    private func confirmBody(_ pending: ExtensionsConfirm) -> String {
        switch pending {
        case .entry(let entry):
            String(localized: .extensionsEntryDeleteBody(entry.service, entry.number))
        case .hospital(let hospital):
            String(localized: .extensionsHospitalDeleteBody(hospital.name))
        }
    }

    private func runConfirm(_ pending: ExtensionsConfirm) {
        let model = self.model
        switch pending {
        case .entry(let entry):
            guard let hospital else { return }
            model.send { state in
                try await model.core.deleteEntry(state, hospitalId: hospital.id, entryId: entry.id)
            }
        case .hospital(let target):
            model.send { state in
                try await model.core.deleteHospital(state, hospitalId: target.id)
            }
            if selectedHospitalId == target.id { selectedHospitalId = nil }
        }
        confirm = nil
    }

    // MARK: Empty state

    private var actionsLayout: AnyLayout {
        dynamicTypeSize >= .xxxLarge
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: Tokens.Spacing.base * 2))
            : AnyLayout(HStackLayout(spacing: Tokens.Spacing.base * 2))
    }

    private var emptyDirectory: some View {
        SetupCard(identifier: "extensions.empty") {
            SetupHeading(.extensionsEmptyTitle)
            SetupHint(.extensionsEmptyBody)
            actionsLayout {
                Button {
                    sheet = .hospital(existing: nil, thenEntry: false)
                } label: {
                    Text(.extensionsEmptyAddHospital)
                }
                .buttonStyle(SetupButtonStyle(kind: .primary))
                .accessibilityIdentifier("extensions.empty.addHospital")
                Button {
                    sheet = .hospital(existing: nil, thenEntry: true)
                } label: {
                    Text(.extensionsEmptyAddEntry)
                }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("extensions.empty.addEntry")
            }
        }
    }

    // MARK: The directory

    @ViewBuilder
    private func content(_ hospital: DirectorySnapshot.Hospital) -> some View {
        // The hospital switcher and its record-level actions.
        SetupCard(identifier: "extensions.hospitalCard") {
            Label { SetupHeading(Text("extensionsOverviewDirectory")) } icon: {
                Image(systemName: "person.crop.rectangle.stack")
                    .foregroundStyle(Color("HomeOnHighlight"))
                    .frame(width: 44, height: 44)
                    .background(Color("HomeHighlight"), in: Circle())
                    .accessibilityHidden(true)
            }
            SetupPicker(
                label: String(localized: .extensionsHospitalSwitcher),
                selection: Binding(
                    get: { hospital.id },
                    set: { selectedHospitalId = $0 }
                ),
                options: hospitals.map { ($0.id, $0.name) },
                identifier: "extensions.hospital"
            )
            actionsLayout {
                Button { sheet = .hospital(existing: nil, thenEntry: false) } label: {
                    Text(.extensionsHospitalAdd)
                }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("extensions.hospital.add")
                Button { sheet = .hospital(existing: hospital, thenEntry: false) } label: {
                    Text(.extensionsHospitalEdit)
                }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("extensions.hospital.edit")
                Button { confirm = .hospital(hospital) } label: {
                    Text(.extensionsHospitalDelete)
                }
                .buttonStyle(SetupButtonStyle(kind: .danger))
                .accessibilityIdentifier("extensions.hospital.delete")
            }
            if !hospital.hasConfirmedSwitchboard {
                actionsLayout {
                    Text(.extensionsSwitchboardMissing)
                        .font(.system(Tokens.TextStyle.sm))
                        .foregroundStyle(Color("Text"))
                        .fixedSize(horizontal: false, vertical: true)
                    Button { sheet = .entry(existing: nil, presetType: "switchboard") } label: {
                        Text(.extensionsSwitchboardAdd)
                    }
                    .buttonStyle(SetupButtonStyle())
                    .accessibilityIdentifier("extensions.switchboard.add")
                }
            }
        }

        // Search, history and the new-entry button.
        SetupCard(identifier: "extensions.searchCard") {
            SetupFormField(
                // The audit's Text Clipped check measures the field's
                // placeholder/label at grown Dynamic Type sizes against
                // the field width, so the label stays short and the long
                // guidance sits in the wrapping hint below.
                label: String(localized: .extensionsSearchShort),
                text: $query,
                identifier: "extensions.search",
                hint: String(localized: .extensionsSearchPlaceholder),
                showsLabel: true
            )
            SetupToggle(on: $showRetired, identifier: "extensions.showRetired") {
                Text(.extensionsHistoryShow)
            }
            HStack(spacing: Tokens.Spacing.base * 2) {
                Button { sheet = .entry(existing: nil, presetType: "extension") } label: {
                    Text(.extensionsEntryAdd)
                }
                .buttonStyle(SetupButtonStyle(kind: .primary))
                .accessibilityIdentifier("extensions.entry.add")
            }
            if let results = model.results {
                Text(String(localized: .extensionsResultsCount(results.count, hospital.entries.count)))
                    .font(.system(Tokens.TextStyle.sm))
                    .foregroundStyle(Color("Muted"))
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("extensions.results.count")
            }
        }

        // The list itself.
        if let results = model.results {
            if results.isEmpty {
                SetupCard(identifier: "extensions.listEmpty") {
                    SetupHint(hospital.entries.isEmpty ? .extensionsListEmpty : .extensionsListNoMatch)
                }
            } else {
                Text("extensionsOverviewServices").font(.headline)
                    .accessibilityAddTraits(.isHeader)
                VStack(spacing: Tokens.Spacing.base * 3) {
                    ForEach(results) { entry in
                        entryCard(entry)
                    }
                }
                .accessibilityElement(children: .contain)
                .accessibilityIdentifier("extensions.list")
            }
        }
    }

    private func entryCard(_ entry: DirectorySnapshot.Entry) -> some View {
        SetupCard(identifier: "extensions.entry.\(entry.id)") {
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 1.5) {
                HStack(spacing: Tokens.Spacing.base * 2) {
                    if !dynamicTypeSize.isAccessibilitySize {
                        Image(systemName: entry.contactType == "extension" ? "number" : "phone")
                            .foregroundStyle(Color("HomeOnHighlight"))
                            .frame(width: 44, height: 44)
                            .background(Color("HomeHighlight"), in: Circle())
                            .accessibilityHidden(true)
                    }
                    Text(entry.service)
                        .font(.headline)
                        .foregroundStyle(Color("Text"))
                        .fixedSize(horizontal: false, vertical: true)
                }
                if let serviceAr = entry.serviceAr {
                    Text(serviceAr)
                        .font(.system(Tokens.TextStyle.sm))
                        .foregroundStyle(Color("Muted"))
                }
                if entry.contactType == "extension" {
                    Text(.extensionsEntryExtensionHint)
                        .font(.system(Tokens.TextStyle.xs))
                        .foregroundStyle(Color("Muted"))
                }
                numberCell(entry)
                actionsLayout {
                    extensionsTypeLabel(entry.contactType)
                        .font(.system(Tokens.TextStyle.sm))
                        .foregroundStyle(Color("Text"))
                    statusText(entry)
                        .font(.system(Tokens.TextStyle.sm))
                        .foregroundStyle(Color("Text"))
                }
                Button {
                    if expandedEntries.contains(entry.id) { expandedEntries.remove(entry.id) }
                    else { expandedEntries.insert(entry.id) }
                } label: {
                    Label("extensionsOverviewManage", systemImage: expandedEntries.contains(entry.id) ? "chevron.up" : "chevron.down")
                }
                .buttonStyle(SetupButtonStyle())
                .accessibilityValue(Text(LocalizedStringKey(expandedEntries.contains(entry.id) ? "extensionsOverviewExpanded" : "extensionsOverviewCollapsed")))
                .accessibilityIdentifier("extensions.entry.\(entry.id).details")
                if expandedEntries.contains(entry.id) { entryActions(entry) }
            }
        }
    }

    /// Direct, switchboard and pager numbers dial; an extension only copies —
    /// internal digits reach no public network (the page's NumberCell).
    private func numberCell(_ entry: DirectorySnapshot.Entry) -> some View {
        actionsLayout {
            if entry.contactType == "extension" {
                digits(entry.number)
                Button { copy(entry) } label: {
                    Text(copiedId == entry.id
                         ? String(localized: .extensionsEntryCopied)
                         : String(localized: .extensionsEntryCopy))
                }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("extensions.entry.\(entry.id).copy")
            } else {
                Link(destination: telURL(entry.number)) {
                    digits(entry.number).underline()
                }
                .accessibilityLabel(Text(.extensionsEntryCall(entry.service)))
                .accessibilityIdentifier("extensions.entry.\(entry.id).call")
            }
        }
    }

    /// Digits sit inside bidi-isolate marks so they can never reverse in RTL
    /// text (the page's `<bdi>`); the bytes themself are never reformatted.
    private func digits(_ number: String) -> Text {
        Text(verbatim: "\u{2066}\(number)\u{2069}")
            .font(.system(Tokens.TextStyle.base, weight: .medium).monospacedDigit())
            .foregroundStyle(Color("AccentStrong"))
    }

    private func telURL(_ number: String) -> URL {
        // Keep the URI characters the phone link understands; everything else
        // is encoded, never reformatted or dropped.
        let allowed = CharacterSet(charactersIn: "+*#;,0123456789")
        let safe = number.addingPercentEncoding(withAllowedCharacters: allowed) ?? number
        return URL(string: "tel:\(safe)") ?? URL(string: "tel:")!
    }

    private func copy(_ entry: DirectorySnapshot.Entry) {
        UIPasteboard.general.string = entry.number
        copiedId = entry.id
        Task {
            try? await Task.sleep(for: .seconds(2))
            if copiedId == entry.id { copiedId = nil }
        }
    }

    private func statusText(_ entry: DirectorySnapshot.Entry) -> Text {
        let today = model.core.clock.today()
        var parts = [statusString(entry.status)]
        if let verifiedAt = entry.verifiedAt {
            parts.append(String(localized: .extensionsChecked(verifiedAt)))
        }
        if entry.overdue(today: today) {
            if let reviewDue = entry.reviewDue {
                parts.append(String(localized: .extensionsOverdue(reviewDue)))
            }
        } else if let reviewDue = entry.reviewDue {
            parts.append(String(localized: .extensionsReviewBy(reviewDue)))
        }
        return Text(parts.joined(separator: " · "))
    }

    private func statusString(_ status: String) -> String {
        switch status {
        case "suggested": String(localized: .extensionsStatusSuggested)
        case "confirmed": String(localized: .extensionsStatusConfirmed)
        default: String(localized: .extensionsStatusRetired)
        }
    }

    private func entryActions(_ entry: DirectorySnapshot.Entry) -> some View {
        let model = self.model
        return actionsLayout {
            Button { sheet = .entry(existing: entry, presetType: entry.contactType) } label: {
                Text(.extensionsEntryEdit)
            }
            .buttonStyle(SetupButtonStyle())
            .accessibilityIdentifier("extensions.entry.\(entry.id).edit")
            if entry.status != "retired", let hospital {
                Button {
                    model.send { state in
                        try await model.core.markChecked(state, hospitalId: hospital.id, entryId: entry.id)
                    }
                } label: {
                    Text(.extensionsEntryMarkChecked)
                }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("extensions.entry.\(entry.id).markChecked")
            }
            if entry.status == "retired", let hospital {
                Button {
                    model.send { state in
                        try await model.core.reopenEntry(state, hospitalId: hospital.id, entryId: entry.id)
                    }
                } label: {
                    Text(.extensionsEntryReopen)
                }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("extensions.entry.\(entry.id).reopen")
            } else if let hospital {
                Button {
                    model.send { state in
                        try await model.core.retireEntry(state, hospitalId: hospital.id, entryId: entry.id)
                    }
                } label: {
                    Text(.extensionsEntryRetire)
                }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("extensions.entry.\(entry.id).retire")
            }
            Button { confirm = .entry(entry) } label: {
                Text(.extensionsEntryDelete)
            }
            .buttonStyle(SetupButtonStyle(kind: .danger))
            .accessibilityIdentifier("extensions.entry.\(entry.id).delete")
        }
    }

    // MARK: Sheets

    @ViewBuilder
    private func present(_ sheet: ExtensionsSheet) -> some View {
        switch sheet {
        case .hospital(let existing, let thenEntry):
            HospitalFormSheet(model: model, existing: existing, thenEntry: thenEntry) { savedId in
                // The page's saveHospital: the created hospital becomes the
                // selection, then the entry dialog opens — both only once the
                // edit is applied, or the sheet resolves no hospital at all.
                if let savedId { selectedHospitalId = savedId }
                if savedId != nil, thenEntry {
                    self.sheet = .entry(existing: nil, presetType: "extension")
                }
            }
        case .entry(let existing, let presetType):
            if let hospital {
                EntryFormSheet(model: model, hospitalId: hospital.id, existing: existing, presetType: presetType)
            }
        }
    }
}

// MARK: Hospital form

/// The page's HospitalDialog: add or rename, then optionally straight into
/// the first entry's form.
private struct HospitalFormSheet: View {
    let model: ExtensionsModel
    let existing: DirectorySnapshot.Hospital?
    let thenEntry: Bool
    /// The saved hospital's id on success (created or renamed), nil on cancel.
    let onDone: (_ savedId: String?) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var nameAr = ""
    @State private var error = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) {
                    SetupFormField(
                        label: String(localized: .extensionsHospitalName),
                        text: $name,
                        identifier: "extensions.hospital.name",
                        error: error ? String(localized: .extensionsRequired) : nil
                    )
                    SetupFormField(
                        label: String(localized: .extensionsHospitalNameAr),
                        text: $nameAr,
                        identifier: "extensions.hospital.nameAr"
                    )
                    if thenEntry, existing == nil {
                        SetupHint(.extensionsHospitalThenEntry)
                    }
                    HStack(spacing: Tokens.Spacing.base * 2) {
                        Button { save() } label: {
                            Text(.extensionsHospitalSave)
                        }
                        .buttonStyle(SetupButtonStyle(kind: .primary))
                        .accessibilityIdentifier("extensions.hospital.save")
                        Button { cancel() } label: {
                            Text(.extensionsCancel)
                        }
                        .buttonStyle(SetupButtonStyle())
                        .accessibilityIdentifier("extensions.hospital.cancel")
                    }
                }
                .padding(Tokens.Spacing.base * 4)
            }
            .background(Color("Canvas"))
            .navigationTitle(Text(existing == nil ? .extensionsHospitalAdd : .extensionsHospitalEdit))
            .navigationBarTitleDisplayMode(.inline)
            .onAppear {
                name = existing?.name ?? ""
                nameAr = existing?.nameAr ?? ""
            }
        }
    }

    private func save() {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            error = true
            return
        }
        let nameArTrimmed = nameAr.trimmingCharacters(in: .whitespacesAndNewlines)
        let existing = self.existing
        Task { @MainActor in
            var savedId = existing?.id
            let applied = await model.run { state in
                let next = try await model.core.upsertHospital(state, hospitalId: existing?.id, name: trimmed, nameAr: nameArTrimmed)
                if existing == nil {
                    // createHospital appends: the new record is the last one.
                    savedId = DirectorySnapshot.hospitals(in: next).last?.id
                }
                return next
            }
            if applied {
                dismiss()
                onDone(savedId)
            }
        }
    }

    private func cancel() {
        dismiss()
        onDone(nil)
    }
}

// MARK: Entry form

/// The page's EntryDialog: one sheet for add and edit. Status and the
/// re-check date appear only on an edit, like the page's form.
private struct EntryFormSheet: View {
    let model: ExtensionsModel
    let hospitalId: String
    let existing: DirectorySnapshot.Entry?
    let presetType: String
    @Environment(\.dismiss) private var dismiss
    @State private var fields = DirectoryEntryDraft()
    @State private var aliasesText = ""
    @State private var error: String?

    private static let statuses = ["suggested", "confirmed", "retired"]

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) {
                    SetupFormField(
                        label: String(localized: .extensionsFormService),
                        text: $fields.service,
                        identifier: "extensions.entry.service",
                        error: fields.service.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? error : nil
                    )
                    SetupFormField(
                        label: String(localized: .extensionsFormServiceAr),
                        text: $fields.serviceAr,
                        identifier: "extensions.entry.serviceAr"
                    )
                    SetupFormField(
                        label: String(localized: .extensionsFormAliases),
                        text: $aliasesText,
                        identifier: "extensions.entry.aliases"
                    )
                    SetupPicker(
                        label: String(localized: .extensionsFormType),
                        selection: $fields.contactType,
                        options: extensionsContactTypes.map { ($0, typeLabelString($0)) },
                        identifier: "extensions.entry.type"
                    )
                    SetupFormField(
                        label: String(localized: .extensionsFormNumber),
                        text: $fields.number,
                        identifier: "extensions.entry.number",
                        error: fields.number.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? error : nil
                    )
                    SetupFormField(
                        label: String(localized: .extensionsFormDialling),
                        text: $fields.diallingContext,
                        identifier: "extensions.entry.dialling"
                    )
                    SetupFormField(
                        label: String(localized: .extensionsFormHours),
                        text: $fields.hours,
                        identifier: "extensions.entry.hours"
                    )
                    SetupFormField(
                        label: String(localized: .extensionsFormNotes),
                        text: $fields.notes,
                        identifier: "extensions.entry.notes"
                    )
                    if existing != nil {
                        SetupPicker(
                            label: String(localized: .extensionsFormStatus),
                            selection: Binding(
                                get: { fields.status ?? "suggested" },
                                set: { fields.status = $0 }
                            ),
                            options: Self.statuses.map { ($0, statusLabelString($0)) },
                            identifier: "extensions.entry.status"
                        )
                        SetupFormField(
                            label: String(localized: .extensionsFormReviewDue),
                            text: Binding(
                                get: { fields.reviewDue ?? "" },
                                set: { fields.reviewDue = $0.isEmpty ? nil : $0 }
                            ),
                            identifier: "extensions.entry.reviewDue",
                            hint: nil
                        )
                    }
                    if let error {
                        SetupError(text: Text(verbatim: error)).accessibilityIdentifier("extensions.entry.error")
                    }
                    HStack(spacing: Tokens.Spacing.base * 2) {
                        Button { save() } label: {
                            Text(.extensionsFormSave)
                        }
                        .buttonStyle(SetupButtonStyle(kind: .primary))
                        .accessibilityIdentifier("extensions.entry.save")
                        Button { dismiss() } label: {
                            Text(.extensionsCancel)
                        }
                        .buttonStyle(SetupButtonStyle())
                        .accessibilityIdentifier("extensions.entry.cancel")
                    }
                }
                .padding(Tokens.Spacing.base * 4)
            }
            .background(Color("Canvas"))
            .navigationTitle(Text(existing == nil ? .extensionsEntryAdd : .extensionsEntryEdit))
            .navigationBarTitleDisplayMode(.inline)
            .onAppear { seed() }
        }
    }

    private func seed() {
        guard let existing else { fields.contactType = presetType; return }
        fields.service = existing.service
        fields.serviceAr = existing.serviceAr ?? ""
        aliasesText = existing.aliases.joined(separator: ", ")
        fields.contactType = existing.contactType
        fields.number = existing.number
        fields.diallingContext = existing.diallingContext ?? ""
        fields.hours = existing.hours ?? ""
        fields.notes = existing.notes ?? ""
        fields.provenance = existing.provenance
        fields.status = existing.status
        fields.reviewDue = existing.reviewDue
    }

    private func save() {
        let service = fields.service.trimmingCharacters(in: .whitespacesAndNewlines)
        let number = fields.number.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !service.isEmpty, !number.isEmpty else {
            error = String(localized: .extensionsFormInvalid)
            return
        }
        var draft = fields
        draft.service = service
        draft.number = number
        draft.serviceAr = draft.serviceAr.trimmingCharacters(in: .whitespacesAndNewlines)
        draft.aliases = aliasesText.split(separator: ",").map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
        draft.diallingContext = draft.diallingContext.trimmingCharacters(in: .whitespacesAndNewlines)
        draft.hours = draft.hours.trimmingCharacters(in: .whitespacesAndNewlines)
        draft.notes = draft.notes.trimmingCharacters(in: .whitespacesAndNewlines)
        if existing == nil { draft.status = nil; draft.reviewDue = nil }
        let entryId = existing?.id
        model.send { state in
            try await model.core.upsertEntry(state, hospitalId: hospitalId, entryId: entryId, draft: draft)
        }
        dismiss()
    }

    private func typeLabelString(_ type: String) -> String {
        switch type {
        case "extension": String(localized: .extensionsTypeExtension)
        case "direct": String(localized: .extensionsTypeDirect)
        case "switchboard": String(localized: .extensionsTypeSwitchboard)
        default: String(localized: .extensionsTypePager)
        }
    }

    private func statusLabelString(_ status: String) -> String {
        switch status {
        case "suggested": String(localized: .extensionsStatusSuggested)
        case "confirmed": String(localized: .extensionsStatusConfirmed)
        default: String(localized: .extensionsStatusRetired)
        }
    }
}
