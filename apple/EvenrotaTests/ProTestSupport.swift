// Evenrota Pro for unit tests (plan 240): a fixed entitlement in place of the
// App Store, and a clock the test moves so a subscription can end mid-operation.
import EvenrotaSubscriptions
import Foundation
@testable import Evenrota

final class TestClock: @unchecked Sendable {
    var now = Date(timeIntervalSince1970: 1_800_000_000)
}

@MainActor
enum TestPro {
    static func entitled() async -> ProAccess {
        await started(.fixed(.subscribed(until: .distantFuture)))
    }

    static func absent() async -> ProAccess {
        await started(.fixed(.none))
    }

    /// Entitled until `clock.now` reaches `deadline`.
    static func expiring(at deadline: Date, clock: TestClock) async -> ProAccess {
        await started(.fixed(.subscribed(until: deadline), now: { clock.now }))
    }

    private static func started(_ pro: ProAccess) async -> ProAccess {
        await pro.start()
        return pro
    }
}
