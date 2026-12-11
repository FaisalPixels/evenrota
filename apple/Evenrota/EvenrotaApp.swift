// Evenrota for iPhone, iPad and Mac ("Designed for iPad"): native SwiftUI
// screens around the unchanged TypeScript engine (ADR 0002, option A).
import EvenrotaSubscriptions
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
    #if DEBUG
    @Environment(\.openWindow) private var openWindow
    private static var openedSecondWindow = false
    #endif

    var body: some View {
        RootView()
            .environment(session)
            .task { await session.pro.start() }
            .task {
                await session.load()
                #if DEBUG
                if LaunchOptions.openSecondWindow && !Self.openedSecondWindow {
                    Self.openedSecondWindow = true
                    // After the first window has settled: the iPad simulator's render
                    // server has aborted when a window opened during launch.
                    try? await Task.sleep(for: .seconds(2))
                    openWindow(id: "main")
                }
                #endif
            }
            .onChange(of: scenePhase) { _, phase in
                switch phase {
                case .background:
                    session.cancelGeneration()
                    Task {
                        await session.settleGeneration()
                        await session.flush()
                    }
                case .inactive: Task { await session.flush() }
                case .active:
                    session.checkStorage()
                    Task { await session.pro.refresh() }
                @unknown default: break
                }
            }
            .onDisappear {
                session.cancelGeneration()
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

    /// `-EvenrotaSubscription active` or `none`: a fixed Evenrota Pro answer in place of the App Store (tests).
    static var subscription: SubscriptionEntitlement? {
        switch UserDefaults.standard.string(forKey: "EvenrotaSubscription") {
        case "active": SubscriptionEntitlement.subscribed(until: .distantFuture)
        case "none": SubscriptionEntitlement.none
        default: nil
        }
    }

    /// `-EvenrotaSecondWindow YES`: opens a second window once the first has loaded (iPad UI tests).
    static var openSecondWindow: Bool { UserDefaults.standard.bool(forKey: "EvenrotaSecondWindow") }

    static var compareSolveResult: Data? {
        ProcessInfo.processInfo.environment["EVENROTA_COMPARE_SOLVE_RESULT"].map { Data($0.utf8) }
    }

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
