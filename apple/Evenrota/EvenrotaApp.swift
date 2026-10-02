// Evenrota for iPhone, iPad and Mac ("Designed for iPad"): native SwiftUI
// screens around the unchanged TypeScript engine (ADR 0002, option A).
import SwiftUI

@main
struct EvenrotaApp: App {
    init() {
        #if DEBUG
        LaunchOptions.resetStoreIfAsked()
        #endif
    }

    var body: some Scene {
        // Each window (scene) holds its own copy of the document (plan 205).
        WindowGroup(id: "main") {
            WindowRoot()
                .modifier(LaunchOptions.Overrides())
        }
    }
}

/// One window: its own DocumentSession, loaded when the window opens, saved
/// when it goes to the background, re-checked when it comes back.
struct WindowRoot: View {
    @State private var session = DocumentSession()
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        RootView()
            .environment(session)
            .task { await session.load() }
            .onChange(of: scenePhase) { _, phase in
                switch phase {
                case .background, .inactive: Task { await session.flush() }
                case .active: session.checkStorage()
                @unknown default: break
                }
            }
    }
}

/// Launch arguments the tests use (`-Name value`, read through UserDefaults).
enum LaunchOptions {
    /// `-EvenrotaForceRTL YES`: lays the app out right to left
    /// (Arabic comes after the first release, DECISIONS §26, but every screen is RTL-ready).
    static var forceRightToLeft: Bool { UserDefaults.standard.bool(forKey: "EvenrotaForceRTL") }

    #if DEBUG
    /// `-EvenrotaAppearance dark`: dark mode for this launch only (UI tests; the simulator's own setting is shared).
    static var forceDark: Bool { UserDefaults.standard.string(forKey: "EvenrotaAppearance") == "dark" }

    /// `-EvenrotaEngineCheck autorun`: opens the debug engine check and runs it (apple/scripts/no-network.sh).
    static var engineCheckAutorun: Bool { UserDefaults.standard.string(forKey: "EvenrotaEngineCheck") == "autorun" }

    /// `-EvenrotaResetStore YES`: starts from an empty store (UI tests).
    static func resetStoreIfAsked() {
        guard UserDefaults.standard.bool(forKey: "EvenrotaResetStore") else { return }
        try? FileManager.default.removeItem(at: DocumentStore.defaultDirectory)
    }

    /// `-EvenrotaRestoreFile <path>`: Settings reads this backup file as if it had been picked in Files (UI tests).
    static var restoreFile: String? { UserDefaults.standard.string(forKey: "EvenrotaRestoreFile") }
    #endif

    struct Overrides: ViewModifier {
        func body(content: Content) -> some View {
            Group {
                if LaunchOptions.forceRightToLeft {
                    content.environment(\.layoutDirection, .rightToLeft)
                } else {
                    content // the system's direction
                }
            }
            .preferredColorScheme(Self.colorScheme)
        }

        private static var colorScheme: ColorScheme? {
            #if DEBUG
            if LaunchOptions.forceDark { return .dark }
            #endif
            return nil
        }
    }
}
