// Evenrota Pro scenarios end-to-end through the real StoreKit client and the
// bundled Evenrota.storekit configuration (plan 240). StoreKitTest is broken
// on the iOS 26.5 simulator runtime — every SKTestSession method logs
// SKInternalErrorDomain Code=3 and the configuration never reaches storekitd
// (FB22774836) — so every test skips below iOS 27.0. The generated rotas and
// doctors here are invented fixtures.
#if os(iOS)
import EvenrotaSubscriptions
import StoreKit
import StoreKitTest
import XCTest
@testable import Evenrota

@MainActor
final class StoreKitScenarioTests: XCTestCase {

    /// A StoreKit session against the bundle's Evenrota.storekit, a real
    /// client and a ProAccess wired like the app's.
    private func makePro() async throws -> (session: SKTestSession, client: StoreKitSubscriptionClient, pro: ProAccess) {
        guard #available(iOS 27.0, *) else {
            throw XCTSkip("SKTestSession is broken below iOS 27.0 (SKInternalErrorDomain Code=3, FB22774836)")
        }
        let session = try SKTestSession(configurationFileNamed: "Evenrota")
        session.disableDialogs = true
        // The configuration upload to storekitd is asynchronous: wait for the
        // product before clearing, or clearTransactions() races it and wipes
        // the product set (observed: empty products, invalidAnnualProduct).
        let productsDeadline = ContinuousClock.now + .seconds(15)
        var products = try await Product.products(for: [ProAccess.productID])
        while products.isEmpty, ContinuousClock.now < productsDeadline {
            try? await Task.sleep(for: .milliseconds(250))
            products = try await Product.products(for: [ProAccess.productID])
        }
        _ = try XCTUnwrap(products.first, "the .storekit product must reach storekitd")
        try await session.setSimulatedError(nil, forAPI: .purchase)
        // Purchases persist in storekitd across SKTestSession instances in one
        // process: clear now that the configuration is applied so every test
        // starts unsubscribed with a fresh trial.
        session.clearTransactions()
        let client = StoreKitSubscriptionClient(productID: ProAccess.productID)
        let pro = ProAccess(store: SubscriptionStore(client: client))
        await pro.start()
        return (session, client, pro)
    }

    private func isSubscribed(_ entitlement: SubscriptionEntitlement) -> Bool {
        switch entitlement {
        case .subscribed, .billingGrace: return true
        case .none, .unverified: return false
        }
    }

    /// StoreKit can take ~1s to settle a test purchase/expiry; poll the real
    /// entitlement and refresh the store rather than sleeping a fixed time.
    private func pollEntitlement(_ client: StoreKitSubscriptionClient, _ pro: ProAccess,
                                 timeout: Duration = .seconds(10),
                                 where predicate: (SubscriptionEntitlement) -> Bool) async -> Bool {
        let deadline = ContinuousClock.now + timeout
        while ContinuousClock.now < deadline {
            let entitlement = await client.currentEntitlement()
            await pro.refresh()
            if predicate(entitlement), predicate(pro.store.entitlement) { return true }
            try? await Task.sleep(for: .milliseconds(200))
        }
        return predicate(pro.store.entitlement)
    }

    private func purchased(_ client: StoreKitSubscriptionClient, _ pro: ProAccess,
                           _ session: SKTestSession, file: StaticString = #filePath, line: UInt = #line) async {
        do {
            try await session.buyProduct(identifier: ProAccess.productID)
            let settled = await pollEntitlement(client, pro, where: isSubscribed)
            XCTAssertTrue(settled, "purchase must settle to .subscribed", file: file, line: line)
        } catch {
            XCTFail("test purchase failed: \(error)", file: file, line: line)
        }
    }

    func testPurchaseUnlocksGenerate() async throws {
        let (session, client, pro) = try await makePro()
        let fixture = try generationFixture()
        var prepareCalls = 0
        let services = testServices(fixture, prepare: { state, _, _, _, generation in
            prepareCalls += 1
            return .ready(RotaPreparedGeneration(input: fixture.input, preparation: generation,
                                                 budgetMilliseconds: 1, snapshot: RotaSnapshot(raw: state)))
        })
        let (document, coordinator) = try await makeSession(fixture.state, lease: SolveLease(),
                                                          services: services, pro: pro)

        XCTAssertFalse(coordinator.start(fixture.request), "without Pro, Generate is refused")
        await coordinator.settle()
        XCTAssertEqual(prepareCalls, 0)

        await purchased(client, pro, session)
        XCTAssertTrue(pro.allows(.generate))
        XCTAssertTrue(coordinator.start(fixture.request), "with Pro, Generate starts")
        await coordinator.settle()
        XCTAssertEqual(prepareCalls, 1)
        XCTAssertEqual(coordinator.lastOutcome, .applied)
        XCTAssertNotNil(document.state)
    }

    func testTrialEligibilityIsTrueBeforeAndFalseAfterPurchase() async throws {
        let (session, client, pro) = try await makePro()
        let offerBefore = try await client.loadOffer()
        XCTAssertTrue(offerBefore.eligibleForThreeMonthTrial)
        XCTAssertFalse(offerBefore.displayPrice.isEmpty)

        await purchased(client, pro, session)

        let offerAfter = try await client.loadOffer()
        XCTAssertFalse(offerAfter.eligibleForThreeMonthTrial)
    }

    // Runs last (Z prefix): queued 2s-interval renewal transactions can
    // still land after the test and would re-subscribe mid-way through a
    // later test. It also clears the store when it finishes.
    func testZAcceleratedRenewalKeepsAccess() async throws {
        let (session, client, pro) = try await makePro()
        await purchased(client, pro, session)

        session.timeRate = .oneRenewalEveryTwoSeconds
        // Ten seconds of simulated renewals; access must never drop.
        for _ in 0..<10 {
            try? await Task.sleep(for: .seconds(1))
            let entitlement = await client.currentEntitlement()
            XCTAssertTrue(isSubscribed(entitlement), "renewal must keep Pro active")
        }
        session.timeRate = .realTime
        await pro.refresh()
        XCTAssertTrue(pro.allows(.generate))
        // StoreKitTest keeps renewing on its own clock but does not advance
        // expirationDate here — observed identical deadline after 10s.
        session.clearTransactions()
    }

    func testExpiryLocksGenerateAndPublishButKeepsTheRota() async throws {
        let (session, client, pro) = try await makePro()
        await purchased(client, pro, session)

        try session.expireSubscription(productIdentifier: ProAccess.productID)
        let expired = await pollEntitlement(client, pro, timeout: .seconds(20), where: { !isSubscribed($0) })
        XCTAssertTrue(expired, "expiry must settle to .none")

        XCTAssertFalse(pro.allows(.generate))
        XCTAssertFalse(pro.allows(.applyGeneratedProposal))
        XCTAssertFalse(pro.allows(.publish))
        XCTAssertTrue(pro.allows(.view))
        XCTAssertTrue(pro.allows(.exportExisting))
        XCTAssertTrue(pro.allows(.backup))

        // The stored rota still loads and Generate is refused, not crashed.
        let fixture = try generationFixture()
        let services = testServices(fixture)
        let (document, coordinator) = try await makeSession(fixture.state, lease: SolveLease(),
                                                          services: services, pro: pro)
        XCTAssertEqual(document.state, fixture.state, "the rota still loads")
        XCTAssertFalse(coordinator.start(fixture.request))
        await coordinator.settle()
        XCTAssertEqual(coordinator.lastOutcome, .refused(ProAccess.refusal))
    }

    func testRefundLocksPaidWork() async throws {
        let (session, client, pro) = try await makePro()
        await purchased(client, pro, session)

        for transaction in session.allTransactions() {
            try session.refundTransaction(identifier: transaction.identifier)
        }
        let refunded = await pollEntitlement(client, pro, where: { !isSubscribed($0) })
        XCTAssertTrue(refunded, "refund must settle to .none")
        XCTAssertFalse(pro.allows(.generate))
        XCTAssertFalse(pro.allows(.publish))
    }

    func testRestoreDoesNotResurrectClearedTransactions() async throws {
        let (session, client, pro) = try await makePro()
        await purchased(client, pro, session)

        session.clearTransactions()
        let cleared = await pollEntitlement(client, pro, where: { !isSubscribed($0) })
        XCTAssertTrue(cleared)

        try await client.restore()
        // Observed on iOS 27.0: clearTransactions wipes the test store's
        // purchase history, and AppStore.sync() does not resurrect it — the
        // entitlement stays .none. That is also why every test clears in
        // makePro before buying.
        let resurrected = await pollEntitlement(client, pro, timeout: .seconds(15), where: isSubscribed)
        XCTAssertFalse(resurrected, "a cleared purchase must not come back through restore")
        XCTAssertFalse(pro.allows(.generate))
    }

    func testAskToBuyPendingDoesNotUnlock() async throws {
        let (session, client, pro) = try await makePro()
        _ = try await client.loadOffer()

        session.askToBuyEnabled = true
        defer { session.askToBuyEnabled = false }
        let result = try await client.purchase()
        XCTAssertEqual(result, .pending)
        XCTAssertFalse(pro.allows(.generate), "a pending Ask to Buy must not unlock paid work")

        // Once the organiser approves, the pending purchase lands like a buy.
        for transaction in session.allTransactions() where transaction.state == .deferred {
            try session.approveAskToBuyTransaction(identifier: transaction.identifier)
        }
        let deadline = ContinuousClock.now + .seconds(10)
        while !pro.allows(.generate), ContinuousClock.now < deadline {
            try await Task.sleep(for: .milliseconds(200))
        }
        XCTAssertTrue(pro.allows(.generate), "Transaction.updates must unlock after approval")
    }

    func testFailedPurchaseDoesNotUnlock() async throws {
        let (session, client, pro) = try await makePro()
        _ = try await client.loadOffer()

        try await session.setSimulatedError(.generic(.unknown), forAPI: .purchase)
        do {
            _ = try await client.purchase()
            XCTFail("Purchase must throw the simulated error")
        } catch StoreKitError.unknown {
        }
        try await session.setSimulatedError(nil, forAPI: .purchase)
        XCTAssertFalse(pro.allows(.generate))
        XCTAssertFalse(pro.allows(.publish))
        XCTAssertTrue(pro.allows(.view), "a failed purchase must not touch free access")
    }
}
#endif
