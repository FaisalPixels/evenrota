// Buttons in the design tokens' colours (plan 205). The system's prominent
// style draws white on the tint, which in dark mode is the light teal and
// fails 4.5:1; these use the tokens' own pairs instead:
//   prominent: OnAccent on Accent (white on teal in light, near-black on teal in dark);
//   standard:  AccentStrong on AccentSoft (6.6:1 light, 7.6:1 dark, plan 204).
import SwiftUI

struct TokenButtonStyle: ButtonStyle {
    var prominent = false

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(Tokens.TextStyle.base, weight: .semibold))
            .foregroundStyle(Color(prominent ? "OnAccent" : "AccentStrong"))
            .padding(.vertical, Tokens.Spacing.base * 2.5)
            .padding(.horizontal, Tokens.Spacing.base * 4)
            // The 44-point touch target (Human Interface Guidelines), as SetupButtonStyle keeps.
            .frame(minHeight: 44)
            .background(Color(prominent ? "Accent" : "AccentSoft"), in: Capsule())
            .opacity(configuration.isPressed ? 0.75 : 1)
            .contentShape(Capsule())
    }
}
