import SwiftUI

struct HomeScreen: View {
    @Environment(DocumentSession.self) private var session
    @Environment(SectionRouter.self) private var router
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    private var department: DepartmentSnapshot? {
        session.state.flatMap(DepartmentSnapshot.active(in:))
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 5) {
                Wordmark(foreground: Color("HomeOnCanvas"))
                DocumentBanners()
                Text(.homePlanHeading)
                    .font(.system(Tokens.TextStyle.xl3, design: .rounded, weight: .bold))
                    .foregroundStyle(Color("HomeOnCanvas"))
                    .accessibilityAddTraits(.isHeader)
                    .accessibilityIdentifier("screen.home")
                    .fixedSize(horizontal: false, vertical: true)

                if session.status == .ready {
                    nextStep
                    shortcuts
                    storage
                } else if session.status == .loading {
                    ProgressView()
                        .tint(Color("HomeOnCanvas"))
                        .frame(maxWidth: .infinity)
                } else {
                    primaryAction(.sectionSettings, symbol: "slider.horizontal.3", target: .settings)
                }
            }
            .frame(maxWidth: 640, alignment: .leading)
            .padding(Tokens.Spacing.base * 5)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .background(Color("HomeCanvas"))
        .navigationTitle(Text(.sectionHome))
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(Color("HomeCanvas"), for: .navigationBar)
        .toolbarBackground(.visible, for: .navigationBar)
        .toolbarColorScheme(.dark, for: .navigationBar)
    }

    private var nextStep: some View {
        card {
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 5) {
                if let department {
                    VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
                        Text(.homeYourDepartment)
                            .font(.system(Tokens.TextStyle.sm, weight: .medium))
                            .foregroundStyle(Color("Muted"))
                        Text(verbatim: department.name)
                            .font(.system(Tokens.TextStyle.xl2, design: .rounded, weight: .semibold))
                            .accessibilityAddTraits(.isHeader)
                            .accessibilityIdentifier("home.departmentName")
                            .fixedSize(horizontal: false, vertical: true)
                    }

                    let layout = dynamicTypeSize.isAccessibilitySize
                        ? AnyLayout(VStackLayout(alignment: .leading, spacing: Tokens.Spacing.base * 3))
                        : AnyLayout(HStackLayout(alignment: .top, spacing: Tokens.Spacing.base * 6))
                    layout {
                        count(department.doctors.count, title: .homeDoctors, symbol: "person.2", id: "home.doctorCount")
                        count(department.slots.count, title: .homeSlots, symbol: "calendar", id: "home.slotCount")
                    }
                    Text(.homeContinueHint)
                        .font(.system(Tokens.TextStyle.sm))
                        .foregroundStyle(Color("Muted"))
                        .fixedSize(horizontal: false, vertical: true)
                    primaryAction(.goToMonthlyInputs, symbol: "calendar.badge.plus", target: .monthlyInputs)
                        .accessibilityIdentifier("home.goToInputs")
                } else {
                    if !dynamicTypeSize.isAccessibilitySize {
                        Image(systemName: "calendar.badge.plus")
                            .font(.system(Tokens.TextStyle.xl4, weight: .medium))
                            .foregroundStyle(Color("HomeOnHighlight"))
                            .padding(Tokens.Spacing.base * 4)
                            .background(Color("HomeHighlight"), in: RoundedRectangle(cornerRadius: Tokens.Radius.xl2, style: .continuous))
                            .accessibilityHidden(true)
                    }
                    Text(.homeGetStartedTitle)
                        .font(.system(Tokens.TextStyle.xl2, design: .rounded, weight: .semibold))
                        .accessibilityAddTraits(.isHeader)
                        .fixedSize(horizontal: false, vertical: true)
                    primaryAction(.goToSetup, symbol: "plus", target: .setup)
                        .accessibilityIdentifier("home.goToSetup")
                    Text(.homeGetStartedHint)
                        .font(.system(Tokens.TextStyle.sm))
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("home.nextStep")
        }
        .accessibilityIdentifier("section.card")
    }

    private var shortcuts: some View {
        let layout = dynamicTypeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: Tokens.Spacing.base * 3))
            : AnyLayout(HStackLayout(alignment: .top, spacing: Tokens.Spacing.base * 3))
        return layout {
            if department != nil {
                shortcut(.sectionSetup, symbol: "slider.horizontal.3", target: .setup)
                    .accessibilityIdentifier("home.goToSetup")
            }
            shortcut(.homeManageBackups, symbol: "square.and.arrow.up", target: .settings)
                .accessibilityIdentifier("home.goToBackups")
        }
    }

    private var storage: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
            card {
                Label {
                    Text(.storedOnThisDeviceOnly)
                } icon: {
                    Image(systemName: "lock.shield")
                }
                .font(.system(Tokens.TextStyle.sm, weight: .semibold))
                .accessibilityAddTraits(.isHeader)
                if !session.saveFailed {
                    SaveStatusLabel()
                }
                LastBackupLabel()
            }
            Text(.homeReviewReminder)
                .font(.system(Tokens.TextStyle.sm))
                .foregroundStyle(Color("HomeOnCanvas"))
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, Tokens.Spacing.base)
        }
    }

    private func count(_ value: Int, title: LocalizedStringResource, symbol: String, id: String) -> some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
            Text(value, format: .number)
                .font(.system(Tokens.TextStyle.xl4, design: .rounded, weight: .bold))
                .monospacedDigit()
            Label { Text(title) } icon: { Image(systemName: symbol) }
                .font(.system(Tokens.TextStyle.sm))
                .foregroundStyle(Color("Muted"))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier(id)
    }

    private func primaryAction(
        _ title: LocalizedStringResource,
        symbol: String,
        target: AppSection
    ) -> some View {
        Button {
            router.switchTo = target
        } label: {
            Group {
                if dynamicTypeSize.isAccessibilitySize {
                    Text(title)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .fixedSize(horizontal: false, vertical: true)
                } else {
                    HStack(spacing: Tokens.Spacing.base * 3) {
                        Label { Text(title) } icon: { Image(systemName: symbol) }
                            .fixedSize(horizontal: false, vertical: true)
                        Spacer(minLength: 0)
                        Image(systemName: "arrow.forward")
                            .accessibilityHidden(true)
                    }
                    .fixedSize(horizontal: false, vertical: true)
                }
            }
            .font(.system(Tokens.TextStyle.base, weight: .semibold))
            .padding(.horizontal, Tokens.Spacing.base * 4)
            .padding(.vertical, Tokens.Spacing.base * 3)
            .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
            .foregroundStyle(Color("HomeOnHighlight"))
            .background(Color("HomeHighlight"), in: RoundedRectangle(cornerRadius: actionRadius, style: .continuous))
            .contentShape(RoundedRectangle(cornerRadius: actionRadius, style: .continuous))
        }
        .buttonStyle(HomePressStyle())
    }

    private var actionRadius: CGFloat {
        dynamicTypeSize.isAccessibilitySize ? Tokens.Radius.xl2 : Tokens.Radius.xl4
    }

    private func shortcut(_ title: LocalizedStringResource, symbol: String, target: AppSection) -> some View {
        Button {
            router.switchTo = target
        } label: {
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) {
                Image(systemName: symbol)
                    .font(.system(Tokens.TextStyle.xl, weight: .medium))
                    .accessibilityHidden(true)
                HStack(alignment: .firstTextBaseline, spacing: Tokens.Spacing.base * 2) {
                    Text(title)
                        .fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 0)
                    Image(systemName: "chevron.forward")
                        .font(.system(Tokens.TextStyle.sm, weight: .semibold))
                        .accessibilityHidden(true)
                }
                .font(.system(Tokens.TextStyle.base, weight: .semibold))
            }
            .padding(Tokens.Spacing.base * 4)
            .frame(maxWidth: .infinity, minHeight: 104, alignment: .leading)
            .foregroundStyle(Color("Text"))
            .background(Color("HomeSurface"), in: RoundedRectangle(cornerRadius: Tokens.Radius.xl2, style: .continuous))
            .contentShape(RoundedRectangle(cornerRadius: Tokens.Radius.xl2, style: .continuous))
        }
        .buttonStyle(HomePressStyle())
    }

    private func card<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
            content()
        }
        .foregroundStyle(Color("Text"))
        .padding(Tokens.Spacing.base * 5)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color("HomeSurface"), in: RoundedRectangle(cornerRadius: Tokens.Radius.xl3, style: .continuous))
        .accessibilityElement(children: .contain)
    }
}

private struct HomePressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.opacity(configuration.isPressed ? 0.75 : 1)
    }
}
