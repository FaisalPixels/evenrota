// The set-up checks (the web's SetupChecks.tsx): one card, on all six
// steps, below the Back and Next row. setupView.checkProblems gives the
// messages already made readable. Two problems can read identically once ids
// become names, so the list is keyed by index, as on the web.
import SwiftUI

struct SetupChecksCard: View {
    let problems: [String]

    var body: some View {
        SetupCard(identifier: "setup.checks") {
            HStack(spacing: Tokens.Spacing.base * 2.5) {
                ZStack {
                    Circle().fill(Color(problems.isEmpty ? "AccentSoft" : "Hard").opacity(0.12))
                    Image(systemName: problems.isEmpty ? "checkmark.shield" : "exclamationmark.triangle")
                        .font(.system(Tokens.TextStyle.base, weight: .semibold))
                        .foregroundStyle(Color(problems.isEmpty ? "AccentStrong" : "Hard"))
                }
                .frame(width: 32, height: 32)
                Text(.setupChecksHeading)
                    .font(.system(Tokens.TextStyle.base, weight: .semibold))
                    .foregroundStyle(Color("Text"))
                    .accessibilityAddTraits(.isHeader)
                if !problems.isEmpty {
                    Spacer(minLength: Tokens.Spacing.base * 2)
                    Text(verbatim: "\(problems.count)")
                        .font(.system(Tokens.TextStyle.sm, weight: .semibold))
                        .foregroundStyle(Color("Hard"))
                        .padding(.vertical, Tokens.Spacing.base)
                        .padding(.horizontal, Tokens.Spacing.base * 2)
                        .background(Color("Hard").opacity(0.12), in: Capsule())
                        .accessibilityLabel(Text(verbatim: "\(problems.count)"))
                }
            }
            // The icon is decorative: one element with the heading, so no
            // hidden glyph is left for the audit's text detector to flag.
            .accessibilityElement(children: .combine)
            if problems.isEmpty {
                SetupHint(Text(.setupChecksNone))
            } else {
                VStack(alignment: .leading, spacing: Tokens.Spacing.base * 1.5) {
                    ForEach(Array(problems.enumerated()), id: \.offset) { _, problem in
                        HStack(alignment: .firstTextBaseline, spacing: Tokens.Spacing.base * 2) {
                            Circle()
                                .fill(Color("Hard"))
                                .frame(width: 6, height: 6)
                                .accessibilityHidden(true)
                            Text(verbatim: problem)
                                .font(.system(Tokens.TextStyle.sm))
                                .foregroundStyle(Color("Text"))
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        .accessibilityElement(children: .combine)
                    }
                }
            }
        }
    }
}
