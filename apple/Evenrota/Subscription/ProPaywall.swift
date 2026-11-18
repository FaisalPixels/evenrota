// The paywall sheet and the Settings card for Evenrota Pro (plan 240). The
// sheet is always dismissible, and nothing here blocks viewing, exports,
// backups or manual edits.
import EvenrotaSubscriptions
import SwiftUI

struct ProPaywallSheet: View {
    let pro: ProAccess
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        PaywallView(store: pro.store) { result in
            if result == .purchased { dismiss() }
        }
        .task {
            // A subscriber whose first answer had not arrived is not asked to pay.
            await pro.refresh()
            if pro.store.hasPro { dismiss() }
        }
        .accessibilityIdentifier("pro.paywall")
    }
}

extension View {
    /// Offers Evenrota Pro after paid work was refused.
    func proPaywall(isPresented: Binding<Bool>, pro: ProAccess) -> some View {
        sheet(isPresented: isPresented) { ProPaywallSheet(pro: pro) }
    }
}

/// Settings: the subscription's state, the plans, Restore Purchases and Apple's management page.
struct ProSettings: View {
    @Environment(DocumentSession.self) private var session
    @State private var paywall = false

    var body: some View {
        let store = session.pro.store
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) {
            Label {
                Text("proSettingsTitle")
                    .font(.system(Tokens.TextStyle.base, weight: .medium))
                    .foregroundStyle(Color("Text"))
            } icon: {
                Image(systemName: "star.circle")
                    .foregroundStyle(Color("AccentStrong"))
            }
            if store.hasPro, let deadline = store.entitlement.deadline {
                Text("proStatusActive \(deadline.formatted(date: .long, time: .omitted))")
                    .font(.system(Tokens.TextStyle.sm))
                    .foregroundStyle(Color("Text"))
                    .accessibilityIdentifier("settings.pro.active")
            } else {
                Text("proStatusInactive")
                    .font(.system(Tokens.TextStyle.sm))
                    .foregroundStyle(Color("Text"))
                    .accessibilityIdentifier("settings.pro.inactive")
                Button { paywall = true } label: { Text("proSeePlans") }
                    .buttonStyle(TokenButtonStyle())
                    .accessibilityIdentifier("settings.pro.plans")
            }
            Button {
                Task { try? await store.restorePurchases() }
            } label: { Text("proRestore") }
                .buttonStyle(TokenButtonStyle())
                .disabled(store.isRestoring || store.isPurchasing)
                .accessibilityIdentifier("settings.pro.restore")
            if store.restoreError != nil {
                Text("proRestoreFailed")
                    .font(.system(Tokens.TextStyle.sm))
                    .foregroundStyle(Color("Text"))
            }
            Link(destination: PaywallConfiguration.defaultManageSubscriptionsURL) {
                Text("proManage")
                    .font(.system(Tokens.TextStyle.base, weight: .medium))
            }
            .accessibilityIdentifier("settings.pro.manage")
        }
        .proPaywall(isPresented: $paywall, pro: session.pro)
    }
}
