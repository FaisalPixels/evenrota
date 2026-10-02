// Evenrota for iPhone, iPad and Mac ("Designed for iPad"): native SwiftUI
// screens around the unchanged TypeScript engine (ADR 0002, option A).
import SwiftUI

@main
struct EvenrotaApp: App {
    var body: some Scene {
        WindowGroup {
            RootView()
                .modifier(LaunchOptions.Overrides())
        }
    }
}

/// Launch arguments the tests use (`-Name value`, read through UserDefaults).
enum LaunchOptions {
    /// `-EvenrotaForceRTL YES`: lays the app out right to left
    /// (Arabic comes after the first release, DECISIONS §26, but every screen is RTL-ready).
    static var forceRightToLeft: Bool { UserDefaults.standard.bool(forKey: "EvenrotaForceRTL") }

    #if DEBUG
    /// `-EvenrotaEngineCheck autorun`: opens the debug engine check and runs it (apple/scripts/no-network.sh).
    static var engineCheckAutorun: Bool { UserDefaults.standard.string(forKey: "EvenrotaEngineCheck") == "autorun" }
    #endif

    struct Overrides: ViewModifier {
        func body(content: Content) -> some View {
            if LaunchOptions.forceRightToLeft {
                content.environment(\.layoutDirection, .rightToLeft)
            } else {
                content
            }
        }
    }
}
