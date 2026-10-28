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
        if section == .setup {
            SetupScreen()
        } else if section == .monthlyInputs {
            InputsScreen()
        } else {
            placeholder
        }
    }

    private var placeholder: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
                Wordmark()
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
                if section == .home, session.status == .ready {
                    nextStep
                }
                if section == .settings {
                    settings
                }
            }
            .frame(maxWidth: 640, alignment: .leading)
            .padding(Tokens.Spacing.base * 4)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .background(Color("Canvas"))
        .navigationTitle(Text(section.title))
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

    /// Home's next step: Setup until a department exists, then Monthly Inputs
    /// (with Setup beside it), one primary action either way.
    @ViewBuilder
    private var nextStep: some View {
        let dept = session.state.flatMap(DepartmentSnapshot.active(in:))
        card {
            if let dept {
                Text(verbatim: dept.name)
                    .font(.system(Tokens.TextStyle.lg, weight: .semibold))
                    .foregroundStyle(Color("Text"))
                    .accessibilityAddTraits(.isHeader)
                Text(.homeContinueHint)
                    .font(.system(Tokens.TextStyle.sm))
                    .foregroundStyle(Color("Muted"))
                    .fixedSize(horizontal: false, vertical: true)
                VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) {
                    Button {
                        router.switchTo = .monthlyInputs
                    } label: {
                        Text(.goToMonthlyInputs)
                    }
                    .buttonStyle(SetupButtonStyle(kind: .primary))
                    .accessibilityIdentifier("home.goToInputs")
                    Button {
                        router.switchTo = .setup
                    } label: {
                        Text(.goToSetup)
                    }
                    .buttonStyle(SetupButtonStyle())
                    .accessibilityIdentifier("home.goToSetup")
                }
            } else {
                Text(.homeGetStartedTitle)
                    .font(.system(Tokens.TextStyle.lg, weight: .semibold))
                    .foregroundStyle(Color("Text"))
                    .accessibilityAddTraits(.isHeader)
                Text(.homeGetStartedHint)
                    .font(.system(Tokens.TextStyle.sm))
                    .foregroundStyle(Color("Muted"))
                    .fixedSize(horizontal: false, vertical: true)
                Button {
                    router.switchTo = .setup
                } label: {
                    Text(.goToSetup)
                }
                .buttonStyle(SetupButtonStyle(kind: .primary))
                .accessibilityIdentifier("home.goToSetup")
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("home.nextStep")
    }

    private func card<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
            content()
        }
        .padding(Tokens.Spacing.base * 4)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color("Surface"), in: RoundedRectangle(cornerRadius: Tokens.Radius.xl))
        .overlay(RoundedRectangle(cornerRadius: Tokens.Radius.xl).strokeBorder(Color("Line")))
    }
}

#Preview {
    NavigationStack { SectionScreen(section: .settings) }
        .environment(DocumentSession())
        .environment(SectionRouter())
}
