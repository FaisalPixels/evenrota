// The rota import (the web's ImportRotaWizard.tsx, plans 007/008/206i), in
// two parts: the files stage below, and the reusable review screen
// (RotaImportReview) further down. Excel months read through the core's
// readTableFile kind, text PDFs through readRotaPdf (pdf.js in the core);
// every decision about them — splits, labels, duplicates, rejections — is
// the core's rotaFilesInit. Nothing is saved before Confirm, which applies
// the whole import in one store update (spec §2).
import SwiftUI
import UniformTypeIdentifiers
import PhotosUI
import VisionKit

struct ImportRotaSheet: View {
    let departmentId: String
    let model: SetupModel
    @Environment(\.dismiss) private var dismiss

    @State private var files: [RotaReviewFile] = []
    @State private var fileErrors: [RotaFileError] = []
    @State private var reviewing = false
    @State private var working = false
    @State private var picking = false
    @State private var photos: [PhotosPickerItem] = []
    @State private var camera = false
    @State private var scannedPDFs: [String: URL] = [:]
    @State private var sourceTask: Task<Void, Never>?
    @State private var pageProgress: (current: Int, total: Int, completed: Int)?
    /// Bumped by every new source: a file read that finishes after the Scheduler
    /// moved on (another file) is dropped.
    @State private var sourceGeneration = 0

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
                    if reviewing {
                        RotaImportReview(files: files, departmentId: departmentId, model: model, backToFiles: { reviewing = false })
                    } else {
                        filesStage
                    }
                }
                .tint(Color("AccentStrong"))
                .padding(Tokens.Spacing.base * 4)
                // Breathing room below the navigation bar: the first row must
                // sit clear of its blur, or the audit samples glass.
                .padding(.top, Tokens.Spacing.base * 4)
            }
            .formScreen()
            .navigationTitle(Text(.importRotaHeading))
            .navigationBarTitleDisplayMode(.inline)
        }
        .fileImporter(isPresented: $picking, allowedContentTypes: Self.fileTypes) { result in
            if case .success(let url) = result { read([url]) }
        }
        .sheet(isPresented: $camera) {
            ScanCamera(captured: { pages in
                recognize(pages, label: String(localized: .importScanLabel(pages.count)))
            }, failed: {
                fileErrors.append(RotaFileError(fileName: "", message: String(localized: .importRotaFileError(String(localized: .importScanCamera)))))
            })
        }
        .onChange(of: photos) { _, selected in if !selected.isEmpty { readPhotos(selected) } }
        .onDisappear { cancelSource() }
    }

    /// One file per pick (the system's picker confirms a single choice on
    /// tap); successive picks accumulate through rotaFilesInit's
    /// duplicate-month check, exactly like choosing several files at once.
    static let fileTypes: [UTType] = [.pdf, UTType(filenameExtension: "xlsx") ?? .spreadsheet, .commaSeparatedText, .plainText]

    /// The import's error, shown in every stage.
    @ViewBuilder private var errorCard: some View {
        ForEach(fileErrors.indices, id: \.self) { i in
            SetupError(text: Text(verbatim: fileErrors[i].message)).accessibilityIdentifier("import.error.\(i)")
        }
    }

    /// The real picker, presented by the Photos button whenever V6's
    /// Debug-only injected-pick argument is absent.
    private var photosPicker: some View {
        PhotosPicker(selection: $photos, selectionBehavior: .ordered, matching: .images) {
            Label { Text(.importScanPhotos) } icon: { Image(systemName: "photo.on.rectangle") }
        }
        .buttonStyle(SetupButtonStyle())
        .accessibilityIdentifier("import.photos")
        .disabled(working)
    }

    // MARK: 1. Files

    @ViewBuilder private var filesStage: some View {
        SetupCard(identifier: "import.source") {
            SetupLabel(Text(.importRotaFiles))
                .accessibilityHidden(true)
            Button {
                picking = true
            } label: {
                Label { Text(.importRotaFile) } icon: { Image(systemName: "doc") }
            }
            .buttonStyle(SetupButtonStyle())
            .accessibilityIdentifier("import.file")
            .disabled(working)
#if DEBUG
            // V6: iOS 27's remote PHPicker host swallows every synthetic
            // tap, so with the injected-pick argument the Photos button
            // itself hands the queue's invented image to the read the
            // picker's result would have run — no picker is presented.
            if let injected = Self.injectedPickedPhotoName() {
                Button {
                    readInjectedPhoto(injected)
                } label: {
                    Label { Text(.importScanPhotos) } icon: { Image(systemName: "photo.on.rectangle") }
                }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("import.photos")
                .disabled(working)
            } else {
                photosPicker
            }
#else
            photosPicker
#endif
            if VNDocumentCameraViewController.isSupported {
                Button { camera = true } label: {
                    Label { Text(.importScanCamera) } icon: { Image(systemName: "viewfinder") }
                }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("import.camera")
                .disabled(working)
            }
            if working {
                if let progress = pageProgress {
                    ProgressView(value: Double(progress.completed), total: Double(progress.total)) {
                        Text(.importScanProgress(progress.current, progress.total))
                    }
                    .accessibilityIdentifier("import.scanProgress")
                } else {
                    ProgressView { Text(.importScanReading) }
                        .accessibilityIdentifier("import.scanProgress")
                }
                Button { cancelSource() } label: { Text(.importScanStop) }
                    .buttonStyle(SetupButtonStyle())
                    .accessibilityIdentifier("import.stopReading")
            }
            ForEach(scannedPDFs.keys.sorted(), id: \.self) { name in
                Button {
                    if let url = scannedPDFs[name] { readScannedPDF(url) }
                } label: { Text(.importScanPDF(name)) }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("import.scanPDF.\(name)")
                .disabled(working)
            }
            if !files.isEmpty {
                ForEach(files, id: \.fileName) { file in
                    VStack(alignment: .leading) {
                        Text(verbatim: file.fileName)
                            .font(.system(Tokens.TextStyle.base, weight: .medium))
                            .foregroundStyle(Color("Text"))
                        if let month = file.rota.month {
                            Text(verbatim: month)
                                .font(.system(Tokens.TextStyle.sm))
                                .foregroundStyle(Color("Muted"))
                        }
                        ForEach(file.rota.warnings, id: \.self) { warning in
                            Text(verbatim: warning)
                                .font(.system(Tokens.TextStyle.sm))
                                .foregroundStyle(Color("Muted"))
                        }
                    }
                    .accessibilityElement(children: .combine)
                    .accessibilityIdentifier("import.file.\(file.fileName)")
                }
            }
            errorCard
        }
        HStack {
            Button { cancelSource(); dismiss() } label: { Text(.importRotaCancel) }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("import.cancel")
            Spacer()
            Button {
                reviewing = true
            } label: { Text(.importRotaContinue) }
                .buttonStyle(SetupButtonStyle(kind: .primary))
                .disabled(working || files.isEmpty)
                .accessibilityIdentifier("import.continue")
        }
    }

    /// Reads picked files in the core: workbooks through readTableFile, PDFs
    /// through readRotaPdf, then the files-stage decisions through
    /// rotaFilesInit. Each file fails on its own, in the web's words.
    private func read(_ urls: [URL]) {
        guard let state = model.session?.state else { return }
        guard let dept = model.snapshot(of: state), dept.id == departmentId else { return }
        let grades = dept.grades.map { (name: $0.name, isResident: $0.isResident) }
        let core = ImportCore(core: model.core)
        let generation = beginSource()
        sourceTask = Task {
            defer { if generation == sourceGeneration { working = false; sourceTask = nil } }
            var sources: [JSONInput] = []
            var errors: [RotaFileError] = []
            for url in urls {
                let name = url.lastPathComponent
                let scoped = url.startAccessingSecurityScopedResource()
                defer { if scoped { url.stopAccessingSecurityScopedResource() } }
                // Bytes off the main actor: a workbook can be megabytes.
                let bytes: Data
                do {
                    bytes = try await Task.detached(priority: .userInitiated) {
                        try Data(contentsOf: url)
                    }.value
                } catch {
                    guard generation == sourceGeneration else { return }
                    errors.append(RotaFileError(fileName: name, message: String(localized: .importRotaFileError(name))))
                    continue
                }
                if url.pathExtension.lowercased() == "pdf" {
                    do {
                        let rotas = try await core.readRotaPdf(name: name, bytes: bytes, grades: grades)
                        sources.append(.object([("kind", .string("pdf")), ("fileName", .string(name)), ("rotas", .raw(rotas))]))
                    } catch let error as EngineError {
                        // Preserve the web refusal and offer the native scan
                        // route only for that exact textless-PDF error.
                        guard generation == sourceGeneration else { return }
                        if case .engine(let message) = error, message == String(localized: .importScanRefusal) {
                            scannedPDFs[name] = url
                        }
                        errors.append(RotaFileError(fileName: name, message: Self.readError(name: name, error: error)))
                    } catch {
                        guard generation == sourceGeneration else { return }
                        errors.append(RotaFileError(fileName: name, message: String(localized: .importRotaFileError(name))))
                    }
                    continue
                }
                do {
                    let sheets = try await core.readTableFile(name: name, bytes: bytes)
                    let decoded = try JSONDecoder().decode([ImportSheet].self, from: sheets)
                    sources.append(.object([
                        ("kind", .string("workbook")),
                        ("fileName", .string(name)),
                        ("sheets", .array(decoded.map { sheet in
                            .object([
                                ("sheetName", sheet.sheetName.map(JSONInput.string) ?? .null),
                                ("grid", .array(sheet.grid.map { .strings($0) })),
                            ])
                        })),
                    ]))
                } catch {
                    guard generation == sourceGeneration else { return }
                    errors.append(RotaFileError(fileName: name, message: String(localized: .importRotaFileError(name))))
                }
            }
            guard generation == sourceGeneration else { return }
            do {
                let department = try ImportCore.departmentJSON(of: state, dept: departmentId)
                let decided = try await core.rotaFilesInit(
                    sources: JSONInput.array(sources).data,
                    department: department,
                    existingMonths: files.compactMap(\.rota.month)
                )
                guard generation == sourceGeneration else { return }
                files.append(contentsOf: decided.files)
                fileErrors.append(contentsOf: errors + decided.errors)
            } catch {
                guard generation == sourceGeneration else { return }
                var combined = errors
                if combined.isEmpty {
                    combined.append(RotaFileError(fileName: "", message: String(localized: .setupEditFailed(Self.reason(error)))))
                }
                fileErrors.append(contentsOf: combined)
            }
        }
    }

    private func beginSource() -> Int {
        cancelSource()
        working = true
        return sourceGeneration
    }

    private func cancelSource() {
        sourceGeneration += 1
        sourceTask?.cancel()
        sourceTask = nil
        pageProgress = nil
        working = false
        photos = []
    }

    private func readPhotos(_ selected: [PhotosPickerItem]) {
        let generation = beginSource()
        sourceTask = Task {
            defer { if generation == sourceGeneration { working = false; pageProgress = nil; sourceTask = nil } }
            for (index, item) in selected.enumerated() {
                let label = String(localized: .importScanPhotoLabel(String(format: "IMG_%04d", index + 1)))
                do {
                    guard let bytes = try await item.loadTransferable(type: Data.self) else { throw ScanRecognizer.Failure.unreadableImage }
                    try await readPhoto(bytes, label: label, generation: generation)
                } catch is CancellationError { return }
                catch {
                    guard generation == sourceGeneration else { return }
                    fileErrors.append(RotaFileError(fileName: label, message: String(localized: .importRotaFileError(label))))
                }
            }
        }
    }

#if DEBUG
    /// V6: `-EvenrotaScanPickedPhoto <file name>` names the invented image
    /// (Debug builds only, never in Release — check-scan-release.sh proves
    /// it) the UI tests stage into this container's tmp directory.
    private static func injectedPickedPhotoName() -> String? {
        let args = ProcessInfo.processInfo.arguments
        guard let index = args.firstIndex(of: "-EvenrotaScanPickedPhoto"), index + 1 < args.count else { return nil }
        let name = args[index + 1]
        return name.isEmpty || name.contains("/") ? nil : name
    }

    /// One injected pick, one IMG_0001 label — then the same read, parse,
    /// review and Confirm a confirmed picker selection runs.
    private func readInjectedPhoto(_ name: String) {
        let label = String(localized: .importScanPhotoLabel("IMG_0001"))
        let generation = beginSource()
        sourceTask = Task {
            defer { if generation == sourceGeneration { working = false; pageProgress = nil; sourceTask = nil } }
            do {
                let bytes = try Data(contentsOf: FileManager.default.temporaryDirectory.appending(path: name))
                try await readPhoto(bytes, label: label, generation: generation)
            } catch is CancellationError { return }
            catch {
                guard generation == sourceGeneration else { return }
                fileErrors.append(RotaFileError(fileName: label, message: String(localized: .importRotaFileError(label))))
            }
        }
    }
#endif

    /// The one photo read every source shares — the real picker's result and
    /// V6's injected pick alike: the V2-normalized page, then a single parse.
    /// Original bytes leave scope before recognition starts.
    private func readPhoto(_ bytes: Data, label: String, generation: Int) async throws {
        let page = try await ScanSource().photo(bytes)
        try Task.checkCancellation()
        guard generation == sourceGeneration else { return }
        try await parseScan([page], label: label, generation: generation)
    }

    private func recognize(_ pages: [ScanPage], label: String) {
        let generation = beginSource()
        sourceTask = Task {
            defer { if generation == sourceGeneration { working = false; pageProgress = nil; sourceTask = nil } }
            do { try await parseScan(pages, label: label, generation: generation) }
            catch is CancellationError { return }
            catch {
                guard generation == sourceGeneration else { return }
                fileErrors.append(RotaFileError(fileName: label, message: String(localized: .importRotaFileError(label))))
            }
        }
    }

    private func readScannedPDF(_ url: URL) {
        let label = String(localized: .importScanPDFLabel(url.lastPathComponent))
        let generation = beginSource()
        sourceTask = Task {
            defer { if generation == sourceGeneration { working = false; pageProgress = nil; sourceTask = nil } }
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            do {
                let bytes = try await Task.detached(priority: .userInitiated) { try Data(contentsOf: url) }.value
                let pages = try await ScanSource().pdf(bytes)
                try Task.checkCancellation()
                guard generation == sourceGeneration else { return }
                try await parseScan(pages, label: label, generation: generation)
                guard generation == sourceGeneration else { return }
                scannedPDFs.removeValue(forKey: url.lastPathComponent)
                fileErrors.removeAll { $0.fileName == url.lastPathComponent }
            } catch is CancellationError { return }
            catch {
                guard generation == sourceGeneration else { return }
                fileErrors.append(RotaFileError(fileName: label, message: String(localized: .importRotaFileError(label))))
            }
        }
    }

    /// One core call per source, all pages in capture order. Only boxes
    /// cross the bridge, then 207 owns every review decision unchanged.
    private func parseScan(_ pages: [ScanPage], label: String, generation: Int) async throws {
        guard let state = model.session?.state, let dept = model.snapshot(of: state), dept.id == departmentId else { return }
        let recognizer = ScanRecognizer()
        var boxes: [ScanPdfPage] = []
        for (index, page) in pages.enumerated() {
            try Task.checkCancellation()
            guard generation == sourceGeneration else { return }
            pageProgress = (index + 1, pages.count, boxes.count)
            let recognized = try await recognizer.recognize(page.data).page
            try Task.checkCancellation()
            guard generation == sourceGeneration else { return }
            boxes.append(recognized)
            pageProgress = (index + 1, pages.count, boxes.count)
        }
        try Task.checkCancellation()
        guard generation == sourceGeneration else { return }
        let core = ImportCore(core: model.core)
        let rotas = try await core.readRotaBoxes(pages: boxes, grades: dept.grades.map { (name: $0.name, isResident: $0.isResident) })
        guard generation == sourceGeneration else { return }
        let decided = try await core.rotaFilesInit(sources: JSONInput.array([.object([
            ("kind", .string("pdf")), ("fileName", .string(label)), ("rotas", .raw(rotas)),
        ])]).data, department: try ImportCore.departmentJSON(of: state, dept: departmentId), existingMonths: files.compactMap(\.rota.month))
        guard generation == sourceGeneration else { return }
        files.append(contentsOf: decided.files)
        fileErrors.append(contentsOf: decided.errors)
    }

    /// The per-file read error, in the web's words: the scan refusal when
    /// the core refused a textless PDF, "{name} could not be read." else.
    static func readError(name: String, error: EngineError) -> String {
        if case .engine(let message) = error { return message }
        return String(localized: .importRotaFileError(name))
    }

    private static func reason(_ error: any Error) -> String {
        if case EngineError.engine(let message) = error { return message }
        return String(describing: error)
    }
}

/// The reusable review screen (plan 207 step 4.3): its input is the accepted
/// files plus their source labels, nothing else. Every stage after Files is
/// source-agnostic, so plan 208 adds only a new source that produces files
/// through the core and pushes this same screen.
struct RotaImportReview: View {
    let files: [RotaReviewFile]
    let departmentId: String
    let model: SetupModel
    let backToFiles: () -> Void
    @Environment(\.dismiss) private var dismiss

    enum Stage { case slots, doctors, units, summary, applied }
    @State private var stage: Stage = .slots
    @State private var review: RotaReviewState?
    @State private var helpers: RotaReviewHelpers?
    @State private var working = false
    @State private var appliedReports: [String]?
    @State private var loadError: String?
    /// Bumped by every review edit: a helpers reply older than the latest
    /// edit is dropped, so fast typing never shows stale warnings.
    @State private var refreshGeneration = 0

    private var dept: DepartmentSnapshot? { model.snapshot(of: model.session?.state) }

    var body: some View {
        Group {
            if let appliedReports {
                appliedStage(appliedReports)
            } else if let review {
                switch stage {
                case .slots: slotsStage(review)
                case .doctors: doctorsStage(review)
                case .units: unitsStage(review)
                case .summary: summaryStage(review)
                case .applied: appliedStage([])
                }
            } else {
                SetupCard(identifier: "import.review.loading") {
                    if let loadError {
                        SetupError(text: Text(verbatim: loadError)).accessibilityIdentifier("import.error")
                    } else {
                        ProgressView().accessibilityIdentifier("import.loading")
                    }
                }
            }
        }
        .task { await startReview() }
        .interactiveDismissDisabled(working)
    }

    /// The review's initial state, from the core (the web's startReview).
    private func startReview() async {
        guard let state = model.session?.state else { return }
        let core = ImportCore(core: model.core)
        working = true
        defer { working = false }
        do {
            let department = try ImportCore.departmentJSON(of: state, dept: departmentId)
            let presetId = ImportCore.presetID(of: state, dept: departmentId) ?? ""
            let initial = try await core.reviewInit(files: files, department: department, presetId: presetId)
            review = initial
            await refresh(adoptingPeople: false)
        } catch {
            loadError = String(localized: .setupEditFailed(Self.reason(error)))
        }
    }

    /// The pure recomputes after an edit (the core's reviewHelpers).
    private func refresh(adoptingPeople: Bool) async {
        guard let state = model.session?.state, let review else { return }
        refreshGeneration += 1
        let generation = refreshGeneration
        let core = ImportCore(core: model.core)
        do {
            let department = try ImportCore.departmentJSON(of: state, dept: departmentId)
            let presetId = ImportCore.presetID(of: state, dept: departmentId) ?? ""
            let next = try await core.reviewHelpers(state: review, department: department, presetId: presetId)
            guard generation == refreshGeneration else { return } // a newer edit moved on
            helpers = next
            // Adopted only when entering the doctors stage (the web's
            // continueToDoctors), never under typed edits.
            if adoptingPeople { self.review?.people = next.people }
        } catch {
            guard generation == refreshGeneration else { return }
            loadError = String(localized: .setupEditFailed(Self.reason(error)))
        }
    }

    private static func reason(_ error: any Error) -> String {
        if case EngineError.engine(let message) = error { return message }
        return String(describing: error)
    }

    private func update(_ mutate: (inout RotaReviewState) -> Void, adoptingPeople: Bool = false, clearingDependents: Bool = false) {
        guard var current = review else { return }
        mutate(&current)
        if clearingDependents {
            // A Slot's single/list change invalidates the Unit mappings and
            // attachment ends, exactly as the web's patchSlot does.
            current.unitNameMap = [:]
            current.attachmentEnds = [:]
        }
        review = current
        Task { await refresh(adoptingPeople: adoptingPeople) }
    }

    // MARK: 2. Slots

    @ViewBuilder private func slotsStage(_ review: RotaReviewState) -> some View {
        ForEach(review.slotChoices) { slot in
            slotCard(slot, dept: dept)
        }
        if let warnings = helpers?.staffingWarnings, !warnings.isEmpty {
            SetupError(text: Text(verbatim: Array(Set(warnings)).sorted().prefix(5).joined(separator: "\n")))
                .accessibilityIdentifier("import.staffingWarnings")
        }
        if let message = helpers?.slotsGradeError {
            SetupError(text: Text(verbatim: message)).accessibilityIdentifier("import.slotGradeError")
        }
        HStack {
            Button { backToFiles() } label: { Text(.importRotaBack) }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("import.back")
            Spacer()
            Button {
                working = true
                Task {
                    await refresh(adoptingPeople: true)
                    working = false
                    if helpers?.staffingWarnings.isEmpty == true { stage = .doctors }
                }
            } label: { Text(.importRotaContinue) }
                .buttonStyle(SetupButtonStyle(kind: .primary))
                .disabled(working || helpers?.staffingWarnings.isEmpty == false)
                .accessibilityIdentifier("import.continue")
        }
    }

    @ViewBuilder private func slotCard(_ slot: RotaReviewSlot, dept: DepartmentSnapshot?) -> some View {
        SetupCard(identifier: "import.slot.\(slot.header)") {
            Toggle(isOn: binding(for: slot, \.include)) {
                Text(verbatim: slot.header)
                    .font(.system(Tokens.TextStyle.base, weight: .semibold))
                    .foregroundStyle(Color("Text"))
            }
            .tint(Color("Accent"))
            .accessibilityLabel(Text(.importRotaIncludeSlot(slot.header)))
            .accessibilityIdentifier("import.slot.\(slot.header).include")
            SetupFormField(label: String(localized: .importRotaSlotName(slot.header)), text: binding(for: slot, \.name),
                           identifier: "import.slot.\(slot.header).name")
            if slot.empty {
                SetupHint(Text(.importRotaNoNames))
            }
            SetupPicker(label: String(localized: .importRotaGradeOf(slot.header)),
                        selection: Binding(get: { slot.gradeId ?? "" }, set: { set(slot, \.gradeId, $0.isEmpty ? nil : $0) }),
                        options: [("", String(localized: .importRotaGradeNone))] + (dept?.grades ?? []).map { ($0.id, $0.name) },
                        identifier: "import.slot.\(slot.header).grade")
            if slot.gradeId == nil {
                Text(.importRotaCheck)
                    .font(.system(Tokens.TextStyle.sm, weight: .semibold))
                    .foregroundStyle(Color("Text"))
                    .accessibilityIdentifier("import.slot.\(slot.header).check")
            }
            SetupPicker(label: String(localized: .importRotaBalanceOf(slot.header)),
                        selection: Binding(get: { slot.balanceGroup ?? "" }, set: { set(slot, \.balanceGroup, $0.isEmpty ? nil : $0) }),
                        options: [("", String(localized: .importRotaBalanceNone)), ("junior", "junior")],
                        identifier: "import.slot.\(slot.header).balance")
            Toggle(isOn: binding(for: slot, \.weekendBlock, default: false)) {
                Text(.importRotaWeekendBlock(slot.header)).font(.system(Tokens.TextStyle.base)).foregroundStyle(Color("Text"))
            }
            .tint(Color("Accent"))
            .accessibilityIdentifier("import.slot.\(slot.header).weekendBlock")
            SetupPicker(label: String(localized: .importRotaStaffingMode(slot.header)),
                        selection: Binding(get: { slot.nameMode ?? "" }, set: { setMode(slot, $0.isEmpty ? nil : $0) }),
                        options: (slot.needsMode && slot.nameMode == nil ? [("", String(localized: .importRotaStaffingChooseMode))] : []) +
                            [("single", String(localized: .importRotaStaffingSingle)), ("list", String(localized: .importRotaStaffingList))],
                        identifier: "import.slot.\(slot.header).mode")
            SetupFormField(label: String(localized: .importRotaCountWeekday(slot.header)), text: countBinding(slot, \.weekdayCount),
                           identifier: "import.slot.\(slot.header).weekdayCount", keyboard: .numberPad)
            Toggle(isOn: weekendDifferentBinding(slot)) {
                Text(.importRotaCountWeekendDifferent).font(.system(Tokens.TextStyle.base)).foregroundStyle(Color("Text"))
            }
            .tint(Color("Accent"))
            .accessibilityIdentifier("import.slot.\(slot.header).weekendDifferent")
            if slot.weekendCountDifferent {
                SetupFormField(label: String(localized: .importRotaCountWeekend(slot.header)), text: countBinding(slot, \.weekendCount),
                               identifier: "import.slot.\(slot.header).weekendCount", keyboard: .numberPad)
            }
            Toggle(isOn: holidayDifferentBinding(slot)) {
                Text(.importRotaCountHolidayDifferent).font(.system(Tokens.TextStyle.base)).foregroundStyle(Color("Text"))
            }
            .tint(Color("Accent"))
            .accessibilityIdentifier("import.slot.\(slot.header).holidayDifferent")
            if slot.holidayCountDifferent {
                SetupFormField(label: String(localized: .importRotaCountHoliday(slot.header)), text: countBinding(slot, \.holidayCount),
                               identifier: "import.slot.\(slot.header).holidayCount", keyboard: .numberPad)
            }
            if helpers?.matchedSlots.contains(slot.header) == true {
                Toggle(isOn: binding(for: slot, \.updateExistingCount, default: false)) {
                    Text(.importRotaStaffingUpdate).font(.system(Tokens.TextStyle.base)).foregroundStyle(Color("Text"))
                }
                .tint(Color("Accent"))
                .accessibilityIdentifier("import.slot.\(slot.header).update")
            }
        }
    }

    // MARK: Slot edit plumbing (all through update, so the helpers refresh)

    private func binding<T>(for slot: RotaReviewSlot, _ field: WritableKeyPath<RotaReviewSlot, T>) -> Binding<T> {
        Binding(get: { self.review?.slotChoices.first(where: { $0.header == slot.header })?[keyPath: field] ?? slot[keyPath: field] },
                set: { value in update { $0.slotChoices.mutate(slot.header) { $0[keyPath: field] = value } } })
    }

    private func binding<T>(for slot: RotaReviewSlot, _ field: WritableKeyPath<RotaReviewSlot, T?>, default fallback: T) -> Binding<T> {
        Binding(get: { self.review?.slotChoices.first(where: { $0.header == slot.header })?[keyPath: field] ?? fallback },
                set: { value in update { $0.slotChoices.mutate(slot.header) { $0[keyPath: field] = value } } })
    }

    private func set<T>(_ slot: RotaReviewSlot, _ field: WritableKeyPath<RotaReviewSlot, T>, _ value: T) {
        update { $0.slotChoices.mutate(slot.header) { $0[keyPath: field] = value } }
    }

    private func setMode(_ slot: RotaReviewSlot, _ mode: String?) {
        update({ $0.slotChoices.mutate(slot.header) { $0.nameMode = mode } }, clearingDependents: true)
    }

    private func countBinding(_ slot: RotaReviewSlot, _ field: WritableKeyPath<RotaReviewSlot, String>) -> Binding<String> {
        binding(for: slot, field)
    }

    private func weekendDifferentBinding(_ slot: RotaReviewSlot) -> Binding<Bool> {
        binding(for: slot, \.weekendCountDifferent)
    }

    private func holidayDifferentBinding(_ slot: RotaReviewSlot) -> Binding<Bool> {
        binding(for: slot, \.holidayCountDifferent)
    }

    // MARK: 3. Doctors

    @ViewBuilder private func doctorsStage(_ review: RotaReviewState) -> some View {
        Toggle(isOn: Binding(get: { review.restoreAll }, set: { value in update { $0.restoreAll = value } })) {
            Text(.importRotaRestoreZero).font(.system(Tokens.TextStyle.base)).foregroundStyle(Color("Text"))
        }
        .tint(Color("Accent"))
        .accessibilityIdentifier("import.restoreAll")
        ForEach(review.people) { person in
            personCard(person, dept: dept)
        }
        if let merges = helpers?.merges, !merges.isEmpty {
            SetupCard(identifier: "import.merges") {
                SetupLabel(Text(.importRotaMerges))
                ForEach(merges, id: \.merge) { suggestion in
                    HStack {
                        Text(verbatim: suggestion.reason).font(.system(Tokens.TextStyle.sm)).foregroundStyle(Color("Text"))
                        Spacer()
                        if review.people.first(where: { $0.key == suggestion.merge })?.mergedIntoKey == suggestion.keep {
                            Text(.importRotaMerged)
                                .font(.system(Tokens.TextStyle.sm, weight: .semibold))
                                .foregroundStyle(Color("Text"))
                                .accessibilityIdentifier("import.merge.\(suggestion.merge).done")
                        } else {
                            Button { update { $0.people.mutate(suggestion.merge) { $0.mergedIntoKey = suggestion.keep } } } label: {
                                Text(.importRotaMerge)
                            }
                            .buttonStyle(SetupButtonStyle())
                            .accessibilityIdentifier("import.merge.\(suggestion.merge)")
                            Button { update { $0.people.mutate(suggestion.merge) { $0.mergedIntoKey = nil } } } label: {
                                Text(.importRotaKeepSeparate)
                            }
                            .buttonStyle(SetupButtonStyle())
                            .accessibilityIdentifier("import.keep.\(suggestion.merge)")
                        }
                    }
                }
            }
        }
        if let message = helpers?.peopleGradeError {
            SetupError(text: Text(verbatim: message)).accessibilityIdentifier("import.gradeError")
        }
        HStack {
            Button { stage = .slots } label: { Text(.importRotaBack) }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("import.back")
            Spacer()
            Button { stage = .units } label: { Text(.importRotaContinue) }
                .buttonStyle(SetupButtonStyle(kind: .primary))
                .accessibilityIdentifier("import.continue")
        }
    }

    @ViewBuilder private func personCard(_ person: RotaReviewPerson, dept: DepartmentSnapshot?) -> some View {
        SetupCard(identifier: "import.person.\(person.key)") {
            SetupFormField(label: String(localized: .importRotaNameOf(person.key)), text: personBinding(person, \.name),
                           identifier: "import.person.\(person.key).name")
            if person.hint == "unknown" || person.appearances == 0 || person.suspect == true {
                Text(.importRotaCheck)
                    .font(.system(Tokens.TextStyle.sm, weight: .semibold))
                    .foregroundStyle(Color("Text"))
                    .accessibilityIdentifier("import.person.\(person.key).check")
            }
            SetupPicker(label: String(localized: .importRotaGradeOf(person.name)),
                        selection: Binding(get: { person.gradeId ?? "" }, set: { value in update { $0.people.mutate(person.key) { $0.gradeId = value.isEmpty ? nil : value } } }),
                        options: [("", String(localized: .importRotaGradeNone))] + (dept?.grades ?? []).map { ($0.id, $0.name) },
                        identifier: "import.person.\(person.key).grade")
            SetupFormField(label: String(localized: .importRotaPhoneOf(person.name)),
                           text: Binding(get: { person.phone ?? "" },
                                         set: { value in update { $0.people.mutate(person.key) { $0.phone = value.trimmingCharacters(in: .whitespaces).isEmpty ? nil : value.trimmingCharacters(in: .whitespaces) } } }),
                           identifier: "import.person.\(person.key).phone", keyboard: .phonePad)
            SetupPicker(label: String(localized: .importRotaUnitOf(person.name)),
                        selection: Binding(get: { person.unitId ?? "" }, set: { value in update { $0.people.mutate(person.key) { $0.unitId = value.isEmpty ? nil : value } } }),
                        options: [("", String(localized: .importRotaUnitNone))] + (dept?.units ?? []).map { ($0.id, $0.name) },
                        identifier: "import.person.\(person.key).unit")
            Text(verbatim: String(localized: .importRotaCalls(person.appearances)))
                .font(.system(Tokens.TextStyle.sm))
                .foregroundStyle(Color("Muted"))
                .accessibilityIdentifier("import.person.\(person.key).calls")
        }
    }

    private func personBinding(_ person: RotaReviewPerson, _ field: WritableKeyPath<RotaReviewPerson, String>) -> Binding<String> {
        Binding(get: { self.review?.people.first(where: { $0.key == person.key })?[keyPath: field] ?? person[keyPath: field] },
                set: { value in update { $0.people.mutate(person.key) { $0[keyPath: field] = value } } })
    }

    // MARK: 4. Units

    @ViewBuilder private func unitsStage(_ review: RotaReviewState) -> some View {
        if let unmatched = helpers?.unmatched, !unmatched.isEmpty {
            SetupCard(identifier: "import.unmatched") {
                SetupLabel(Text(.importRotaUnmatchedHeading))
                SetupHint(Text(.importRotaUnmatchedHelp))
                ForEach(unmatched, id: \.key) { entry in
                    VStack(alignment: .leading) {
                        Text(verbatim: "\(entry.name) — \(entry.units.joined(separator: ", "))")
                            .font(.system(Tokens.TextStyle.sm))
                            .foregroundStyle(Color("Text"))
                        SetupPicker(label: String(localized: .importRotaUnmatchedSelect(entry.name)),
                                    selection: Binding(
                                        get: { review.unitNameMap[entry.key] ?? "" },
                                        set: { value in update { $0.unitNameMap[entry.key] = value } }),
                                    options: [("", String(localized: .importRotaUnmatchedNone))] +
                                        review.people.filter({ $0.hint == entry.hint && $0.mergedIntoKey == nil }).map { ($0.key, $0.name) },
                                    identifier: "import.unmatched.\(entry.key)")
                    }
                }
            }
        }
        ForEach(helpers?.units ?? []) { unit in
            SetupCard(identifier: "import.unit.\(unit.name)") {
                SetupLabel(Text(verbatim: unit.name))
                if unit.attachments.isEmpty {
                    SetupHint(Text(.importRotaNoAttachments))
                }
                ForEach(unit.attachments.indices, id: \.self) { i in
                    attachmentRow(unit.attachments[i], review: review)
                }
            }
        }
        HStack {
            Button { stage = .doctors } label: { Text(.importRotaBack) }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("import.back")
            Spacer()
            Button { stage = .summary } label: { Text(.importRotaContinue) }
                .buttonStyle(SetupButtonStyle(kind: .primary))
                .accessibilityIdentifier("import.continue")
        }
    }

    @ViewBuilder private func attachmentRow(_ attachment: RotaImportAttachment, review: RotaReviewState) -> some View {
        let resident = review.people.first(where: { $0.key == attachment.residentKey })
        let consultant = review.people.first(where: { $0.key == attachment.consultantKey })
        // The Attachment's review identity (the web's attachmentId): resident,
        // consultant and first day joined by "|". Edits are kept per Attachment.
        let key = [attachment.residentKey, attachment.consultantKey, attachment.from ?? ""].joined(separator: "|")
        let notes = review.files.flatMap(\.rota.units).filter { $0.unit == (helpers?.units.first(where: { $0.attachments.contains(attachment) })?.name ?? "") }.flatMap(\.notes)
        VStack(alignment: .leading) {
            AttachmentPair(resident: resident?.name ?? attachment.residentKey, consultant: consultant?.name ?? attachment.consultantKey)
            HStack {
                Text(.importRotaAttachmentFrom(attachment.from ?? ""))
                    .font(.system(Tokens.TextStyle.sm))
                    .foregroundStyle(Color("Muted"))
                DatePicker(selection: Binding(
                    get: { SetupClock.date(fromISO: review.attachmentEnds[key] ?? attachment.end) ?? Date() },
                    set: { value in update { $0.attachmentEnds[key] = SetupClock.isoDate(value) } }
                ), displayedComponents: .date) {
                    Text(.importRotaAttachmentEnd(resident?.name ?? "", consultant?.name ?? "", attachment.from ?? ""))
                }
                .accessibilityIdentifier("import.attachment.\(key).end")
            }
            if !notes.isEmpty {
                Text(verbatim: notes.joined(separator: "; "))
                    .font(.system(Tokens.TextStyle.sm))
                    .foregroundStyle(Color("Muted"))
            }
        }
        .accessibilityElement(children: .combine)
    }

    // MARK: 5. Summary

    @ViewBuilder private func summaryStage(_ review: RotaReviewState) -> some View {
        SetupCard(identifier: "import.summary") {
            SetupFormField(label: String(localized: .importRotaStartScheduling),
                           text: Binding(get: { review.firstMonth ?? "" },
                                         set: { value in update { $0.firstMonth = value.isEmpty ? nil : value } }),
                           identifier: "import.firstMonth")
            ForEach(review.files, id: \.fileName) { file in
                if let month = file.rota.month {
                    Text(verbatim: storedLine(month)).accessibilityIdentifier("import.month.\(month)")
                }
            }
        }
        if storedMonths.anyExists {
            SetupCard(identifier: "import.existing") {
                SetupLabel(Text(.importRotaExistingMonths))
                ForEach(storedMonths.months.filter({ $0.exists }), id: \.month) { stored in
                    Toggle(isOn: Binding(
                        get: { review.replaceMonths[stored.month] ?? false },
                        set: { value in update { $0.replaceMonths[stored.month] = value } })) {
                            Text(verbatim: stored.label).font(.system(Tokens.TextStyle.sm)).foregroundStyle(Color("Text"))
                        }
                        .tint(Color("Accent"))
                        .accessibilityIdentifier("import.replace.\(stored.month)")
                }
                SetupHint(Text(.importRotaReplacementNote))
            }
        }
        if hasHeadingOption {
            Toggle(isOn: Binding(get: { review.useHeading }, set: { value in update { $0.useHeading = value } })) {
                Text(verbatim: headingLabel).font(.system(Tokens.TextStyle.base)).foregroundStyle(Color("Text"))
            }
            .tint(Color("Accent"))
            .accessibilityIdentifier("import.useHeading")
        }
        if let count = helpers?.signatureCount, count > 0 {
            Toggle(isOn: Binding(get: { review.useSignatures }, set: { value in update { $0.useSignatures = value } })) {
                Text(count == 1 ? String(localized: .importRotaUseSignature) : String(localized: .importRotaUseSignatures(count)))
                    .font(.system(Tokens.TextStyle.base)).foregroundStyle(Color("Text"))
            }
            .tint(Color("Accent"))
            .accessibilityIdentifier("import.useSignatures")
        }
        if let message = helpers?.peopleGradeError {
            SetupError(text: Text(verbatim: message)).accessibilityIdentifier("import.gradeError")
        }
        if let warnings = helpers?.staffingWarnings, !warnings.isEmpty {
            SetupError(text: Text(verbatim: Array(Set(warnings)).sorted().prefix(5).joined(separator: "\n")))
                .accessibilityIdentifier("import.staffingWarnings")
        }
        if let message = helpers?.slotsGradeError {
            SetupError(text: Text(verbatim: message)).accessibilityIdentifier("import.slotGradeError")
        }
        HStack {
            Button { stage = .units } label: { Text(.importRotaBack) }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("import.back")
            Spacer()
            Button(action: confirm) { Text(.importRotaConfirm) }
                .buttonStyle(SetupButtonStyle(kind: .primary))
                .disabled(working || confirmBlocked != nil)
                .accessibilityIdentifier("import.confirm")
        }
        if let blocked = confirmBlocked {
            SetupHint(Text(verbatim: blocked)).accessibilityIdentifier("import.confirmBlocked")
        }
    }

    /// One stored month's line, in the web's words: kept, history or published.
    private func storedLine(_ month: String) -> String {
        if storedMonths.months.contains(where: { $0.month == month && $0.exists }) && review?.replaceMonths[month] != true {
            return String(localized: .importRotaStoredAsKept(month))
        }
        if let first = review?.firstMonth, month < first {
            return String(localized: .importRotaStoredAsHistory(month))
        }
        return String(localized: .importRotaStoredAsPublished(month))
    }

    private struct StoredMonth {
        var month: String
        var exists: Bool
        var label: String
    }

    private var storedMonths: (months: [StoredMonth], anyExists: Bool) {
        guard let state = model.session?.state else { return ([], false) }
        let stored = RotaStoredMonths.months(in: state, dept: departmentId)
        let rows = review?.files.compactMap(\.rota.month) ?? []
        let months = rows.map { month -> StoredMonth in
            guard stored.contains(month) else { return StoredMonth(month: month, exists: false, label: "") }
            let summary = RotaStoredMonths.summary(in: state, dept: departmentId, month: month)
            let deadlines = summary.deadlines ?? String(localized: .importRotaNoDeadlines)
            return StoredMonth(month: month, exists: true, label: String(
                localized: .importRotaReplaceMonth(month, summary.draft, summary.pinned, summary.revisions, deadlines)))
        }
        return (months, months.contains(where: \.exists))
    }

    private var hasHeadingOption: Bool {
        review?.files.contains(where: { $0.rota.header.organisation != nil && $0.rota.header.title != nil }) == true
    }

    private var headingLabel: String {
        // The toggle shows only when some file carries both lines, so the
        // first of each is set; the core falls back to the export layout.
        let organisation = review?.files.compactMap(\.rota.header.organisation).first ?? ""
        let title = review?.files.compactMap(\.rota.header.title).first ?? ""
        return String(localized: .importRotaUseHeading(organisation, title))
    }

    /// Why Confirm is disabled, in words: the 206i finding 6 gate (every
    /// included Slot and every person needs a Grade), a first month, and at
    /// least one eligible month. Shown as a hint; the button stays disabled.
    private var confirmBlocked: String? {
        guard let review, let helpers else { return "…" }
        if review.firstMonth == nil || !Self.isMonth(review.firstMonth) { return String(localized: .importRotaNeedFirstMonth) }
        if !helpers.staffingWarnings.isEmpty { return String(localized: .importRotaNeedStaffing) }
        if helpers.peopleGradeError != nil || helpers.slotsGradeError != nil { return String(localized: .importRotaNeedGrades) }
        guard let state = model.session?.state else { return "…" }
        let stored = RotaStoredMonths.months(in: state, dept: departmentId)
        let eligible = review.files.contains(where: { file in
            guard let month = file.rota.month else { return false }
            return !stored.contains(month) || review.replaceMonths[month] == true
        })
        if !eligible { return String(localized: .importRotaNeedMonth) }
        return nil
    }

    static func isMonth(_ text: String?) -> Bool {
        guard let text, text.count == 7 else { return false }
        let parts = text.split(separator: "-")
        guard parts.count == 2, parts[0].count == 4, parts[1].count == 2,
              let month = Int(parts[1]), (1...12).contains(month), Int(parts[0]) != nil else { return false }
        return true
    }

    /// Confirm: the reviewed state becomes the plan in the core, and the plan
    /// becomes Calls, Slots, doctors, Units and Attachments in one record op.
    /// The spill lines join the apply's own warnings on the Applied report.
    /// The whole review lives in this sheet's own state; the store's
    /// autosave never sees it, so cancelling leaves the document byte-identical.
    private func confirm() {
        guard let current = review else { return }
        let core = ImportCore(core: model.core)
        let spills = spillLines
        let box = ReportBox()
        working = true
        Task {
            defer { working = false }
            let saved = await model.run { state in
                let plan = try await core.buildPlan(state, self.departmentId, review: current)
                let applied = try await core.applyRotaImport(state, self.departmentId, plan: plan, warnings: spills)
                box.warnings = applied.warnings
                return applied.state
            }
            if saved {
                appliedReports = spills + box.warnings
                stage = .applied
            }
        }
    }

    /// Carries the apply's warnings out of the store transform (which can
    /// only return the new state). Confined to this MainActor sheet.
    private final class ReportBox {
        var warnings: [String] = []
    }

    private var spillLines: [String] {
        helpers?.fileCards.compactMap(\.spill) ?? []
    }

    // MARK: 6. Applied

    @ViewBuilder private func appliedStage(_ reports: [String]) -> some View {
        SetupCard(identifier: "import.done") {
            Text(.importRotaApplied)
                .font(.system(Tokens.TextStyle.base, weight: .medium))
                .foregroundStyle(Color("Text"))
                .accessibilityIdentifier("import.doneText")
            ForEach(reports.indices, id: \.self) { i in
                Text(verbatim: reports[i])
                    .font(.system(Tokens.TextStyle.sm))
                    .foregroundStyle(Color("Muted"))
                    .accessibilityIdentifier("import.report.\(i)")
            }
            Button { dismiss() } label: { Text(.importRotaDone) }
                .buttonStyle(SetupButtonStyle(kind: .primary))
                .accessibilityIdentifier("import.close")
        }
    }
}

/// "Resident → consultant", laid out rather than typed: a text arrow keeps
/// pointing right in right-to-left layouts and between Arabic names, while
/// the stack's order and arrow.forward both follow the layout direction.
private struct AttachmentPair: View {
    let resident: String
    let consultant: String

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: Tokens.Spacing.base * 2) {
                name(resident)
                arrow
                name(consultant)
            }
            VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
                name(resident)
                HStack(spacing: Tokens.Spacing.base * 2) {
                    arrow
                    name(consultant)
                }
            }
        }
        .font(.system(Tokens.TextStyle.base))
        .foregroundStyle(Color("Text"))
        .accessibilityElement(children: .combine)
    }

    private var arrow: some View {
        Image(systemName: "arrow.forward")
            .foregroundStyle(Color("Muted"))
            .accessibilityHidden(true)
    }

    private func name(_ text: String) -> some View {
        Text(verbatim: text).fixedSize(horizontal: false, vertical: true)
    }
}
