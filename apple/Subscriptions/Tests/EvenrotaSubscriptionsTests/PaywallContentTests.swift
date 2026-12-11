import Foundation
import Testing
@testable import EvenrotaSubscriptions

@Suite("PaywallContent")
struct PaywallContentTests {
    private func makeOffer(eligible: Bool) -> AnnualSubscriptionOffer {
        AnnualSubscriptionOffer(
            productID: "com.faisalpixels.evenrota.pro.annual",
            displayName: "Evenrota Pro Annual",
            displayPrice: "SAR 199.00",
            eligibleForThreeMonthTrial: eligible
        )
    }

    @Test("trial line appears only when StoreKit confirms eligibility")
    func trialEligibility() {
        let eligible = PaywallContent(
            offer: makeOffer(eligible: true),
            configuration: PaywallConfiguration()
        )
        #expect(eligible.trialLine != nil)

        let ineligible = PaywallContent(
            offer: makeOffer(eligible: false),
            configuration: PaywallConfiguration()
        )
        #expect(ineligible.trialLine == nil)
    }

    @Test("price line uses the localized StoreKit price, never a hard-coded amount")
    func localizedPrice() {
        let content = PaywallContent(
            offer: makeOffer(eligible: false),
            configuration: PaywallConfiguration()
        )
        #expect(content.priceLine.contains("SAR 199.00"))
        #expect(content.subtitle == "Evenrota Pro Annual")
    }

    @Test("legal links render only when real URLs are configured")
    func linkTitles() {
        let bare = PaywallContent(
            offer: makeOffer(eligible: false),
            configuration: PaywallConfiguration()
        )
        #expect(bare.privacyTitle == nil)
        #expect(bare.termsTitle == nil)

        let configured = PaywallContent(
            offer: makeOffer(eligible: false),
            configuration: PaywallConfiguration(
                privacyPolicyURL: URL(string: "https://example.com/privacy"),
                termsURL: URL(string: "https://example.com/terms")
            )
        )
        #expect(configured.privacyTitle == "Privacy Policy")
        #expect(configured.termsTitle == "Terms of Use")
    }

    @Test("free access is always stated; manage URL is Apple's real page")
    func freeAccessAndManage() {
        let configuration = PaywallConfiguration()
        #expect(configuration.manageSubscriptionsURL.host() == "apps.apple.com")

        let content = PaywallContent(
            offer: makeOffer(eligible: false),
            configuration: configuration
        )
        #expect(content.dataAccessLine.contains("stay available"))
        #expect(content.renewalLine.contains("until cancelled"))
    }
}
