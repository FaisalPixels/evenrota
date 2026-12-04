// The app's navigation: a tab bar on iPhone (compact width), a sidebar on
// iPad and on the Mac (regular width).
//
// The branded bar exposes every section. Five backing tabs preserve the
// existing stacks without introducing the system's nested More navigation.
import SwiftUI

struct RootView: View {
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @Environment(\.verticalSizeClass) private var verticalSizeClass
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @State private var selection: AppSection = Self.initialSection
    @State private var compactTab: CompactTab = .section(.home)
    @State private var morePath: [AppSection] = []
    @State private var rotaModel = RotaModel()
    @State private var navigationViewportWidth: CGFloat = 0
    @State private var navigationContentWidth: CGFloat = 0
    @State private var keyboardVisible = false
    @ScaledMetric(relativeTo: .body) private var navigationHintFontSize = 11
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
        .overlay(alignment: .top) {
            if horizontalSizeClass == .compact {
                GeometryReader { geometry in
                    Color("HomeCanvas")
                        .frame(height: geometry.safeAreaInsets.top)
                        .offset(y: -geometry.safeAreaInsets.top)
                }
                .allowsHitTesting(false)
                .accessibilityHidden(true)
            }
        }
        .environment(router)
        .environment(rotaModel)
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
        VStack(spacing: 0) {
            tabContents
            // In iPhone landscape the bar would ride above the keyboard and
            // cover the field being edited; it steps aside like a system tab bar.
            if !(keyboardVisible && verticalSizeClass == .compact) {
                sectionBar
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in
            keyboardVisible = true
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in
            keyboardVisible = false
        }
    }

    private var tabContents: some View {
        TabView(selection: $compactTab) {
            ForEach(Self.tabBarSections) { section in
                Tab(value: CompactTab.section(section)) {
                    NavigationStack {
                        SectionScreen(section: section)
                    }
                    .toolbar(.hidden, for: .tabBar)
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
                .toolbar(.hidden, for: .tabBar)
            } label: {
                Label { Text(.more) } icon: { Image(systemName: "ellipsis") }
            }
        }
        .tint(Color("HomeHighlight"))
        .toolbar(.hidden, for: .tabBar)
    }

    private var sectionBar: some View {
        VStack(spacing: 0) {
            if navigationViewportWidth > 0 && navigationContentWidth > navigationViewportWidth {
                navigationScrollHint
            }
            ScrollViewReader { proxy in
                ScrollView(.horizontal) {
                    HStack(alignment: .top, spacing: Tokens.Spacing.base * 1.5) {
                        ForEach(AppSection.allCases) { section in
                            sectionButton(section).id(section)
                        }
                    }
                    .padding(.horizontal, Tokens.Spacing.base)
                    .padding(.vertical, Tokens.Spacing.base * 2)
                    .fixedSize(horizontal: true, vertical: false)
                    .onGeometryChange(for: CGFloat.self) { $0.size.width } action: {
                        navigationContentWidth = $0
                    }
                    .frame(minWidth: navigationViewportWidth)
                }
                .fixedSize(horizontal: false, vertical: true)
                .scrollIndicators(.hidden)
                .onGeometryChange(for: CGFloat.self) { $0.size.width } action: {
                    navigationViewportWidth = $0
                }
                .accessibilityHint(Text("navigationScrollHint"))
                .onChange(of: currentCompactSection) { _, section in
                    proxy.scrollTo(section, anchor: .center)
                }
                .onChange(of: navigationContentWidth) { _, _ in
                    proxy.scrollTo(currentCompactSection, anchor: .center)
                }
                .onChange(of: navigationViewportWidth) { _, _ in
                    proxy.scrollTo(currentCompactSection, anchor: .center)
                }
            }
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .contain)
        .accessibilityAddTraits(.isTabBar)
        .accessibilityIdentifier("navigation.sections")
        .background(Color("HomeCanvas").ignoresSafeArea(edges: .bottom))
    }

    private func sectionButton(_ section: AppSection) -> some View {
        let selected = currentCompactSection == section
        return Button {
            selection = section
            showInTabs(section)
        } label: {
            VStack(spacing: Tokens.Spacing.base) {
                if !dynamicTypeSize.isAccessibilitySize {
                    Image(systemName: section.symbol)
                        .font(.title3)
                        .frame(width: 44, height: 44)
                        .foregroundStyle(Color(selected ? "HomeOnHighlight" : "HomeOnCanvas"))
                        .background(selected ? Color("HomeHighlight") : .clear, in: Circle())
                }
                SectionNavigationTitle(section: section)
                    .foregroundStyle(Color(selected ? "HomeHighlight" : "HomeOnCanvas"))
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(minWidth: 44, minHeight: 64)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(section.title))
        .accessibilityAddTraits(selected ? .isSelected : [])
        .accessibilityIdentifier("navigation.\(section.id)")
    }

    private var navigationScrollHint: some View {
        Label {
            Text(dynamicTypeSize.isAccessibilitySize
                 ? LocalizedStringKey("navigationMoreSections")
                 : LocalizedStringKey("navigationScrollHint"))
        } icon: {
            Image(systemName: "arrow.left.and.right")
        }
        .font(.system(size: navigationHintFontSize))
        .fixedSize(horizontal: false, vertical: true)
        .foregroundStyle(Color("HomeOnCanvas"))
        .padding(.horizontal, Tokens.Spacing.base * 3)
        .padding(.top, Tokens.Spacing.base)
        .accessibilityHidden(true)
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

private struct SectionNavigationTitle: View {
    let section: AppSection
    @ScaledMetric(relativeTo: .body) private var fontSize = 11

    var body: some View {
        Text(section == .monthlyInputs ? String(localized: "navigationInputs") : String(localized: section.title))
            .font(.system(size: fontSize))
    }
}

#Preview("iPhone") {
    RootView().environment(DocumentSession())
}

#Preview("Right to left") {
    RootView().environment(DocumentSession()).environment(\.layoutDirection, .rightToLeft)
}
