#if os(iOS)
import SwiftUI

/// The isolated paywall palette mirrors `design/tokens.json` on
/// `plan/iphone-coherent-design` (deep blue/teal, warm white, apricot). At the
/// shared-file handoff these constants swap for the app's generated asset
/// catalog colors; until then the package cannot depend on app resources.
private enum PaywallPalette {
    static let canvasLight = Color(red: 0xeb / 255, green: 0xec / 255, blue: 0xe6 / 255)
    static let canvasDark = Color(red: 0x0a / 255, green: 0x20 / 255, blue: 0x28 / 255)
    static let surfaceLight = Color(red: 0xf5 / 255, green: 0xf5 / 255, blue: 0xef / 255)
    static let surfaceDark = Color(red: 0x18 / 255, green: 0x2b / 255, blue: 0x32 / 255)
    static let textLight = Color(red: 0x12 / 255, green: 0x33 / 255, blue: 0x3e / 255)
    static let textDark = Color(red: 0xf4 / 255, green: 0xf5 / 255, blue: 0xef / 255)
    static let mutedLight = Color(red: 0x52 / 255, green: 0x63 / 255, blue: 0x6a / 255)
    static let mutedDark = Color(red: 0xb0 / 255, green: 0xbe / 255, blue: 0xc3 / 255)
    static let accentLight = Color(red: 0x16 / 255, green: 0x48 / 255, blue: 0x5b / 255)
    static let accentDark = Color(red: 0xee / 255, green: 0xac / 255, blue: 0x78 / 255)
    static let onAccentLight = Color(red: 0xf5 / 255, green: 0xf5 / 255, blue: 0xef / 255)
    static let onAccentDark = Color(red: 0x12 / 255, green: 0x33 / 255, blue: 0x3e / 255)
    static let homeCanvasLight = Color(red: 0x0b / 255, green: 0x34 / 255, blue: 0x40 / 255)
    static let homeCanvasDark = Color(red: 0x0a / 255, green: 0x20 / 255, blue: 0x28 / 255)
    static let highlight = Color(red: 0xee / 255, green: 0xac / 255, blue: 0x78 / 255)
}

private struct ThemedColor {
    let light: Color
    let dark: Color

    func resolve(in scheme: ColorScheme) -> Color {
        scheme == .dark ? dark : light
    }
}

/// The subscription paywall: a dismissible sheet that states the real
/// localized price and terms, and never traps the customer. Existing
/// data/export/backup access is free, and the view says so.
///
/// Layout uses leading/trailing and vertical stacking only, so it stays
/// RTL-safe; fonts use text styles so Dynamic Type and VoiceOver behave.
public struct PaywallView: View {
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.dismiss) private var dismiss

    private let store: SubscriptionStore
    private let configuration: PaywallConfiguration
    private let onPurchaseResult: ((SubscriptionPurchaseResult) -> Void)?

    public init(
        store: SubscriptionStore,
        configuration: PaywallConfiguration = PaywallConfiguration(),
        onPurchaseResult: ((SubscriptionPurchaseResult) -> Void)? = nil
    ) {
        self.store = store
        self.configuration = configuration
        self.onPurchaseResult = onPurchaseResult
    }

    private var content: PaywallContent? {
        store.offer.map { PaywallContent(offer: $0, configuration: configuration) }
    }

    private var surface: ThemedColor {
        ThemedColor(light: PaywallPalette.surfaceLight, dark: PaywallPalette.surfaceDark)
    }

    private var canvas: ThemedColor {
        ThemedColor(light: PaywallPalette.canvasLight, dark: PaywallPalette.canvasDark)
    }

    private var text: ThemedColor {
        ThemedColor(light: PaywallPalette.textLight, dark: PaywallPalette.textDark)
    }

    private var muted: ThemedColor {
        ThemedColor(light: PaywallPalette.mutedLight, dark: PaywallPalette.mutedDark)
    }

    private var accent: ThemedColor {
        ThemedColor(light: PaywallPalette.accentLight, dark: PaywallPalette.accentDark)
    }

    private var onAccent: ThemedColor {
        ThemedColor(light: PaywallPalette.onAccentLight, dark: PaywallPalette.onAccentDark)
    }

    public var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    header
                    if let content {
                        offerCard(content)
                        actionArea(content)
                        footer(content)
                    } else {
                        offerUnavailable
                    }
                }
                .padding(.horizontal, 24)
                .padding(.vertical, 20)
            }
            .background(canvas.resolve(in: colorScheme))
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button(role: .cancel) { dismiss() } label: {
                        Image(systemName: "xmark.circle.fill")
                            .accessibilityLabel(Text("Close"))
                    }
                    .tint(accent.resolve(in: colorScheme))
                }
            }
        }
        .task {
            if store.offer == nil, !store.isLoadingOffer {
                try? await store.loadOffer()
            }
        }
        .onChange(of: store.hasPro, initial: true) { _, hasPro in
            if hasPro { dismiss() }
        }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Evenrota Pro")
                .font(.largeTitle.bold())
                .foregroundStyle(text.resolve(in: colorScheme))
                .accessibilityAddTraits(.isHeader)
            Text("Generate, apply and publish rotas.")
                .font(.title3)
                .foregroundStyle(muted.resolve(in: colorScheme))
        }
    }

    private func offerCard(_ content: PaywallContent) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(content.subtitle)
                .font(.headline)
                .foregroundStyle(muted.resolve(in: colorScheme))
            Text(content.priceLine)
                .font(.title.bold())
                .foregroundStyle(text.resolve(in: colorScheme))
            if let trialLine = content.trialLine {
                Label(trialLine, systemImage: "gift")
                    .font(.callout.weight(.semibold))
                    .foregroundStyle(accent.resolve(in: colorScheme))
            }
            Text(content.renewalLine)
                .font(.callout)
                .foregroundStyle(muted.resolve(in: colorScheme))
            Divider()
            Label(content.dataAccessLine, systemImage: "lock.open")
                .font(.callout)
                .foregroundStyle(muted.resolve(in: colorScheme))
        }
        .padding(20)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            RoundedRectangle(cornerRadius: 20, style: .continuous)
                .fill(surface.resolve(in: colorScheme))
        )
        .accessibilityElement(children: .combine)
    }

    private func actionArea(_ content: PaywallContent) -> some View {
        VStack(spacing: 12) {
            Button {
                Task { await purchase() }
            } label: {
                HStack {
                    if store.isPurchasing {
                        ProgressView()
                    }
                    Text(content.continueTitle)
                        .font(.headline)
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, 14)
            }
            .buttonStyle(.borderedProminent)
            .tint(accent.resolve(in: colorScheme))
            .foregroundStyle(onAccent.resolve(in: colorScheme))
            .disabled(store.isPurchasing || store.isRestoring)
            .accessibilityHint(Text(content.priceLine))

            if let result = store.lastPurchaseResult, result == .pending {
                Text("Purchase pending approval.")
                    .font(.callout)
                    .foregroundStyle(muted.resolve(in: colorScheme))
            }
            if store.lastPurchaseResult == .unverified {
                Text("The purchase could not be verified, so Pro was not unlocked. Try Restore Purchases.")
                    .font(.callout)
                    .foregroundStyle(muted.resolve(in: colorScheme))
            }
            if store.purchaseError != nil {
                Text("The purchase could not be completed. Check your subscriptions or try again.")
                    .font(.callout)
                    .foregroundStyle(muted.resolve(in: colorScheme))
            }
            if store.restoreError != nil {
                Text("Purchases could not be restored.")
                    .font(.callout)
                    .foregroundStyle(muted.resolve(in: colorScheme))
            }

            Button {
                Task { try? await store.restorePurchases() }
            } label: {
                Text(content.restoreTitle)
                    .frame(maxWidth: .infinity, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .font(.callout.weight(.semibold))
            .tint(accent.resolve(in: colorScheme))
            .disabled(store.isPurchasing || store.isRestoring)
        }
    }

    private func footer(_ content: PaywallContent) -> some View {
        VStack(spacing: 8) {
            Link(destination: configuration.manageSubscriptionsURL) {
                Text(content.manageTitle)
                    .frame(maxWidth: .infinity, minHeight: 44)
                    .contentShape(Rectangle())
            }
            if let privacyTitle = content.privacyTitle, let url = configuration.privacyPolicyURL {
                Link(destination: url) {
                    Text(privacyTitle)
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .contentShape(Rectangle())
                }
            }
            if let termsTitle = content.termsTitle, let url = configuration.termsURL {
                Link(destination: url) {
                    Text(termsTitle)
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .contentShape(Rectangle())
                }
            }
        }
        .font(.footnote)
        .tint(accent.resolve(in: colorScheme))
        .frame(maxWidth: .infinity)
    }

    private var offerUnavailable: some View {
        VStack(alignment: .leading, spacing: 12) {
            if store.isLoadingOffer {
                ProgressView()
                    .accessibilityLabel(Text("Loading subscription options"))
            } else {
                Text("Subscription options are unavailable right now.")
                    .font(.callout)
                    .foregroundStyle(muted.resolve(in: colorScheme))
                Text("Your data stays available. Connecting and trying again can show the current offer.")
                    .font(.footnote)
                    .foregroundStyle(muted.resolve(in: colorScheme))
                Button {
                    Task { try? await store.loadOffer() }
                } label: {
                    Text("Try Again")
                        .frame(minHeight: 44)
                        .contentShape(Rectangle())
                }
                .font(.callout.weight(.semibold))
                .tint(accent.resolve(in: colorScheme))
            }
            if store.restoreError != nil {
                Text("Purchases could not be restored.")
                    .font(.callout)
                    .foregroundStyle(muted.resolve(in: colorScheme))
            }
            Button {
                Task { try? await store.restorePurchases() }
            } label: {
                Text("Restore Purchases")
                    .frame(maxWidth: .infinity, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .font(.callout.weight(.semibold))
            .tint(accent.resolve(in: colorScheme))
            .disabled(store.isPurchasing || store.isRestoring)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(20)
        .background(
            RoundedRectangle(cornerRadius: 20, style: .continuous)
                .fill(surface.resolve(in: colorScheme))
        )
    }

    private func purchase() async {
        do {
            let result = try await store.purchase()
            onPurchaseResult?(result)
        } catch {
            // The store records purchaseError; the sheet stays open.
        }
    }
}
#endif
