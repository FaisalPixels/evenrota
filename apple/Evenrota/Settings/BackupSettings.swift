// Settings → Backups (plan 205): export a backup, restore one, and when the
// last backup was taken, with the web's wording (apps/web/src/pages/SettingsPage.tsx).
//
//   - Export builds the web's backup file and hands it to the system's
//     exporter (Files, iCloud Drive, another app); once it is saved, the
//     time is recorded as the document's lastBackupAt. It is refused before
//     the document has loaded (never an empty shell).
//   - Restore reads a .json file, checks it and migrates it through the core,
//     then asks for confirmation naming what it holds and what it replaces.
//     Only then is it written, through the store's compare-and-swap.
import SwiftUI
import UniformTypeIdentifiers

struct BackupSettings: View {
    @Environment(DocumentSession.self) private var session
    @State private var exporting: BackupDocument?
    @State private var exportError: LocalizedStringResource?
    @State private var importing = false
    @State private var pending: BackupFile.Pending?
    @State private var restoreError: String?

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) {
            Text(.backupsHeading)
                .font(.system(Tokens.TextStyle.lg, weight: .semibold))
                .foregroundStyle(Color("Text"))
                .accessibilityAddTraits(.isHeader)
            SaveStatusLabel()
            LastBackupLabel()
            Button {
                exportNow()
            } label: {
                Label { Text(.backupExport) } icon: { Image(systemName: "square.and.arrow.up") }
            }
            .buttonStyle(TokenButtonStyle(prominent: true))
            .accessibilityIdentifier("backup.export")
            if let exportError {
                Text(exportError)
                    .font(.system(Tokens.TextStyle.sm))
                    .foregroundStyle(Color("Hard"))
                    .accessibilityIdentifier("backup.exportFailed")
            }
            Button {
                restoreError = nil
                importing = true
            } label: {
                Label { Text(.backupRestore) } icon: { Image(systemName: "square.and.arrow.down") }
            }
            .buttonStyle(TokenButtonStyle())
            .accessibilityIdentifier("backup.restore")
            if let restoreError {
                Text(.restoreError(restoreError))
                    .font(.system(Tokens.TextStyle.sm))
                    .foregroundStyle(Color("Hard"))
                    .accessibilityIdentifier("restore.error")
            }
            // A footer, as iOS settings groups have: the buttons keep their place.
            Text(.backupsHint)
                .font(.system(Tokens.TextStyle.sm))
                .foregroundStyle(Color("Muted"))
                .fixedSize(horizontal: false, vertical: true)
        }
        .backupExporter(item: $exporting) { outcome in
            exportError = outcome.deliveryError
            if case .saved(let exportedAt) = outcome {
                session.markBackup(at: exportedAt)
            }
        }
        .fileImporter(isPresented: $importing, allowedContentTypes: [.json]) { result in
            switch result {
            case .success(let url): Task { await read(url) }
            case .failure(let error): restoreError = error.localizedDescription
            }
        }
        .alert(Text(.restoreTitle), isPresented: Binding(get: { pending != nil }, set: { if !$0 { pending = nil } }), presenting: pending) { backup in
            Button(role: .destructive) {
                pending = nil
                Task { await session.replaceState(backup.state) }
            } label: {
                Text(.restoreConfirm)
            }
            .accessibilityIdentifier("restore.confirm")
            Button(role: .cancel) {
                pending = nil
            } label: {
                Text(.restoreCancel)
            }
        } message: { backup in
            Text(summary(backup))
        }
    }

    private func exportNow() {
        exportError = nil
        do {
            exporting = BackupDocument(try session.makeBackup())
        } catch {
            exportError = .backupExportFailed
        }
    }

    private func read(_ url: URL) async {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        do {
            let data = try Data(contentsOf: url)
            pending = try await session.readBackup(data)
            restoreError = nil
        } catch {
            restoreError = Self.message(for: error)
        }
    }

    private func summary(_ backup: BackupFile.Pending) -> String {
        let when = backup.exportedAt.flatMap(BackupDates.date(from:))?.formatted(date: .abbreviated, time: .shortened)
            ?? String(localized: .restoreUnknownTime)
        var lines = [String(localized: .restoreSummary(backup.departmentNames.count, when))]
        if !backup.departmentNames.isEmpty {
            lines.append(String(localized: .restoreBackupDepartments(backup.departmentNames.formatted(.list(type: .and)))))
        }
        lines.append(String(localized: .restoreReplaces(session.departmentCount)))
        return lines.joined(separator: "\n")
    }

    static func message(for error: Error) -> String {
        switch error {
        case BackupFile.ImportError.notABackup: String(localized: .backupInvalid(ProductName.value))
        case BackupFile.ImportError.versionTooNew(let version): String(localized: .backupTooNew(ProductName.value, version, DocumentStore.schemaVersion))
        case BackupFile.ImportError.unreadable(let message): message
        default: error.localizedDescription
        }
    }
}

/// A backup file for the system's exporter (Files, iCloud Drive, another app).
nonisolated struct BackupDocument: FileDocument, Identifiable {
    static let readableContentTypes: [UTType] = [.json]

    let id = UUID()
    let contents: Data
    let fileName: String
    let exportedAt: String

    init(_ made: (contents: Data, fileName: String, exportedAt: String)) {
        contents = made.contents
        fileName = made.fileName
        exportedAt = made.exportedAt
    }

    init(configuration: ReadConfiguration) throws {
        contents = configuration.file.regularFileContents ?? Data()
        fileName = configuration.file.filename ?? "backup.json"
        exportedAt = ""
    }

    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        FileWrapper(regularFileWithContents: contents)
    }
}

nonisolated enum BackupExportOutcome: Equatable {
    case saved(String)
    case failed
    case cancelled

    @MainActor
    var deliveryError: LocalizedStringResource? {
        switch self {
        case .failed: .backupDeliveryFailed
        case .saved, .cancelled: nil
        }
    }

    init(result: Result<URL, Error>, exportedAt: String?) {
        switch result {
        case .success:
            if let exportedAt {
                self = .saved(exportedAt)
            } else {
                self = .failed
            }
        case .failure(let error):
            let cocoaError = error as NSError
            self = cocoaError.domain == NSCocoaErrorDomain && cocoaError.code == NSUserCancelledError
                ? .cancelled : .failed
        }
    }
}

extension View {
    /// Reports delivery separately from creating the backup or dismissing the exporter.
    func backupExporter(item: Binding<BackupDocument?>, completion: @escaping (BackupExportOutcome) -> Void) -> some View {
        let presented = Binding(get: { item.wrappedValue != nil }, set: { if !$0 { item.wrappedValue = nil } })
        let document = item.wrappedValue
        return fileExporter(isPresented: presented, document: document, contentType: .json, defaultFilename: document?.fileName) { result in
            completion(BackupExportOutcome(result: result, exportedAt: document?.exportedAt))
            item.wrappedValue = nil
        }
    }
}
