import XCTest

final class RotaUITests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    @MainActor func testPublishedWorkingCopyGenerateChoosesBoundary() throws {
        let app = try launchPublishedWorkingCopy(empty: false)
        tapVisible(app.buttons["rota.generate"], in: app)
        XCTAssertTrue(app.buttons["rota.boundary.confirm"].waitForExistence(timeout: 15))
        XCTAssertFalse(app.buttons["rota.confirmGenerate"].exists)
        attachScreen(app, "rota-working-copy-generation-boundary")
    }

    @MainActor func testEmptyPublishedWorkingCopyKeepsRegenerateFromDate() throws {
        let app = try launchPublishedWorkingCopy(empty: true)
        tapVisible(app.buttons["Generation options"], in: app)
        let regenerate = app.buttons["rota.regenerateFrom"]
        XCTAssertTrue(regenerate.waitForExistence(timeout: 15))
        XCTAssertTrue(regenerate.isEnabled)
        tapVisible(regenerate, in: app)
        XCTAssertTrue(app.buttons["rota.boundary.confirm"].waitForExistence(timeout: 15))
        attachScreen(app, "rota-empty-published-generation-boundary")
    }

    @MainActor private func launchPublishedWorkingCopy(empty: Bool) throws -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-EvenrotaResetStore", "YES", "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        XCTAssertTrue(app.buttons["navigation.rota"].waitForExistence(timeout: 15))
        app.terminate()
        var state = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixtureURL)) as? [String: Any])
        if empty {
            var departments = try XCTUnwrap(state["departments"] as? [[String: Any]])
            let active = try XCTUnwrap(state["activeDepartmentId"] as? String)
            let index = try XCTUnwrap(departments.firstIndex {
                ($0["department"] as? [String: Any])?["id"] as? String == active
            })
            var months = try XCTUnwrap(departments[index]["months"] as? [String: [String: Any]])
            var month = try XCTUnwrap(months["2026-05"])
            var revisions = try XCTUnwrap(month["revisions"] as? [[String: Any]])
            XCTAssertEqual(revisions.count, 1)
            revisions[0]["calls"] = [] as [[String: Any]]
            month["draft"] = [] as [[String: Any]]
            month["revisions"] = revisions
            month.removeValue(forKey: "lastGeneration")
            months["2026-05"] = month
            departments[index]["months"] = months
            state["departments"] = departments
        }
        let target = try AppStoreFile.url()
        try FileManager.default.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONSerialization.data(withJSONObject: state).write(to: target, options: .atomic)
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        XCTAssertTrue(app.buttons["navigation.rota"].waitForExistence(timeout: 15))
        app.buttons["navigation.rota"].tap()
        try navigateAcceptanceMonth(app)
        XCTAssertTrue(app.buttons["rota.makeChanges"].waitForExistence(timeout: 15))
        XCTAssertFalse(app.buttons["rota.generate"].isEnabled)
        tapVisible(app.buttons["rota.makeChanges"], in: app)
        XCTAssertTrue(waitUntil { app.buttons["rota.generate"].isEnabled })
        return app
    }

    @MainActor func testLargestTextCanGenerateAndReadTheWeek() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-EvenrotaResetStore", "YES", "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryL"]
        app.launch()
        XCTAssertTrue(app.buttons["navigation.setup"].waitForExistence(timeout: 15))
        app.buttons["navigation.setup"].tap()
        tapVisible(app.buttons["newDepartment.sample"], in: app)
        XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
        app.buttons["navigation.rota"].tap()
        XCTAssertTrue(app.staticTexts["rota.monthTitle"].waitForExistence(timeout: 15))
        app.terminate()
        app.launchArguments = ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
        app.launch()
        let navigation = app.descendants(matching: .any).matching(identifier: "navigation.sections").firstMatch
        let rota = app.buttons["navigation.rota"]
        for _ in 0..<8 where !rota.isHittable { navigation.swipeLeft() }
        XCTAssertTrue(rota.isHittable)
        rota.tap()
        XCTAssertTrue(scrollClearForTap(app.buttons["rota.generate"], in: app))
        attachScreen(app, "rota-largest-text-generate-reachable")
        tapVisible(app.buttons["rota.generate"], in: app)
        XCTAssertTrue(app.otherElements["rota.weekOverview"].waitForExistence(timeout: 120))
        let nextWeek = app.buttons["rota.week.next"]
        tapVisible(nextWeek, in: app)
        XCTAssertTrue(app.buttons["rota.week.previous"].isEnabled)
        attachScreen(app, "rota-largest-text-week-navigation")
        let cell = app.otherElements.matching(NSPredicate(format: "identifier BEGINSWITH 'rota.overview.'")).firstMatch
        XCTAssertTrue(cell.waitForExistence(timeout: 15))
        let holder = cell.staticTexts.matching(NSPredicate(format: "identifier BEGINSWITH 'rota.call.'")).firstMatch
        XCTAssertTrue(holder.waitForExistence(timeout: 15))
        XCTAssertTrue(scrollClearForTap(holder, in: app))
        XCTAssertTrue(holder.isHittable)
        XCTAssertFalse(holder.label.isEmpty)
        attachScreen(app, "rota-largest-text-week-call")
        holder.tap()
        XCTAssertTrue(app.buttons["rota.close"].waitForExistence(timeout: 15))
        attachScreen(app, "rota-largest-text-call-details")
    }

    @MainActor func testViewedMonthSurvivesSectionSwitchAndRotation() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-EvenrotaResetStore", "YES"]
        app.launch()
        XCTAssertTrue(app.buttons["navigation.setup"].waitForExistence(timeout: 15))
        app.buttons["navigation.setup"].tap()
        tapVisible(app.buttons["newDepartment.sample"], in: app)
        XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
        app.buttons["navigation.rota"].tap()
        let heading = app.staticTexts["rota.monthTitle"]
        XCTAssertTrue(heading.waitForExistence(timeout: 15))
        let initial = heading.label
        tapVisible(app.buttons["rota.month.previous"], in: app)
        XCTAssertTrue(waitUntil { heading.label != initial })
        let selected = heading.label

        app.buttons["navigation.home"].tap()
        app.buttons["navigation.rota"].tap()
        XCTAssertTrue(waitForLabel(app.staticTexts["rota.monthTitle"], selected))

        defer { XCUIDevice.shared.orientation = .portrait }
        XCUIDevice.shared.orientation = .landscapeLeft
        XCTAssertTrue(waitForLabel(app.staticTexts["rota.monthTitle"], selected))
        XCUIDevice.shared.orientation = .portrait
        XCTAssertTrue(waitForLabel(app.staticTexts["rota.monthTitle"], selected))
    }

    @MainActor func testPinAndUndoRestoreTheSelectedCall() throws {
        let app = launch()
        openSampleRota(app)
        tapVisible(app.buttons["rota.generate"], in: app)
        XCTAssertTrue(app.staticTexts["rota.lastGeneration"].waitForExistence(timeout: 120))
        let cell = app.otherElements.matching(NSPredicate(format: "identifier BEGINSWITH 'rota.slot.'")).firstMatch
        XCTAssertTrue(cell.waitForExistence(timeout: 15))
        let cellID = cell.identifier
        tapVisible(cell.buttons.firstMatch, in: app)
        let pin = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'rota.pin.'")).firstMatch
        XCTAssertTrue(pin.waitForExistence(timeout: 10))
        let pinID = pin.identifier
        XCTAssertEqual(pin.label, "Pin Call")
        tapVisible(pin, in: app)
        XCTAssertTrue(app.buttons["rota.apply"].waitForExistence(timeout: 15))
        tapVisible(app.buttons["rota.apply"], in: app)
        XCTAssertTrue(waitForLabel(app.buttons[pinID], "Unpin Call"))
        attachScreen(app, "rota-pinned-call")
        try auditScreen(app)

        let removeID = pinID.replacingOccurrences(of: "rota.pin.", with: "rota.remove.")
        tapVisible(app.buttons[removeID], in: app)
        XCTAssertTrue(app.buttons["rota.apply"].waitForExistence(timeout: 15))
        tapVisible(app.buttons["rota.apply"], in: app)
        XCTAssertTrue(waitUntil { !app.buttons["rota.apply"].exists })
        tapVisible(app.buttons["rota.close"], in: app)
        tapVisible(app.buttons["rota.undo"], in: app)
        let restored = app.otherElements[cellID]
        XCTAssertTrue(restored.waitForExistence(timeout: 15))
        tapVisible(restored.buttons.firstMatch, in: app)
        XCTAssertTrue(waitForLabel(app.buttons[pinID], "Unpin Call"))
        tapVisible(app.buttons["rota.close"], in: app)
        tapVisible(app.buttons["rota.undo"], in: app)
        tapVisible(app.otherElements[cellID].buttons.firstMatch, in: app)
        XCTAssertTrue(waitForLabel(app.buttons[pinID], "Pin Call"))
        attachScreen(app, "rota-two-undos-restored")
        try auditScreen(app)
    }

    @MainActor func testEmptyDepartmentLeadsToSetup() throws {
        let app = launch()
        app.buttons["navigation.rota"].tap()
        XCTAssertTrue(app.buttons["rota.goToSetup"].waitForExistence(timeout: 10))
        attachScreen(app, "rota-empty-department")
        try auditScreen(app)
        tapVisible(app.buttons["rota.goToSetup"], in: app)
        XCTAssertTrue(app.buttons["newDepartment.sample"].waitForExistence(timeout: 10))
    }

    @MainActor func testExplanationRequiresApplyAndUndoRestoresTheShortage() throws {
        let app = launch()
        openSampleRota(app)
        tapVisible(app.buttons["rota.generate"], in: app)
        XCTAssertTrue(app.staticTexts["rota.lastGeneration"].waitForExistence(timeout: 120))
        let cell = app.otherElements.matching(NSPredicate(format: "identifier BEGINSWITH 'rota.slot.'")).firstMatch
        XCTAssertTrue(cell.waitForExistence(timeout: 15))
        let cellID = cell.identifier
        let addID = cellID.replacingOccurrences(of: "rota.slot.", with: "rota.add.")
        tapVisible(cell.buttons.firstMatch, in: app)
        XCTAssertFalse(app.buttons["rota.explain"].exists, "A fully staffed Slot must not offer Explanation")
        let remove = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'rota.remove.'")).firstMatch
        XCTAssertTrue(remove.waitForExistence(timeout: 10))
        tapVisible(remove, in: app)
        XCTAssertTrue(app.buttons["rota.apply"].waitForExistence(timeout: 15))
        tapVisible(app.buttons["rota.apply"], in: app)
        XCTAssertTrue(app.buttons[addID].waitForExistence(timeout: 15))
        tapVisible(app.buttons["rota.explain"], in: app)
        XCTAssertTrue(app.buttons["rota.explanation.apply"].waitForExistence(timeout: 120))
        XCTAssertTrue(app.staticTexts["rota.explanation.message"].exists)
        attachScreen(app, "rota-explanation-review")
        try auditScreen(app)
        tapVisible(app.buttons["rota.explanation.dismiss"], in: app)
        XCTAssertTrue(app.buttons[addID].waitForExistence(timeout: 15), "Review and Dismiss must not fill the vacancy")

        tapVisible(app.buttons["rota.explain"], in: app)
        XCTAssertTrue(app.buttons["rota.explanation.apply"].waitForExistence(timeout: 120))
        tapVisible(app.buttons["rota.explanation.apply"], in: app)
        XCTAssertTrue(waitUntil { !app.buttons["rota.explanation.apply"].exists })
        XCTAssertFalse(app.buttons[addID].exists)
        XCTAssertFalse(app.buttons["rota.explain"].exists)
        tapVisible(app.buttons["rota.close"], in: app)
        tapVisible(app.buttons["rota.undo"], in: app)
        let restoredCell = app.otherElements[cellID]
        revealAcceptanceElement(restoredCell, in: app, screen: "screen.rota")
        guard scrollClearForTap(restoredCell, in: app) else {
            XCTFail("Bring the restored Slot into view before resolving its nested button")
            return
        }
        tapVisible(restoredCell.buttons.firstMatch, in: app)
        XCTAssertTrue(app.buttons[addID].waitForExistence(timeout: 15))
        XCTAssertTrue(app.buttons["rota.explain"].exists)
        attachScreen(app, "rota-explanation-undone")
        try auditScreen(app)
    }

    @MainActor func testGenerateReviewRemoveAndReopen() throws {
        let app = launch()
        openSampleRota(app)
        let initialTitle = app.staticTexts["rota.monthTitle"].label
        tapVisible(app.buttons["rota.month.next"], in: app)
        XCTAssertTrue(waitUntil { app.staticTexts["rota.monthTitle"].label != initialTitle })
        let nextTitle = app.staticTexts["rota.monthTitle"].label
        tapVisible(app.buttons["rota.inputs"], in: app)
        XCTAssertTrue(waitForLabel(app.staticTexts["inputs.monthTitle"], nextTitle))
        tapVisible(app.buttons["inputs.goToRota"], in: app)
        XCTAssertTrue(waitForLabel(app.staticTexts["rota.monthTitle"], nextTitle))
        tapVisible(app.buttons["rota.month.previous"], in: app)
        XCTAssertTrue(waitForLabel(app.staticTexts["rota.monthTitle"], initialTitle))

        tapVisible(app.buttons["rota.generate"], in: app)
        XCTAssertTrue(app.staticTexts["rota.lastGeneration"].waitForExistence(timeout: 120))
        let cell = app.otherElements.matching(NSPredicate(format: "identifier BEGINSWITH 'rota.slot.'")).firstMatch
        XCTAssertTrue(cell.waitForExistence(timeout: 15))
        let cellID = cell.identifier
        let cellButton = cell.buttons.firstMatch
        XCTAssertTrue(cellButton.waitForExistence(timeout: 10))
        XCTAssertTrue(cellButton.isEnabled)
        tapVisible(cellButton, in: app)
        let remove = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'rota.remove.'")).firstMatch
        XCTAssertTrue(remove.waitForExistence(timeout: 10))
        attachScreen(app, "rota-generated-call")
        let callID = remove.identifier.replacingOccurrences(of: "rota.remove.", with: "rota.call.")
        tapVisible(remove, in: app)
        XCTAssertTrue(app.buttons["rota.apply"].waitForExistence(timeout: 15))
        attachScreen(app, "rota-remove-preview")
        try auditScreen(app)
        tapVisible(app.buttons["rota.apply"], in: app)
        XCTAssertTrue(waitUntil { !app.buttons["rota.apply"].exists })
        tapVisible(app.buttons["rota.close"], in: app)
        attachScreen(app, "rota-generated-and-edited")
        openSettings(app)
        XCTAssertTrue(waitForLabel(app.staticTexts["save.status"].firstMatch, "All changes saved"))
        attachScreen(app, "rota-saved-status")

        app.terminate()
        app.launchArguments = ["-EvenrotaSubscription", "active"]
        app.launch()
        XCTAssertTrue(app.buttons["navigation.rota"].waitForExistence(timeout: 10))
        app.buttons["navigation.rota"].tap()
        XCTAssertTrue(waitForLabel(app.staticTexts["rota.monthTitle"], initialTitle))
        let restoredCell = app.otherElements[cellID]
        XCTAssertTrue(restoredCell.waitForExistence(timeout: 15))
        XCTAssertTrue(scrollClearForTap(restoredCell, in: app), "Bring the identified Slot into view before resolving its nested button")
        let restoredButton = restoredCell.buttons.firstMatch
        XCTAssertTrue(restoredButton.waitForExistence(timeout: 10))
        XCTAssertTrue(restoredButton.isEnabled)
        tapVisible(restoredButton, in: app)
        let addID = cellID.replacingOccurrences(of: "rota.slot.", with: "rota.add.")
        XCTAssertTrue(app.buttons[addID].waitForExistence(timeout: 10), "the reopened Slot has a vacancy")
        let removedAction = callID.replacingOccurrences(of: "rota.call.", with: "rota.remove.")
        XCTAssertFalse(app.buttons[removedAction].exists, "the removed Call does not return after relaunch")
        attachScreen(app, "rota-edit-reopened")
    }

    @MainActor func testDarkLargestTextAndRTLMonthNavigation() throws {
        let app = launch([
            "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL",
            "-EvenrotaAppearance", "dark", "-AppleTextDirection", "YES",
            "-NSForceRightToLeftWritingDirection", "YES", "-EvenrotaForceRTL", "YES",
        ])
        openSampleRota(app)
        let title = app.staticTexts["rota.monthTitle"].label
        attachScreen(app, "rota-dark-AX5-RTL")
        try auditScreen(app)
        tapVisible(app.buttons["rota.month.next"], in: app)
        XCTAssertTrue(waitUntil { app.staticTexts["rota.monthTitle"].label != title })
        tapVisible(app.buttons["rota.month.previous"], in: app)
        XCTAssertTrue(waitForLabel(app.staticTexts["rota.monthTitle"], title))
        tapVisible(app.buttons["rota.inputs"], in: app)
        XCTAssertTrue(waitForLabel(app.staticTexts["inputs.monthTitle"], title))
        tapVisible(app.buttons["inputs.goToRota"], in: app)
        XCTAssertTrue(waitForLabel(app.staticTexts["rota.monthTitle"], title))
    }

    /// Weekend days (PR #22 native follow-up): a legacy all-seven weekend
    /// marks the Rota invalid instead of crashing the engine — the summary
    /// carries the shared core's message. Invented data only.
    @MainActor func testAnAllSevenWeekendShowsTheCoresRefusalOnTheSummary() throws {
        let app = launch()
        app.terminate()
        let target = try AppStoreFile.url()
        try FileManager.default.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
        let fixture = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .deletingLastPathComponent().appending(path: "EvenrotaTests/Fixtures/acceptance-state.json")
        var state = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        var departments = try XCTUnwrap(state["departments"] as? [[String: Any]])
        var department = try XCTUnwrap(departments.first)
        var inner = try XCTUnwrap(department["department"] as? [String: Any])
        inner["weekendDays"] = [0, 1, 2, 3, 4, 5, 6]
        department["department"] = inner
        departments[0] = department
        state["departments"] = departments
        try JSONSerialization.data(withJSONObject: state).write(to: target, options: .atomic)
        app.launchArguments = []
        app.launch()
        XCTAssertTrue(app.buttons["navigation.rota"].waitForExistence(timeout: 15))
        app.buttons["navigation.rota"].tap()
        XCTAssertTrue(app.staticTexts["rota.monthTitle"].waitForExistence(timeout: 15))
        let banner = app.staticTexts["rota.validationError"]
        XCTAssertTrue(banner.waitForExistence(timeout: 15))
        XCTAssertTrue(banner.label.contains("Weekend days must leave at least one non-weekend day."))
        attachScreen(app, "rota-weekend-refusal")
    }

    @MainActor private func launch(_ arguments: [String] = []) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-EvenrotaResetStore", "YES", "-EvenrotaSubscription", "active"] + arguments
        app.launch()
        XCTAssertTrue(app.buttons["navigation.rota"].waitForExistence(timeout: 15))
        return app
    }

    @MainActor private func openSampleRota(_ app: XCUIApplication) {
        openSetup(app)
        tapVisible(app.buttons["newDepartment.sample"], in: app)
        XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
        app.buttons["navigation.rota"].tap()
        XCTAssertTrue(app.staticTexts["rota.monthTitle"].waitForExistence(timeout: 15))
        XCTAssertTrue(app.buttons["rota.generate"].waitForExistence(timeout: 15))
    }

}
