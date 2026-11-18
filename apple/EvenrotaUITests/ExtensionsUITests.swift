// Plan 230c: the Extensions directory's rendered acceptance — the same
// journeys the web page supports, on the iPhone: the empty state, a hospital,
// entries through the shared core, the switchboard nudge, search, the
// history filter, checking, retiring, re-opening and deleting. Light and
// dark are audited like every other screen.
import XCTest

final class ExtensionsUITests: XCTestCase {
    override func setUp() {
        super.setUp()
        continueAfterFailure = false
    }

    @MainActor func launchFresh(_ dark: Bool = false, largestText: Bool = true) -> XCUIApplication {
        XCUIDevice.shared.appearance = dark ? .dark : .light
        let app = XCUIApplication()
        app.launchArguments += ["-EvenrotaResetStore", "YES"]
        if dark {
            app.launchArguments += ["-EvenrotaAppearance", "dark"]
            if largestText {
                app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
            }
        } else {
            app.launchArguments += ["-EvenrotaAppearance", "light"]
        }
        app.launch()
        return app
    }

    /// More ▸ Extensions — the same walk `openSettings` does. The marker is
    /// the section's container (`children: .contain`), not a static text.
    @MainActor func openExtensions(_ app: XCUIApplication) {
        let screen = app.descendants(matching: .any).matching(
            NSPredicate(format: "identifier == 'screen.extensions'")).firstMatch
        if screen.exists { return }
        if app.buttons["navigation.extensions"].waitForExistence(timeout: 3) {
            let button = app.buttons["navigation.extensions"]
            let bar = app.descendants(matching: .any).matching(identifier: "navigation.sections").firstMatch
            for forward in [true, false] {
                for _ in 0..<12 where !button.isHittable || !app.windows.firstMatch.frame.contains(button.frame) {
                    if forward { bar.swipeLeft() } else { bar.swipeRight() }
                }
            }
            XCTAssertTrue(button.isHittable)
            button.tap()
        } else if app.tabBars.firstMatch.waitForExistence(timeout: 3) {
            let more = app.tabBars.buttons["More"]
            guard more.waitForExistence(timeout: 5), more.isHittable, more.isEnabled else {
                XCTFail("More must be available before opening Extensions")
                return
            }
            more.tap()
            guard waitUntil({ screen.exists || app.navigationBars["More"].exists }) else {
                XCTFail("More must show its list or the retained Extensions destination")
                return
            }
            if !screen.exists {
                let row = app.collectionViews.buttons["Extensions"].firstMatch
                guard row.waitForExistence(timeout: 5), row.isHittable, row.isEnabled else {
                    XCTFail("Extensions must be available in the More list")
                    return
                }
                row.tap()
            }
        } else {
            let row = app.collectionViews.firstMatch.buttons["Extensions"].firstMatch
            guard row.waitForExistence(timeout: 5), row.isHittable, row.isEnabled else {
                XCTFail("Extensions must be available in navigation")
                return
            }
            row.tap()
        }
        XCTAssertTrue(screen.waitForExistence(timeout: 5), "Extensions did not open")
    }

    @MainActor private func entryButton(_ app: XCUIApplication, suffix: String) -> XCUIElement {
        if suffix != ".copy" { expandContactActions(app) }
        return app.buttons.matching(NSPredicate(
            format: "identifier BEGINSWITH 'extensions.entry.' AND identifier ENDSWITH %@",
            argumentArray: [suffix]
        )).firstMatch
    }

    /// One row action on the card that shows `service`: the identifier's uuid
    /// links the card (`extensions.entry.<id>`) to its buttons
    /// (`extensions.entry.<id>.<action>`).
    @MainActor private func entryButton(in app: XCUIApplication, service: String, suffix: String) -> XCUIElement? {
        expandContactActions(app)
        let buttons = app.buttons.matching(NSPredicate(
            format: "identifier BEGINSWITH 'extensions.entry.' AND identifier ENDSWITH %@",
            argumentArray: [suffix]))
        for i in 0..<buttons.count {
            let button = buttons.element(boundBy: i)
            let uuid = button.identifier
                .dropFirst("extensions.entry.".count)
                .dropLast(suffix.count)
            let card = app.descendants(matching: .any).matching(NSPredicate(
                format: "identifier == %@", "extensions.entry.\(uuid)")).firstMatch
            if card.staticTexts[service].exists { return button }
        }
        return nil
    }

    @MainActor private func expandContactActions(_ app: XCUIApplication) {
        let controls = app.buttons.matching(NSPredicate(format:
            "identifier BEGINSWITH 'extensions.entry.' AND identifier ENDSWITH '.details'"))
        for index in 0..<controls.count {
            let control = controls.element(boundBy: index)
            if control.value as? String == "Collapsed" {
                XCTAssertTrue(scrollClearForTap(control, in: app))
                control.tap()
                XCTAssertEqual(control.value as? String, "Expanded")
            }
        }
    }

    @MainActor private func type(_ app: XCUIApplication, _ identifier: String, _ text: String) {
        let field = app.textFields[identifier]
        guard field.waitForExistence(timeout: 5) else {
            XCTFail("field \(identifier) is missing")
            return
        }
        clearAndType(field, text, in: app)
    }

    @MainActor func testTheDirectoryJourneys() throws {
        try directoryJourneys(dark: false)
    }

    @MainActor func testTheDirectoryJourneysInDarkMode() throws {
        try directoryJourneys(dark: true)
    }

    @MainActor private func directoryJourneys(dark: Bool) throws {
        let app = launchFresh(dark, largestText: false)
        defer { app.terminate(); XCUIDevice.shared.appearance = .light }
        openExtensions(app)

        // The empty directory offers both doors, as the page does.
        let addHospital = app.buttons["extensions.empty.addHospital"]
        XCTAssertTrue(addHospital.waitForExistence(timeout: 5), "the empty state is visible")
        XCTAssertTrue(app.buttons["extensions.empty.addEntry"].exists)
        try auditScreen(app)

        // Add hospital → the switchboard nudge, and an empty list.
        addHospital.tap()
        type(app, "extensions.hospital.name", "North Medical Centre")
        type(app, "extensions.hospital.nameAr", "المركز الطبي الشمالي")
        app.buttons["extensions.hospital.save"].tap()
        XCTAssertTrue(app.buttons["extensions.switchboard.add"].waitForExistence(timeout: 5),
                      "no confirmed switchboard yet")
        XCTAssertTrue(app.staticTexts["extensions.results.count"].exists)

        guard waitUntil({
            !app.buttons["extensions.hospital.save"].exists && app.navigationBars.count == 1
        }) else {
            XCTFail("Hospital sheet must finish dismissing before auditing the directory")
            return
        }
        waitForStableFrame(app.staticTexts["Search"])

        for element in [app.staticTexts["Search"], app.staticTexts["extensions.results.count"]] {
            XCTAssertTrue(scrollClearForTap(element, in: app))
            waitForStableFrame(element)
            attachScreen(app, "extensions-search-count-\(dark ? "dark" : "light")-\(element.label)")
            try auditScreen(app, auditTypes: .contrast)
        }

        // The empty list says so (it is not a search miss).
        XCTAssertTrue(app.staticTexts["No entries yet. Add the first one by hand."].waitForExistence(timeout: 5))

        // Add an extension entry.
        app.buttons["extensions.entry.add"].tap()
        type(app, "extensions.entry.service", "Intensive Care")
        type(app, "extensions.entry.number", "4671")
        app.buttons["extensions.entry.save"].tap()
        XCTAssertTrue(app.staticTexts["Intensive Care"].waitForExistence(timeout: 5))
        let manage = entryButton(app, suffix: ".details")
        XCTAssertTrue(manage.exists)
        XCTAssertEqual(manage.value as? String, "Expanded")
        manage.tap()
        XCTAssertEqual(manage.value as? String, "Collapsed")
        XCTAssertFalse(app.buttons.matching(NSPredicate(format:
            "identifier BEGINSWITH 'extensions.entry.' AND identifier ENDSWITH '.edit'")).firstMatch.exists)
        XCTAssertFalse(app.staticTexts["4,671"].exists, "digits are never reformatted")
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(
            format: "label CONTAINS %@", argumentArray: ["4671"]
        )).firstMatch.exists, "the exact digits render inside the bidi isolation")

        // Extensions copy; the copy button answers "Copied".
        let copy = entryButton(app, suffix: ".copy")
        XCTAssertTrue(copy.waitForExistence(timeout: 5))
        copy.tap()
        XCTAssertTrue(app.buttons["Copied"].waitForExistence(timeout: 3))

        // The nudge stays until a confirmed switchboard exists: a suggested
        // switchboard does not quiet it (the page's own rule).
        app.buttons["extensions.switchboard.add"].tap()
        type(app, "extensions.entry.service", "Switchboard")
        type(app, "extensions.entry.number", "0114601111")
        app.buttons["extensions.entry.save"].tap()
        XCTAssertTrue(app.staticTexts["Switchboard"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["extensions.switchboard.add"].exists, "a suggested switchboard is not confirmed")
        XCTAssertTrue(app.descendants(matching: .any).matching(NSPredicate(
            format: "identifier ENDSWITH '.call'"
        )).firstMatch.waitForExistence(timeout: 3), "a direct line is a phone link")

        // Mark checked confirms it — the nudge retires. The second card can
        // sit below the fold, so scroll before tapping its row actions.
        app.swipeUp()
        guard let markChecked = entryButton(in: app, service: "Switchboard", suffix: ".markChecked") else {
            XCTFail("the switchboard's mark-checked control is missing")
            return
        }
        markChecked.tap()
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Checked'")).firstMatch.waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["extensions.switchboard.add"].exists, "a confirmed switchboard ends the nudge")

        // Search matches a service and digits; a miss says so. The field sits
        // at the top of the card, so scroll back first.
        app.swipeDown()
        type(app, "extensions.search", "Switchboard")
        XCTAssertTrue(waitUntil({
            app.staticTexts["1 of 2 entries"].exists
        }), "the count narrows to the match")
        type(app, "extensions.search", "4601")
        XCTAssertTrue(waitUntil({
            app.staticTexts["Switchboard"].exists && !app.staticTexts["Intensive Care"].exists
        }), "digits find the switchboard")
        type(app, "extensions.search", "nothing matches")
        XCTAssertTrue(app.staticTexts["Nothing matches this search."].waitForExistence(timeout: 5))
        let search = app.textFields["extensions.search"]
        search.tap()
        deleteContents(search, in: app)
        XCTAssertTrue(app.staticTexts["2 of 2 entries"].waitForExistence(timeout: 5))

        // Retire hides an entry until history is shown.
        app.swipeUp()
        entryButton(app, suffix: ".retire").firstMatch.tap()
        XCTAssertTrue(app.staticTexts["1 of 2 entries"].waitForExistence(timeout: 5))
        app.swipeDown()
        // SwiftUI exposes the labelled Toggle as a container switch holding the
        // knob: tapping the container hits the label, not the control.
        let showRetiredKnob = app.switches["extensions.showRetired"]
            .descendants(matching: .switch).firstMatch
        if showRetiredKnob.exists {
            showRetiredKnob.tap()
        } else {
            app.switches["extensions.showRetired"].tap()
        }
        XCTAssertTrue(app.staticTexts["2 of 2 entries"].waitForExistence(timeout: 8))
        XCTAssertTrue(app.staticTexts["Retired"].exists)
        entryButton(app, suffix: ".reopen").firstMatch.tap()
        XCTAssertTrue(app.staticTexts["Unverified suggestion"].waitForExistence(timeout: 5))

        // Delete asks, then removes the entry for good.
        entryButton(app, suffix: ".delete").firstMatch.tap()
        let alert = app.alerts.firstMatch
        XCTAssertTrue(alert.waitForExistence(timeout: 5))
        XCTAssertTrue(alert.staticTexts["Delete this entry?"].exists)
        alert.buttons["Delete entry"].firstMatch.tap()
        XCTAssertTrue(app.staticTexts["1 of 1 entries"].waitForExistence(timeout: 5))

        try auditScreen(app)
    }

    /// The same screen at AX5 in dark mode — the layout and contrast gates.
    @MainActor func testExtensionsDarkAccessibilitySizes() throws {
        let app = launchFresh(true)
        defer { XCUIDevice.shared.appearance = .light }
        openExtensions(app)
        XCTAssertTrue(app.buttons["extensions.empty.addHospital"].waitForExistence(timeout: 5))
        try auditScreen(app)
    }

    @MainActor func testExtensionsRightToLeft() throws {
        XCUIDevice.shared.appearance = .light
        let app = XCUIApplication()
        app.launchArguments = ["-EvenrotaResetStore", "YES", "-EvenrotaAppearance", "light",
                               "-AppleTextDirection", "YES", "-NSForceRightToLeftWritingDirection", "YES"]
        app.launch()
        openExtensions(app)
        XCTAssertTrue(app.buttons["extensions.empty.addHospital"].waitForExistence(timeout: 5))
        attachScreen(app, "extensions-overview-rtl")
        try auditScreen(app)
    }

    /// Landscape on each phone — the screen scrolls, the empty state stays
    /// actionable, nothing relies on portrait width.
    @MainActor func testExtensionsLandscape() throws {
        let app = launchFresh()
        openExtensions(app)
        XCUIDevice.shared.orientation = .landscapeLeft
        XCTAssertTrue(app.buttons["extensions.empty.addHospital"].waitForExistence(timeout: 10))
        try auditScreen(app)
        XCUIDevice.shared.orientation = .portrait
    }
}
