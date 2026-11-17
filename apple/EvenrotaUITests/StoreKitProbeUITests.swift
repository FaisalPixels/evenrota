// THROWAWAY verification probes (subagent 2) for plan/apple-subscriptions.
// Not for merge: answers the parent's B2 and B4 StoreKit testing questions.
// Every finding is printed as a PROBE-* line into the test log.
#if os(iOS)
import StoreKit
import StoreKitTest
import XCTest

final class StoreKitProbeUITests: XCTestCase {

    /// B2b: does the scheme's StoreKit configuration apply to the app when it
    /// is launched by xcodebuild test? The Settings Pro card's paywall shows
    /// the real offer only if the app sees the configuration's product.
    @MainActor
    func testB2SchemeStoreKitConfigurationAppliesUnderTest() throws {
        let app = XCUIApplication()
        app.launch()
        openSettings(app)

        let plans = app.buttons["settings.pro.plans"]
        if plans.waitForExistence(timeout: 5) {
            plans.tap()
        }
        let paywall = app.otherElements["pro.paywall"]
        _ = paywall.waitForExistence(timeout: 10)
        let price = app.staticTexts.matching(
            NSPredicate(format: "label CONTAINS '199' AND label CONTAINS 'year'")
        ).firstMatch
        let offerLoaded = price.waitForExistence(timeout: 15)
        let unavailable = app.staticTexts.matching(
            NSPredicate(format: "label CONTAINS 'trying again'")
        ).firstMatch.exists
        print("PROBE-B2 paywall shown=\(paywall.exists) offerLoaded=\(offerLoaded) offerUnavailable=\(unavailable)")
        XCTAssertTrue(paywall.exists || offerLoaded || unavailable,
                      "the probe needs a paywall or a Settings state to judge")
    }

    /// B2a: does an SKTestSession in the UI-test runner affect the app under
    /// test? Buy in the runner, then read the app's Settings Pro state.
    @MainActor
    func testB2RunnerTestSessionReachesApp() throws {
        let session = try SKTestSession(configurationFileNamed: "Evenrota")
        session.disableDialogs = true
        session.clearTransactions()
        try session.buyProduct(productIdentifier: "com.faisalpixels.evenrota.pro.annual")

        let app = XCUIApplication()
        app.launch()
        openSettings(app)

        let active = app.staticTexts["settings.pro.active"]
        let inactive = app.staticTexts["settings.pro.inactive"]
        _ = active.waitForExistence(timeout: 5) || inactive.waitForExistence(timeout: 5)
        print("PROBE-B2 runner-side purchase -> app settings.pro.active=\(active.exists) inactive=\(inactive.exists)")
        XCTAssertTrue(active.exists || inactive.exists, "the probe needs the Settings Pro state")
    }

    /// B4: does XCUIApplication() inherit launch arguments configured on the
    /// scheme's Test action? The scheme passes '-EvenrotaSubscription active';
    /// the app shows settings.pro.active only if the argument arrived.
    @MainActor
    func testB4SchemeTestArgumentsReachApp() throws {
        let app = XCUIApplication()
        app.launch()
        openSettings(app)

        let active = app.staticTexts["settings.pro.active"]
        let inactive = app.staticTexts["settings.pro.inactive"]
        _ = active.waitForExistence(timeout: 5) || inactive.waitForExistence(timeout: 5)
        print("PROBE-B4 scheme Test args -> app settings.pro.active=\(active.exists) inactive=\(inactive.exists)")
        print("PROBE-B4 runner launchArguments=\(ProcessInfo.processInfo.arguments)")
        XCTAssertTrue(active.exists || inactive.exists, "the probe needs the Settings Pro state")
    }
}
#endif
