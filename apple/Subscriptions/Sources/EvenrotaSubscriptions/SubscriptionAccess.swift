import Foundation

public enum SubscriptionEntitlement: Equatable, Sendable {
    case none
    case unverified
    case subscribed(until: Date)
    case billingGrace(until: Date)

    public var deadline: Date? {
        switch self {
        case .none, .unverified: nil
        case .subscribed(let date), .billingGrace(let date): date
        }
    }

    public func isActive(at date: Date) -> Bool {
        guard let deadline else { return false }
        return date < deadline
    }

    public func allows(_ operation: SubscriptionOperation, at date: Date) -> Bool {
        switch operation {
        case .view, .exportExisting, .backup, .restoreBackup, .editManually: true
        case .generate, .applyGeneratedProposal, .publish: isActive(at: date)
        }
    }
}

public enum SubscriptionOperation: Sendable {
    case view, exportExisting, backup, restoreBackup, editManually
    case generate, applyGeneratedProposal, publish
}

public struct AnnualSubscriptionOffer: Equatable, Sendable {
    public let productID: String
    public let displayName: String
    public let displayPrice: String
    public let eligibleForThreeMonthTrial: Bool

    public init(productID: String, displayName: String, displayPrice: String,
                eligibleForThreeMonthTrial: Bool) {
        self.productID = productID
        self.displayName = displayName
        self.displayPrice = displayPrice
        self.eligibleForThreeMonthTrial = eligibleForThreeMonthTrial
    }
}

public enum SubscriptionPurchaseResult: Equatable, Sendable {
    case purchased, pending, cancelled, unverified
}

@MainActor
public protocol SubscriptionClient: AnyObject {
    func loadOffer() async throws -> AnnualSubscriptionOffer
    func currentEntitlement() async -> SubscriptionEntitlement
    func purchase() async throws -> SubscriptionPurchaseResult
    func restore() async throws
    func updates() -> AsyncStream<Void>
}
