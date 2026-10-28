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
            // Any element type: monthlyInputs marks its root container
            // (InputsScreen has no visible eyebrow), the placeholders a
            // static text — every section is looked up the same way.
            XCTAssertTrue(app.descendants(matching: .any)["screen.\(id)"].waitForExistence(timeout: 5), "\(title) is on screen")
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
        attachScreenshot(app, "\(label)-engine-check-top")
        try audit(app)
        app.buttons["engineCheck.run"].tap()
        let status = app.staticTexts["engineCheck.status"]
        // At the largest text sizes the results are below the fold, and a List only builds visible rows.
        for _ in 0..<6 where !status.exists {
            app.swipeUp()
        }
        let passed = NSPredicate(format: "label == %@", "Passed")
        expectation(for: passed, evaluatedWith: status)
        waitForExpectations(timeout: 60)
        // A List recycles the partially visible duration under the floating
        // bar during the audit's size probe (r9 phantom .422 was the warmup
        // value at y=924.7...993.7). Six top flings do not establish safe
        // placement. Audit the real result rows wholly inside the clear band.
        for id in ["engineCheck.warmup", "engineCheck.calls"] {
            let auditable = positionEngineResult(id, in: app)
            let tree = XCTAttachment(string: app.debugDescription)
            tree.name = "\(id)-before-audit-hierarchy"
            tree.lifetime = .keepAlways
            add(tree)
            attachScreenshot(app, "\(label)-engine-check-\(id)")
            if auditable { try audit(app) }
        }
        app.navigationBars.buttons.firstMatch.tap()
    }

    /// Places the result row wholly inside the clear band, then (ListEdge)
    /// where no List cell crossing a window edge shows text. True when the
    /// audit can run there. False only when no such place is reachable: no
    /// move inside the band exists, or the content stopped at its scroll
    /// boundary first (the SE's dark AX5 calls row: the warmup cell crosses
    /// the top edge wherever the calls row fits). The same row style is
    /// audited at the warmup position, and the calls row on taller screens.
    @MainActor private func positionEngineResult(_ identifier: String, in app: XCUIApplication) -> Bool {
        let value = app.staticTexts[identifier]
        // Scrolling first creates the lazy row on smaller phones.
        for _ in 0..<6 where !value.exists { app.swipeUp() }
        XCTAssertTrue(value.waitForExistence(timeout: 5), "the engine result exists: \(identifier)")
        let row = app.cells.containing(.staticText, identifier: identifier).firstMatch
        XCTAssertTrue(row.exists, "the engine result has its native List row")
        var edgePans = 0
        for _ in 0..<8 {
            let window = app.windows.firstMatch.frame
            let top = (app.navigationBars.allElementsBoundByIndex.map { $0.frame.maxY }.max() ?? window.minY) + 24
            let bottom = app.tabBars.firstMatch.exists ? app.tabBars.firstMatch.frame.minY - 40 : window.maxY - 65
            let band = CGRect(x: window.minX, y: top, width: window.width, height: bottom - top)
            let frame = row.frame
            print("ENGINE-RESULT-PLACE \(identifier): row \(frame), value \(value.frame), band \(band)")
            if band.contains(frame) && value.isHittable {
                let cells = app.cells.allElementsBoundByIndex.map { cell in
                    (cell: cell.frame, texts: cell.staticTexts.allElementsBoundByIndex.map(\.frame))
                }
                let move = ListEdge.offset(target: frame, band: band, window: window, cells: cells)
                print("ENGINE-RESULT-EDGE \(identifier): move \(move.map { "\($0)" } ?? "none"), cells \(cells)")
                if let move, abs(move) >= 1, edgePans < 3 {
                    edgePans += 1
                    // Inside the List cell, outside its text at x=40, as below.
                    let moved = panContent(app, by: move, within: band, atX: frame.minX + 8, settling: value)
                    // Nil was not measured: place again. Zero is the scroll boundary.
                    if moved != 0 { continue }
                }
                waitForStableFrame(value)
                XCTAssertTrue(band.contains(row.frame), "the whole result row stays clear of chrome")
                if let move, abs(move) < 1 { return true }
                print("ENGINE-RESULT-EDGE \(identifier): audit skipped, no reachable place keeps edge cells' text out of the window")
                return false
            }
            XCTAssertLessThanOrEqual(frame.height, band.height, "the result row fits the clear band")
            let correction = frame.minY < top ? frame.minY - top - 8 : frame.maxY - bottom + 8
            let distance = min(max(abs(correction) + 10, 44), band.height - 32)
            let startY = correction > 0 ? bottom - 16 : top + 16
            let origin = app.coordinate(withNormalizedOffset: .zero)
            // Inside the List cell, outside its text at x=40. No action here.
            let x = frame.minX + 8
            origin.withOffset(CGVector(dx: x, dy: startY)).press(forDuration: 0.1,
                thenDragTo: origin.withOffset(CGVector(dx: x, dy: startY + (correction > 0 ? -distance : distance))),
                withVelocity: .slow, thenHoldForDuration: 0.1)
        }
        XCTFail("the engine result row never cleared chrome: \(identifier), \(row.frame)")
        return true
    }

    /// The shared audit (UITestSupport.swift): issues under the floating tab bar are
    /// printed and ignored, and an unlocatable issue runs the audit again.
    @MainActor private func audit(_ app: XCUIApplication) throws {
        try auditScreen(app)
    }

    @MainActor private func attachScreenshot(_ app: XCUIApplication, _ name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
