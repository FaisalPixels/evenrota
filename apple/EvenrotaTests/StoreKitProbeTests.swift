// THROWAWAY verification probes (subagent 2) for plan/apple-subscriptions.
// Not for merge: answers the parent's B1, B3 and B5 StoreKit testing
// questions. Every finding is printed as a PROBE-* line into the test log.
#if os(iOS)
import EvenrotaSubscriptions
import StoreKit
import StoreKitTest
import XCTest
@testable import Evenrota

/// B3: a fresh simulator with no StoreKit configuration at all. Run alone via
/// -only-testing:EvenrotaTests/StoreKitNoConfigProbeTests on an unused device.
final class StoreKitNoConfigProbeTests: XCTestCase {
    @MainActor
    func testB3StoreKitWithoutConfiguration() async throws {
        let productStart = Date()
        var productError: String? = nil
        var products: [Product] = []
        do {
            products = try await Product.products(for: [ProAccess.productID])
        } catch {
            productError = String(describing: error)
        }
        let productSeconds = Date().timeIntervalSince(productStart)
        print("PROBE-B3 Product.products -> count=\(products.count) error=\(productError ?? "nil") seconds=\(productSeconds)")

        let client = StoreKitSubscriptionClient(productID: ProAccess.productID)
        let entitlementStart = Date()
        let entitlement = await client.currentEntitlement()
        let entitlementSeconds = Date().timeIntervalSince(entitlementStart)
        print("PROBE-B3 currentEntitlement -> \(entitlement) seconds=\(entitlementSeconds)")

        XCTAssertLessThan(productSeconds, 120, "Product.products must not hang")
        XCTAssertLessThan(entitlementSeconds, 120, "currentEntitlement must not hang")
    }
}

/// B1 and B5: the bundle's own Evenrota.storekit through SKTestSession.
final class StoreKitProbeTests: XCTestCase {
    @MainActor
    func testB1AndB5PurchaseExpireRefundOfferEligibility() async throws {
        print("PROBE-B4-host argv=\(ProcessInfo.processInfo.arguments)")
        let session = try SKTestSession(configurationFileNamed: "Evenrota")
        session.disableDialogs = true
        session.clearTransactions()

        let client = StoreKitSubscriptionClient(productID: ProAccess.productID)

        // Probe diagnostics: what the session actually serves.
        let raw = try await Product.products(for: [ProAccess.productID])
        for product in raw {
            print("PROBE-B1 product id=\(product.id) type=\(product.type) period=\(String(describing: product.subscription?.subscriptionPeriod))")
        }
        print("PROBE-B1 products returned: \(raw.count)")

        // B5a: the offer before any purchase.
        let offerBefore = try await client.loadOffer()
        print("PROBE-B5 offer before purchase: price=\(offerBefore.displayPrice) trialEligible=\(offerBefore.eligibleForThreeMonthTrial)")
        XCTAssertEqual(offerBefore.productID, ProAccess.productID)

        // B1a: a test-session purchase is a real StoreKit entitlement.
        let entitlementBeforeBuy = await client.currentEntitlement()
        print("PROBE-B1 entitlement before buy: \(entitlementBeforeBuy)")
        try session.buyProduct(productIdentifier: ProAccess.productID)
        for delay in [0.0, 1.0, 2.0] {
            if delay > 0 { try? await Task.sleep(for: .seconds(delay)) }
            var dump = ""
            for await result in Transaction.currentEntitlements {
                if case .verified(let transaction) = result {
                    dump += "[\(transaction.productID) type=\(transaction.productType) exp=\(String(describing: transaction.expirationDate)) rev=\(String(describing: transaction.revocationDate)) upgraded=\(transaction.isUpgraded)] "
                } else {
                    dump += "[unverified] "
                }
            }
            let entitlementAfterBuy = await client.currentEntitlement()
            print("PROBE-B1 entitlement after buy (+\(delay)s): \(entitlementAfterBuy) entitlements=\(dump)")
        }
        let entitlementAfterBuy = await client.currentEntitlement()
        XCTAssertNotNil(entitlementAfterBuy.deadline, "purchase must report .subscribed/.billingGrace")

        // B5b: trial eligibility is consumed by the purchase.
        let offerAfter = try await client.loadOffer()
        print("PROBE-B5 offer after purchase: price=\(offerAfter.displayPrice) trialEligible=\(offerAfter.eligibleForThreeMonthTrial)")

        // B1c: time-rate acceleration delivers renewal updates.
        var updatesSeen = 0
        let updates = client.updates()
        let watcher = Task { @MainActor in
            for await _ in updates { updatesSeen += 1 }
        }
        session.timeRate = .oneRenewalEveryTwoSeconds
        try? await Task.sleep(for: .seconds(9))
        session.timeRate = .realTime
        print("PROBE-B1 renewal updates seen under 2s-renewal time rate: \(updatesSeen)")

        // B1d: expireSubscription flips entitlement back through the stream.
        try session.expireSubscription(productIdentifier: ProAccess.productID)
        try? await Task.sleep(for: .seconds(3))
        let entitlementAfterExpire = await client.currentEntitlement()
        print("PROBE-B1 entitlement after expire: \(entitlementAfterExpire) (updatesSeen=\(updatesSeen))")
        XCTAssertEqual(entitlementAfterExpire, .none)

        // B1e: refund flips it back too.
        try session.buyProduct(productIdentifier: ProAccess.productID)
        let afterRebuy = await client.currentEntitlement()
        print("PROBE-B1 entitlement after re-buy: \(afterRebuy)")
        for transaction in session.allTransactions() {
            try? session.refundTransaction(identifier: transaction.identifier)
        }
        try? await Task.sleep(for: .seconds(3))
        watcher.cancel()
        let entitlementAfterRefund = await client.currentEntitlement()
        print("PROBE-B1 entitlement after refund: \(entitlementAfterRefund) (updatesSeen=\(updatesSeen))")
        XCTAssertEqual(entitlementAfterRefund, .none)
    }
}
#endif
