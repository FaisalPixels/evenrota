// The blocking view a window shows once another window has saved a newer
// version (plan 205; the web's tab conflict, plan 018a finding 3). The window
// never saves again until it reloads, and it can save its own copy as a backup.
import SwiftUI

/// Another window saved first: this window never saves again until it reloads.
struct ConflictView: View {
    @Environment(DocumentSession.self) private var session
    @State private var exporting: BackupDocument?
    @State private var exportError: LocalizedStringResource?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) {
                Text(.conflictMessage)
                    .font(.system(Tokens.TextStyle.base, weight: .semibold))
                    .foregroundStyle(Color("Text"))
                Text(.conflictKeepCopy)
                    .font(.system(Tokens.TextStyle.sm))
                    .foregroundStyle(Color("Muted"))
                Button {
                    Task { await session.load() }
                } label: {
                    Text(.reload)
                }
                .buttonStyle(TokenButtonStyle(prominent: true))
                .accessibilityIdentifier("conflict.reload")
                Button {
                    exportCopy()
                } label: {
                    Text(.conflictSaveCopy)
                }
                .buttonStyle(TokenButtonStyle())
                .accessibilityIdentifier("conflict.saveCopy")
                if let exportError {
                    Text(exportError)
                        .font(.system(Tokens.TextStyle.sm))
                        .foregroundStyle(Color("Hard"))
                }
            }
            .padding(Tokens.Spacing.base * 6)
            .frame(maxWidth: 640, alignment: .leading)
            .background(Color("Surface"), in: RoundedRectangle(cornerRadius: Tokens.Radius.xl))
            .overlay(RoundedRectangle(cornerRadius: Tokens.Radius.xl).strokeBorder(Color("Line")))
            .padding(Tokens.Spacing.base * 4)
            .frame(maxWidth: .infinity)
        }
        .background(Color("Canvas"))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("conflict.view")
        .backupExporter(item: $exporting) { outcome in
            exportError = outcome.deliveryError
        }
    }

    private func exportCopy() {
        exportError = nil
        do {
            exporting = BackupDocument(try session.makeBackup())
        } catch {
            exportError = .backupExportFailed
        }
    }
}
