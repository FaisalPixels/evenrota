// The app's navigation: a tab bar on iPhone (compact width), a sidebar on
// iPad and on the Mac (regular width).
//
// A compact tab bar shows at most five items. Rather than the system's "More"
// overflow, which nests a second navigation bar over each section's own
// NavigationStack, the fifth tab is our own "More" list of the remaining
// sections, in one NavigationStack.
import SwiftUI

struct RootView: View {
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @State private var selection: AppSection = Self.initialSection
    @State private var compactTab: CompactTab = .section(.home)
    @State private var morePath: [AppSection] = []
    /// The sidebar stays visible on iPad in both orientations; the Scheduler can hide it.
    @State private var columnVisibility: NavigationSplitViewVisibility = .all

    enum CompactTab: Hashable {
        case section(AppSection)
        case more
    }

    /// The sections with their own tab on iPhone; the rest are under More.
    static let tabBarSections: [AppSection] = [.home, .setup, .monthlyInputs, .rota]
    static var moreSections: [AppSection] { AppSection.allCases.filter { !tabBarSections.contains($0) } }

    private static var initialSection: AppSection {
        #if DEBUG
        if LaunchOptions.engineCheckAutorun { return .settings }
        #endif
        return .home
    }

    var body: some View {
        Group {
            if horizontalSizeClass == .compact {
                tabs
            } else {
                sidebar
            }
        }
        .tint(Color("Accent"))
        .onAppear { showInTabs(selection) }
        .onChange(of: horizontalSizeClass) { _, newValue in
            // Keep the same section on screen when the width class changes (iPad multitasking).
            if newValue == .compact { showInTabs(selection) } else { selection = currentCompactSection }
        }
    }

    private var currentCompactSection: AppSection {
        switch compactTab {
        case .section(let section): section
        case .more: morePath.last ?? .settings
        }
    }

    private func showInTabs(_ section: AppSection) {
        if Self.tabBarSections.contains(section) {
            compactTab = .section(section)
            morePath = []
        } else {
            compactTab = .more
            morePath = [section]
        }
    }

    private var tabs: some View {
        TabView(selection: $compactTab) {
            ForEach(Self.tabBarSections) { section in
                Tab(value: CompactTab.section(section)) {
                    NavigationStack {
                        SectionScreen(section: section)
                    }
                } label: {
                    Label { Text(section.title) } icon: { Image(systemName: section.symbol) }
                }
            }
            Tab(value: CompactTab.more) {
                NavigationStack(path: $morePath) {
                    List(Self.moreSections) { section in
                        NavigationLink(value: section) {
                            Label { Text(section.title) } icon: { Image(systemName: section.symbol) }
                        }
                    }
                    .navigationTitle(Text(.more))
                    .navigationDestination(for: AppSection.self) { section in
                        SectionScreen(section: section)
                    }
                }
            } label: {
                Label { Text(.more) } icon: { Image(systemName: "ellipsis") }
            }
        }
    }

    private var sidebar: some View {
        NavigationSplitView(columnVisibility: $columnVisibility) {
            List(AppSection.allCases, selection: Binding($selection)) { section in
                NavigationLink(value: section) {
                    Label { Text(section.title) } icon: { Image(systemName: section.symbol) }
                }
            }
            .navigationTitle(Text(.appName))
        } detail: {
            NavigationStack {
                SectionScreen(section: selection)
            }
            .id(selection)
        }
        .navigationSplitViewStyle(.balanced)
    }
}

#Preview("iPhone") {
    RootView()
}

#Preview("Right to left") {
    RootView().environment(\.layoutDirection, .rightToLeft)
}
