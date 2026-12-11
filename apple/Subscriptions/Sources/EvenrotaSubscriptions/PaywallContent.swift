import Foundation

/// Customer-facing copy and link configuration for the paywall.
///
/// URLs are injected so the package never ships placeholder addresses: a nil
/// link is simply not rendered. The approved public privacy/support URLs land
/// here at integration, per plan 240 and `docs/site/README.md` gate 8.
public struct PaywallConfiguration: Equatable, Sendable {
    /// Apple's subscription-management page. This is a real Apple URL, not a
    /// placeholder; it opens in the system browser at the customer's request.
    public static let defaultManageSubscriptionsURL = URL(
        string: "https://apps.apple.com/account/subscriptions"
    )!

    public var privacyPolicyURL: URL?
    public var termsURL: URL?
    public var manageSubscriptionsURL: URL

    public init(
        privacyPolicyURL: URL? = nil,
        termsURL: URL? = nil,
        manageSubscriptionsURL: URL = PaywallConfiguration.defaultManageSubscriptionsURL
    ) {
        self.privacyPolicyURL = privacyPolicyURL
        self.termsURL = termsURL
        self.manageSubscriptionsURL = manageSubscriptionsURL
    }
}

/// Resolved paywall copy for a loaded offer. English strings live here until
/// the integration handoff moves them into `Localizable.xcstrings` (plan 240).
public struct PaywallContent: Equatable, Sendable {
    public let title: String
    public let subtitle: String
    public let priceLine: String
    public let trialLine: String?
    public let renewalLine: String
    public let dataAccessLine: String
    public let continueTitle: String
    public let restoreTitle: String
    public let manageTitle: String
    public let privacyTitle: String?
    public let termsTitle: String?
    public let closeTitle: String

    /// Build content from a loaded offer. The trial line is only present when
    /// StoreKit confirmed the real three-month offer *and* eligibility — never
    /// assert a trial to an ineligible customer.
    public init(offer: AnnualSubscriptionOffer, configuration: PaywallConfiguration) {
        title = "Evenrota Pro"
        subtitle = offer.displayName
        priceLine = "\(offer.displayPrice) / year"
        trialLine = offer.eligibleForThreeMonthTrial
            ? "Start with a free 3-month trial."
            : nil
        renewalLine = "Renews automatically each year until cancelled."
        dataAccessLine = "Your rotas, exports and backups always stay available, with or without a subscription."
        continueTitle = "Continue"
        restoreTitle = "Restore Purchases"
        manageTitle = "Manage Subscription"
        privacyTitle = configuration.privacyPolicyURL != nil ? "Privacy Policy" : nil
        termsTitle = configuration.termsURL != nil ? "Terms of Use" : nil
        closeTitle = "Close"
    }
}
