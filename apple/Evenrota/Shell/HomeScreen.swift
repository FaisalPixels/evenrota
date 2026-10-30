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
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 6) {
                Wordmark(foreground: Color("HomeOnCanvas"))
                DocumentBanners()
                VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
                    Text(.sectionHome)
                        .font(.system(Tokens.TextStyle.sm, weight: .semibold))
                        .textCase(.uppercase)
                        .tracking(2)
                        .accessibilityIdentifier("screen.home")
                    Text(.homePlanHeading)
                        .font(.system(Tokens.TextStyle.xl3, design: .rounded, weight: .semibold))
                        .accessibilityAddTraits(.isHeader)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .foregroundStyle(Color("HomeOnCanvas"))

                if session.status == .ready {
                    nextStep
                    storage
                } else if session.status == .loading {
                    ProgressView()
                        .tint(Color("HomeOnCanvas"))
                        .frame(maxWidth: .infinity)
                } else {
                    action(.sectionSettings, symbol: "slider.horizontal.3", target: .settings)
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
                    Label {
                        Text(.homeYourDepartment)
                    } icon: {
                        Image(systemName: "building.2")
                    }
                    .font(.system(Tokens.TextStyle.sm, weight: .medium))
                    .foregroundStyle(Color("Muted"))
                    Text(verbatim: department.name)
                        .font(.system(Tokens.TextStyle.xl2, design: .rounded, weight: .semibold))
                        .accessibilityAddTraits(.isHeader)
                        .accessibilityIdentifier("home.departmentName")
                        .fixedSize(horizontal: false, vertical: true)

                    let layout = dynamicTypeSize.isAccessibilitySize
                        ? AnyLayout(VStackLayout(alignment: .leading, spacing: Tokens.Spacing.base * 3))
                        : AnyLayout(HStackLayout(alignment: .top, spacing: Tokens.Spacing.base * 6))
                    layout {
                        count(department.doctors.count, title: .homeDoctors, symbol: "person.2")
                        count(department.slots.count, title: .homeSlots, symbol: "calendar")
                    }
                    .accessibilityIdentifier("home.departmentCounts")
                    Text(.homeContinueHint)
                        .font(.system(Tokens.TextStyle.base))
                        .fixedSize(horizontal: false, vertical: true)
                    action(.goToMonthlyInputs, symbol: "calendar.badge.plus", target: .monthlyInputs)
                        .accessibilityIdentifier("home.goToInputs")
                    action(.goToSetup, symbol: "gearshape", target: .setup, prominent: false)
                        .accessibilityIdentifier("home.goToSetup")
                } else {
                    Image(systemName: "calendar.badge.plus")
                        .font(.system(Tokens.TextStyle.xl2))
                        .foregroundStyle(Color("AccentStrong"))
                        .accessibilityHidden(true)
                    Text(.homeGetStartedTitle)
                        .font(.system(Tokens.TextStyle.xl2, design: .rounded, weight: .semibold))
                        .accessibilityAddTraits(.isHeader)
                    Text(.homeGetStartedHint)
                        .font(.system(Tokens.TextStyle.base))
                        .fixedSize(horizontal: false, vertical: true)
                    action(.goToSetup, symbol: "arrow.forward", target: .setup)
                        .accessibilityIdentifier("home.goToSetup")
                }
            }
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("home.nextStep")
        }
        .accessibilityIdentifier("section.card")
    }

    private var storage: some View {
        card {
            Label {
                Text(.storedOnThisDeviceOnly)
            } icon: {
                Image(systemName: "lock.shield")
            }
            .font(.system(Tokens.TextStyle.base, weight: .semibold))
            .accessibilityAddTraits(.isHeader)
            if !session.saveFailed {
                SaveStatusLabel()
            }
            LastBackupLabel()
            action(.homeManageBackups, symbol: "square.and.arrow.up", target: .settings, prominent: false)
                .accessibilityIdentifier("home.goToBackups")
            Text(.homeReviewReminder)
                .font(.system(Tokens.TextStyle.sm))
                .foregroundStyle(Color("Muted"))
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func count(_ value: Int, title: LocalizedStringResource, symbol: String) -> some View {
        Label {
            VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
                Text(value, format: .number)
                    .font(.system(Tokens.TextStyle.xl, weight: .semibold))
                Text(title)
                    .font(.system(Tokens.TextStyle.sm))
                    .foregroundStyle(Color("Muted"))
            }
        } icon: {
            Image(systemName: symbol)
                .foregroundStyle(Color("AccentStrong"))
        }
        .accessibilityElement(children: .combine)
    }

    private func action(
        _ title: LocalizedStringResource,
        symbol: String,
        target: AppSection,
        prominent: Bool = true
    ) -> some View {
        Button {
            router.switchTo = target
        } label: {
            Label { Text(title) } icon: { Image(systemName: symbol) }
                .font(.system(Tokens.TextStyle.base, weight: .semibold))
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .padding(Tokens.Spacing.base * 3)
                .foregroundStyle(Color(prominent ? "HomeOnHighlight" : "Text"))
                .background(
                    Color(prominent ? "HomeHighlight" : "Surface2"),
                    in: RoundedRectangle(cornerRadius: Tokens.Radius.xl)
                )
                .contentShape(RoundedRectangle(cornerRadius: Tokens.Radius.xl))
        }
        .buttonStyle(.plain)
    }

    private func card<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 4) {
            content()
        }
        .foregroundStyle(Color("Text"))
        .padding(Tokens.Spacing.base * 5)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color("HomeSurface"), in: RoundedRectangle(cornerRadius: Tokens.Radius.xl2))
        .accessibilityElement(children: .contain)
    }
}
