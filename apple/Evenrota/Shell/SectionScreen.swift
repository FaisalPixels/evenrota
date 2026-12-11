// A section's placeholder screen (plan 204): the Evenrota branding, the
// section's purpose, and, in Settings, where the data lives. Each section is
// built by its own later plan (205–213); Setup is plan 206's SetupScreen.
// Home also offers the one next step (Setup, or Monthly Inputs once a
// department exists), so the first screen is never a dead end.
import SwiftUI

struct SectionScreen: View {
    let section: AppSection
    @Environment(DocumentSession.self) private var session
    @Environment(SectionRouter.self) private var router
    @State private var importModel = SetupModel()
    @State private var importOpen = false
    #if DEBUG
    @State private var showEngineCheck = LaunchOptions.engineCheckAutorun
    @Environment(\.dismissWindow) private var dismissWindow
    #endif

    var body: some View {
        if section == .home {
            HomeScreen()
        } else if section == .setup {
            SetupScreen()
        } else if section == .monthlyInputs {
            InputsScreen()
        } else if section == .rota {
            RotaScreen()
        } else if section == .fairness {
            InsightsScreen(mode: .fairness)
        } else if section == .compare {
            InsightsScreen(mode: .compare)
        } else if section == .extensions {
            ExtensionsView()
        } else {
            placeholder
        }
    }

    private var placeholder: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
                Wordmark(foreground: Color("HomeOnCanvas"))
                DocumentBanners()
                card {
                    Text(section.title)
                        .font(.system(Tokens.TextStyle.xl, weight: .semibold))
                        .foregroundStyle(Color("Text"))
                        .accessibilityAddTraits(.isHeader)
                        .accessibilityIdentifier("screen.\(section.id)")
                    Text(section.summary)
                        .font(.system(Tokens.TextStyle.base))
                        .foregroundStyle(Color("Text"))
                    // Settings already works (backups, the rota import): only
                    // the true placeholders say they arrive later.
                    if section != .settings {
                        Text(.comingLater)
                            .font(.system(Tokens.TextStyle.sm))
                            .foregroundStyle(Color("Muted"))
                    }
                }
                // The section's main card, for the layout test (plan 205 step 0).
                .accessibilityElement(children: .contain)
                .accessibilityIdentifier("section.card")
                if section == .settings {
                    settings
                }
            }
            .frame(maxWidth: 640, alignment: .leading)
            .padding(Tokens.Spacing.base * 4)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .brandScreen()
        .navigationTitle(Text(section.title))
        .navigationBarTitleDisplayMode(.inline)
    }

    @ViewBuilder
    private var settings: some View {
        #if DEBUG
        // First, so the debug link needs no scrolling even at the largest text sizes.
        card {
            NavigationLink {
                EngineCheckView(autorun: false)
            } label: {
                Label {
                    Text(.engineCheck)
                        .font(.system(Tokens.TextStyle.base, weight: .medium))
                } icon: {
                    Image(systemName: "stethoscope")
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .accessibilityIdentifier("settings.engineCheck")
        }
        .navigationDestination(isPresented: $showEngineCheck) {
            EngineCheckView(autorun: true)
        }
        if LaunchOptions.openSecondWindow {
            // The iPad two-window UI test closes the front window, as the window's own close control does.
            Button {
                dismissWindow()
            } label: {
                Text(.debugCloseWindow)
            }
            .buttonStyle(TokenButtonStyle())
            .accessibilityIdentifier("debug.closeWindow")
        }
        #endif
        card {
            BackupSettings()
        }
        card {
            ProSettings()
        }
        // The rota import (plan 207): the web's Settings link ("Import a
        // rota"), opening the import sheet. Hidden when no department exists,
        // as the web's link hides itself.
        if let state = session.state, let deptId = DepartmentSnapshot.active(in: state)?.id {
            card {
                Button {
                    importOpen = true
                } label: {
                    Label {
                        Text(.importRotaSettingsLink)
                            .font(.system(Tokens.TextStyle.base, weight: .medium))
                    } icon: {
                        Image(systemName: "square.and.arrow.down")
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .accessibilityIdentifier("settings.importRota")
            }
            .sheet(isPresented: $importOpen) {
                ImportRotaSheet(departmentId: deptId, model: importModel)
            }
            .onAppear { importModel.attach(session) }
        }
        card {
            SupportSettings()
        }
        card {
            Label {
                Text(.storedOnThisDeviceOnly)
                    .font(.system(Tokens.TextStyle.base, weight: .medium))
                    .foregroundStyle(Color("Text"))
            } icon: {
                Image(systemName: "lock.shield")
                    .foregroundStyle(Color("AccentStrong"))
            }
            .accessibilityIdentifier("settings.storage")
        }
    }

    private func card<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
            content()
        }
        .padding(Tokens.Spacing.base * 4)
        .frame(maxWidth: .infinity, alignment: .leading)
        .cardSurface()
    }
}

#Preview {
    NavigationStack { SectionScreen(section: .settings) }
        .environment(DocumentSession())
        .environment(SectionRouter())
}
