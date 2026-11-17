// Evenrota Pro paywall and gating on the acceptance fixture (plan 240):
// the -EvenrotaSubscription launch option pins the entitlement so no App
// Store interaction is needed. All data is invented.
import XCTest

final class ProPaywallUITests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    private let proArgs = ["-EvenrotaSubscription", "none"]
    private let subscribedArgs = ["-EvenrotaSubscription", "active"]

    /// The Settings card under Backups; scrolls it on screen first.
    @MainActor private func revealProCard(_ app: XCUIApplication) {
        openSettings(app)
        let inactive = app.staticTexts["settings.pro.inactive"]
        let active = app.staticTexts["settings.pro.active"]
        let surface = app.scrollViews.containing(.staticText, identifier: "screen.settings").firstMatch
        for _ in 0..<8 where !(inactive.isHittable || active.isHittable) {
            guard surface.exists else { break }
            surface.swipeUp()
        }
    }

    @MainActor private func dismissPaywall(_ app: XCUIApplication) {
        let close = app.buttons["Close"].firstMatch
        XCTAssertTrue(close.waitForExistence(timeout: 10), "the paywall must offer Close")
        tapVisible(close, in: app)
        XCTAssertTrue(waitUntil { !app.otherElements["pro.paywall"].exists }, "the paywall must dismiss")
    }

    @MainActor func testSettingsCardReflectsEntitlement() throws {
        var app = try launchFixture(arguments: proArgs)
        revealProCard(app)
        XCTAssertTrue(app.staticTexts["settings.pro.inactive"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.buttons["settings.pro.plans"].isHittable)
        XCTAssertTrue(app.buttons["settings.pro.restore"].exists)
        XCTAssertFalse(app.staticTexts["settings.pro.active"].exists)
        app.terminate()

        app = try launchFixture(arguments: subscribedArgs)
        revealProCard(app)
        XCTAssertTrue(app.staticTexts["settings.pro.active"].waitForExistence(timeout: 10))
        XCTAssertFalse(app.buttons["settings.pro.plans"].exists, "no plans prompt while subscribed")
        XCTAssertTrue(app.buttons["settings.pro.restore"].exists)
    }

    @MainActor func testGenerateWithoutProShowsPaywallAndDismisses() throws {
        let app = try launchFixture(month: "2026-04", arguments: proArgs)
        tapVisible(app.buttons["rota.generate"], in: app)
        XCTAssertTrue(app.otherElements["pro.paywall"].waitForExistence(timeout: 15),
                      "Generate without Pro must open the paywall")
        try auditScreen(app)
        dismissPaywall(app)
        XCTAssertTrue(app.staticTexts["rota.monthTitle"].exists, "dismiss returns to the rota")
        XCTAssertFalse(app.buttons["rota.apply"].exists, "nothing was generated")
    }

    @MainActor func testPublishReviewAndCompareGenerateShowPaywall() throws {
        let app = try launchFixture(arguments: proArgs)
        // 2026-05 is published: the Review button only renders in editing mode,
        // and entering editing is free.
        tapVisible(app.buttons["rota.makeChanges"], in: app)
        revealAcceptanceElement(app.buttons["rota.publication.review"], in: app, screen: "screen.rota")
        tapVisible(app.buttons["rota.publication.review"], in: app)
        XCTAssertTrue(app.otherElements["pro.paywall"].waitForExistence(timeout: 15),
                      "Publish review without Pro must open the paywall")
        dismissPaywall(app)
        if app.buttons["rota.close"].exists { tapVisible(app.buttons["rota.close"], in: app) }

        tapVisible(app.buttons["rota.compare"], in: app)
        XCTAssertTrue(app.scrollViews["screen.compare"].waitForExistence(timeout: 15))
        revealAcceptanceElement(app.buttons["compare.generate"], in: app, screen: "screen.compare")
        tapVisible(app.buttons["compare.generate"], in: app)
        XCTAssertTrue(app.otherElements["pro.paywall"].waitForExistence(timeout: 15),
                      "Compare generate without Pro must open the paywall")
        dismissPaywall(app)
    }

    @MainActor func testGenerateWithProDoesNotShowPaywall() throws {
        let app = try launchFixture(month: "2026-04", arguments: subscribedArgs)
        tapVisible(app.buttons["rota.generate"], in: app)
        XCTAssertFalse(app.otherElements["pro.paywall"].waitForExistence(timeout: 3),
                       "Generate with Pro must not open the paywall")
        // The real engine runs; the generated draft reports lastGeneration
        // like the existing rota UI tests expect.
        XCTAssertTrue(app.staticTexts["rota.lastGeneration"].waitForExistence(timeout: 120),
                      "with Pro the draft is generated")
    }

    @MainActor func testExportAndBackupStayAvailableWithoutPro() throws {
        let app = try launchFixture(arguments: proArgs)
        revealAcceptanceElement(app.buttons["rota.export"], in: app, screen: "screen.rota")
        tapVisible(app.buttons["rota.export"], in: app)
        XCTAssertTrue(app.buttons["rota.export.prepare"].waitForExistence(timeout: 15)
                        || app.buttons["rota.export.close"].waitForExistence(timeout: 15),
                      "export stays available without Pro")
        if app.buttons["rota.export.close"].exists { tapVisible(app.buttons["rota.export.close"], in: app) }

        revealProCard(app)
        XCTAssertTrue(app.buttons["backup.export"].isHittable && app.buttons["backup.export"].isEnabled,
                      "backup export stays available without Pro")
        XCTAssertTrue(app.buttons["backup.restore"].isHittable && app.buttons["backup.restore"].isEnabled,
                      "backup restore stays available without Pro")
    }

    @MainActor func testProSurfacesAccessibilityDefaultText() throws {
        try auditProSurfaces()
    }

    @MainActor func testProSurfacesAccessibilityDefaultTextDark() throws {
        XCUIDevice.shared.appearance = .dark
        defer { XCUIDevice.shared.appearance = .light }
        try auditProSurfaces(extra: ["-EvenrotaAppearance", "dark"])
    }

    @MainActor func testProSurfacesAccessibilityLargestText() throws {
        try auditProSurfaces(extra: ["-UIPreferredContentSizeCategoryName",
                                     "UICTContentSizeCategoryAccessibilityXXXL"])
    }

    @MainActor func testProSurfacesAccessibilityLargestTextDark() throws {
        XCUIDevice.shared.appearance = .dark
        defer { XCUIDevice.shared.appearance = .light }
        try auditProSurfaces(extra: ["-UIPreferredContentSizeCategoryName",
                                     "UICTContentSizeCategoryAccessibilityXXXL",
                                     "-EvenrotaAppearance", "dark"])
    }

    @MainActor private func auditProSurfaces(extra: [String] = []) throws {
        let app = try launchFixture(arguments: proArgs + extra)
        revealProCard(app)
        XCTAssertTrue(app.staticTexts["settings.pro.inactive"].waitForExistence(timeout: 10))
        try auditScreen(app)

        let plans = app.buttons["settings.pro.plans"]
        XCTAssertTrue(plans.waitForExistence(timeout: 10))
        tapVisible(plans, in: app)
        XCTAssertTrue(app.otherElements["pro.paywall"].waitForExistence(timeout: 15))
        try auditScreen(app)
        dismissPaywall(app)
    }
}
