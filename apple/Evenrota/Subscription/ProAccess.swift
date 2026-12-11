// Evenrota Pro (plan 240): what the purchaser's Apple subscription allows.
// Viewing, exports, backups, restore, Setup, Monthly Inputs and manual edits
// never ask. Generating, Compare proposals and publishing do, before the work
// starts and again immediately before its result is written.
import EvenrotaSubscriptions
import Foundation
import Observation

@MainActor
@Observable
final class ProAccess {
    static let productID = "com.faisalpixels.evenrota.pro.annual"
    /// The refusal code for paid work without Evenrota Pro.
    static let refusalCode = "pro-required"

    /// One entitlement for the app: every window shares the purchaser's subscription.
    static let shared = ProAccess(store: SubscriptionStore(client: liveClient()))

    let store: SubscriptionStore

    init(store: SubscriptionStore) {
        self.store = store
    }

    /// Evaluated against the current time on every call; never cached by callers.
    func allows(_ operation: SubscriptionOperation) -> Bool {
        store.allows(operation)
    }

    /// Starts listening for App Store changes; safe to call from every window.
    func start() async { await store.start() }

    /// Asks the App Store again (the app came to the foreground, or the paywall opened).
    func refresh() async { await store.refresh() }

    static var refusal: RotaRefusal { RotaRefusal(code: refusalCode, message: nil) }

    private static func liveClient() -> any SubscriptionClient {
        #if DEBUG
        if let fixed = LaunchOptions.subscription { return FixedSubscriptionClient(fixed) }
        // Leave StoreKit untouched until the hosted tests install their test catalog.
        if NSClassFromString("XCTestCase") != nil { return FixedSubscriptionClient(.none) }
        #endif
        return StoreKitSubscriptionClient(productID: productID)
    }
}

#if DEBUG
/// A fixed answer in place of the App Store, for unit tests and the
/// `-EvenrotaSubscription` launch option. Compiled into debug builds only.
@MainActor
final class FixedSubscriptionClient: SubscriptionClient {
    var entitlement: SubscriptionEntitlement

    init(_ entitlement: SubscriptionEntitlement) {
        self.entitlement = entitlement
    }

    func loadOffer() async throws -> AnnualSubscriptionOffer {
        AnnualSubscriptionOffer(productID: ProAccess.productID, displayName: "Evenrota Pro",
                                displayPrice: "SAR 199.00", eligibleForThreeMonthTrial: true)
    }

    func currentEntitlement() async -> SubscriptionEntitlement { entitlement }

    func purchase() async throws -> SubscriptionPurchaseResult {
        entitlement = .subscribed(until: .distantFuture)
        return .purchased
    }

    func restore() async throws {}

    func updates() -> AsyncStream<Void> { AsyncStream { _ in } }
}

extension ProAccess {
    /// A debug-only entitlement that never talks to the App Store. Call `start()` to apply it.
    static func fixed(_ entitlement: SubscriptionEntitlement, now: @escaping () -> Date = Date.init) -> ProAccess {
        ProAccess(store: SubscriptionStore(client: FixedSubscriptionClient(entitlement), now: now))
    }
}
#endif
