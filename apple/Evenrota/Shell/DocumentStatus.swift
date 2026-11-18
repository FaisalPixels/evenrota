// The document's status in the shell (plan 205): "Saving…" or "All changes
// saved", when the last backup was taken, and "Stored on this device only",
// in the sidebar's footer on iPad and the Mac (Settings shows them on iPhone),
// and the banners for a failed save and a failed load.
import SwiftUI

/// The product name, from the bundle (DECISIONS §22).
enum ProductName {
    static var value: String {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String ?? String(localized: .appName)
    }
}

/// "Saving…" / "All changes saved".
struct SaveStatusLabel: View {
    @Environment(DocumentSession.self) private var session

    var body: some View {
        if session.status == .ready {
            Label {
                Text(session.pendingSave ? .saveSaving : .saveSaved)
                    // The landscape sidebar column is narrow: grown Dynamic
                    // Type wraps instead of clipping (plan 230c audit).
                    .lineLimit(nil)
                    .fixedSize(horizontal: false, vertical: true)
            } icon: {
                // Muted while saving: the status colours mean Rule Strength only (plan 019).
                Circle()
                    .fill(Color(session.pendingSave ? "Muted" : "AccentStrong"))
                    .frame(width: 6, height: 6)
            }
            .font(.system(Tokens.TextStyle.sm))
            .foregroundStyle(Color("Text"))
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("save.status")
        }
    }
}

/// "Last backup: …" or "No backup taken yet".
struct LastBackupLabel: View {
    @Environment(DocumentSession.self) private var session

    var body: some View {
        Group {
            if let when = session.lastBackupAt.flatMap(BackupDates.date(from:)) {
                Text(.backupLast(when.formatted(date: .abbreviated, time: .shortened)))
                    .foregroundStyle(Color("Muted"))
            } else {
                Text(.backupNone)
                    .fontWeight(.medium)
                    .foregroundStyle(Color("Text"))
            }
        }
        .font(.system(Tokens.TextStyle.sm))
        // The landscape sidebar column is narrow: grown Dynamic Type wraps
        // instead of clipping (plan 230c audit).
        .lineLimit(nil)
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityIdentifier("backup.last")
    }
}

/// The sidebar's footer on iPad and the Mac.
struct DocumentStatusFooter: View {
    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
            SaveStatusLabel()
            LastBackupLabel()
            Text(.storedOnThisDeviceOnly)
                .font(.system(Tokens.TextStyle.sm))
                .foregroundStyle(Color("Muted"))
                // The landscape sidebar column is narrow: grown Dynamic
                // Type wraps instead of clipping (plan 230c audit).
                .lineLimit(nil)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(Tokens.Spacing.base * 4)
        .background(Color("Surface"))
        .overlay(alignment: .top) { Rectangle().fill(Color("Line")).frame(height: 1) }
    }
}

/// A failed save and a failed load, above every section.
struct DocumentBanners: View {
    @Environment(DocumentSession.self) private var session

    var body: some View {
        if session.saveFailed {
            banner(Text(.saveFailed)).accessibilityIdentifier("banner.saveFailed")
        }
        if case .failed(let failure) = session.status {
            banner(message(for: failure)).accessibilityIdentifier("banner.loadFailed")
        }
    }

    private func message(for failure: DocumentSession.LoadFailure) -> Text {
        switch failure {
        case .versionTooNew(let stored): Text(.versionTooNew(ProductName.value, stored, DocumentStore.schemaVersion))
        case .unreadable(let reason): Text(.loadFailed(reason))
        }
    }

    private func banner(_ text: Text) -> some View {
        text
            .font(.system(Tokens.TextStyle.sm, weight: .medium))
            .foregroundStyle(Color("Hard"))
            .padding(Tokens.Spacing.base * 3)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color("Surface"), in: RoundedRectangle(cornerRadius: Tokens.Radius.xl))
            .overlay(RoundedRectangle(cornerRadius: Tokens.Radius.xl).strokeBorder(Color("Hard")))
    }
}

/// Parsing the ISO times the web writes (`toISOString()`).
nonisolated enum BackupDates {
    static func date(from text: String) -> Date? {
        if let date = try? Date(text, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)) { return date }
        return try? Date(text, strategy: Date.ISO8601FormatStyle())
    }
}
