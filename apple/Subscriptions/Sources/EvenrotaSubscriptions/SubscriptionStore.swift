import Foundation
import Observation

public enum SubscriptionStoreError: Error, Equatable, Sendable {
    case operationInProgress
    case offerUnavailable
    case offerLoadFailed
    case purchaseFailed
    case restoreFailed
}

@MainActor
@Observable
public final class SubscriptionStore {
    public private(set) var entitlement: SubscriptionEntitlement = .none
    public private(set) var offer: AnnualSubscriptionOffer?
    public private(set) var isRefreshing = false
    public private(set) var isLoadingOffer = false
    public private(set) var isPurchasing = false
    public private(set) var isRestoring = false
    public private(set) var lastPurchaseResult: SubscriptionPurchaseResult?
    public private(set) var offerError: SubscriptionStoreError?
    public private(set) var purchaseError: SubscriptionStoreError?
    public private(set) var restoreError: SubscriptionStoreError?

    @ObservationIgnored private let client: any SubscriptionClient
    @ObservationIgnored private let now: () -> Date
    @ObservationIgnored private var updatesTask: Task<Void, Never>?
    @ObservationIgnored private var expirationTask: Task<Void, Never>?
    @ObservationIgnored private var started = false
    @ObservationIgnored private var lifecycleGeneration: UInt64 = 0
    @ObservationIgnored private var refreshGeneration: UInt64 = 0
    @ObservationIgnored private var offerGeneration: UInt64 = 0

    public var hasPro: Bool {
        entitlement.isActive(at: now())
    }

    public init(
        client: any SubscriptionClient,
        now: @escaping () -> Date = Date.init
    ) {
        self.client = client
        self.now = now
    }

    deinit {
        updatesTask?.cancel()
        expirationTask?.cancel()
    }

    public func allows(_ operation: SubscriptionOperation) -> Bool {
        entitlement.allows(operation, at: now())
    }

    public func start() async {
        guard !started else { return }
        started = true
        lifecycleGeneration += 1
        let generation = lifecycleGeneration
        let stream = client.updates()
        updatesTask = Task { [weak self, stream] in
            for await _ in stream {
                guard let self else { return }
                await self.handleUpdate(for: generation)
            }
        }
        await refresh(forLifecycle: generation)
    }

    public func stop() {
        started = false
        lifecycleGeneration += 1
        refreshGeneration += 1
        offerGeneration += 1
        updatesTask?.cancel()
        updatesTask = nil
        expirationTask?.cancel()
        expirationTask = nil
        isRefreshing = false
        isLoadingOffer = false
    }

    public func refresh() async {
        await refresh(forLifecycle: nil)
    }

    public func loadOffer() async throws {
        offerGeneration += 1
        let request = offerGeneration
        let lifecycle = lifecycleGeneration
        offer = nil
        isLoadingOffer = true
        offerError = nil
        defer {
            if request == offerGeneration && lifecycle == lifecycleGeneration {
                isLoadingOffer = false
            }
        }

        let loadedOffer: AnnualSubscriptionOffer
        do {
            loadedOffer = try await client.loadOffer()
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            if Task.isCancelled {
                throw CancellationError()
            }
            guard request == offerGeneration && lifecycle == lifecycleGeneration else { return }
            offer = nil
            offerError = .offerLoadFailed
            throw SubscriptionStoreError.offerLoadFailed
        }

        guard !Task.isCancelled else { throw CancellationError() }
        guard request == offerGeneration && lifecycle == lifecycleGeneration else { return }
        offer = loadedOffer
    }

    @discardableResult
    public func purchase() async throws -> SubscriptionPurchaseResult {
        guard !isPurchasing && !isRestoring else {
            purchaseError = .operationInProgress
            throw SubscriptionStoreError.operationInProgress
        }
        guard offer != nil else {
            purchaseError = .offerUnavailable
            throw SubscriptionStoreError.offerUnavailable
        }

        isPurchasing = true
        let lifecycle = lifecycleGeneration
        purchaseError = nil
        lastPurchaseResult = nil
        defer { isPurchasing = false }

        let result: SubscriptionPurchaseResult
        do {
            result = try await client.purchase()
        } catch {
            try ensureCurrentLifecycle(lifecycle)
            if error is CancellationError { throw CancellationError() }
            purchaseError = .purchaseFailed
            throw SubscriptionStoreError.purchaseFailed
        }

        try ensureCurrentLifecycle(lifecycle)
        lastPurchaseResult = result
        if result == .purchased || result == .unverified {
            await refresh(forLifecycle: lifecycle)
            try ensureCurrentLifecycle(lifecycle)
        }
        if result == .purchased {
            try await refreshOfferAfterTransaction(forLifecycle: lifecycle)
            try ensureCurrentLifecycle(lifecycle)
        }
        return result
    }

    public func restorePurchases() async throws {
        guard !isPurchasing && !isRestoring else {
            restoreError = .operationInProgress
            throw SubscriptionStoreError.operationInProgress
        }

        isRestoring = true
        let lifecycle = lifecycleGeneration
        restoreError = nil
        defer { isRestoring = false }

        do {
            try await client.restore()
        } catch {
            try ensureCurrentLifecycle(lifecycle)
            if error is CancellationError { throw CancellationError() }
            await refresh(forLifecycle: lifecycle)
            try ensureCurrentLifecycle(lifecycle)
            restoreError = .restoreFailed
            throw SubscriptionStoreError.restoreFailed
        }

        try ensureCurrentLifecycle(lifecycle)
        await refresh(forLifecycle: lifecycle)
        try ensureCurrentLifecycle(lifecycle)
        try await refreshOfferAfterTransaction(forLifecycle: lifecycle)
        try ensureCurrentLifecycle(lifecycle)
    }

    func expireIfNeeded() async {
        guard let deadline = entitlement.deadline else { return }
        await expireIfNeeded(deadline: deadline, lifecycle: lifecycleGeneration)
    }

    private func handleUpdate(for generation: UInt64) async {
        guard started && generation == lifecycleGeneration else { return }
        await refresh(forLifecycle: generation)
        // A transaction can consume the introductory offer, so a cached offer is stale.
        guard offer != nil, generation == lifecycleGeneration else { return }
        try? await loadOffer()
    }

    private func refresh(forLifecycle expectedLifecycle: UInt64?) async {
        if let expectedLifecycle, expectedLifecycle != lifecycleGeneration {
            return
        }
        guard !Task.isCancelled else { return }

        refreshGeneration += 1
        let request = refreshGeneration
        let lifecycle = lifecycleGeneration
        isRefreshing = true
        defer {
            if request == refreshGeneration && lifecycle == lifecycleGeneration {
                isRefreshing = false
            }
        }

        let snapshot = await client.currentEntitlement()
        guard request == refreshGeneration,
              lifecycle == lifecycleGeneration,
              !Task.isCancelled else {
            return
        }
        entitlement = validEntitlement(snapshot)
        scheduleExpiration(for: entitlement, lifecycle: lifecycle)
    }

    private func validEntitlement(_ candidate: SubscriptionEntitlement) -> SubscriptionEntitlement {
        switch candidate {
        case .subscribed(let deadline) where now() < deadline:
            .subscribed(until: deadline)
        case .billingGrace(let deadline) where now() < deadline:
            .billingGrace(until: deadline)
        case .subscribed, .billingGrace:
            .none
        case .none:
            .none
        case .unverified:
            .unverified
        }
    }

    private func scheduleExpiration(
        for entitlement: SubscriptionEntitlement,
        lifecycle: UInt64
    ) {
        expirationTask?.cancel()
        expirationTask = nil
        guard started, let deadline = entitlement.deadline else { return }

        let delay = deadline.timeIntervalSince(now())
        guard delay > 0 else { return }
        let maximumSeconds = Double(UInt64.max / 1_000_000_000)
        let nanoseconds = UInt64(min(delay, maximumSeconds) * 1_000_000_000)
        expirationTask = Task { [weak self] in
            do {
                try await Task.sleep(nanoseconds: nanoseconds)
            } catch {
                return
            }
            await self?.expireIfNeeded(deadline: deadline, lifecycle: lifecycle)
        }
    }

    private func expireIfNeeded(deadline: Date, lifecycle: UInt64) async {
        guard lifecycle == lifecycleGeneration, entitlement.deadline == deadline else { return }
        guard now() >= deadline else {
            scheduleExpiration(for: entitlement, lifecycle: lifecycle)
            return
        }

        entitlement = .none
        expirationTask = nil
        await refresh(forLifecycle: started ? lifecycle : nil)
    }

    private func refreshOfferAfterTransaction(forLifecycle lifecycle: UInt64) async throws {
        try ensureCurrentLifecycle(lifecycle)
        offer = nil
        do {
            try await loadOffer()
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            try ensureCurrentLifecycle(lifecycle)
            return
        }
        try ensureCurrentLifecycle(lifecycle)
    }

    private func ensureCurrentLifecycle(_ lifecycle: UInt64) throws {
        guard lifecycle == lifecycleGeneration, !Task.isCancelled else {
            throw CancellationError()
        }
    }
}
