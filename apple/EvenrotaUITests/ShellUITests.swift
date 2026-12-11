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
        let app = try launchHomeFixture(appearance: "light")
        try visitEverySection(app, label: "light")
    }

    @MainActor func testLargestTextSizeInDarkModePassesTheAccessibilityAudit() throws {
        let app = try launchHomeFixture(appearance: "dark", arguments: ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"])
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
            let home = app.buttons["navigation.home"]
            let rota = app.buttons["navigation.rota"]
            let settings = app.buttons["navigation.settings"]
            XCTAssertTrue(home.waitForExistence(timeout: 5))
            XCTAssertTrue(rota.exists)
            XCTAssertTrue(settings.exists)
            XCTAssertGreaterThan(home.frame.midX, rota.frame.midX)
            XCTAssertGreaterThan(rota.frame.midX, settings.frame.midX)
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

    @MainActor func testHomeRoutesFromEmptyAndPopulatedDepartment() throws {
        try walkHome()
    }

    @MainActor func testHomeReferenceLight() throws { try captureHomeReference(appearance: "light") }

    @MainActor func testHomeReferenceDark() throws { try captureHomeReference(appearance: "dark") }

    @MainActor func testHomeViewportClearsStatusBar() throws {
        let app = try launchHomeFixture(appearance: "light")
        tapHomeNavigation("monthlyInputs", in: app)
        let navigation = app.navigationBars.firstMatch
        XCTAssertTrue(navigation.waitForExistence(timeout: 10))
        let statusBottom = navigation.frame.minY
        XCTAssertGreaterThan(statusBottom, app.windows.firstMatch.frame.minY)
        tapHomeNavigation("home", in: app)
        let scroll = app.scrollViews["screen.home"]
        XCTAssertTrue(scroll.waitForExistence(timeout: 10))
        print("HOME-VIEWPORT \(scroll.frame), status bottom \(statusBottom)")
        XCTAssertGreaterThanOrEqual(scroll.frame.minY, statusBottom,
                                   "Home's scroll viewport must not extend behind the status-bar cover")
    }

    @MainActor func testHomePreparationRowsOpenSetup() throws {
        for size in ["UICTContentSizeCategoryL", "UICTContentSizeCategoryAccessibilityXXXL"] {
            let app = try launchHomeFixture(appearance: "light", arguments: ["-UIPreferredContentSizeCategoryName", size])
            for id in ["home.doctorCount", "home.slotCount"] {
                tapVisible(app.buttons[id], in: app)
                XCTAssertTrue(app.staticTexts["screen.setup"].waitForExistence(timeout: 15), "The whole \(id) row opens Setup")
                tapHomeNavigation("home", in: app)
                XCTAssertTrue(app.buttons[id].waitForExistence(timeout: 15))
            }
            attachScreen(app, "home-preparation-routing-\(size)")
            app.terminate()
        }
    }

    @MainActor func testHomeQuickActionsPreserveMonthAndReviewBeforeChangingCalls() throws {
        let app = try launchHomeFixture(appearance: "light", arguments: ["-EvenrotaSubscription", "active"])
        tapHomeNavigation("rota", in: app)
        try navigateAcceptanceMonth(app, month: "2026-04")
        tapHomeNavigation("home", in: app)
        XCTAssertTrue(waitForLabel(app.staticTexts["home.monthTitle"], "April 2026"))
        tapVisible(app.buttons["home.goToInputs"], in: app)
        XCTAssertTrue(waitForLabel(app.staticTexts["inputs.monthTitle"], "April 2026"))
        tapHomeNavigation("home", in: app)
        let before = try savedMonth(month: "2026-04") as NSDictionary
        tapVisible(app.buttons["home.generate"], in: app)
        XCTAssertTrue(app.buttons["rota.confirmGenerate"].waitForExistence(timeout: 15))
        XCTAssertEqual(try savedMonth(month: "2026-04") as NSDictionary, before)
        tapVisible(app.buttons["rota.dismissGenerate"], in: app)
        tapHomeNavigation("home", in: app)
        tapVisible(app.buttons["home.publish"], in: app)
        XCTAssertTrue(app.buttons["rota.publication.confirm"].waitForExistence(timeout: 30))
        XCTAssertEqual(try savedMonth(month: "2026-04") as NSDictionary, before)
        attachScreen(app, "home-publish-review")
        tapVisible(app.buttons["rota.publication.close"], in: app)
    }

    @MainActor func testHomePublishWithoutProOpensPaywall() throws {
        let app = try launchHomeFixture(appearance: "light", arguments: ["-EvenrotaSubscription", "none"])
        tapHomeNavigation("rota", in: app)
        try navigateAcceptanceMonth(app, month: "2026-04")
        tapHomeNavigation("home", in: app)
        XCTAssertTrue(waitForLabel(app.staticTexts["home.monthTitle"], "April 2026"))
        tapVisible(app.buttons["home.publish"], in: app)
        XCTAssertTrue(app.otherElements["pro.paywall"].waitForExistence(timeout: 15))
        XCTAssertFalse(app.buttons["rota.publication.confirm"].exists)
    }

    @MainActor private func launchHomeFixture(appearance: String, arguments: [String] = []) throws -> XCUIApplication {
        XCUIDevice.shared.appearance = appearance == "dark" ? .dark : .light
        let app = launch(["-EvenrotaResetStore", "YES"])
        XCTAssertTrue(app.buttons["navigation.home"].waitForExistence(timeout: 15))
        app.terminate()
        let target = try AppStoreFile.url()
        try FileManager.default.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(contentsOf: fixtureURL).write(to: target, options: .atomic)
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-EvenrotaAppearance", appearance] + arguments
        app.launch()
        XCTAssertTrue(app.buttons["home.goToInputs"].waitForExistence(timeout: 30))
        return app
    }

    @MainActor private func captureHomeReference(appearance: String) throws {
        let app = try launchHomeFixture(appearance: appearance)
        let navigation = app.descendants(matching: .any).matching(identifier: "navigation.sections").firstMatch
        XCTAssertTrue(navigation.waitForExistence(timeout: 5))
        print("HOME-NAVIGATION \(navigation.debugDescription)")
        XCTAssertTrue(app.buttons["home.doctorCount"].label.contains("16"))
        XCTAssertTrue(app.buttons["home.slotCount"].label.contains("4"))
        attachScreen(app, "home-\(appearance)-top")
        let review = app.buttons["home.goToRota"]
        XCTAssertTrue(scrollClearForTap(review, in: app))
        attachScreen(app, "home-\(appearance)-actions")
        let tracked = [app.buttons["home.goToInputs"], review]
        let before = tracked.map(\.frame)
        let hierarchy = XCTAttachment(string: app.debugDescription)
        hierarchy.name = "home-before-contrast-hierarchy"
        hierarchy.lifetime = .keepAlways
        add(hierarchy)
        for (element, frame) in zip(tracked, before) {
            print("HOME-CONTRAST-BEFORE \(element.identifier) \(frame)")
        }
        do {
            defer {
                for (element, frame) in zip(tracked, before) {
                    print("HOME-CONTRAST-AFTER \(element.identifier) \(element.frame)")
                    XCTAssertEqual(element.frame, frame, "Contrast sampling must keep its measured position")
                }
            }
            try auditScreen(app, auditTypes: .contrast)
        }
        try auditScreen(app, auditTypes: XCUIAccessibilityAuditType.all.subtracting(.contrast))
    }

    @MainActor func testHomeRoutesAtLargestTextInLightMode() throws {
        try walkHome(["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"])
    }

    @MainActor func testPopulatedHomeAtLargestText() throws {
        let app = try launchHomeFixture(appearance: "light", arguments: [
            "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL",
        ])
        let month = app.staticTexts["home.monthTitle"].label
        attachScreen(app, "home-populated-largest-top")
        for id in ["home.goToInputs", "home.goToFairness", "home.generate", "home.goToRota"] {
            XCTAssertTrue(scrollClearForTap(app.buttons[id], in: app))
            XCTAssertTrue(app.buttons[id].isHittable)
            attachScreen(app, "home-populated-largest-\(id)")
        }
        tapVisible(app.buttons["home.goToRota"], in: app)
        XCTAssertTrue(waitForLabel(app.staticTexts["rota.monthTitle"], month))
        tapHomeNavigation("home", in: app)
        XCTAssertTrue(waitForLabel(app.staticTexts["home.monthTitle"], month))
    }

    @MainActor private func tapHomeNavigation(_ section: String, in app: XCUIApplication) {
        let button = app.buttons["navigation.\(section)"]
        XCTAssertTrue(button.waitForExistence(timeout: 15))
        let bar = app.descendants(matching: .any).matching(identifier: "navigation.sections").firstMatch
        XCTAssertTrue(bar.waitForExistence(timeout: 5))
        for attempt in 0...8 {
            let viewport = bar.frame.intersection(app.windows.firstMatch.frame)
            let frame = button.frame
            guard !viewport.isEmpty, !frame.isEmpty, !frame.isInfinite, !frame.isNull else {
                XCTFail("Navigation geometry unavailable: \(section)")
                return
            }
            print("HOME-NAVIGATION \(section) attempt \(attempt): target \(frame), viewport \(viewport)")
            // XCTest can raise a failure for an offscreen button instead of returning false.
            if viewport.contains(frame) {
                XCTAssertTrue(button.isHittable)
                if attempt > 0 { attachScreen(app, "navigation-\(section)-reachable") }
                button.tap()
                return
            }
            guard attempt < 8 else { break }
            let y = min(max(frame.midY, viewport.minY + 8), viewport.maxY - 8)
            let towardRight = frame.midX < viewport.midX
            let startX = viewport.minX + viewport.width * (towardRight ? 0.2 : 0.8)
            let endX = viewport.minX + viewport.width * (towardRight ? 0.8 : 0.2)
            let origin = app.coordinate(withNormalizedOffset: .zero)
            origin.withOffset(CGVector(dx: startX, dy: y)).press(forDuration: 0.05,
                thenDragTo: origin.withOffset(CGVector(dx: endX, dy: y)))
        }
        XCTFail("Navigation section is not reachable: \(section)")
    }

    @MainActor func testHomeTypographyAcrossTextSizes() throws {
        for category in ["XS", "L", "XXXL", "AccessibilityXXXL"] {
            let app = try launchHomeFixture(appearance: "light", arguments: [
                "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategory\(category)",
            ])
            let navigation = app.buttons["navigation.home"]
            print("HOME-TYPOGRAPHY \(category) navigation: \(navigation.debugDescription)")
            attachScreen(app, "home-typography-\(category)-top")
            for id in ["home.doctorCount", "home.fairnessHeading", "home.quickActionsHeading"] {
                let element = id == "home.doctorCount" ? app.buttons[id] : app.staticTexts[id]
                XCTAssertTrue(scrollClearForTap(element, in: app))
                print("HOME-TYPOGRAPHY \(category) \(id): \(element.debugDescription)")
                attachScreen(app, "home-typography-\(category)-\(id)")
            }
            app.terminate()
        }
    }

    @MainActor func testHomeNavigationAtLargestTextInRTL() throws {
        let app = try launchHomeFixture(appearance: "dark", arguments: [
            "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL",
            "-EvenrotaForceRTL", "YES",
        ])
        let month = app.staticTexts["home.monthTitle"].label
        for section in ["settings", "home", "rota", "home"] {
            tapHomeNavigation(section, in: app)
            XCTAssertTrue(app.descendants(matching: .any)["screen.\(section)"].firstMatch.waitForExistence(timeout: 15))
            if section != "settings" {
                XCTAssertTrue(waitForLabel(app.staticTexts["\(section).monthTitle"], month))
            }
        }
        attachScreen(app, "home-largest-text-rtl-navigation")
    }

    @MainActor func testHomeRoutesInDarkMode() throws {
        XCUIDevice.shared.appearance = .dark
        try walkHome(["-EvenrotaAppearance", "dark"])
    }

    @MainActor func testHomeRoutesAtLargestTextInDarkRTL() throws {
        XCUIDevice.shared.appearance = .dark
        try walkHome([
            "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL",
            "-EvenrotaAppearance", "dark", "-EvenrotaForceRTL", "YES",
        ])
    }

    @MainActor private func walkHome(_ arguments: [String] = []) throws {
        let app = launch(["-EvenrotaResetStore", "YES"] + arguments)
        XCTAssertTrue(app.descendants(matching: .any)["screen.home"].firstMatch.waitForExistence(timeout: 15))
        XCTAssertFalse(app.buttons["home.goToInputs"].exists, "no Monthly Inputs shortcut without a department")
        attachScreenshot(app, "home-empty")
        try audit(app)
        tapVisible(app.buttons["home.goToSetup"], in: app)
        XCTAssertTrue(app.descendants(matching: .any)["screen.setup"].waitForExistence(timeout: 5))
        tapVisible(app.buttons["newDepartment.sample"], in: app)
        XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
        let departmentName = app.staticTexts["setup.departmentName"].label
        tapHomeNavigation("home", in: app)
        XCTAssertTrue(app.staticTexts["home.departmentName"].waitForExistence(timeout: 5))
        XCTAssertEqual(app.staticTexts["home.departmentName"].label, departmentName)
        XCTAssertTrue(app.buttons["home.goToInputs"].waitForExistence(timeout: 30))
        XCTAssertTrue(app.descendants(matching: .any)["home.doctorCount"].firstMatch.label.contains("16"))
        XCTAssertTrue(app.descendants(matching: .any)["home.slotCount"].firstMatch.label.contains("4"))
        attachScreenshot(app, "home-populated")
        try audit(app)
        tapVisible(app.buttons["home.goToInputs"], in: app)
        XCTAssertTrue(app.descendants(matching: .any)["screen.monthlyInputs"].waitForExistence(timeout: 5))
        tapHomeNavigation("home", in: app)
        tapVisible(app.buttons["home.goToSetup"], in: app)
        XCTAssertTrue(app.descendants(matching: .any)["screen.setup"].waitForExistence(timeout: 5))
        tapHomeNavigation("home", in: app)
        let backups = app.buttons["home.goToBackups"]
        scrollClearForTap(backups, in: app)
        attachScreenshot(app, "home-storage")
        tapVisible(backups, in: app)
        XCTAssertTrue(app.descendants(matching: .any)["screen.settings"].waitForExistence(timeout: 5))
        app.terminate()
    }

    // MARK: Helpers

    @MainActor private func launch(_ arguments: [String] = []) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments += arguments
        app.launch()
        return app
    }

    @MainActor private func isCompact(_ app: XCUIApplication) -> Bool {
        app.descendants(matching: .any).matching(identifier: "navigation.sections").firstMatch.waitForExistence(timeout: 3)
    }

    @MainActor private func sidebarItem(_ app: XCUIApplication, _ title: String) -> XCUIElement {
        app.collectionViews.firstMatch.buttons[title].firstMatch
    }

    @MainActor private func visitEverySection(_ app: XCUIApplication, label: String) throws {
        let compact = isCompact(app)
        for (id, title) in Self.sections {
            if compact {
                tapHomeNavigation(id, in: app)
            } else {
                sidebarItem(app, title).tap()
            }
            // Any element type: monthlyInputs marks its root container
            // (InputsScreen has no visible eyebrow), the placeholders a
            // static text — every section is looked up the same way.
            XCTAssertTrue(app.descendants(matching: .any)["screen.\(id)"].waitForExistence(timeout: 5), "\(title) is on screen")
            if id == "rota" {
                for direction in ["previous", "next"] {
                    let button = app.buttons["rota.month.\(direction)"]
                    XCTAssertTrue(button.waitForExistence(timeout: 5))
                    XCTAssertGreaterThanOrEqual(button.frame.width, 44)
                    XCTAssertGreaterThanOrEqual(button.frame.height, 44)
                }
            }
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
            let edgeTexts = positionEngineResult(id, in: app)
            let tree = XCTAttachment(string: app.debugDescription)
            tree.name = "\(id)-before-audit-hierarchy"
            tree.lifetime = .keepAlways
            add(tree)
            attachScreenshot(app, "\(label)-engine-check-\(id)")
            try auditScreen(app, edgeTexts: edgeTexts)
        }
        app.navigationBars.buttons.firstMatch.tap()
    }

    /// Places the result row wholly inside the clear band, then (ListEdge)
    /// where no List cell crossing a window edge shows text, trying the
    /// nearest move the content can still make. Returns how many such texts
    /// still show where the rows finally rest, from a settled observation (0
    /// when a clean place was reached); the audit always runs and expects at
    /// most that many unlocatable contrast issues (DECISIONS §88). Band
    /// placement and the edge search have separate budgets, and every pan is
    /// observed again before anything is decided.
    @MainActor private func positionEngineResult(_ identifier: String, in app: XCUIApplication) -> Int {
        let value = app.staticTexts[identifier]
        // Scrolling first creates the lazy row on smaller phones.
        for _ in 0..<6 where !value.exists { app.swipeUp() }
        XCTAssertTrue(value.waitForExistence(timeout: 5), "the engine result exists: \(identifier)")
        let row = app.cells.containing(.staticText, identifier: identifier).firstMatch
        XCTAssertTrue(row.exists, "the engine result has its native List row")
        var placements = 0
        var edgePans = 0
        // Where the row's top rested when content would not move further
        // (a scroll boundary). In window coordinates, so it still holds
        // after the content moves the other way (review 2026-10-28).
        var lowestTop = -CGFloat.infinity
        var highestTop = CGFloat.infinity
        while true {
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
                let shown = ListEdge.shownTexts(window: window, cells: cells)
                let moves = ListEdge.moves(target: frame, band: band, window: window, cells: cells).filter {
                    abs($0) >= 1 && frame.minY - $0 >= lowestTop - 0.5 && frame.minY - $0 <= highestTop + 0.5
                }
                print("ENGINE-RESULT-EDGE \(identifier): \(shown) edge text(s) shown, reachable moves \(moves), "
                    + "row top limits \(lowestTop)...\(highestTop), cells \(cells)")
                if shown > 0, edgePans < 4, let move = moves.first {
                    edgePans += 1
                    // Inside the List cell, outside its text at x=40, as below.
                    let moved = panContent(app, by: move, within: band, atX: frame.minX + 8, settling: value)
                    // No movement: the content stops here that way. Nil was
                    // not measured. Either way the next pass observes again.
                    if moved == 0 {
                        if move > 0 { lowestTop = max(lowestTop, frame.minY) } else { highestTop = min(highestTop, frame.minY) }
                    }
                    continue
                }
                waitForStableFrame(value)
                XCTAssertTrue(band.contains(row.frame), "the whole result row stays clear of chrome")
                let rest = app.cells.allElementsBoundByIndex.map { cell in
                    (cell: cell.frame, texts: cell.staticTexts.allElementsBoundByIndex.map(\.frame))
                }
                let left = ListEdge.shownTexts(window: app.windows.firstMatch.frame, cells: rest)
                if left > 0 {
                    print("ENGINE-RESULT-EDGE \(identifier): no reachable clean place; the audit expects at most "
                        + "\(left) unlocatable contrast issue(s), cells \(rest)")
                }
                return left
            }
            guard placements < 8 else {
                XCTFail("the engine result row never cleared chrome: \(identifier), \(row.frame)")
                return 0
            }
            placements += 1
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
