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
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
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

    @Environment(DocumentSession.self) private var session
    /// Cross-section navigation (Setup's "Finish setup" → Monthly Inputs).
    @State private var router = SectionRouter()

    var body: some View {
        Group {
            if session.conflict {
                // Another window saved first: nothing here can be edited until this window reloads.
                ConflictView()
            } else if horizontalSizeClass == .compact {
                tabs
            } else {
                sidebar
            }
        }
        // AccentStrong, not Accent: a selected sidebar row draws its title in the
        // tint on a grey highlight, where Accent fell below 4.5:1.
        .tint(Color("AccentStrong"))
        .environment(router)
        .onAppear { showInTabs(selection) }
        .onChange(of: horizontalSizeClass) { _, newValue in
            // Keep the same section on screen when the width class changes (iPad multitasking).
            if newValue == .compact { showInTabs(selection) } else { selection = currentCompactSection }
        }
        .onChange(of: router.switchTo) { _, target in
            guard let target else { return }
            selection = target
            showInTabs(target)
            router.switchTo = nil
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
                            sidebarLabel(section)
                                .foregroundStyle(Color("Text"))
                        }
                        .listRowBackground(Color("Surface"))
                    }
                    .scrollContentBackground(.hidden)
                    .brandScreen()
                    .navigationTitle(Text(.more))
                    // Inline, so the three rows fit above the tab bar even at the largest text sizes.
                    .navigationBarTitleDisplayMode(.inline)
                    .navigationDestination(for: AppSection.self) { section in
                        SectionScreen(section: section)
                    }
                }
            } label: {
                Label { Text(.more) } icon: { Image(systemName: "ellipsis") }
            }
        }
        .toolbarBackground(Color("HomeCanvas"), for: .tabBar)
        .toolbarBackground(.visible, for: .tabBar)
        .toolbarColorScheme(.dark, for: .tabBar)
        .tint(Color("HomeHighlight"))
    }

    private var sidebar: some View {
        NavigationSplitView(columnVisibility: $columnVisibility) {
            // Explicit selected pairs keep text readable in both appearances.
            List(AppSection.allCases) { section in
                Button {
                    selection = section
                } label: {
                    sidebarLabel(section)
                        .foregroundStyle(selection == section ? Color("AccentStrong") : Color("Text"))
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .listRowBackground(
                    RoundedRectangle(cornerRadius: Tokens.Radius.xl)
                        .fill(selection == section ? Color("AccentSoft") : Color.clear)
                        .padding(.horizontal, Tokens.Spacing.base * 2)
                )
                .accessibilityAddTraits(selection == section ? .isSelected : [])
            }
            // An opaque token background: on the system's translucent sidebar
            // the accessibility audit measured the titles below 4.5:1. No
            // title in the sidebar's bar: an inline bar title does not follow
            // Dynamic Type; the wordmark heads every section instead.
            .scrollContentBackground(.hidden)
            .background(Color("Surface"))
            .safeAreaInset(edge: .bottom, spacing: 0) {
                DocumentStatusFooter()
            }
        } detail: {
            NavigationStack {
                SectionScreen(section: selection)
            }
            .id(selection)
        }
        .navigationSplitViewStyle(.balanced)
    }

    @ViewBuilder
    private func sidebarLabel(_ section: AppSection) -> some View {
        // At accessibility text sizes the row keeps its width for the words.
        if dynamicTypeSize.isAccessibilitySize {
            Text(section.title)
        } else {
            Label { Text(section.title) } icon: { Image(systemName: section.symbol) }
        }
    }
}

#Preview("iPhone") {
    RootView().environment(DocumentSession())
}

#Preview("Right to left") {
    RootView().environment(DocumentSession()).environment(\.layoutDirection, .rightToLeft)
}
