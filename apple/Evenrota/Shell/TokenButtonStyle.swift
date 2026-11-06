import SwiftUI

struct TokenButtonStyle: ButtonStyle {
    var prominent = false
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(Tokens.TextStyle.base, weight: .semibold))
            .foregroundStyle(Color(isEnabled ? (prominent ? "HomeOnHighlight" : "AccentStrong") : "Muted"))
            .padding(.vertical, Tokens.Spacing.base * 2.5)
            .padding(.horizontal, Tokens.Spacing.base * 4)
            // The 44-point touch target (Human Interface Guidelines), as SetupButtonStyle keeps.
            .frame(minHeight: 44)
            .background(Color(isEnabled ? (prominent ? "HomeHighlight" : "AccentSoft") : "Surface2"), in: Capsule())
            .opacity(configuration.isPressed ? 0.75 : 1)
            .contentShape(Capsule())
    }
}
