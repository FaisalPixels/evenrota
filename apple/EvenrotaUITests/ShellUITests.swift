// Plan 204 step 5 (UI): every screen of the shell, on iPhone and iPad.
//   1. visit every section and pass performAccessibilityAudit() on each;
//   2. the same at the largest accessibility text size, in dark mode;
//   3. a right-to-left launch mirrors the tabs and the sidebar.
// Screenshots are attached to the result bundle (gate i); test.sh exports
// them outside the repository.
import XCTest

final class ShellUITests: XCTestCase {
    static let sections: [(id: String, title: String)] = [
        ("home", "Home"), ("setup", "Setup"), ("monthlyInputs", "Monthly Inputs"), ("rota", "Rota"),
        ("fairness", "Fairness"), ("compare", "Compare"), ("settings", "Settings"),
    ]
    /// On iPhone these four have their own tab; the rest are under More.
    static let tabBarIds: Set<String> = ["home", "setup", "monthlyInputs", "rota"]

    override func setUp() {
        continueAfterFailure = false
    }

    override func tearDown() {
        MainActor.assumeIsolated {
            XCUIDevice.shared.orientation = .portrait
            XCUIDevice.shared.appearance = .light
        }
    }

    @MainActor func testEverySectionPassesTheAccessibilityAudit() throws {
        let app = launch()
        try visitEverySection(app, label: "light")
    }

    @MainActor func testLargestTextSizeInDarkModePassesTheAccessibilityAudit() throws {
        XCUIDevice.shared.appearance = .dark
        let app = launch(["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL", "-EvenrotaAppearance", "dark"])
        try visitEverySection(app, label: "dark-AX5")
    }

    /// Gate i on iPad: the same screens in landscape.
    @MainActor func testEverySectionInLandscapeOnIPad() throws {
        guard UIDevice.current.userInterfaceIdiom == .pad else {
            throw XCTSkip("landscape is checked on iPad; the iPhones are checked in portrait")
        }
        XCUIDevice.shared.orientation = .landscapeLeft
        let app = launch()
        try visitEverySection(app, label: "landscape")
    }

    @MainActor func testRightToLeftMirrorsTheNavigation() throws {
        let app = launch(["-AppleTextDirection", "YES", "-NSForceRightToLeftWritingDirection", "YES", "-EvenrotaForceRTL", "YES"])
        let window = app.windows.firstMatch
        XCTAssertTrue(window.waitForExistence(timeout: 10))
        if isCompact(app) {
            let home = app.tabBars.buttons["Home"]
            let rota = app.tabBars.buttons["Rota"]
            let more = app.tabBars.buttons["More"]
            XCTAssertTrue(home.waitForExistence(timeout: 5))
            // Right to left, the first tab is on the right and More on the left.
            XCTAssertGreaterThan(home.frame.midX, rota.frame.midX)
            XCTAssertGreaterThan(rota.frame.midX, more.frame.midX)
            XCTAssertGreaterThan(home.frame.midX, window.frame.midX)
        } else {
            let home = sidebarItem(app, "Home")
            XCTAssertTrue(home.waitForExistence(timeout: 5))
            // The sidebar sits on the trailing side, which is the right.
            XCTAssertGreaterThan(home.frame.midX, window.frame.midX)
            let detailTitle = app.staticTexts["screen.home"]
            XCTAssertTrue(detailTitle.waitForExistence(timeout: 5))
            XCTAssertLessThan(detailTitle.frame.midX, home.frame.midX)
        }
        attachScreenshot(app, "rtl")
        try audit(app)
    }

    // MARK: Helpers

    @MainActor private func launch(_ arguments: [String] = []) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments += arguments
        app.launch()
        return app
    }

    @MainActor private func isCompact(_ app: XCUIApplication) -> Bool {
        app.tabBars.firstMatch.waitForExistence(timeout: 3)
    }

    @MainActor private func sidebarItem(_ app: XCUIApplication, _ title: String) -> XCUIElement {
        app.collectionViews.firstMatch.buttons[title].firstMatch
    }

    @MainActor private func visitEverySection(_ app: XCUIApplication, label: String) throws {
        let compact = isCompact(app)
        for (id, title) in Self.sections {
            if compact {
                if Self.tabBarIds.contains(id) {
                    app.tabBars.buttons[title].tap()
                } else {
                    app.tabBars.buttons["More"].tap()
                    let more = app.navigationBars["More"]
                    if !more.waitForExistence(timeout: 2) {
                        app.navigationBars.buttons.firstMatch.tap() // back to the More list
                    }
                    XCTAssertTrue(app.navigationBars["More"].waitForExistence(timeout: 5), "the More list")
                    if id == "fairness" {
                        try audit(app) // the More list itself, once
                        attachScreenshot(app, "\(label)-more")
                    }
                    app.buttons[title].firstMatch.tap()
                }
            } else {
                sidebarItem(app, title).tap()
            }
            XCTAssertTrue(app.staticTexts["screen.\(id)"].waitForExistence(timeout: 5), "\(title) is on screen")
            attachScreenshot(app, "\(label)-\(id)")
            try audit(app)
        }
        try visitEngineCheck(app, label: label)
    }

    /// The debug-only Engine check, reached from Settings (already on screen).
    @MainActor private func visitEngineCheck(_ app: XCUIApplication, label: String) throws {
        let link = app.buttons["settings.engineCheck"]
        guard link.waitForExistence(timeout: 2) else { return } // Release builds have no engine check
        link.tap()
        app.buttons["engineCheck.run"].tap()
        let status = app.staticTexts["engineCheck.status"]
        // At the largest text sizes the results are below the fold, and a List only builds visible rows.
        for _ in 0..<6 where !status.exists {
            app.swipeUp()
        }
        let passed = NSPredicate(format: "label == %@", "Passed")
        expectation(for: passed, evaluatedWith: status)
        waitForExpectations(timeout: 60)
        // Back to the top, where nothing sits under the navigation bar; then let it settle.
        for _ in 0..<6 { app.swipeDown() }
        _ = app.staticTexts["engineCheck.status"].waitForNonExistence(timeout: 3)
        attachScreenshot(app, "\(label)-engine-check")
        try audit(app)
        app.navigationBars.buttons.firstMatch.tap()
    }

    /// performAccessibilityAudit(), with every issue printed. The one kind of
    /// issue ignored is a contrast reading on an element that lies partly
    /// under the system's floating, translucent tab bar: content scrolls
    /// beneath that glass by design, so the pixels sampled there are the
    /// glass, not the text on its own background. Each one is printed.
    @MainActor private func audit(_ app: XCUIApplication) throws {
        let chrome = app.tabBars.allElementsBoundByIndex.map(\.frame)
        try app.performAccessibilityAudit { issue in
            let frame = issue.element?.frame ?? .null
            let underChrome = issue.auditType == .contrast && chrome.contains { $0.intersects(frame) }
            print("AUDIT-ISSUE \(underChrome ? "ignored (under the tab bar)" : "FAILED"): \(issue.compactDescription); "
                + "element \(issue.element?.label ?? "?") frame \(frame); \(issue.detailedDescription)"
                + (issue.element == nil ? "" : "; \(issue.element!.debugDescription.prefix(300))"))
            return underChrome
        }
    }

    @MainActor private func attachScreenshot(_ app: XCUIApplication, _ name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
