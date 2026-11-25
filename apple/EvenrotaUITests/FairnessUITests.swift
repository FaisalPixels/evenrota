import XCTest

final class FairnessUITests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    @MainActor func testMonthArrowsHaveAccessibleTouchTargets() throws {
        let app = try launchFairness()
        let month = app.staticTexts["insights.month.value"]
        for (id, nextMonth) in [("previous", "2026-04"), ("next", "2026-05")] {
            let button = app.buttons["insights.month.\(id)"]
            XCTAssertTrue(scrollClearForTap(button, in: app))
            XCTAssertGreaterThanOrEqual(button.frame.width, 44)
            XCTAssertGreaterThanOrEqual(button.frame.height, 44)
            button.coordinate(withNormalizedOffset: CGVector(dx: 0.15, dy: 0.5)).tap()
            XCTAssertTrue(waitForLabel(month, nextMonth))
        }
    }

    @MainActor func testLargestTextMonthTitleSitsAboveMonthArrows() throws {
        let app = try launchFairness(arguments: [
            "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"
        ], directly: true)
        let value = app.staticTexts["insights.month.value"]
        let startingMonth = value.label
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone(secondsFromGMT: 0)
        formatter.dateFormat = "yyyy-MM"
        let start = try XCTUnwrap(formatter.date(from: startingMonth))
        let previous = try XCTUnwrap(formatter.calendar.date(byAdding: .month, value: -1, to: start))
        for (id, expected) in [("previous", formatter.string(from: previous)), ("next", startingMonth)] {
            let arrow = app.buttons["insights.month.\(id)"]
            XCTAssertTrue(arrow.waitForExistence(timeout: 10))
            XCTAssertGreaterThanOrEqual(arrow.frame.width, 44)
            XCTAssertGreaterThanOrEqual(arrow.frame.height, 44)
            XCTAssertLessThanOrEqual(value.frame.maxY, arrow.frame.minY)
            tapVisible(arrow, in: app)
            XCTAssertTrue(waitForLabel(value, expected))
        }
    }

    @MainActor func testMonthlyAndTrainingYearOverviewRemainReadOnly() throws {
        let app = try launchFairness()
        let original = try savedMonth() as NSDictionary
        let total = app.staticTexts["fairness.distribution.total.total"]
        revealAcceptanceElement(total, in: app, screen: "screen.fairness")
        XCTAssertTrue(total.waitForExistence(timeout: 15))
        XCTAssertEqual(total.label, "5")
        XCTAssertTrue(app.staticTexts["Total fairness units"].exists)
        let entry = app.descendants(matching: .any)["fairness.distribution.total.chart.junior-1"]
        XCTAssertTrue(entry.exists)
        XCTAssertTrue(entry.label.contains("Junior Resident"))
        attachScreen(app, "fairness-monthly-overview")
        try auditScreen(app)

        let trainingYear = app.switches["fairness.trainingYear"]
        revealAcceptanceElement(trainingYear, in: app, screen: "screen.fairness", towardEnd: false)
        toggleSwitch(trainingYear, in: app)
        XCTAssertEqual(trainingYear.value as? String, "1")
        XCTAssertTrue(waitForLabel(total, "10"), "The overview includes April and May in Training Year")
        let yearDoctor = app.otherElements["fairness.year.junior-1"]
        revealAcceptanceElement(yearDoctor, in: app, screen: "screen.fairness")
        XCTAssertTrue(yearDoctor.exists)
        XCTAssertFalse(app.otherElements["fairness.doctor.junior-1"].exists)

        let grade = app.buttons["fairness.grade"]
        revealAcceptanceElement(grade, in: app, screen: "screen.fairness", towardEnd: false)
        tapVisible(grade, in: app)
        tapVisible(app.buttons["Specialist"].firstMatch, in: app)
        XCTAssertTrue(waitForLabel(total, "0"), "No Specialist has a Call in the fixture")
        let specialistEntry = app.descendants(matching: .any)["fairness.distribution.total.chart.specialist-1"]
        XCTAssertTrue(specialistEntry.waitForExistence(timeout: 10))
        XCTAssertFalse(entry.exists, "The Specialist filter also applies to the chart")
        let specialist = app.otherElements["fairness.year.specialist-1"]
        revealAcceptanceElement(specialist, in: app, screen: "screen.fairness")
        XCTAssertTrue(specialist.exists)
        XCTAssertFalse(app.otherElements["fairness.year.junior-1"].exists)
        attachScreen(app, "fairness-specialist-training-year")
        try auditScreen(app)
        tapVisible(app.buttons["insights.rota"], in: app)
        XCTAssertTrue(waitForLabel(app.staticTexts["rota.monthTitle"], "May 2026"))
        selectSection(app, "settings")
        XCTAssertTrue(waitForLabel(app.staticTexts["save.status"].firstMatch, "All changes saved"))
        XCTAssertEqual(try savedMonth() as NSDictionary, original)
    }

    @MainActor func testDarkLargestTextOverview() throws {
        let app = try launchFairness(dark: true, arguments: [
            "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"
        ])
        defer { XCUIDevice.shared.appearance = .light }
        let total = app.staticTexts["fairness.distribution.total.total"]
        revealAcceptanceElement(total, in: app, screen: "screen.fairness")
        XCTAssertTrue(total.exists)
        XCTAssertTrue(scrollClearForTap(total, in: app))
        attachScreen(app, "fairness-dark-largest-text")
        try auditScreen(app)
    }

    @MainActor func testDistributionChartExposesOnlyTheCurrentPage() throws {
        let app = try launchFairness()
        let chart = "fairness.distribution.total.chart"
        let first = app.descendants(matching: .any)["\(chart).junior-1"]
        let third = app.descendants(matching: .any)["\(chart).junior-3"]
        let previous = app.buttons["\(chart).previous"]
        let next = app.buttons["\(chart).next"]

        revealAcceptanceElement(first, in: app, screen: "screen.fairness")
        XCTAssertTrue(first.exists)
        XCTAssertFalse(third.exists)
        XCTAssertFalse(previous.isEnabled)
        XCTAssertTrue((next.value as? String)?.hasPrefix("Chart page 1 of ") == true)

        tapVisible(next, in: app)
        XCTAssertTrue(third.waitForExistence(timeout: 10))
        XCTAssertFalse(first.exists)
        XCTAssertTrue((previous.value as? String)?.hasPrefix("Chart page 2 of ") == true)

        tapVisible(previous, in: app)
        XCTAssertTrue(first.waitForExistence(timeout: 10))
        XCTAssertFalse(third.exists)
        XCTAssertTrue((next.value as? String)?.hasPrefix("Chart page 1 of ") == true)
    }

    @MainActor func testRightToLeftOverview() throws {
        let app = try launchFairness(arguments: [
            "-NSForceRightToLeftWritingDirection", "YES", "-EvenrotaForceRTL", "YES"
        ])
        let total = app.staticTexts["fairness.distribution.total.total"]
        revealAcceptanceElement(total, in: app, screen: "screen.fairness")
        XCTAssertTrue(total.exists)
        XCTAssertTrue(scrollClearForTap(total, in: app))
        attachScreen(app, "fairness-rtl-overview")
        try auditScreen(app)
    }

    @MainActor private func launchFairness(dark: Bool = false, arguments: [String] = [],
                                           directly: Bool = false) throws -> XCUIApplication {
        XCUIDevice.shared.appearance = dark ? .dark : .light
        let app = XCUIApplication()
        let common = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US",
                      "-EvenrotaAppearance", dark ? "dark" : "light"] + arguments
        app.launchArguments = common + ["-EvenrotaResetStore", "YES"]
        app.launch()
        XCTAssertTrue(app.buttons["navigation.home"].waitForExistence(timeout: 15))
        app.terminate()
        let target = try AppStoreFile.url()
        try FileManager.default.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(contentsOf: fixtureURL).write(to: target, options: .atomic)
        app.launchArguments = common
        app.launch()
        let month = app.staticTexts["insights.month.value"]
        if directly {
            selectSection(app, "fairness")
            XCTAssertTrue(month.waitForExistence(timeout: 15))
        } else {
            selectSection(app, "rota")
            try navigateAcceptanceMonth(app)
            tapVisible(app.buttons["rota.fairness"], in: app)
            XCTAssertTrue(waitForLabel(month, "2026-05"))
        }
        return app
    }

    @MainActor private func selectSection(_ app: XCUIApplication, _ id: String) {
        let section = app.buttons["navigation.\(id)"]
        XCTAssertTrue(section.waitForExistence(timeout: 15))
        let bar = app.descendants(matching: .any).matching(identifier: "navigation.sections").firstMatch
        let rtl = app.launchArguments.contains("-NSForceRightToLeftWritingDirection")
        for _ in 0..<8 where !section.isHittable && bar.exists {
            if rtl { bar.swipeRight() } else { bar.swipeLeft() }
        }
        XCTAssertTrue(section.isHittable)
        waitForStableFrame(section)
        section.tap()
    }
}
