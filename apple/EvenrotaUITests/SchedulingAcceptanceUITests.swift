import XCTest

final class SchedulingAcceptanceUITests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    @MainActor func testDraftPinUndoRestoresCallsAndPinsExactly() throws {
        let app = try launchFixture(month: "2026-04")
        let original = try savedMonth(month: "2026-04") as NSDictionary
        openCell(app, date: "2026-04-02", slot: "junior")
        let pin = app.buttons["rota.pin.2026-04-02.junior.junior-2"]
        XCTAssertEqual(pin.label, "Pin Call")
        tapVisible(pin, in: app)
        tapVisible(app.buttons["rota.apply"], in: app)
        XCTAssertTrue(waitForLabel(pin, "Unpin Call"))
        attachScreen(app, "acceptance-draft-pinned")
        try auditScreen(app)
        tapVisible(app.buttons["rota.close"], in: app)
        tapVisible(app.buttons["rota.undo"], in: app)
        openCell(app, date: "2026-04-02", slot: "junior")
        XCTAssertTrue(waitForLabel(pin, "Pin Call"))
        tapVisible(app.buttons["rota.close"], in: app)
        openSettings(app)
        XCTAssertTrue(waitForLabel(app.staticTexts["save.status"].firstMatch, "All changes saved"))
        XCTAssertEqual(try savedMonth(month: "2026-04") as NSDictionary, original)
    }

    @MainActor func testDraftExplanationDismissApplyUndoPreservesPinnedCall() throws {
        let app = try launchFixture(month: "2026-04")
        let original = try savedMonth(month: "2026-04")
        openCell(app, date: "2026-04-01", slot: "specialist")
        tapVisible(app.buttons["rota.explain"], in: app)
        XCTAssertTrue(app.buttons["rota.explanation.apply"].waitForExistence(timeout: 120))
        XCTAssertEqual(try savedMonth(month: "2026-04") as NSDictionary, original as NSDictionary)
        attachScreen(app, "acceptance-explanation-review")
        try auditScreen(app)
        XCTAssertTrue(app.buttons["rota.explanation.dismiss"].isHittable, "Dismiss must not require traversing every proposal change")
        XCTAssertFalse(app.scrollViews["rota.callDetail"].buttons["rota.explanation.dismiss"].exists)
        XCTAssertTrue(app.buttons["rota.explanation.apply"].isHittable, "Apply remains available while reviewing a long proposal")
        tapVisible(app.buttons["rota.explanation.dismiss"], in: app)
        XCTAssertTrue(app.buttons["rota.add.2026-04-01.specialist"].waitForExistence(timeout: 15))
        tapVisible(app.buttons["rota.explain"], in: app)
        XCTAssertTrue(app.buttons["rota.explanation.apply"].waitForExistence(timeout: 120))
        tapVisible(app.buttons["rota.explanation.apply"], in: app)
        XCTAssertTrue(waitUntil { !app.buttons["rota.explanation.apply"].exists })
        XCTAssertFalse(app.buttons["rota.add.2026-04-01.specialist"].exists)
        tapVisible(app.buttons["rota.close"], in: app)
        openCell(app, date: "2026-04-01", slot: "junior")
        XCTAssertTrue(waitForLabel(app.buttons["rota.pin.2026-04-01.junior.junior-1"], "Unpin Call"))
        tapVisible(app.buttons["rota.close"], in: app)
        tapVisible(app.buttons["rota.undo"], in: app)
        openSettings(app)
        XCTAssertTrue(waitForLabel(app.staticTexts["save.status"].firstMatch, "All changes saved"))
        XCTAssertEqual(try savedMonth(month: "2026-04") as NSDictionary, original as NSDictionary)
    }

    @MainActor func testSeparateSpecialistPositionKeepsOtherDepartmentUnchanged() throws {
        let app = try launchFixture()
        let other = try savedMonth(department: "acceptance-alternative") as NSDictionary
        let original = try savedMonth()
        tapVisible(app.buttons["rota.makeChanges"], in: app)
        openCell(app, date: "2026-05-01", slot: "specialist")
        tapVisible(app.buttons["rota.add.2026-05-01.specialist"], in: app)
        tapVisible(app.buttons["rota.candidate.specialist-2"], in: app)
        tapVisible(app.buttons["rota.apply"], in: app)
        XCTAssertTrue(app.buttons["rota.replace.2026-05-01.specialist.specialist-2"].waitForExistence(timeout: 15))
        attachScreen(app, "acceptance-separate-specialist")
        tapVisible(app.buttons["rota.close"], in: app)
        openSettings(app)
        XCTAssertTrue(waitForLabel(app.staticTexts["save.status"].firstMatch, "All changes saved"))
        let saved = try savedMonth()
        let calls = try XCTUnwrap(saved["draft"] as? [[String: Any]])
        XCTAssertTrue(calls.contains { $0["slotId"] as? String == "senior" && $0["doctorId"] as? String == "senior-1" })
        XCTAssertEqual(saved["revisions"] as? NSArray, original["revisions"] as? NSArray)
        XCTAssertEqual(try savedMonth(department: "acceptance-alternative") as NSDictionary, other)
    }

    @MainActor func testApprovedSpecialistAlternativeKeepsOtherDepartmentUnchanged() throws {
        let app = try launchFixture(alternative: true)
        let other = try savedMonth() as NSDictionary
        let original = try savedMonth(department: "acceptance-alternative")
        tapVisible(app.buttons["rota.makeChanges"], in: app)
        openCell(app, date: "2026-05-01", slot: "senior")
        tapVisible(app.buttons["rota.replace.2026-05-01.senior.specialist-1"], in: app)
        XCTAssertTrue(app.buttons["rota.candidate.specialist-2"].waitForExistence(timeout: 15))
        XCTAssertFalse(app.buttons["rota.apply"].exists, "Choose a Doctor before entering review")
        tapVisible(app.buttons["rota.candidate.specialist-2"], in: app)
        XCTAssertTrue(app.buttons["rota.edit.cancel"].waitForExistence(timeout: 15))
        XCTAssertTrue(app.buttons["rota.apply"].waitForExistence(timeout: 15))
        XCTAssertFalse(app.buttons["rota.candidate.specialist-2"].exists)
        tapVisible(app.buttons["rota.apply"], in: app)
        XCTAssertTrue(app.buttons["rota.replace.2026-05-01.senior.specialist-2"].waitForExistence(timeout: 15))
        attachScreen(app, "acceptance-approved-specialist-alternative")
        tapVisible(app.buttons["rota.close"], in: app)
        openSettings(app)
        XCTAssertTrue(waitForLabel(app.staticTexts["save.status"].firstMatch, "All changes saved"))
        let saved = try savedMonth(department: "acceptance-alternative")
        let calls = try XCTUnwrap(saved["draft"] as? [[String: Any]])
        XCTAssertTrue(calls.contains { $0["slotId"] as? String == "consultant" && $0["doctorId"] as? String == "consultant-1" })
        XCTAssertEqual(saved["revisions"] as? NSArray, original["revisions"] as? NSArray)
        XCTAssertEqual(try savedMonth() as NSDictionary, other)
    }

    @MainActor func testFindCoverRequiresApplyAndUndoRestoresPublishedCall() throws {
        let app = try launchFixture()
        tapVisible(app.buttons["rota.makeChanges"], in: app)
        openCell(app, date: "2026-05-01", slot: "junior")
        tapVisible(app.buttons["rota.replace.2026-05-01.junior.junior-1"], in: app)
        tapVisible(app.buttons["rota.candidate.junior-3"], in: app)
        XCTAssertTrue(app.buttons["rota.apply"].waitForExistence(timeout: 15))
        try auditScreen(app)
        tapVisible(app.buttons["rota.edit.cancel"], in: app)
        XCTAssertTrue(app.buttons["rota.replace.2026-05-01.junior.junior-1"].waitForExistence(timeout: 10))
        tapVisible(app.buttons["rota.replace.2026-05-01.junior.junior-1"], in: app)
        tapVisible(app.buttons["rota.candidate.junior-3"], in: app)
        tapVisible(app.buttons["rota.apply"], in: app)
        XCTAssertTrue(app.buttons["rota.replace.2026-05-01.junior.junior-3"].waitForExistence(timeout: 15))
        tapVisible(app.buttons["rota.close"], in: app)
        tapVisible(app.buttons["rota.undo"], in: app)
        openCell(app, date: "2026-05-01", slot: "junior")
        XCTAssertTrue(app.buttons["rota.replace.2026-05-01.junior.junior-1"].waitForExistence(timeout: 10))
        attachScreen(app, "acceptance-cover-undone")
        tapVisible(app.buttons["rota.close"], in: app)
        try assertSavedRevisionsUnchanged(app)
    }

    @MainActor func testSwapChangesBothIdentitiesAndUndoRestoresThem() throws {
        let app = try launchFixture()
        tapVisible(app.buttons["rota.makeChanges"], in: app)
        openCell(app, date: "2026-05-01", slot: "junior")
        tapVisible(app.buttons["rota.swap.2026-05-01.junior.junior-1"], in: app)
        tapVisible(app.buttons["rota.swap.target.2026-05-02.junior.junior-2"], in: app)
        XCTAssertTrue(app.buttons["rota.apply"].waitForExistence(timeout: 15))
        try auditScreen(app)
        tapVisible(app.buttons["rota.apply"], in: app)
        XCTAssertTrue(app.buttons["rota.swap.2026-05-01.junior.junior-2"].waitForExistence(timeout: 15))
        tapVisible(app.buttons["rota.close"], in: app)
        openCell(app, date: "2026-05-02", slot: "junior")
        XCTAssertTrue(app.buttons["rota.swap.2026-05-02.junior.junior-1"].waitForExistence(timeout: 10))
        tapVisible(app.buttons["rota.close"], in: app)
        tapVisible(app.buttons["rota.undo"], in: app)
        for (date, doctor) in [("2026-05-01", "junior-1"), ("2026-05-02", "junior-2")] {
            openCell(app, date: date, slot: "junior")
            XCTAssertTrue(app.buttons["rota.swap.\(date).junior.\(doctor)"].waitForExistence(timeout: 10))
            tapVisible(app.buttons["rota.close"], in: app)
        }
        try assertSavedRevisionsUnchanged(app)
    }

    @MainActor func testArabicCallBackHoursPersistAfterRelaunchWithoutPublishing() throws {
        let app = try launchFixture()
        tapVisible(app.buttons["rota.makeChanges"], in: app)
        openCell(app, date: "2026-05-01", slot: "consultant")
        tapVisible(app.buttons["rota.callBackHours.2026-05-01.consultant.consultant-1"], in: app)
        XCTAssertTrue(app.textFields["rota.callBack.input"].waitForExistence(timeout: 15))
        clearAndType(app.textFields["rota.callBack.input"], "٢٫٥", in: app)
        XCTAssertTrue(app.buttons["rota.callBack.review"].waitForExistence(timeout: 15))
        XCTAssertFalse(app.buttons["rota.apply"].exists, "Hour entry must not submit itself")
        tapVisible(app.buttons["rota.callBack.review"], in: app)
        XCTAssertTrue(app.buttons["rota.apply"].waitForExistence(timeout: 15))
        XCTAssertFalse(app.textFields["rota.callBack.input"].exists)
        tapVisible(app.buttons["rota.apply"], in: app)
        XCTAssertTrue(app.buttons["rota.callBackHours.2026-05-01.consultant.consultant-1"].waitForExistence(timeout: 15))
        tapVisible(app.buttons["rota.close"], in: app)
        try assertSavedRevisionsUnchanged(app)
        app.terminate()
        app.launch()
        openSettings(app)
        XCTAssertTrue(waitForLabel(app.staticTexts["save.status"].firstMatch, "All changes saved"))
        let month = try savedMonth()
        let calls = try XCTUnwrap(month["draft"] as? [[String: Any]])
        let call = try XCTUnwrap(calls.first { $0["date"] as? String == "2026-05-01" && $0["doctorId"] as? String == "consultant-1" })
        XCTAssertEqual(call["callBackHours"] as? Double, 2.5)
        try assertSavedRevisionsUnchanged(app, settingsOpen: true)
    }

}

extension XCTestCase {
    var fixtureURL: URL {
        URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "EvenrotaTests/Fixtures/acceptance-state.json")
    }

    @MainActor func launchFixture(alternative: Bool = false, month: String = "2026-05",
                                 arguments: [String] = [], exportNamespace: String? = nil,
                                 environment: [String: String] = [:]) throws -> XCUIApplication {
        let app = XCUIApplication()
        let subscriptionArguments = arguments.contains("-EvenrotaSubscription")
            ? [] : ["-EvenrotaSubscription", "active"]
        app.launchArguments = ["-EvenrotaResetStore", "YES", "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
            + subscriptionArguments + arguments
        app.launch()
        XCTAssertTrue(app.scrollViews["screen.home"].waitForExistence(timeout: 15))
        app.terminate()
        let target = try AppStoreFile.url()
        try FileManager.default.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
        var state = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixtureURL)) as? [String: Any])
        if alternative { state["activeDepartmentId"] = "acceptance-alternative" }
        if let exportNamespace {
            var departments = try XCTUnwrap(state["departments"] as? [[String: Any]])
            let active = try XCTUnwrap(state["activeDepartmentId"] as? String)
            let index = try XCTUnwrap(departments.firstIndex {
                ($0["department"] as? [String: Any])?["id"] as? String == active
            })
            var layout = try XCTUnwrap(departments[index]["exportLayout"] as? [String: Any])
            let organisation = try XCTUnwrap(layout["organisation"] as? String)
            layout["organisation"] = "\(organisation) \(exportNamespace)"
            departments[index]["exportLayout"] = layout
            state["departments"] = departments
        }
        try JSONSerialization.data(withJSONObject: state).write(to: target, options: .atomic)
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
            + subscriptionArguments + arguments
        app.launchEnvironment.merge(environment) { _, fixture in fixture }
        app.launch()
        XCTAssertTrue(app.scrollViews["screen.home"].waitForExistence(timeout: 15))
        selectAcceptanceSection("rota", title: "Rota", in: app)
        try navigateAcceptanceMonth(app, month: month)
        XCTAssertTrue(app.buttons[month == "2026-05" ? "rota.makeChanges" : "rota.generate"].waitForExistence(timeout: 15))
        return app
    }

    @MainActor func selectAcceptanceSection(_ id: String, title: String, in app: XCUIApplication) {
        let bar = app.descendants(matching: .any).matching(identifier: "navigation.sections").firstMatch
        guard bar.exists else {
            let tab = app.tabBars.buttons[title]
            let sidebar = app.collectionViews.firstMatch.buttons[title].firstMatch
            tapVisible(tab.exists ? tab : sidebar, in: app)
            return
        }
        let button = app.buttons["navigation.\(id)"]
        XCTAssertTrue(button.waitForExistence(timeout: 10))
        for _ in 0..<8 {
            let viewport = bar.frame.intersection(app.windows.firstMatch.frame)
            let target = button.frame
            if viewport.contains(target) {
                waitForStableFrame(button)
                XCTAssertTrue(button.isHittable)
                button.tap()
                return
            }
            if target.midX < viewport.midX { bar.swipeRight() }
            else { bar.swipeLeft() }
        }
        XCTFail("Navigation section is not reachable: \(id)")
    }

    @MainActor func navigateAcceptanceMonth(_ app: XCUIApplication, month: String = "2026-05") throws {
        let title = app.staticTexts["rota.monthTitle"]
        XCTAssertTrue(title.waitForExistence(timeout: 15))
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US")
        formatter.dateFormat = "MMMM yyyy"
        let current = try XCTUnwrap(formatter.date(from: title.label))
        let titleForMonth = month == "2026-04" ? "April 2026" : "May 2026"
        XCTAssertTrue(["2026-04", "2026-05"].contains(month))
        let targetMonth = try XCTUnwrap(formatter.date(from: titleForMonth))
        let distance = try XCTUnwrap(Calendar(identifier: .gregorian).dateComponents([.month], from: current, to: targetMonth).month)
        XCTAssertLessThan(abs(distance), 120, "Unexpected starting month")
        for _ in 0..<abs(distance) {
            let before = title.label
            tapVisible(app.buttons[distance < 0 ? "rota.month.previous" : "rota.month.next"], in: app)
            XCTAssertTrue(waitForLabel(title, notEqualTo: before))
        }
        XCTAssertEqual(title.label, titleForMonth)
    }

    @MainActor func openCell(_ app: XCUIApplication, date: String, slot: String) {
        let cell = app.otherElements["rota.slot.\(date).\(slot)"]
        XCTAssertFalse(app.buttons["rota.close"].exists, "Close the previous Call before opening another")
        revealAcceptanceElement(cell, in: app, screen: "screen.rota")
        XCTAssertTrue(cell.waitForExistence(timeout: 15))
        XCTAssertTrue(scrollClearForTap(cell, in: app), "Bring the identified Slot into view before resolving its nested button")
        XCTAssertTrue(cell.buttons.firstMatch.waitForExistence(timeout: 15))
        tapVisible(cell.buttons.firstMatch, in: app)
        XCTAssertTrue(app.buttons["rota.close"].waitForExistence(timeout: 15))
        XCTAssertTrue(app.scrollViews["rota.callDetail"].waitForExistence(timeout: 15))
    }

    @MainActor func revealAcceptanceElement(_ element: XCUIElement, in app: XCUIApplication,
                                            screen: String, towardEnd: Bool = true,
                                            file: StaticString = #filePath, line: UInt = #line) {
        let surface = app.descendants(matching: .any).matching(identifier: screen).firstMatch
        guard surface.waitForExistence(timeout: 15) else {
            XCTFail("Expected screen \(screen) before discovering \(element)", file: file, line: line)
            return
        }
        // Lazy stacks do not expose offscreen rows. Search only the named
        // screen, never a window fallback that could move a presented sheet.
        for forward in [towardEnd, !towardEnd] {
            for _ in 0..<24 {
                if element.exists { return }
                guard surface.exists else {
                    XCTFail("Screen changed while discovering \(element)", file: file, line: line)
                    return
                }
                if forward { surface.swipeUp(velocity: .slow) }
                else { surface.swipeDown(velocity: .slow) }
            }
        }
        attachScreen(app, "acceptance-discovery-failed")
        XCTFail("Could not discover \(element) on \(screen)", file: file, line: line)
    }

    func savedMonth(department: String = "acceptance-separate", month: String = "2026-05") throws -> [String: Any] {
        let state = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: AppStoreFile.url())) as? [String: Any])
        let departments = try XCTUnwrap(state["departments"] as? [[String: Any]])
        let record = try XCTUnwrap(departments.first { ($0["department"] as? [String: Any])?["id"] as? String == department })
        return try XCTUnwrap((record["months"] as? [String: [String: Any]])?[month])
    }

    @MainActor func assertSavedRevisionsUnchanged(_ app: XCUIApplication, settingsOpen: Bool = false) throws {
        if !settingsOpen { openSettings(app) }
        XCTAssertTrue(waitForLabel(app.staticTexts["save.status"].firstMatch, "All changes saved"))
        let original = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixtureURL)) as? [String: Any])
        let departments = try XCTUnwrap(original["departments"] as? [[String: Any]])
        let months = try XCTUnwrap(departments[0]["months"] as? [String: [String: Any]])
        let expected = try XCTUnwrap(months["2026-05"]?["revisions"] as? NSArray)
        XCTAssertEqual(try savedMonth()["revisions"] as? NSArray, expected)
    }
}
