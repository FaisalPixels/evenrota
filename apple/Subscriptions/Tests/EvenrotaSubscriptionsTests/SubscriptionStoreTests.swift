import XCTest
@testable import EvenrotaSubscriptions

@MainActor
final class SubscriptionStoreTests: XCTestCase {
    func testFreeOperationsRemainAvailableAndPaidOperationsRequireUnexpiredEntitlement() async {
        let now = Date(timeIntervalSince1970: 1_000)
        let deadline = now.addingTimeInterval(60)
        let freeOperations: [SubscriptionOperation] = [
            .view, .exportExisting, .backup, .restoreBackup, .editManually
        ]
        let paidOperations: [SubscriptionOperation] = [
            .generate, .applyGeneratedProposal, .publish
        ]
        let freeEntitlements: [SubscriptionEntitlement] = [
            .none, .unverified, .subscribed(until: now), .billingGrace(until: now)
        ]

        for entitlement in freeEntitlements {
            for operation in freeOperations {
                XCTAssertTrue(entitlement.allows(operation, at: now))
            }
            for operation in paidOperations {
                XCTAssertFalse(entitlement.allows(operation, at: now))
            }
        }

        for entitlement in [
            SubscriptionEntitlement.subscribed(until: deadline),
            .billingGrace(until: deadline)
        ] {
            for operation in freeOperations {
                XCTAssertTrue(entitlement.allows(operation, at: deadline))
            }
            for operation in paidOperations {
                XCTAssertTrue(entitlement.allows(operation, at: now))
                XCTAssertFalse(entitlement.allows(operation, at: deadline))
            }
        }
    }

    func testPurchaseResultsAndRestoreAreExplicit() async throws {
        let client = FakeSubscriptionClient()
        let now = Date(timeIntervalSince1970: 2_000)
        client.entitlement = .none
        let store = SubscriptionStore(client: client, now: { now })

        await store.start()
        await store.start()
        XCTAssertEqual(client.updateStreamCount, 1)
        XCTAssertEqual(client.restoreCount, 0)

        try await store.loadOffer()
        client.purchaseResult = .purchased
        client.entitlement = .subscribed(until: now.addingTimeInterval(60))
        let purchased = try await store.purchase()
        XCTAssertEqual(purchased, .purchased)
        XCTAssertTrue(store.hasPro)
        XCTAssertEqual(store.lastPurchaseResult, .purchased)
        XCTAssertEqual(client.offerLoadCount, 2)

        client.entitlement = .none
        await store.refresh()
        client.purchaseResult = .pending
        let pending = try await store.purchase()
        XCTAssertEqual(pending, .pending)
        XCTAssertEqual(store.lastPurchaseResult, .pending)
        XCTAssertFalse(store.hasPro)

        client.purchaseResult = .cancelled
        let cancelled = try await store.purchase()
        XCTAssertEqual(cancelled, .cancelled)
        XCTAssertEqual(store.lastPurchaseResult, .cancelled)
        XCTAssertFalse(store.hasPro)

        client.entitlement = .subscribed(until: now.addingTimeInterval(60))
        await store.refresh()
        client.purchaseResult = .unverified
        let unverifiedWithActiveEntitlement = try await store.purchase()
        XCTAssertEqual(unverifiedWithActiveEntitlement, .unverified)
        XCTAssertTrue(store.hasPro)

        client.entitlement = .none
        await store.refresh()
        let unverifiedWithoutEntitlement = try await store.purchase()
        XCTAssertEqual(unverifiedWithoutEntitlement, .unverified)
        XCTAssertFalse(store.hasPro)

        try await store.restorePurchases()
        XCTAssertEqual(client.restoreCount, 1)
        XCTAssertEqual(client.offerLoadCount, 3)

        client.entitlement = .subscribed(until: now.addingTimeInterval(60))
        client.restoreShouldFail = true
        do {
            try await store.restorePurchases()
            XCTFail("Restore failure should be reported")
        } catch let error as SubscriptionStoreError {
            XCTAssertEqual(error, .restoreFailed)
        }
        XCTAssertEqual(client.restoreCount, 2)
        XCTAssertEqual(store.restoreError, .restoreFailed)
        XCTAssertTrue(store.hasPro)
    }

    func testOfferFailurePreservesEntitlementAndOlderRefreshCannotOverwriteNewerSnapshot() async {
        let client = FakeSubscriptionClient()
        let now = Date(timeIntervalSince1970: 3_000)
        let active = SubscriptionEntitlement.subscribed(until: now.addingTimeInterval(60))
        client.entitlement = active
        let store = SubscriptionStore(client: client, now: { now })

        await store.refresh()
        client.offerShouldFail = true
        do {
            try await store.loadOffer()
            XCTFail("Offer failure should be reported")
        } catch let error as SubscriptionStoreError {
            XCTAssertEqual(error, .offerLoadFailed)
        } catch {
            XCTFail("Unexpected error: \(error)")
        }
        XCTAssertTrue(store.hasPro)

        client.holdNextEntitlement = true
        let staleRefresh = Task { await store.refresh() }
        await eventually { client.pendingSnapshotCount == 1 }
        client.entitlement = .none
        await store.refresh()
        client.resumePendingSnapshots()
        await staleRefresh.value

        XCTAssertEqual(store.entitlement, .none)
        XCTAssertFalse(store.hasPro)
    }

    func testStartUpdatesAndStopRejectLateRefreshAndOfferResults() async throws {
        let client = FakeSubscriptionClient()
        let now = Date(timeIntervalSince1970: 4_000)
        let store = SubscriptionStore(client: client, now: { now })

        await store.start()
        await store.start()
        XCTAssertEqual(client.updateStreamCount, 1)
        XCTAssertEqual(client.entitlementCallCount, 1)
        client.entitlement = .subscribed(until: now.addingTimeInterval(60))
        client.emitUpdate()
        await eventually { store.hasPro }
        XCTAssertEqual(client.entitlementCallCount, 2)
        XCTAssertTrue(store.hasPro)

        client.entitlement = .none
        client.holdNextEntitlement = true
        let lateRefresh = Task { await store.refresh() }
        await eventually { client.pendingSnapshotCount == 1 }
        store.stop()
        client.resumePendingSnapshots()
        await lateRefresh.value
        XCTAssertTrue(store.hasPro)

        client.holdNextOffer = true
        let lateOfferLoad = Task {
            try await store.loadOffer()
        }
        await eventually { client.pendingOfferCount == 1 }
        store.stop()
        client.resumePendingOffers()
        try await lateOfferLoad.value
        XCTAssertNil(store.offer)
        XCTAssertFalse(store.isLoadingOffer)
    }

    func testTransactionUpdateReloadsLoadedOfferEligibility() async throws {
        let client = FakeSubscriptionClient()
        let now = Date(timeIntervalSince1970: 4_500)
        let store = SubscriptionStore(client: client, now: { now })
        client.offer = AnnualSubscriptionOffer(
            productID: "annual",
            displayName: "Annual",
            displayPrice: "$10.00",
            eligibleForThreeMonthTrial: true
        )

        await store.start()
        try await store.loadOffer()
        XCTAssertEqual(store.offer?.eligibleForThreeMonthTrial, true)

        client.entitlement = .subscribed(until: now.addingTimeInterval(60))
        client.offer = AnnualSubscriptionOffer(
            productID: "annual",
            displayName: "Annual",
            displayPrice: "$10.00",
            eligibleForThreeMonthTrial: false
        )
        client.emitUpdate()

        await eventually { store.offer?.eligibleForThreeMonthTrial == false }
        XCTAssertTrue(store.allows(.generate))
        store.stop()
    }

    func testCancelledOfferReloadCanRecoverAfterRestart() async throws {
        let client = FakeSubscriptionClient()
        let store = SubscriptionStore(client: client)
        await store.start()
        try await store.loadOffer()
        XCTAssertNotNil(store.offer)

        client.holdNextOffer = true
        let reload = Task { try await store.loadOffer() }
        await eventually { client.pendingOfferCount == 1 }
        XCTAssertNil(store.offer, "A reload invalidates the client's cached product")
        store.stop()
        reload.cancel()
        client.cancelPendingOffers()
        do {
            try await reload.value
            XCTFail("The reload must propagate cancellation")
        } catch is CancellationError {
        }

        await store.start()
        XCTAssertNil(store.offer, "The paywall must reload rather than reuse an unpurchasable offer")
        XCTAssertFalse(store.isLoadingOffer)
        do {
            _ = try await store.purchase()
            XCTFail("A cancelled reload must not leave an offer available for purchase")
        } catch SubscriptionStoreError.offerUnavailable {
        }
        try await store.loadOffer()
        XCTAssertNotNil(store.offer)
        let result = try await store.purchase()
        XCTAssertEqual(result, .cancelled)
        XCTAssertNil(store.purchaseError)
        store.stop()
    }

    func testTransactionUpdateReplacesAnOfferAlreadyLoading() async throws {
        let client = FakeSubscriptionClient()
        let store = SubscriptionStore(client: client)
        await store.start()
        client.holdNextOffer = true
        let previousLoad = Task { try await store.loadOffer() }
        await eventually { client.pendingOfferCount == 1 }
        client.entitlement = .subscribed(until: .distantFuture)
        client.emitUpdate()
        await eventually { store.offer != nil }
        XCTAssertTrue(store.hasPro)
        XCTAssertEqual(client.offerLoadCount, 2)

        client.offer = AnnualSubscriptionOffer(
            productID: "annual",
            displayName: "Stale",
            displayPrice: "$10.00",
            eligibleForThreeMonthTrial: true
        )
        client.resumePendingOffers()
        try await previousLoad.value
        XCTAssertEqual(store.offer?.eligibleForThreeMonthTrial, false)
        store.stop()
    }

    func testCancelledOlderReloadDoesNotClearNewOffer() async throws {
        let client = FakeSubscriptionClient()
        let store = SubscriptionStore(client: client)
        try await store.loadOffer()
        client.holdNextOffer = true
        let older = Task { try await store.loadOffer() }
        await eventually { client.pendingOfferCount == 1 }
        older.cancel()
        try await store.loadOffer()
        let latest = store.offer
        XCTAssertNotNil(latest)
        client.cancelPendingOffers()
        do {
            try await older.value
            XCTFail("The older reload must propagate cancellation")
        } catch is CancellationError {
        }
        XCTAssertEqual(store.offer, latest)
        XCTAssertFalse(store.isLoadingOffer)
    }

    func testStopRejectsLatePurchaseAndRestoreResults() async throws {
        let client = FakeSubscriptionClient()
        let now = Date(timeIntervalSince1970: 4_500)
        let store = SubscriptionStore(client: client, now: { now })

        await store.start()
        try await store.loadOffer()
        let refreshCountBeforePurchase = client.entitlementCallCount
        client.holdNextPurchase = true
        let pendingPurchase = Task { try await store.purchase() }
        await eventually { client.pendingPurchaseCount == 1 }
        let existingOffer = store.offer
        store.stop()
        client.entitlement = .subscribed(until: now.addingTimeInterval(60))
        client.resumePendingPurchases(returning: .purchased)
        do {
            _ = try await pendingPurchase.value
            XCTFail("A purchase completed after stop must be rejected")
        } catch is CancellationError {
        } catch {
            XCTFail("Unexpected error: \(error)")
        }
        XCTAssertEqual(client.entitlementCallCount, refreshCountBeforePurchase)
        XCTAssertEqual(store.entitlement, .none)
        XCTAssertEqual(store.offer, existingOffer)
        XCTAssertNil(store.lastPurchaseResult)
        XCTAssertFalse(store.isPurchasing)

        client.entitlement = .none
        await store.start()
        XCTAssertEqual(client.updateStreamCount, 2)
        let refreshCountBeforeRestore = client.entitlementCallCount
        client.holdNextRestore = true
        let pendingRestore = Task { try await store.restorePurchases() }
        await eventually { client.pendingRestoreCount == 1 }
        store.stop()
        client.entitlement = .subscribed(until: now.addingTimeInterval(60))
        client.resumePendingRestores()
        do {
            try await pendingRestore.value
            XCTFail("A restore completed after stop must be rejected")
        } catch is CancellationError {
        } catch {
            XCTFail("Unexpected error: \(error)")
        }
        XCTAssertEqual(client.entitlementCallCount, refreshCountBeforeRestore)
        XCTAssertEqual(store.entitlement, .none)
        XCTAssertNil(store.restoreError)
        XCTAssertFalse(store.isRestoring)
    }

    func testCancelledRefreshDropsSnapshotAndClearsRefreshing() async {
        let client = FakeSubscriptionClient()
        let now = Date(timeIntervalSince1970: 4_750)
        client.entitlement = .subscribed(until: now.addingTimeInterval(60))
        client.holdNextEntitlement = true
        let store = SubscriptionStore(client: client, now: { now })

        let pendingRefresh = Task { await store.refresh() }
        await eventually { client.pendingSnapshotCount == 1 }
        XCTAssertTrue(store.isRefreshing)
        pendingRefresh.cancel()
        client.resumePendingSnapshots()
        await pendingRefresh.value

        XCTAssertEqual(store.entitlement, .none)
        XCTAssertFalse(store.hasPro)
        XCTAssertFalse(store.isRefreshing)
    }

    func testExpiryInvalidatesAccessAndExpiredSnapshotsDoNotReschedule() async {
        let client = FakeSubscriptionClient()
        let initial = Date(timeIntervalSince1970: 5_000)
        let deadline = initial.addingTimeInterval(60)
        var now = initial
        client.entitlement = .subscribed(until: deadline)
        let store = SubscriptionStore(client: client, now: { now })

        await store.start()
        XCTAssertTrue(store.hasPro)
        now = deadline
        await store.expireIfNeeded()
        XCTAssertFalse(store.hasPro)
        XCTAssertEqual(store.entitlement, .none)
        XCTAssertTrue(store.allows(.backup))

        client.entitlement = .billingGrace(until: deadline)
        let callsBeforeExpiredSnapshot = client.entitlementCallCount
        await store.refresh()
        for _ in 0..<10 {
            await Task.yield()
        }
        XCTAssertEqual(client.entitlementCallCount, callsBeforeExpiredSnapshot + 1)
        XCTAssertEqual(store.entitlement, .none)
    }

    private func eventually(
        _ condition: @MainActor () -> Bool,
        file: StaticString = #filePath,
        line: UInt = #line
    ) async {
        for _ in 0..<1_000 {
            if condition() { return }
            await Task.yield()
        }
        XCTFail("Condition was not reached", file: file, line: line)
    }
}

@MainActor
private final class FakeSubscriptionClient: SubscriptionClient {
    private struct PendingSnapshot {
        let value: SubscriptionEntitlement
        let continuation: CheckedContinuation<SubscriptionEntitlement, Never>
    }

    private(set) var updateStreamCount = 0
    private(set) var entitlementCallCount = 0
    private(set) var offerLoadCount = 0
    private(set) var restoreCount = 0
    private var continuations: [AsyncStream<Void>.Continuation] = []
    private var pendingSnapshots: [PendingSnapshot] = []
    private var pendingOffers: [CheckedContinuation<AnnualSubscriptionOffer, Error>] = []
    private var pendingPurchases: [CheckedContinuation<SubscriptionPurchaseResult, Error>] = []
    private var pendingRestores: [CheckedContinuation<Void, Error>] = []
    var entitlement: SubscriptionEntitlement = .none
    var offer = AnnualSubscriptionOffer(
        productID: "annual",
        displayName: "Annual",
        displayPrice: "$10.00",
        eligibleForThreeMonthTrial: false
    )
    var purchaseResult: SubscriptionPurchaseResult = .cancelled
    var offerShouldFail = false
    var restoreShouldFail = false
    var holdNextEntitlement = false
    var holdNextOffer = false
    var holdNextPurchase = false
    var holdNextRestore = false

    var pendingSnapshotCount: Int { pendingSnapshots.count }
    var pendingOfferCount: Int { pendingOffers.count }
    var pendingPurchaseCount: Int { pendingPurchases.count }
    var pendingRestoreCount: Int { pendingRestores.count }

    func loadOffer() async throws -> AnnualSubscriptionOffer {
        offerLoadCount += 1
        if holdNextOffer {
            holdNextOffer = false
            return try await withCheckedThrowingContinuation { continuation in
                pendingOffers.append(continuation)
            }
        }
        if offerShouldFail {
            throw FakeFailure.failed
        }
        return offer
    }

    func currentEntitlement() async -> SubscriptionEntitlement {
        entitlementCallCount += 1
        if holdNextEntitlement {
            holdNextEntitlement = false
            let value = entitlement
            return await withCheckedContinuation { continuation in
                pendingSnapshots.append(PendingSnapshot(value: value, continuation: continuation))
            }
        }
        return entitlement
    }

    func purchase() async throws -> SubscriptionPurchaseResult {
        if holdNextPurchase {
            holdNextPurchase = false
            return try await withCheckedThrowingContinuation { continuation in
                pendingPurchases.append(continuation)
            }
        }
        return purchaseResult
    }

    func restore() async throws {
        restoreCount += 1
        if holdNextRestore {
            holdNextRestore = false
            try await withCheckedThrowingContinuation {
                (continuation: CheckedContinuation<Void, Error>) in
                pendingRestores.append(continuation)
            }
            return
        }
        if restoreShouldFail {
            throw FakeFailure.failed
        }
    }

    func updates() -> AsyncStream<Void> {
        updateStreamCount += 1
        let (stream, continuation) = AsyncStream<Void>.makeStream()
        continuations.append(continuation)
        return stream
    }

    func emitUpdate() {
        continuations.forEach { $0.yield(()) }
    }

    func resumePendingSnapshots() {
        let pending = pendingSnapshots
        pendingSnapshots.removeAll()
        pending.forEach { $0.continuation.resume(returning: $0.value) }
    }

    func resumePendingOffers() {
        let pending = pendingOffers
        pendingOffers.removeAll()
        pending.forEach { $0.resume(returning: offer) }
    }

    func cancelPendingOffers() {
        let pending = pendingOffers
        pendingOffers.removeAll()
        pending.forEach { $0.resume(throwing: CancellationError()) }
    }

    func resumePendingPurchases(returning result: SubscriptionPurchaseResult) {
        let pending = pendingPurchases
        pendingPurchases.removeAll()
        pending.forEach { $0.resume(returning: result) }
    }

    func resumePendingRestores() {
        let pending = pendingRestores
        pendingRestores.removeAll()
        pending.forEach { $0.resume(returning: ()) }
    }
}

private enum FakeFailure: Error {
    case failed
}
