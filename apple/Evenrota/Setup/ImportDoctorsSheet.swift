// The doctor import (the web's ImportDoctorsDialog.tsx, plan 005), in three
// stages: a source (paste, or a .csv, .txt or .xlsx file, with a sheet picker),
// the columns (detected by the core; five pickers and a header-row toggle),
// and the review (the core's buildRows; include, Grade, Level, phone and Unit
// per row, with the "Check" badge). Nothing is saved before Import: Confirm
// runs the web's applyDoctorImport in the core.
import SwiftUI
import UniformTypeIdentifiers

struct ImportDoctorsSheet: View {
    let departmentId: String
    let model: SetupModel
    @Environment(\.dismiss) private var dismiss
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    enum Stage { case source, columns, review }
    @State private var stage: Stage = .source
    @State private var pasteText = ""
    @State private var sheets: [ImportSheet] = []
    @State private var sheetIndex = 0
    @State private var fileName: String?
    @State private var error: String?
    @State private var columns = ImportColumns(headerRow: false)
    @State private var rows: [ImportRow] = []
    @State private var summary: (doctors: Int, newUnits: Int)?
    @State private var addedCount: Int?
    @State private var working = false
    @State private var picking = false
    /// Bumped by every new source: a file read that finishes after the Scheduler
    /// moved on (pasted text, another file) is dropped.
    @State private var sourceGeneration = 0

    private var dept: DepartmentSnapshot? { model.snapshot(of: model.session?.state) }
    private var grid: [[String]] { sheets.isEmpty ? [] : sheets[min(sheetIndex, sheets.count - 1)].grid }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
                    if let addedCount {
                        SetupCard(identifier: "import.done") {
                            Text(.importDoctorsDone(addedCount))
                                .font(.system(Tokens.TextStyle.base, weight: .medium))
                                .foregroundStyle(Color("Text"))
                                .accessibilityIdentifier("import.doneText")
                            Button { dismiss() } label: { Text(.importDoctorsClose) }
                                .buttonStyle(SetupButtonStyle(kind: .primary))
                                .accessibilityIdentifier("import.close")
                        }
                    } else {
                        switch stage {
                        case .source: sourceStage
                        case .columns: columnsStage
                        case .review: reviewStage
                        }
                    }
                }
                // Review fields keep the full content width. Only the action
                // rows reserve extra room for the scroll-clear drag gutter.
                .tint(Color("AccentStrong"))
                .padding(Tokens.Spacing.base * 4)
                .contentShape(Rectangle())
                // Breathing room below the navigation bar: the first row must
                // sit clear of its blur, or the audit samples glass.
                .padding(.top, Tokens.Spacing.base * 4)
            }
            .scrollDismissesKeyboard(.immediately)
            .formScreen()
            .navigationTitle(Text(.importDoctorsHeading))
            .navigationBarTitleDisplayMode(.inline)
        }
        .fileImporter(isPresented: $picking, allowedContentTypes: Self.fileTypes) { result in
            if case .success(let url) = result { read(url) }
        }
        .interactiveDismissDisabled(working)
    }

    static let fileTypes: [UTType] = [.commaSeparatedText, .plainText, UTType(filenameExtension: "xlsx") ?? .spreadsheet]

    /// The import's error, shown in every stage (finding F2: the Columns and
    /// Review failures used to be invisible).
    @ViewBuilder private var errorCard: some View {
        if let error {
            SetupError(text: Text(verbatim: error)).accessibilityIdentifier("import.error")
        }
    }

    // Resize the same controls during Dynamic Type changes.
    private var actionLayout: AnyLayout {
        dynamicTypeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: Tokens.Spacing.base * 2))
            : AnyLayout(HStackLayout(spacing: Tokens.Spacing.base * 2))
    }

    // MARK: 1. Source

    @ViewBuilder private var sourceStage: some View {
        SetupCard(identifier: "import.source") {
            SetupLabel(Text(.importDoctorsPaste))
                .accessibilityHidden(true)
            // A real multi-line editor: the rows are separated by newlines.
            TextEditor(text: $pasteText)
                .font(.system(Tokens.TextStyle.sm, design: .monospaced))
                .foregroundStyle(Color("Text"))
                .scrollContentBackground(.hidden)
                .frame(minHeight: 160)
                .padding(Tokens.Spacing.base * 2)
                .background(Color("Canvas"), in: RoundedRectangle(cornerRadius: Tokens.Radius.lg))
                .overlay(RoundedRectangle(cornerRadius: Tokens.Radius.lg).strokeBorder(Color("Line")))
                .accessibilityLabel(Text(.importDoctorsPaste))
                .accessibilityHint(Text(.importDoctorsPasteHint))
                .accessibilityIdentifier("import.paste")
                .onChange(of: pasteText) { _, text in
                    if !text.isEmpty, !sheets.isEmpty || fileName != nil {
                        // Pasting replaces a picked file, as the web clears one for the other.
                        sourceGeneration += 1
                        sheets = []
                        fileName = nil
                    }
                }
            SetupHint(Text(.importDoctorsPasteHint))
            Button {
                picking = true
            } label: {
                Label { Text(.importDoctorsFile) } icon: { Image(systemName: "doc") }
            }
            .buttonStyle(SetupButtonStyle())
            .accessibilityIdentifier("import.file")
            if sheets.count > 1 {
                SetupPicker(label: String(localized: .importDoctorsSheet), selection: Binding(
                    get: { String(sheetIndex) },
                    set: { sheetIndex = Int($0) ?? 0 }
                ), options: sheets.indices.map { (String($0), sheets[$0].sheetName ?? String(localized: .importDoctorsSheetN($0 + 1))) },
                identifier: "import.sheet")
            }
            if let fileName {
                SetupHint(Text(.importDoctorsFileLoaded(fileName)))
                    .accessibilityIdentifier("import.fileLoaded")
            }
            errorCard
        }
        actionLayout {
            Button { dismiss() } label: { Text(.importDoctorsCancel) }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("import.cancel")
            if !dynamicTypeSize.isAccessibilitySize { Spacer() }
            Button(action: toColumns) { Text(.importDoctorsContinue) }
                .buttonStyle(SetupButtonStyle(kind: .primary))
                .disabled(working || (pasteText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && sheets.isEmpty))
                .accessibilityIdentifier("import.continue")
        }
        .padding(.horizontal, Tokens.Spacing.base * 6)
    }

    /// Reads a picked file in the core. The error names the file, as the web's import does.
    private func read(_ url: URL) {
        sourceGeneration += 1
        let generation = sourceGeneration
        let name = url.lastPathComponent
        let core = model.core
        working = true
        Task {
            defer { if generation == sourceGeneration { working = false } }
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            do {
                // Bytes and base64 off the main actor (finding F4): an .xlsx can be megabytes.
                let encoded = try await Task.detached(priority: .userInitiated) {
                    try Data(contentsOf: url).base64EncodedString()
                }.value
                let read = try await core.readTableFile(name: name, base64: encoded)
                guard generation == sourceGeneration else { return } // the Scheduler moved on
                sheets = read
                sheetIndex = 0
                fileName = name
                pasteText = ""
                error = nil
            } catch {
                guard generation == sourceGeneration else { return }
                self.error = String(localized: .importDoctorsFileError(name))
            }
        }
    }

    private func toColumns() {
        let core = model.core
        let text = pasteText
        working = true
        Task {
            defer { working = false }
            do {
                if !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    // Columns appear only once the paste is read, as on the web.
                    sheets = [ImportSheet(grid: try await core.readPastedText(text), sheetName: nil)]
                    sheetIndex = 0
                    fileName = nil
                }
                columns = try await core.detectColumns(header: grid.first ?? [])
                error = nil
                stage = .columns
            } catch {
                self.error = String(localized: .setupEditFailed(String(describing: error)))
            }
        }
    }

    // MARK: 2. Columns

    @ViewBuilder private var columnsStage: some View {
        SetupCard(identifier: "import.columns") {
            errorCard
            SetupHint(Text(.importDoctorsColumnsHint))
            columnPicker(.importDoctorsColumnName, \.name, "name")
            columnPicker(.importDoctorsColumnGrade, \.grade, "grade")
            columnPicker(.importDoctorsColumnLevel, \.level, "level")
            columnPicker(.importDoctorsColumnPhone, \.phone, "phone")
            columnPicker(.importDoctorsColumnUnit, \.unit, "unit")
            Toggle(isOn: $columns.headerRow) {
                Text(.importDoctorsHeaderRow).font(.system(Tokens.TextStyle.base)).foregroundStyle(Color("Text"))
            }
            .tint(Color("Accent"))
            .accessibilityIdentifier("import.headerRow")
        }
        actionLayout {
            Button { stage = .source } label: { Text(.importDoctorsBack) }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("import.back")
            if !dynamicTypeSize.isAccessibilitySize { Spacer() }
            Button(action: toReview) { Text(.importDoctorsContinue) }
                .buttonStyle(SetupButtonStyle(kind: .primary))
                .disabled(working)
                .accessibilityIdentifier("import.continue")
        }
        .padding(.horizontal, Tokens.Spacing.base * 6)
    }

    private func columnPicker(_ label: LocalizedStringResource, _ field: WritableKeyPath<ImportColumns, Int?>, _ id: String) -> some View {
        let count = max(1, grid.prefix(20).map(\.count).max() ?? 1)
        return SetupPicker(label: String(localized: label), selection: Binding(
            get: { columns[keyPath: field].map(String.init) ?? "" },
            set: { columns[keyPath: field] = Int($0) }
        ), options: [("", String(localized: .importDoctorsColumnNone))] + (0..<count).map { (String($0), String(localized: .importDoctorsColumnN($0 + 1))) },
        identifier: "import.column.\(id)", usesUIKitLabel: true)
    }

    private func toReview() {
        guard let state = model.session?.state else { return }
        let core = model.core
        let table = grid
        let chosen = columns
        working = true
        Task {
            defer { working = false }
            do {
                rows = try await core.buildRows(state, departmentId, grid: table, columns: chosen)
                stage = .review
            } catch {
                self.error = String(localized: .setupEditFailed(String(describing: error)))
            }
        }
    }

    // MARK: 3. Review

    @ViewBuilder private var reviewStage: some View {
        errorCard
        if let editError = model.editError {
            SetupError(text: Text(verbatim: editError)).accessibilityIdentifier("import.editError")
        }
        ForEach(rows.indices, id: \.self) { i in
            ImportReviewRow(index: i, rows: $rows, dept: dept)
        }
        if let summary {
            Text(.importDoctorsSummary(summary.doctors, summary.newUnits))
                .font(.system(Tokens.TextStyle.base, weight: .medium))
                .foregroundStyle(Color("Text"))
                .accessibilityIdentifier("import.summary")
        }
        actionLayout {
            Button { stage = .columns } label: { Text(.importDoctorsBack) }
                .buttonStyle(SetupButtonStyle())
                .accessibilityIdentifier("import.back")
            if !dynamicTypeSize.isAccessibilitySize { Spacer() }
            Button(action: confirm) { Text(.importDoctorsConfirm) }
                .buttonStyle(SetupButtonStyle(kind: .primary))
                .disabled(working || (summary?.doctors ?? 0) == 0)
                .accessibilityIdentifier("import.confirm")
        }
        .padding(.horizontal, Tokens.Spacing.base * 6)
        .task(id: rows) {
            let counted = try? await model.core.importSummary(rows)
            if !Task.isCancelled { summary = counted }
        }
    }

    /// Import: the one change this sheet makes.
    private func confirm() {
        let core = model.core
        let reviewed = rows
        let id = departmentId
        working = true
        Task {
            let applied = await model.run { state in try await core.applyDoctorImport(state, id, rows: reviewed) }
            working = false
            if applied { addedCount = reviewed.filter { $0.include && $0.gradeId != nil }.count }
        }
    }
}

/// One review row: Add, the name, Grade (with "Check"), Training Level, phone and Unit, and its problems.
struct ImportReviewRow: View {
    let index: Int
    @Binding var rows: [ImportRow]
    let dept: DepartmentSnapshot?

    var body: some View {
        if index < rows.count {
            let row = rows[index]
            SetupCard(identifier: "import.row.\(index)") {
                Toggle(isOn: Binding(get: { row.include }, set: { update(ImportRowEdit.include(row, $0)) })) {
                    Text(verbatim: row.name)
                        .font(.system(Tokens.TextStyle.base, weight: .semibold))
                        .foregroundStyle(Color("Text"))
                }
                .tint(Color("Accent"))
                .accessibilityLabel(Text(.importDoctorsInclude(row.name)))
                .accessibilityIdentifier("import.row.\(index).include")
                VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
                    SetupPicker(label: String(localized: .importDoctorsGradeOf(row.name)), selection: Binding(
                        get: { row.gradeId ?? "" },
                        set: { update(ImportRowEdit.grade(row, $0, noGradeProblem: String(localized: .importDoctorsProblemNoGrade))) }
                    ), options: [("", String(localized: .importDoctorsGradeNone))] + (dept?.grades ?? []).map { ($0.id, $0.name) },
                    identifier: "import.row.\(index).grade", usesUIKitLabel: true)
                    if ImportRowEdit.needsCheck(row) {
                        Text(.importDoctorsCheck)
                            .font(.system(Tokens.TextStyle.sm, weight: .semibold))
                            .foregroundStyle(Color("OnHard"))
                            .padding(.vertical, Tokens.Spacing.base * 0.5)
                            .padding(.horizontal, Tokens.Spacing.base * 2)
                            .background(Color("Hard"), in: Capsule())
                            .accessibilityIdentifier("import.row.\(index).check")
                    }
                }
                SetupPicker(label: String(localized: .importDoctorsLevelOf(row.name)), selection: Binding(
                    get: { row.trainingLevel.map(String.init) ?? "" },
                    set: { update(ImportRowEdit.level(row, Int($0))) }
                ), options: [("", SetupWords.dash)] + (1...5).map { (String($0), String($0)) }, identifier: "import.row.\(index).level", usesUIKitLabel: true)
                SetupFormField(label: String(localized: .importDoctorsPhoneOf(row.name)), text: Binding(
                    get: { row.phone ?? "" },
                    set: { update(ImportRowEdit.phone(row, $0)) }
                ), identifier: "import.row.\(index).phone", keyboard: .phonePad, shortTitle: String(localized: .importDoctorsPhoneShort))
                SetupPicker(label: String(localized: .importDoctorsUnitOf(row.name)), selection: Binding(
                    get: { row.unitId ?? row.unitName ?? "" },
                    set: { update(ImportRowEdit.unit(row, $0, units: dept?.units ?? [])) }
                ), options: unitOptions(row), identifier: "import.row.\(index).unit", usesUIKitLabel: true)
                if !row.problems.isEmpty {
                    Text(verbatim: row.problems.joined(separator: "; "))
                        .font(.system(Tokens.TextStyle.sm))
                        .foregroundStyle(Color("Muted"))
                        .accessibilityLabel(Text(verbatim: "\(String(localized: .importDoctorsColProblems)): \(row.problems.joined(separator: "; "))"))
                }
            }
        }
    }

    private func unitOptions(_ row: ImportRow) -> [(value: String, label: String)] {
        var options: [(value: String, label: String)] = [("", String(localized: .importDoctorsUnitNone))]
        options += (dept?.units ?? []).map { ($0.id, $0.name) }
        if let name = row.unitName, row.unitId == nil { options.append((name, String(localized: .importDoctorsUnitNew(name)))) }
        return options
    }

    private func update(_ next: ImportRow) {
        if index < rows.count { rows[index] = next }
    }
}
