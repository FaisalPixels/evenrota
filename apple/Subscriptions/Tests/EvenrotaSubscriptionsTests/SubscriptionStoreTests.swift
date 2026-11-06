import XCTest
@testable import EvenrotaSubscriptions

@MainActor
final class SubscriptionStoreTests: XCTestCase {
    func testFreeOperationsRemainAvailableAndPaidOperationsRequireUnexpiredEntitlement() {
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

        client.purchaseResult = .pending
        let pending = try await store.purchase()
        XCTAssertEqual(pending, .pending)
        XCTAssertEqual(store.lastPurchaseResult, .pending)

        client.purchaseResult = .cancelled
        let cancelled = try await store.purchase()
        XCTAssertEqual(cancelled, .cancelled)
        XCTAssertEqual(store.lastPurchaseResult, .cancelled)

        client.entitlement = .none
        client.purchaseResult = .unverified
        let unverified = try await store.purchase()
        XCTAssertEqual(unverified, .unverified)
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

    var pendingSnapshotCount: Int { pendingSnapshots.count }
    var pendingOfferCount: Int { pendingOffers.count }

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
        purchaseResult
    }

    func restore() async throws {
        restoreCount += 1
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
}

private enum FakeFailure: Error {
    case failed
}
