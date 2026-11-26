// Plan 209 step 5's UI walk: the five tabs end to end on the sample
// department plus a real Saudi Setup fixture — add Leave over the balance (warns, saves), a request
// approved and another declined and reset, the late-add gate with its
// tick, an estimated Holiday edited by index, both deadlines cleared,
// the cap saved as 0 — with the accessibility audit on every new screen,
// in light mode, dark mode at AX5, and right to left.
import XCTest

final class InputsUITests: XCTestCase {
    override func setUp() {
        super.setUp()
        continueAfterFailure = false
    }

    @MainActor private func sectionBar(in app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: "navigation.sections").firstMatch
    }

    @MainActor private func selectSection(_ app: XCUIApplication, _ id: String) {
        let section = app.buttons["navigation.\(id)"]
        let bar = sectionBar(in: app)
        XCTAssertTrue(bar.waitForExistence(timeout: 10))
        let rtl = app.launchArguments.contains("-NSForceRightToLeftWritingDirection")
        for _ in 0..<8 where !section.isHittable {
            if rtl { bar.swipeRight() } else { bar.swipeLeft() }
        }
        XCTAssertTrue(section.isHittable, "the \(id) navigation control is visible")
        waitForStableFrame(section)
        section.tap()
    }

    /// Opens Monthly Inputs on the sample department.
    @MainActor private func openInputs(_ app: XCUIApplication) {
        // Launch starts on Home; the sample action belongs to Setup.
        selectSection(app, "setup")
        let sample = app.buttons["newDepartment.sample"].firstMatch
        let sampleExists = sample.waitForExistence(timeout: 15)
        if !sampleExists {
            let hierarchy = XCTAttachment(string: app.debugDescription)
            hierarchy.name = "inputs-missing-sample-hierarchy"
            hierarchy.lifetime = .keepAlways
            add(hierarchy)
            attachScreen(app, "inputs-missing-sample-screen")
        }
        XCTAssertTrue(sampleExists, "Setup offers the sample department after the store reset")
        tapVisible(sample, in: app)
        XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15), "the sample department opens setup")
        selectSection(app, "monthlyInputs")
        XCTAssertTrue(app.staticTexts["inputs.monthTitle"].waitForExistence(timeout: 10), "the month header")
        XCTAssertTrue(app.staticTexts["Leave, Day-off Requests and Holidays"].exists, "the overview uses glossary terms")
    }

    /// The Generic sample intentionally has no Preset entitlements or Saudi
    /// controls. Build the fixture for those assertions through real Setup.
    @MainActor private func openSaudiInputs(_ app: XCUIApplication) {
        selectSection(app, "setup")
        focusAndType(app.textFields["newDepartment.name"], "Inputs Test", in: app)
        if app.keyboards.buttons["Return"].exists { app.keyboards.buttons["Return"].tap() }
        tapVisible(app.buttons["newDepartment.preset"], in: app)
        let saudi = app.buttons["Saudi Arabia (SCFHS)"].firstMatch
        XCTAssertTrue(saudi.waitForExistence(timeout: 5), "the real Saudi Preset option")
        saudi.tap()
        tapVisible(app.buttons["newDepartment.create"], in: app)
        XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
        tapVisible(app.buttons["setup.step.residents"], in: app)
        tapVisible(app.buttons["setup.resident.add"], in: app)
        XCTAssertTrue(app.otherElements["doctor.form"].waitForExistence(timeout: 10))
        focusAndType(app.textFields["doctor.name"], "Doctor A", in: app)
        if app.keyboards.buttons["Return"].exists { app.keyboards.buttons["Return"].tap() }
        tapVisible(app.buttons["doctor.save"], in: app)
        XCTAssertTrue(app.staticTexts["Doctor A"].waitForExistence(timeout: 15), "the invented resident is saved")
        selectSection(app, "monthlyInputs")
        XCTAssertTrue(app.staticTexts["inputs.monthTitle"].waitForExistence(timeout: 10))
    }

    @MainActor private func goToTab(_ app: XCUIApplication, _ id: String) {
        let menu = app.buttons["inputs.tabs.menu"]
        if menu.exists {
            // Menus expose the same live tab actions at accessibility sizes.
            for _ in 0..<8 where !menu.isHittable { app.swipeDown() }
            tapVisible(menu, in: app)
            // The open menu is a system popover: its items are already on
            // screen, and the shared scroll-clear drag lands inside the
            // popover and dismisses it (SE, iOS 26: correction −52). Tap
            // the item directly, once its open animation has settled.
            let item = app.buttons["inputs.tab.\(id)"]
            XCTAssertTrue(item.waitForExistence(timeout: 5), "the \(id) tab in the menu")
            waitForStableFrame(item)
            item.tap()
            return
        }
        let button = app.buttons["inputs.tab.\(id)"]
        XCTAssertTrue(button.waitForExistence(timeout: 5), "the \(id) tab")
        for _ in 0..<8 where !button.isHittable && button.frame.minY < 100 { app.swipeDown() }
        tapVisible(button, in: app)
    }

    /// iOS 26/27 compact pickers open a real calendar, not picker wheels.
    /// Selecting the previous month's first day guarantees a past deadline
    /// even on day one, without bypassing the app's DatePicker binding.
    @MainActor private func choosePastDate(_ app: XCUIApplication, identifier: String) {
        let picker = app.datePickers[identifier].firstMatch
        XCTAssertTrue(picker.waitForExistence(timeout: 5), "the date picker")
        tapVisible(picker, in: app)
        let previous = app.buttons["DatePicker.PreviousMonth"].firstMatch
        XCTAssertTrue(previous.waitForExistence(timeout: 5), "the platform calendar")
        previous.tap()
        let day = app.collectionViews.buttons.matching(NSPredicate(
            format: "label MATCHES %@", ".*, 1 [A-Za-z]+( [0-9]{4})?"
        )).firstMatch
        XCTAssertTrue(day.waitForExistence(timeout: 5), "the first day in the previous month")
        day.tap()
        // Dismiss the compact calendar by clicking the selected section
        // outside its popover, before navigating to another Inputs tab.
        if previous.exists { selectSection(app, "monthlyInputs") }
        pause(app)
    }

    /// Audit the real Estimated label clear of system glass, including at
    /// AX5. Stacking a row must not merely move its clipping out of view.
    @MainActor private func auditEstimatedHoliday(_ app: XCUIApplication, screenshot: String) throws {
        let estimated = app.staticTexts["Estimated"].firstMatch
        XCTAssertTrue(estimated.waitForExistence(timeout: 5), "the stored estimated Holiday label")
        let top = app.navigationBars.firstMatch.frame.maxY + 24
        let bottom = sectionBar(in: app).frame.minY - 40
        for _ in 0..<12 {
            waitForStableFrame(estimated)
            let frame = estimated.frame
            let clear = frame.minY >= top && frame.maxY <= bottom
            let correction = frame.midY - (top + bottom) / 2
            if clear && abs(correction) <= 24 { break }
            // Full swipes overshoot. Centre the label with a measured gutter
            // pan instead of stopping as soon as it barely clears tab glass.
            // As in the Slot-form helper, add back the pan's 10 pt dead zone.
            let distance = min(max(abs(correction) + 10, 44), (bottom - top) * 0.8)
            let startY = correction > 0 ? bottom - 8 : top + 8
            let origin = app.coordinate(withNormalizedOffset: .zero)
            print("INPUTS-ESTIMATED-PLACEMENT \(frame), band \(top)...\(bottom), correction \(correction)")
            origin.withOffset(CGVector(dx: 8, dy: startY)).press(
                forDuration: 0.1,
                thenDragTo: origin.withOffset(CGVector(dx: 8, dy: startY + (correction > 0 ? -distance : distance))),
                withVelocity: .slow, thenHoldForDuration: 0.1)
            waitForStableFrame(estimated)
            if estimated.frame == frame && clear { break } // the content's scroll limit
        }
        waitForSettledHolidayAudit(app, anchor: estimated)
        XCTAssertGreaterThanOrEqual(estimated.frame.minY, top, "Estimated is clear of navigation glass")
        XCTAssertLessThanOrEqual(estimated.frame.maxY, bottom, "Estimated is clear of tab glass")
        attachScreen(app, screenshot)
        try auditScreen(app)
    }

    /// Holiday audits change Dynamic Type while sampling. After the previous
    /// audit and our measured scroll, observe the final layout together instead
    /// of assuming that a single in-band anchor proves the reflow has finished.
    /// Saudi actions may be offscreen here; their frames still expose reflow.
    @MainActor private func waitForSettledHolidayAudit(_ app: XCUIApplication, anchor: XCUIElement) {
        let saudi = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'inputs.holidays.saudi.'"))
        var lastFrames: [CGRect] = []
        var matches = 0
        let settled = NSPredicate { _, _ in
            let actions = saudi.allElementsBoundByIndex
            guard !app.otherElements["inputs.holidays.form"].exists,
                  !app.keyboards.firstMatch.exists,
                  actions.count == 2, actions.allSatisfy({ $0.isEnabled }),
                  anchor.exists, anchor.isHittable else {
                lastFrames = []
                matches = 0
                return false
            }
            let nav = app.navigationBars.firstMatch.frame
            let bar = self.sectionBar(in: app).frame
            let frame = anchor.frame
            let frames = [nav, bar, frame] + actions.map(\.frame)
            guard frames.allSatisfy({ !$0.isEmpty && !$0.isNull && !$0.isInfinite }),
                  frame.minY >= nav.maxY + 24, frame.maxY <= bar.minY - 40 else {
                lastFrames = []
                matches = 0
                return false
            }
            matches = frames == lastFrames ? matches + 1 : 1
            lastFrames = frames
            return matches >= 3
        }
        XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: settled, object: nil)], timeout: 10), .completed,
                       "the Holiday anchor, Saudi actions and chrome must settle together before the audit")
        print("INPUTS-HOLIDAY-SETTLED \(anchor.identifier) frames \(lastFrames), consecutive polls \(matches)")
    }

    /// Approval refreshes the stored row asynchronously and independently
    /// removes the checking hint. Reset's existence alone does not prove that
    /// both updates and the following scroll have settled. Observe the final
    /// controls together across three predicate polls, without a blind delay.
    @MainActor private func waitForSettledApproval(_ app: XCUIApplication, reset: XCUIElement) {
        let add = app.buttons["inputs.requests.add"]
        let approved = app.staticTexts["Approved"].firstMatch
        let approve = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'inputs.requests.approve.'")).firstMatch
        var lastFrames: [CGRect] = []
        var matches = 0
        let settled = NSPredicate { _, _ in
            guard !app.otherElements["inputs.requests.form"].exists,
                  !app.otherElements["inputs.requests.dialog"].exists,
                  !app.staticTexts["inputs.requests.checking"].exists,
                  !approve.exists,
                  add.exists, add.isEnabled, add.isHittable,
                  reset.exists, reset.isEnabled, reset.isHittable,
                  approved.exists else {
                lastFrames = []
                matches = 0
                return false
            }
            let frames = [add.frame, reset.frame, approved.frame]
            guard frames.allSatisfy({ !$0.isEmpty && !$0.isNull && !$0.isInfinite }) else {
                lastFrames = []
                matches = 0
                return false
            }
            matches = frames == lastFrames ? matches + 1 : 1
            lastFrames = frames
            return matches >= 3
        }
        XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: settled, object: nil)], timeout: 10), .completed,
                       "approval's final enabled controls and status must settle before the audit")
    }

    @MainActor func testWalkTheFiveTabs() throws {
        XCUIDevice.shared.appearance = .light
        let app = XCUIApplication()
        app.launchArguments += ["-EvenrotaResetStore", "YES", "-EvenrotaAppearance", "light"]
        app.launch()
        openSaudiInputs(app)
        settle(app)
        attachScreen(app, "inputs-leave")

        let leaveCard = app.buttons["inputs.tab.leave"]
        XCTAssertTrue(leaveCard.waitForExistence(timeout: 10), "the overview loads real input categories")
        for category in ["leave", "requests", "preferences", "holidays", "deadlines"] {
            XCTAssertEqual(app.buttons.matching(identifier: "inputs.tab.\(category)").count, 1,
                           "each overview category keeps its own accessibility identifier")
        }
        XCTAssertTrue(leaveCard.label.contains("Entries: 0"), "the empty Leave summary is not invented")
        attachScreen(app, "inputs-overview-empty")
        try auditScreen(app)
        goToTab(app, "leave")

        // Leave: the add form opens on the month's own span, so a one-tap
        // save covers the whole month — over any resident's balance.
        tapVisible(app.buttons["inputs.leave.add"], in: app)
        XCTAssertTrue(app.otherElements["inputs.leave.form"].waitForExistence(timeout: 5), "the add form")
        // The live preview appears for a resident with entitlements (the
        // Saudi Preset's resident); an over-entitlement only warns.
        _ = app.otherElements["inputs.leave.preview"].waitForExistence(timeout: 5)
        let saveLeave = app.buttons["inputs.leave.save"]
        XCTAssertTrue(saveLeave.waitForExistence(timeout: 5))
        let scroll = app.descendants(matching: .any)["screen.monthlyInputs"].firstMatch
        let band = scroll.frame.intersection(auditClearBand(app))
        if saveLeave.frame.maxY > band.maxY - 8 {
            panContent(app, by: saveLeave.frame.midY - band.midY, within: band,
                       atX: band.minX + 8, settling: saveLeave)
        }
        tapVisible(saveLeave, in: app)
        XCTAssertTrue(app.buttons["inputs.leave.add"].waitForExistence(timeout: 5), "the form closes after the save")
        settle(app)
        try auditScreen(app)

        let overview = app.buttons["inputs.overview"]
        for _ in 0..<8 where !overview.isHittable { app.swipeDown() }
        tapVisible(overview, in: app)
        XCTAssertTrue(app.buttons["inputs.tab.leave"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.buttons["inputs.tab.leave"].label.contains("Entries: 1"), "the overview refreshes after a saved Leave")
        attachScreen(app, "inputs-overview-saved-leave")
        goToTab(app, "leave")

        // Balances sub-view: every resident and the entitlements editor.
        tapVisible(app.buttons["inputs.leave.sub.balances"], in: app)
        XCTAssertTrue(app.otherElements["inputs.balances"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.textFields["inputs.entitlement.annual"].waitForExistence(timeout: 5), "the entitlement field")
        settle(app)
        attachScreen(app, "inputs-balances")
        try auditScreen(app)
        tapVisible(app.buttons["inputs.leave.sub.leaves"], in: app)

        // Requests: add one, approve it (the fixture has no Slots, so
        // no candidate coverage can be removed), decline it, reset it.
        goToTab(app, "requests")
        XCTAssertTrue(app.staticTexts["inputs.requests.add"].waitForExistence(timeout: 5) || app.buttons["inputs.requests.add"].waitForExistence(timeout: 5))
        tapVisible(app.buttons["inputs.requests.add"], in: app)
        XCTAssertTrue(app.otherElements["inputs.requests.form"].waitForExistence(timeout: 5), "the request form")
        tapVisible(app.buttons["inputs.requests.save"], in: app)
        XCTAssertTrue(app.buttons["inputs.requests.add"].waitForExistence(timeout: 5), "the form closes")
        settle(app)
        attachScreen(app, "inputs-requests")
        try auditScreen(app)

        let approve = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'inputs.requests.approve.'")).firstMatch
        XCTAssertTrue(approve.waitForExistence(timeout: 5), "the month's request")
        tapVisible(approve, in: app)
        let reset = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'inputs.requests.reset.'")).firstMatch
        let anyway = app.buttons["inputs.requests.approveAnyway"]
        let resolved = NSPredicate { _, _ in reset.exists || anyway.exists }
        XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: resolved, object: nil)], timeout: 10), .completed,
                       "the approval check finishes")
        if anyway.exists { tapVisible(anyway, in: app) }
        XCTAssertTrue(reset.waitForExistence(timeout: 10), "the approved request can be reset")
        // Bring the approved row clear of system glass and audit the status
        // token itself, rather than only the earlier pending row.
        let navigation = app.buttons["inputs.tabs.menu"]
        let approved = app.staticTexts["Approved"].firstMatch
        XCTAssertTrue(approved.waitForExistence(timeout: 5))
        func approvalBand() -> CGRect {
            let band = auditClearBand(app).intersection(scroll.frame)
            let sections = sectionBar(in: app)
            let bottom = sections.exists ? min(band.maxY, sections.frame.minY) : band.maxY
            return CGRect(x: band.minX, y: band.minY, width: band.width, height: bottom - band.minY)
        }
        func approvalControls() -> CGRect { navigation.frame.union(approved.frame).union(reset.frame) }
        for _ in 0..<4 {
            let clear = approvalBand()
            let content = approvalControls()
            XCTAssertLessThanOrEqual(content.height, clear.height, "the approval controls fit clear of the audit chrome")
            if clear.contains(content) { break }
            panContent(app, by: content.midY - clear.midY, within: clear, atX: clear.minX + 8, settling: reset)
        }
        waitForSettledApproval(app, reset: reset)
        attachScreen(app, "inputs-requests-approved")
        XCTAssertTrue(navigation.exists, "the category menu stays in the tree while scrolled")
        XCTAssertFalse(navigation.label.isEmpty, "the category menu retains its VoiceOver name while scrolled")
        let tree = XCTAttachment(string: app.debugDescription)
        tree.name = "inputs-approved-audit-tree"
        tree.lifetime = .keepAlways
        add(tree)
        let finalBand = approvalBand()
        let finalControls = approvalControls()
        XCTAssertTrue(finalBand.contains(finalControls),
                      "the category menu, Approved badge and Reset must all clear the audit chrome: \(finalControls) in \(finalBand)")
        try auditScreen(app)
        // Approved rows offer Reset, not Decline. Return to pending first,
        // then exercise Decline and Reset through their real row actions.
        tapVisible(reset, in: app)
        let decline = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'inputs.requests.decline.'")).firstMatch
        XCTAssertTrue(decline.waitForExistence(timeout: 10), "reset returns to pending")
        tapVisible(decline, in: app)
        XCTAssertTrue(reset.waitForExistence(timeout: 10), "the declined request can be reset")
        tapVisible(reset, in: app)

        // Preferences: add one of each shape through the kind picker.
        goToTab(app, "preferences")
        tapVisible(app.buttons["inputs.preferences.add"], in: app)
        XCTAssertTrue(app.otherElements["inputs.preferences.form"].waitForExistence(timeout: 5))
        choosePastDate(app, identifier: "inputs.preferences.form.date")
        tapVisible(app.buttons["inputs.preferences.save"], in: app)
        XCTAssertTrue(app.buttons["inputs.preferences.add"].waitForExistence(timeout: 5))
        settle(app)
        attachScreen(app, "inputs-preferences")
        try auditScreen(app)

        // Holidays: the Saudi buttons fill the year (idempotent), and an
        // estimated Holiday edits by index.
        goToTab(app, "holidays")
        let saudi = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'inputs.holidays.saudi.'")).firstMatch
        XCTAssertTrue(saudi.waitForExistence(timeout: 5), "the Saudi Preset button")
        tapVisible(saudi, in: app)
        // Saudi rows are stored Founding Day, National Day, then the
        // estimated Eids. Edit the first Eid by its real stored index.
        let edit = app.buttons["inputs.holidays.edit.2"]
        XCTAssertTrue(edit.waitForExistence(timeout: 10), "the year's holidays")
        tapVisible(edit, in: app)
        XCTAssertTrue(app.otherElements["inputs.holidays.form"].waitForExistence(timeout: 5))
        tapVisible(app.buttons["inputs.holidays.save"], in: app)
        XCTAssertTrue(app.buttons["inputs.holidays.add"].waitForExistence(timeout: 5), "the edit saved")
        settle(app)
        attachScreen(app, "inputs-holidays")
        try auditScreen(app)
        try auditEstimatedHoliday(app, screenshot: "inputs-holidays-estimated")
        let dates = app.staticTexts["inputs.holidays.dates.2"]
        XCTAssertTrue(dates.waitForExistence(timeout: 5), "the complete Eid date range")
        let dateRangeLabel = dates.label
        let normalDateHeight = dates.frame.height
        XCTAssertGreaterThan(normalDateHeight, 0)

        // Deadlines: set both, clear both, save the cap 0.
        goToTab(app, "deadlines")
        // SwiftUI may flatten the card into the enclosing inputs.card
        // accessibility container. Require the actual complete editor.
        XCTAssertTrue(app.datePickers["inputs.deadline.requestDeadline"].waitForExistence(timeout: 5), "the request deadline editor")
        XCTAssertTrue(app.datePickers["inputs.deadline.dueDate"].exists, "the due date editor")
        XCTAssertTrue(app.textFields["inputs.deadlines.cap"].exists, "the request cap editor")
        for field in ["requestDeadline", "dueDate"] {
            choosePastDate(app, identifier: "inputs.deadline.\(field)")
            let clear = app.buttons["inputs.deadline.\(field).clear"]
            XCTAssertTrue(clear.isEnabled, "the selected deadline is stored")
            tapVisible(clear, in: app)
            let cleared = NSPredicate(format: "exists == false")
            XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: cleared, object: clear)], timeout: 5), .completed,
                           "clearing removes the deadline")
        }
        let cap = app.textFields["inputs.deadlines.cap"]
        XCTAssertTrue(cap.waitForExistence(timeout: 5))
        tapVisible(cap, in: app)
        cap.tap(withNumberOfTaps: 3, numberOfTouches: 1)
        let previousCap = cap.value as? String ?? ""
        let delete = app.keyboards.keys.matching(NSPredicate(format: "label ==[c] %@", "delete")).firstMatch
        XCTAssertTrue(delete.waitForExistence(timeout: 5), "the real keyboard delete key")
        for _ in previousCap { delete.tap() }
        cap.typeText("0")
        XCTAssertEqual(cap.value as? String, "0", "the field contains zero, not an appended digit")
        app.buttons["setup.keyboard.done"].firstMatch.tap()
        settle(app)
        attachScreen(app, "inputs-deadlines")
        try auditScreen(app)

        // Reuse the persisted Saudi fixture, so the largest-size Holiday
        // audit contains real Estimated rows, not the empty Generic sample.
        app.terminate()
        XCUIDevice.shared.appearance = .dark
        defer { XCUIDevice.shared.appearance = .light }
        let dark = XCUIApplication()
        dark.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL", "-EvenrotaAppearance", "dark"]
        dark.launch()
        selectSection(dark, "monthlyInputs")
        XCTAssertTrue(dark.staticTexts["inputs.monthTitle"].waitForExistence(timeout: 10))
        goToTab(dark, "holidays")
        try auditEstimatedHoliday(dark, screenshot: "inputs-holidays-estimated-dark-ax5")
        let largeDates = dark.staticTexts["inputs.holidays.dates.2"]
        XCTAssertTrue(largeDates.waitForExistence(timeout: 5), "the same saved range at AX5")
        XCTAssertEqual(largeDates.label, dateRangeLabel, "both dates and the separator survive AX5")
        XCTAssertEqual(dark.staticTexts.matching(identifier: "inputs.holidays.dates.2").count, 1,
                       "one date range is exposed, with no alternate layout copy")
        XCTAssertGreaterThan(largeDates.frame.height, normalDateHeight * 1.5,
                             "the date range grows with Dynamic Type, rather than merely passing an audit")
        XCTAssertLessThanOrEqual(largeDates.frame.width, dark.windows.firstMatch.frame.width - 64,
                                "AX5 wraps inside the existing card gutters")
        let holidayScroll = dark.descendants(matching: .any)["screen.monthlyInputs"].firstMatch
        func holidayBand() -> CGRect {
            let band = auditClearBand(dark).intersection(holidayScroll.frame)
            let bottom = min(band.maxY, sectionBar(in: dark).frame.minY - AuditChrome.barGlass)
            return CGRect(x: band.minX, y: band.minY, width: band.width, height: bottom - band.minY)
        }
        let initialDateBand = holidayBand()
        let visibleTop = initialDateBand.minY
        let visibleBottom = initialDateBand.maxY
        XCTAssertLessThanOrEqual(largeDates.frame.height, visibleBottom - visibleTop,
                                "the complete AX5 range fits the clear band on both phones")
        print("INPUTS-DATE-PLACEMENT before \(largeDates.frame), band \(visibleTop)...\(visibleBottom)")
        for _ in 0..<24 {
            let frame = largeDates.frame
            if frame.minY >= visibleTop && frame.maxY <= visibleBottom { break }
            // Whole-screen swipes overshoot the SE's clear band. Drag from
            // the list's side gutter, inside the band, never from sheet chrome.
            // Re-measure after each slow, held drag and bound it by the
            // remaining distance, with no inertial fling.
            // A step may cover most of the band: the range can start ~1900 pt
            // below it at AX5 (planner, round 5: 12 × 96 pt fell short).
            // Keep the range above the glass without pulling the next row
            // partway under the section bar on compact screens.
            let inset = min(16, (initialDateBand.height - frame.height) / 2)
            let remaining = visibleBottom - inset - frame.maxY
            let distance = min(abs(remaining), (visibleBottom - visibleTop) * 0.8)
            let direction: CGFloat = remaining > 0 ? 1 : -1
            let start = dark.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(
                dx: dark.windows.firstMatch.frame.minX + 24,
                dy: direction > 0 ? visibleTop + 8 : visibleBottom - 8
            ))
            let end = start.withOffset(CGVector(dx: 0, dy: direction * distance))
            start.press(forDuration: 0.1, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 0.2)
            pause(dark)
        }
        XCTAssertGreaterThanOrEqual(largeDates.frame.minY, visibleTop, "the complete AX5 range is clear of navigation glass")
        XCTAssertLessThanOrEqual(largeDates.frame.maxY, visibleBottom, "the complete AX5 range is clear of tab glass")
        waitForSettledHolidayAudit(dark, anchor: largeDates)
        attachScreen(dark, "inputs-holidays-dates-dark-ax5")
        let dateFrame = largeDates.frame
        let dateBand = holidayBand()
        print("INPUTS-DATE-SCALING normal \(normalDateHeight), AX5 \(dateFrame), band \(dateBand), label \(largeDates.label)")
        XCTAssertTrue(dateBand.contains(dateFrame), "the complete AX5 range stays clear for its audit")
        // Layout audits can scroll before contrast callbacks resolve their frames.
        try auditScreen(dark, auditTypes: .contrast)
        let dateFrameAfterContrast = largeDates.frame
        print("INPUTS-DATE-AFTER-CONTRAST \(dateFrameAfterContrast)")
        XCTAssertEqual(dateFrameAfterContrast, dateFrame, "contrast sampling must keep the complete AX5 range in place")
        try auditScreen(dark, auditTypes: XCUIAccessibilityAuditType.all.subtracting(.contrast))

        let explanation = dark.staticTexts.matching(NSPredicate(
            format: "label BEGINSWITH %@", "Holidays are department-wide"
        )).firstMatch
        XCTAssertTrue(explanation.waitForExistence(timeout: 5))
        if explanation.frame.height <= holidayBand().height {
            for _ in 0..<6 {
                let band = holidayBand()
                let frame = explanation.frame
                if band.contains(frame) { break }
                panContent(dark, by: frame.midY - band.midY, within: band,
                           atX: band.minX + 8, settling: explanation)
            }
            waitForSettledHolidayAudit(dark, anchor: explanation)
            attachScreen(dark, "inputs-holidays-explanation-dark-ax5")
            let band = holidayBand()
            let frame = explanation.frame
            print("INPUTS-HOLIDAY-EXPLANATION frame \(frame), band \(band)")
            XCTAssertTrue(band.contains(frame), "the complete Holiday explanation clears the audit chrome")
            try auditScreen(dark, auditTypes: .contrast)
            let explanationFrameAfterContrast = explanation.frame
            print("INPUTS-HOLIDAY-EXPLANATION-AFTER-CONTRAST \(explanationFrameAfterContrast)")
            XCTAssertEqual(explanationFrameAfterContrast, frame, "contrast sampling must keep the complete explanation in place")
            try auditScreen(dark, auditTypes: XCUIAccessibilityAuditType.all.subtracting(.contrast))
        }
    }

    /// The late-add gate: after the Request Deadline, the passed message and
    /// the confirmation tick that enables Save.
    @MainActor func testLateAddPastTheRequestDeadline() throws {
        XCUIDevice.shared.appearance = .light
        let app = XCUIApplication()
        app.launchArguments += ["-EvenrotaResetStore", "YES", "-EvenrotaAppearance", "light"]
        app.launch()
        openInputs(app)
        goToTab(app, "deadlines")
        choosePastDate(app, identifier: "inputs.deadline.requestDeadline")
        goToTab(app, "requests")
        tapVisible(app.buttons["inputs.requests.add"], in: app)
        XCTAssertTrue(app.staticTexts["inputs.requests.form"].waitForExistence(timeout: 5) || app.otherElements["inputs.requests.form"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'has passed'")).firstMatch.waitForExistence(timeout: 5), "the passed message")
        let save = app.buttons["inputs.requests.save"]
        XCTAssertFalse(save.isEnabled, "Save is disabled until the tick")
        let confirmation = app.switches["inputs.requests.form.late"]
        XCTAssertTrue(confirmation.waitForExistence(timeout: 5), "the native late-add confirmation")
        XCTAssertEqual(confirmation.value as? String, "0", "confirmation starts off")
        // The identifier belongs to the whole labelled row. Its centre is
        // not the switch on iOS 26/27; tap the native switch itself.
        for _ in 0..<8 where !confirmation.isHittable { app.swipeUp() }
        let toggle = confirmation.switches.firstMatch
        XCTAssertTrue(toggle.waitForExistence(timeout: 5), "the switch inside the labelled row")
        toggle.tap()
        pause(app)
        XCTAssertEqual(confirmation.value as? String, "1", "the actual confirmation switch is on")
        XCTAssertTrue(save.isEnabled, "the tick enables Save")
        tapVisible(save, in: app)
        XCTAssertTrue(app.buttons["inputs.requests.add"].waitForExistence(timeout: 5), "the late request saved")
    }

    /// A check cancelled mid-flight: Approve tapped, the tab left before the
    /// check returns, back again — nothing crashes and the row is consistent.
    @MainActor func testApproveCheckCancelledByNavigation() throws {
        XCUIDevice.shared.appearance = .light
        let app = XCUIApplication()
        app.launchArguments += ["-EvenrotaResetStore", "YES", "-EvenrotaInputsHoldApproval", "YES", "-EvenrotaAppearance", "light"]
        app.launch()
        openInputs(app)
        goToTab(app, "requests")
        tapVisible(app.buttons["inputs.requests.add"], in: app)
        tapVisible(app.buttons["inputs.requests.save"], in: app)
        let approve = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'inputs.requests.approve.'")).firstMatch
        XCTAssertTrue(approve.waitForExistence(timeout: 5))
        tapVisible(approve, in: app)
        let checking = app.staticTexts["inputs.requests.checking"]
        XCTAssertTrue(checking.waitForExistence(timeout: 5), "the real approval check is held in flight")
        let decline = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'inputs.requests.decline.'")).firstMatch
        XCTAssertFalse(decline.isEnabled, "the checked row is disabled until the check finishes or is cancelled")
        goToTab(app, "leave")
        goToTab(app, "requests")
        // The walk ends on a consistent screen: the row is still there and
        // its actions still work.
        XCTAssertTrue(decline.waitForExistence(timeout: 10), "the cancelled check keeps the request pending")
        XCTAssertTrue(decline.isEnabled, "navigation releases the checked row")
        XCTAssertFalse(checking.exists, "no abandoned check remains")
        tapVisible(decline, in: app)
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'inputs.requests.reset.'")).firstMatch.waitForExistence(timeout: 10),
                      "a real action still saves after cancellation")
        settle(app)
        try auditScreen(app)
    }

    /// Dark mode at the largest accessibility text size, every tab audited.
    @MainActor func testDarkModeAX5EveryTab() throws {
        XCUIDevice.shared.appearance = .dark
        defer { XCUIDevice.shared.appearance = .light }
        let app = XCUIApplication()
        app.launchArguments += ["-EvenrotaResetStore", "YES", "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL", "-EvenrotaAppearance", "dark"]
        app.launch()
        openInputs(app)
        let month = app.staticTexts["inputs.monthTitle"]
        let previous = app.buttons["inputs.month.prev"]
        let next = app.buttons["inputs.month.next"]
        XCTAssertTrue(previous.exists && next.exists)
        XCTAssertLessThan(month.frame.maxY, min(previous.frame.minY, next.frame.minY),
                          "The month gets the full card width above the arrows at accessibility sizes")
        for tab in ["leave", "requests", "preferences", "holidays", "deadlines"] {
            goToTab(app, tab)
            settle(app)
            if tab == "leave" {
                // Both custom subview controls keep one named, locatable
                // accessibility node after the native tab menu closes.
                for (id, label) in [("leaves", "Leaves"), ("balances", "Balances")] {
                    let buttons = app.buttons.matching(identifier: "inputs.leave.sub.\(id)")
                    XCTAssertEqual(buttons.count, 1, "one accessible \(label) control")
                    let button = buttons.firstMatch
                    XCTAssertEqual(button.label, label, "the complete subview name")
                    let frame = button.frame
                    XCTAssertTrue(frame.origin.x.isFinite && frame.origin.y.isFinite
                                  && frame.width.isFinite && frame.height.isFinite
                                  && !frame.isEmpty, "\(label) has a finite, nonempty accessibility frame: \(frame)")
                }
            }
            if tab == "holidays" {
                let menu = app.buttons["inputs.tabs.menu"]
                XCTAssertEqual(menu.label, "Holidays")
                let title = menu.staticTexts["Holidays"].firstMatch
                XCTAssertTrue(title.exists)
                XCTAssertTrue(menu.frame.insetBy(dx: 1, dy: 1).contains(title.frame),
                              "the title frame stays within the fill without shrinking the menu target")
            }
            attachScreen(app, "inputs-\(tab)-dark-ax5")
            try auditScreen(app)
        }
    }

    /// Right to left: the month arrows mirror.
    @MainActor func testRightToLeftMirroring() throws {
        XCUIDevice.shared.appearance = .light
        let app = XCUIApplication()
        app.launchArguments += ["-EvenrotaResetStore", "YES", "-AppleTextDirection", "YES", "-NSForceRightToLeftWritingDirection", "YES", "-EvenrotaAppearance", "light"]
        app.launch()
        openInputs(app)
        let prev = app.buttons["inputs.month.prev"]
        let next = app.buttons["inputs.month.next"]
        XCTAssertTrue(prev.waitForExistence(timeout: 5) && next.exists, "the month arrows")
        XCTAssertGreaterThan(prev.frame.midX, next.frame.midX, "previous sits trailing in RTL")
        goToTab(app, "deadlines")
        settle(app)
        attachScreen(app, "inputs-rtl")
        try auditScreen(app)
    }
}

/// Taps only when the element is on screen, scrolling it into view first.
@MainActor private func tapVisible(_ element: XCUIElement, in app: XCUIApplication) {
    for _ in 0..<8 where !element.isHittable { app.swipeUp() }
    XCTAssertTrue(element.waitForExistence(timeout: 5), "\(element) exists")
    element.tap()
}
