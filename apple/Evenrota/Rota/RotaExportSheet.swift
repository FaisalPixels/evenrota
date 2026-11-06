import SwiftUI
import UniformTypeIdentifiers

struct RotaExportSheet: View {
    let rota: RotaModel
    @Environment(DocumentSession.self) private var session
    @Environment(\.dismiss) private var dismiss
    @State private var model: RotaExportModel
    @State private var format: RotaExportFormat = .pdf
    @State private var codes = false
    @State private var includePhones = false
    @State private var exporting = false
    @State private var deliveryFailed = false
    @State private var delivered = false

    init(route: RotaExportRoute, rota: RotaModel) {
        self.rota = rota
        _model = State(initialValue: RotaExportModel(route: route))
    }

    private var current: Bool { model.isCurrent(session, month: rota.month) }
    private var document: RotaExportDocument? {
        guard current, let file = model.file, let bytes = model.bytes else { return nil }
        return RotaExportDocument(contents: bytes, fileName: file.name)
    }
    private var contentType: UTType {
        guard let format = model.format else { return .data }
        return UTType(mimeType: format.contentType) ?? .data
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
                    SetupHeading(Text(verbatim: model.route.departmentName))
                    Text(verbatim: InputsWords.monthTitle(model.route.month)).font(.headline)
                    if !current {
                        SetupHint(Text(.rotaExportChanged))
                    } else if let file = model.file {
                        result(file)
                    } else {
                        options
                    }
                    Button { model.close(); dismiss() } label: { Text(.rotaClose) }
                        .buttonStyle(SetupButtonStyle())
                        .accessibilityIdentifier("rota.export.close")
                }
                .tint(Color("AccentStrong"))
                .padding(Tokens.Spacing.base * 4)
            }
            .formScreen()
            .navigationTitle(Text(.rotaExport))
            .navigationBarTitleDisplayMode(.inline)
            .onChange(of: current) { _, valid in
                if !valid { exporting = false; model.close() }
            }
            .onDisappear { if !exporting { model.close() } }
            .fileExporter(isPresented: $exporting, document: document, contentType: contentType,
                          defaultFilename: model.file?.name) { result in
                guard current else { return }
                switch result {
                case .success:
                    delivered = true
                    deliveryFailed = false
                case .failure(let error):
                    let error = error as NSError
                    deliveryFailed = !(error.domain == NSCocoaErrorDomain && error.code == NSUserCancelledError)
                }
            }
        }
    }

    private var options: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) {
            SetupHint(Text(.rotaExportSourceHint))
            Picker(selection: $format) {
                Text(verbatim: "PDF").tag(RotaExportFormat.pdf)
                Text(verbatim: "Excel").tag(RotaExportFormat.xlsx)
                Text(verbatim: "HTML").tag(RotaExportFormat.html)
            } label: { Text(.rotaExportFormat) }
            .pickerStyle(.menu)
            .accessibilityIdentifier("rota.export.format")
            Toggle(isOn: $codes) { Text(.rotaExportCodes) }
                .accessibilityIdentifier("rota.export.codes")
            if format == .html && !codes {
                Toggle(isOn: $includePhones) { Text(.rotaExportPhones) }
                    .accessibilityIdentifier("rota.export.phones")
            }
            SetupHint(Text(.rotaExportPrivacy))
            if model.failed { SetupError(text: Text(.rotaExportFailed)) }
            if model.isPreparing {
                ProgressView().accessibilityLabel(Text(.rotaExportPreparing))
            }
            Button {
                Task {
                    await model.prepare(session, month: { rota.month }, format: format,
                                        codes: codes, includePhones: includePhones)
                }
            } label: { Text(.rotaExportPrepare) }
            .buttonStyle(SetupButtonStyle(kind: .primary))
            .accessibilityIdentifier("rota.export.prepare")
        }
        .disabled(model.isPreparing)
        .onChange(of: format) { _, _ in includePhones = false }
        .onChange(of: codes) { _, _ in includePhones = false }
    }

    private func result(_ file: RotaExportData) -> some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) {
            Text(file.draft ? .rotaDraft : .rotaPublished).font(.headline)
            if let revision = file.revisionLabel { Text(verbatim: revision) }
            Text(verbatim: file.name).textSelection(.enabled)
                .accessibilityIdentifier("rota.export.filename")
            SetupHint(Text(.rotaExportDeliveryHint))
            if deliveryFailed {
                SetupError(text: Text(.rotaExportDeliveryFailed))
                    .accessibilityIdentifier("rota.export.deliveryFailed")
            }
            if delivered { Text(.rotaExportSaved).accessibilityIdentifier("rota.export.saved") }
            Button {
                guard current else { return }
                deliveryFailed = false
                exporting = true
            } label: { Text(.rotaExportSave) }
            .buttonStyle(SetupButtonStyle(kind: .primary))
            .accessibilityIdentifier("rota.export.save")
            Button {
                model.reset()
                deliveryFailed = false
                delivered = false
                includePhones = false
            } label: { Text(.rotaExportOptions) }
            .buttonStyle(SetupButtonStyle())
        }
    }
}

nonisolated struct RotaExportDocument: FileDocument {
    static let readableContentTypes: [UTType] = [
        .pdf, .html, UTType("org.openxmlformats.spreadsheetml.sheet")!
    ]
    let contents: Data
    let fileName: String

    init(contents: Data, fileName: String) {
        self.contents = contents
        self.fileName = fileName
    }

    init(configuration: ReadConfiguration) throws {
        guard let data = configuration.file.regularFileContents else {
            throw CocoaError(.fileReadCorruptFile)
        }
        contents = data
        fileName = configuration.file.filename ?? "rota"
    }

    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        FileWrapper(regularFileWithContents: contents)
    }
}
