#if os(iOS)
import Foundation
import StoreKit

@MainActor
public final class StoreKitSubscriptionClient: SubscriptionClient {
    private let productID: String
    private var cachedProduct: Product?
    private var offerLoadGeneration: UInt64 = 0

    public init(productID: String) {
        self.productID = productID
    }

    public func loadOffer() async throws -> AnnualSubscriptionOffer {
        offerLoadGeneration += 1
        let request = offerLoadGeneration
        cachedProduct = nil

        do {
            let products = try await Product.products(for: [productID])
            try Task.checkCancellation()
            guard request == offerLoadGeneration else {
                throw CancellationError()
            }
            guard let product = products.first(where: {
                $0.id == productID && $0.type == .autoRenewable &&
                    $0.subscription?.subscriptionPeriod.unit == .year &&
                    $0.subscription?.subscriptionPeriod.value == 1
            }) else {
                throw SubscriptionClientFailure.invalidAnnualProduct
            }

            let subscription = product.subscription
            let eligible = await subscription?.isEligibleForIntroOffer ?? false
            try Task.checkCancellation()
            guard request == offerLoadGeneration else {
                throw CancellationError()
            }
            let freeTrial = subscription?.introductoryOffer.map(isThreeMonthFreeTrial) ?? false
            let offer = AnnualSubscriptionOffer(
                productID: product.id,
                displayName: product.displayName,
                displayPrice: product.displayPrice,
                eligibleForThreeMonthTrial: eligible && freeTrial
            )
            try Task.checkCancellation()
            guard request == offerLoadGeneration else {
                throw CancellationError()
            }
            cachedProduct = product
            return offer
        } catch {
            if request == offerLoadGeneration {
                cachedProduct = nil
            }
            throw error
        }
    }

    public func currentEntitlement() async -> SubscriptionEntitlement {
        var strongest: SubscriptionEntitlement?
        var sawRelevantUnverifiedTransaction = false
        let now = Date()

        for await result in Transaction.currentEntitlements {
            switch result {
            case .verified(let transaction):
                guard matches(transaction) else { continue }
                guard !transaction.isUpgraded, transaction.revocationDate == nil else { continue }
                guard let expirationDate = transaction.expirationDate else { continue }

                if expirationDate > now {
                    strongest = stronger(
                        strongest,
                        than: .subscribed(until: expirationDate)
                    )
                } else if let graceDeadline = await graceDeadline(for: transaction, after: now) {
                    strongest = stronger(
                        strongest,
                        than: .billingGrace(until: graceDeadline)
                    )
                }
            case .unverified(let transaction, _):
                if matches(transaction) {
                    sawRelevantUnverifiedTransaction = true
                }
            }
        }

        if let strongest { return strongest }
        return sawRelevantUnverifiedTransaction ? .unverified : .none
    }

    public func purchase() async throws -> SubscriptionPurchaseResult {
        guard let product = cachedProduct,
              product.id == productID,
              product.type == .autoRenewable,
              product.subscription?.subscriptionPeriod.unit == .year,
              product.subscription?.subscriptionPeriod.value == 1 else {
            throw SubscriptionClientFailure.offerUnavailable
        }

        switch try await product.purchase() {
        case .success(.verified(let transaction)):
            guard matches(transaction) else {
                return .unverified
            }
            await transaction.finish()
            return .purchased
        case .success(.unverified):
            return .unverified
        case .pending:
            return .pending
        case .userCancelled:
            return .cancelled
        @unknown default:
            return .unverified
        }
    }

    public func restore() async throws {
        try await AppStore.sync()
    }

    public func updates() -> AsyncStream<Void> {
        let productID = productID
        return AsyncStream { continuation in
            let task = Task {
                for await result in Transaction.updates {
                    switch result {
                    case .verified(let transaction):
                        guard transaction.productID == productID,
                              transaction.productType == .autoRenewable else { continue }
                        await transaction.finish()
                        continuation.yield(())
                    case .unverified(let transaction, _):
                        guard transaction.productID == productID,
                              transaction.productType == .autoRenewable else { continue }
                        continuation.yield(())
                    }
                }
                continuation.finish()
            }
            continuation.onTermination = { @Sendable _ in task.cancel() }
        }
    }

    private func matches(_ transaction: Transaction) -> Bool {
        transaction.productID == productID && transaction.productType == .autoRenewable
    }

    private func graceDeadline(for transaction: Transaction, after now: Date) async -> Date? {
        guard let status = await transaction.subscriptionStatus,
              status.state == .inGracePeriod,
              case .verified(let statusTransaction) = status.transaction,
              statusTransaction.id == transaction.id,
              matches(statusTransaction),
              !statusTransaction.isUpgraded,
              statusTransaction.revocationDate == nil,
              case .verified(let renewalInfo) = status.renewalInfo,
              let deadline = renewalInfo.gracePeriodExpirationDate,
              deadline > now else {
            return nil
        }
        return deadline
    }

    private func stronger(
        _ current: SubscriptionEntitlement?,
        than candidate: SubscriptionEntitlement
    ) -> SubscriptionEntitlement {
        guard let current, let currentDeadline = current.deadline else { return candidate }
        guard let candidateDeadline = candidate.deadline,
              candidateDeadline > currentDeadline else {
            return current
        }
        return candidate
    }

    private func isThreeMonthFreeTrial(_ offer: Product.SubscriptionOffer) -> Bool {
        guard offer.paymentMode == .freeTrial,
              offer.period.unit == .month else {
            return false
        }
        return offer.period.value * offer.periodCount == 3
    }
}

private enum SubscriptionClientFailure: Error {
    case invalidAnnualProduct
    case offerUnavailable
}
#endif
