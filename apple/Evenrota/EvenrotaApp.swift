// Evenrota for iPhone, iPad and Mac ("Designed for iPad"): native SwiftUI
// screens around the unchanged TypeScript engine (ADR 0002, option A).
import SwiftUI

@main
struct EvenrotaApp: App {
    var body: some Scene {
        WindowGroup {
            Text(.appName)
                .font(.system(Tokens.TextStyle.xl4, design: .rounded, weight: .semibold))
                .foregroundStyle(Color("Text"))
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Color("Canvas"))
        }
    }
}
