import XCTest
import PDFKit
import CryptoKit
import Vision

final class ProductAcceptanceUITests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    @MainActor func testBrandScreensAndSheetsInLightMode() throws {
        try walkBrandScreens(appearance: "light")
    }

    @MainActor func testBrandScreensAndSheetsInDarkMode() throws {
        try walkBrandScreens(appearance: "dark")
    }

    /// Captures real native surfaces for visual review; screenshots are not an accessibility verdict.
    @MainActor private func walkBrandScreens(appearance: String) throws {
        let app = try launchFixture(arguments: ["-EvenrotaAppearance", appearance])
        defer { app.terminate() }
        let original = try savedMonth() as NSDictionary
        let originalDraft = try savedMonth(month: "2026-04") as NSDictionary
        captureBrand(app, "rota", appearance, app.staticTexts["rota.monthTitle"])
        openCell(app, date: "2026-05-01", slot: "junior")
        captureBrand(app, "call-sheet", appearance, app.buttons["rota.close"])
        tapVisible(app.buttons["rota.close"], in: app)

        tapVisible(app.buttons["rota.fairness"], in: app)
        captureBrand(app, "fairness", appearance, app.staticTexts["insights.month.value"])
        let doctorHeading = app.staticTexts["fairness.doctor.junior-1.heading"]
        revealAcceptanceElement(doctorHeading, in: app, screen: "screen.fairness")
        XCTAssertTrue(positionInsightsElementFullyVisible(doctorHeading, in: app, screen: "screen.fairness"))
        captureBrand(app, "fairness-details", appearance, doctorHeading)
        tapVisible(app.buttons["insights.rota"], in: app)
        tapVisible(app.buttons["rota.compare"], in: app)
        captureBrand(app, "compare", appearance, app.buttons["compare.generate"])
        tapVisible(app.buttons["insights.rota"], in: app)

        tapVisible(app.buttons["rota.export"], in: app)
        captureBrand(app, "export-sheet", appearance, app.buttons["rota.export.prepare"])
        try auditBrandNavigation(app)
        tapVisible(app.buttons["rota.export.close"], in: app)
        tapVisible(app.buttons["rota.publication.history"], in: app)
        captureBrand(app, "history-sheet", appearance, app.buttons["rota.revision.0"])
        tapVisible(app.buttons["rota.publication.close"], in: app)
        try navigateAcceptanceMonth(app, month: "2026-04")
        tapVisible(app.buttons["rota.publication.review"], in: app)
        captureBrand(app, "publish-sheet", appearance, app.buttons["rota.publication.confirm"])
        let note = app.descendants(matching: .any)["rota.publication.note"].firstMatch
        XCTAssertTrue(scrollClearForTap(note, in: app))
        try auditBrandFieldContrast(app, fields: [note])
        tapVisible(app.buttons["rota.publication.close"], in: app)

        selectAcceptanceSection("home", title: "Home", in: app)
        captureBrand(app, "home", appearance, app.staticTexts["home.monthTitle"])
        selectAcceptanceSection("setup", title: "Setup", in: app)
        captureBrand(app, "setup", appearance, app.staticTexts["setup.departmentName"])
        for step in ["department", "people", "residents", "slots", "rules", "opening"] {
            goToStep(app, step)
            captureBrand(app, "setup-\(step)", appearance, app.staticTexts["setup.stepTitle"])
            if step == "department" {
                try auditBrandNavigation(app, requiresBack: true)
            }
            if step == "people" {
                tapVisible(app.buttons["setup.doctor.add"], in: app)
                captureBrand(app, "doctor-sheet", appearance, app.textFields["doctor.name"])
                try auditBrandFieldContrast(app, fields: [app.textFields["doctor.name"]])
                tapVisible(app.buttons["doctor.cancel"], in: app)
                tapVisible(app.buttons["setup.importDoctors"], in: app)
                captureBrand(app, "doctor-import-sheet", appearance, app.buttons["import.file"])
                tapVisible(app.buttons["import.cancel"], in: app)
            }
            if step == "slots" {
                tapVisible(app.buttons["setup.slots.add"], in: app)
                captureBrand(app, "slot-sheet", appearance, app.textFields["setup.slot.name"])
                try auditBrandFieldContrast(app, fields: [app.textFields["setup.slot.name"]])
                tapVisible(app.buttons["setup.slot.cancel"], in: app)
            }
        }
        selectAcceptanceSection("monthlyInputs", title: "Monthly Inputs", in: app)
        captureBrand(app, "inputs", appearance, app.staticTexts["inputs.monthTitle"])
        for tab in ["leave", "requests", "preferences", "holidays"] {
            if app.buttons["inputs.tabs.menu"].exists {
                tapVisible(app.buttons["inputs.tabs.menu"], in: app)
                waitForStableFrame(app.buttons["inputs.tab.\(tab)"])
                app.buttons["inputs.tab.\(tab)"].tap()
            } else {
                tapVisible(app.buttons["inputs.tab.\(tab)"], in: app)
            }
            captureBrand(app, "inputs-\(tab)", appearance, app.buttons["inputs.\(tab).add"])
        }
        tapVisible(app.buttons["inputs.tabs.menu"], in: app)
        waitForStableFrame(app.buttons["inputs.tab.deadlines"])
        app.buttons["inputs.tab.deadlines"].tap()
        captureBrand(app, "inputs-deadlines", appearance, app.staticTexts["inputs.deadlines.heading"])
        if app.buttons["navigation.settings"].exists {
            selectAcceptanceSection("settings", title: "Settings", in: app)
        } else {
            openSettings(app)
        }
        captureBrand(app, "settings", appearance, app.buttons["backup.export"])
        try auditBrandNavigation(app, requiresBack: true)
        tapVisible(app.buttons["settings.importRota"], in: app)
        captureBrand(app, "rota-import-sheet", appearance, app.buttons["import.file"])
        tapVisible(app.buttons["import.cancel"], in: app)
        XCTAssertTrue(waitForLabel(app.staticTexts["save.status"].firstMatch, "All changes saved"))
        XCTAssertEqual(try savedMonth() as NSDictionary, original)
        XCTAssertEqual(try savedMonth(month: "2026-04") as NSDictionary, originalDraft)
    }

    @MainActor private func auditBrandFieldContrast(_ app: XCUIApplication, fields: [XCUIElement]) throws {
        let frames = fields.map { field in
            XCTAssertTrue(field.waitForExistence(timeout: 5))
            waitForStableFrame(field)
            XCTAssertTrue(field.isHittable)
            XCTAssertTrue(AuditContrast.isFullyInWindow(field.frame, window: app.windows.firstMatch.frame))
            return field.frame
        }
        try app.performAccessibilityAudit(for: .contrast) { issue in
            guard let element = issue.element else { return false }
            let target = element.frame
            guard !target.isNull, !target.isInfinite, !target.isEmpty else { return false }
            return !frames.contains { $0.intersects(target) }
        }
        XCTAssertEqual(fields.map(\.frame), frames, "Empty fields must stay visible during the contrast audit")
    }

    @MainActor private func captureBrand(_ app: XCUIApplication, _ screen: String, _ appearance: String,
                                        _ anchor: XCUIElement) {
        XCTAssertTrue(anchor.waitForExistence(timeout: 20), "Expected \(screen) before capturing it")
        XCTAssertTrue(scrollClearForTap(anchor, in: app), "The \(screen) anchor must be visible")
        waitForStableFrame(anchor)
        attachScreen(app, "brand-\(appearance)-\(screen)")
    }

    /// Check chrome directly: the content audit intentionally excludes the navigation-bar region.
    @MainActor private func auditBrandNavigation(_ app: XCUIApplication, requiresBack: Bool = false) throws {
        let navigation = app.navigationBars.firstMatch
        XCTAssertTrue(navigation.waitForExistence(timeout: 5))
        waitForStableFrame(navigation)
        let frame = navigation.frame
        XCTAssertFalse(frame.isEmpty)
        XCTAssertTrue(AuditContrast.isFullyInWindow(frame, window: app.windows.firstMatch.frame))
        if requiresBack {
            let back = navigation.buttons["BackButton"].firstMatch
            XCTAssertTrue(back.waitForExistence(timeout: 5))
            XCTAssertTrue(back.isHittable)
            XCTAssertTrue(frame.contains(back.frame))
        }
        try app.performAccessibilityAudit(for: .contrast) { issue in
            guard let element = issue.element else { return false }
            let target = element.frame
            guard !target.isNull, !target.isInfinite, !target.isEmpty else { return false }
            // Only wholly disjoint content is outside this focused chrome check.
            return !frame.intersects(target)
        }
        XCTAssertEqual(navigation.frame, frame, "Navigation must remain stable during the contrast audit")
    }

    @MainActor func testInvalidBackupLeavesAcceptanceStateUnchanged() throws {
        let app = try launchFixture()
        let original = try Data(contentsOf: AppStoreFile.url())
        let storage = try LocalFiles.folder()
        let name = "acceptance-invalid-\(UUID().uuidString).json"
        try Data(#"{"app":"not-evenrota","schemaVersion":2,"state":{}}"#.utf8)
            .write(to: storage.appending(path: name), options: .withoutOverwriting)
        openSettings(app)
        tapVisible(app.buttons["backup.restore"], in: app)
        try pick(name, in: app)
        XCTAssertTrue(app.staticTexts["restore.error"].waitForExistence(timeout: 15))
        XCTAssertEqual(app.staticTexts["restore.error"].label,
                       "Could not restore this file: This file is not an Evenrota backup.")
        XCTAssertFalse(app.alerts["Restore from backup?"].exists)
        XCTAssertEqual(try Data(contentsOf: AppStoreFile.url()), original)
        attachScreen(app, "acceptance-invalid-backup-refused")
    }

    @MainActor func testProductScreensAtLargestTextDarkAndRTL() throws {
        let app = try launchFixture(arguments: [
            "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL",
            "-EvenrotaAppearance", "dark", "-AppleTextDirection", "YES",
            "-NSForceRightToLeftWritingDirection", "YES", "-EvenrotaForceRTL", "YES",
        ])
        let original = try savedMonth() as NSDictionary
        tapVisible(app.buttons["rota.fairness"], in: app)
        revealAcceptanceElement(app.otherElements["fairness.doctor.junior-1"], in: app, screen: "screen.fairness")
        XCTAssertTrue(app.otherElements["fairness.doctor.junior-1"].waitForExistence(timeout: 20))
        attachScreen(app, "acceptance-fairness-dark-AX5-RTL")
        try auditScreen(app)
        XCTAssertTrue(app.buttons["insights.rota"].isHittable, "Return to Rota must stay available at largest text")
        XCTAssertFalse(app.scrollViews["screen.fairness"].buttons["insights.rota"].exists)
        revealAcceptanceElement(app.buttons["insights.rota"], in: app, screen: "screen.fairness")
        tapVisible(app.buttons["insights.rota"], in: app)
        tapVisible(app.buttons["rota.compare"], in: app)
        revealAcceptanceElement(app.buttons["compare.generate"], in: app, screen: "screen.compare")
        XCTAssertTrue(app.buttons["compare.generate"].waitForExistence(timeout: 20))
        attachScreen(app, "acceptance-compare-dark-AX5-RTL")
        try auditScreen(app)
        revealAcceptanceElement(app.buttons["insights.rota"], in: app, screen: "screen.compare")
        tapVisible(app.buttons["insights.rota"], in: app)
        tapVisible(app.buttons["rota.export"], in: app)
        XCTAssertTrue(app.buttons["rota.export.prepare"].waitForExistence(timeout: 15))
        attachScreen(app, "acceptance-export-dark-AX5-RTL")
        try auditScreen(app)
        tapVisible(app.buttons["rota.export.close"], in: app)
        try navigateAcceptanceMonth(app, month: "2026-04")
        let draft = try savedMonth(month: "2026-04") as NSDictionary
        tapVisible(app.buttons["rota.publication.review"], in: app)
        XCTAssertTrue(app.buttons["rota.publication.confirm"].waitForExistence(timeout: 15))
        attachScreen(app, "acceptance-publish-dark-AX5-RTL")
        try auditScreen(app)
        tapVisible(app.buttons["rota.publication.close"], in: app)
        openSettings(app)
        XCTAssertTrue(waitForLabel(app.staticTexts["save.status"].firstMatch, "All changes saved"))
        XCTAssertEqual(try savedMonth() as NSDictionary, original)
        XCTAssertEqual(try savedMonth(month: "2026-04") as NSDictionary, draft)
    }

    @MainActor func testPublishLongNoteContrast() throws {
        try auditPublishLongNote(category: "UICTContentSizeCategoryL")
    }

    @MainActor func testPublishLongNoteContrastAtLargestText() throws {
        try auditPublishLongNote(category: "UICTContentSizeCategoryAccessibilityXXXL")
    }

    @MainActor func testPublishEmptyNoteContrastAtLargestText() throws {
        try auditPublishLongNote(category: "UICTContentSizeCategoryAccessibilityXXXL", enterNote: false)
    }

    @MainActor private func auditPublishLongNote(category: String, enterNote: Bool = true) throws {
        let app = try launchFixture(arguments: [
            "-UIPreferredContentSizeCategoryName", category, "-EvenrotaAppearance", "light",
        ])
        defer { app.terminate() }
        tapVisible(app.buttons["rota.makeChanges"], in: app)
        openCell(app, date: "2026-05-01", slot: "junior")
        tapVisible(app.buttons["rota.replace.2026-05-01.junior.junior-1"], in: app)
        tapVisible(app.buttons["rota.candidate.junior-3"], in: app)
        tapVisible(app.buttons["rota.apply"], in: app)
        XCTAssertTrue(app.buttons["rota.replace.2026-05-01.junior.junior-3"].waitForExistence(timeout: 15))
        tapVisible(app.buttons["rota.close"], in: app)
        tapVisible(app.buttons["rota.publication.review"], in: app)
        XCTAssertTrue(app.buttons["rota.publication.confirm"].waitForExistence(timeout: 15))
        let original = try savedMonth() as NSDictionary
        let note = app.textFields["rota.publication.note"]
        XCTAssertTrue(scrollClearForTap(note, in: app))
        waitForStableFrame(note)
        let emptyHeight = note.frame.height
        let label = app.staticTexts["rota.publication.noteLabel"]
        let confirm = app.buttons["rota.publication.confirm"]
        let emptyGap = confirm.frame.minY - label.frame.minY
        func captureGeometry(_ stage: String) {
            func frame(_ element: XCUIElement) -> CGRect { element.exists ? element.frame : .null }
            print("PUBLISH-USER-GEOMETRY \(stage) \(category) note \(frame(note)), label \(frame(label)), confirm \(frame(confirm)), refresh \(frame(app.buttons["rota.publication.refresh"])), keyboard \(app.keyboards.firstMatch.exists)")
            let hierarchy = XCTAttachment(string: app.debugDescription)
            hierarchy.name = "publish-user-\(stage)-\(category)-hierarchy"
            hierarchy.lifetime = .keepAlways
            add(hierarchy)
            attachScreen(app, "publish-user-\(stage)-\(category)")
        }
        captureGeometry("empty")
        let text = "Cover checked.\nTeam informed.\nReview complete."
        if enterNote {
            note.tap()
            note.typeText(text)
            XCTAssertEqual(note.value as? String, text)
            waitForStableFrame(note)
            captureGeometry("typed")
            // Relative sibling positions cancel scrolling and do not use the keyboard-clipped editor frame.
            let typedGap = confirm.frame.minY - label.frame.minY
            print("PUBLISH-USER-NOTE-SPAN empty \(emptyGap), typed \(typedGap), emptyEditorHeight \(emptyHeight)")
            XCTAssertGreaterThan(typedGap, emptyGap, "Typing must expand the note's layout before any audit")
            let done = app.buttons["setup.keyboard.done"]
            XCTAssertTrue(done.waitForExistence(timeout: 5))
            XCTAssertEqual(app.buttons.matching(identifier: "setup.keyboard.done").count, 1)
            XCTAssertTrue(done.isHittable)
            done.tap()
            XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 5))
            XCTAssertEqual(note.value as? String, text, "Dismissing the keyboard must retain the complete note")
            XCTAssertEqual(try savedMonth() as NSDictionary, original, "Dismissing the keyboard must not publish")
            waitForStableFrame(note)
            captureGeometry("keyboard-dismissed")
        } else {
            XCTAssertGreaterThanOrEqual(emptyHeight, 64, "Largest text must reach the expanded empty-note state before any audit")
        }
        for identifier in ["rota.publication.confirm", "rota.publication.refresh"] {
            let button = app.buttons[identifier]
            for _ in 0..<8 {
                guard button.exists else { break }
                waitForStableFrame(button)
                let window = app.windows.firstMatch.frame
                let top = (app.navigationBars.allElementsBoundByIndex.map { $0.frame.maxY }.max() ?? window.minY)
                    + AuditChrome.navigationRamp
                let keyboard = app.keyboards.firstMatch
                let bottom = keyboard.exists ? keyboard.frame.minY : window.maxY - AuditChrome.homeIndicator
                let clear = CGRect(x: window.minX, y: top, width: window.width, height: bottom - top)
                if clear.contains(button.frame) && button.isHittable { break }
                let offset = button.frame.midY - clear.midY
                let scroll = app.scrollViews.containing(.any, identifier: identifier).allElementsBoundByIndex.last
                let controls = (scroll?.buttons.allElementsBoundByIndex ?? [])
                    + (scroll?.textFields.allElementsBoundByIndex ?? [])
                    + (scroll?.textViews.allElementsBoundByIndex ?? [])
                let controlFrames = controls.map { $0.frame.insetBy(dx: -12, dy: -12) }
                let anchors = (scroll?.staticTexts.allElementsBoundByIndex ?? []).filter { text in
                    let frame = text.frame
                    let point = CGPoint(x: frame.midX, y: frame.midY)
                    let room = offset > 0 ? point.y - clear.minY - 16 : clear.maxY - point.y - 16
                    return clear.contains(point) && text.isHittable && room >= ContentPan.minimumTravel
                        && !controlFrames.contains { $0.contains(point) }
                }.sorted { offset > 0 ? $0.frame.midY > $1.frame.midY : $0.frame.midY < $1.frame.midY }
                let start: XCUICoordinate
                let point: CGPoint
                if let anchor = anchors.first {
                    point = CGPoint(x: anchor.frame.midX, y: anchor.frame.midY)
                    start = anchor.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
                    print("PUBLISH-SCROLL anchor \(anchor.label) \(anchor.frame)")
                } else if let scroll {
                    let viewport = scroll.frame.intersection(clear)
                    let candidates = [viewport.minX + 8, viewport.maxX - 8].map {
                        CGPoint(x: $0, y: viewport.midY)
                    }
                    guard let gutter = candidates.first(where: { point in
                        viewport.contains(point) && !controlFrames.contains { $0.contains(point) }
                    }) else {
                        print("PUBLISH-SCROLL no safe anchor or gutter; boundary not established")
                        break
                    }
                    point = gutter
                    start = scroll.coordinate(withNormalizedOffset: .zero).withOffset(
                        CGVector(dx: point.x - scroll.frame.minX, dy: point.y - scroll.frame.minY))
                    print("PUBLISH-SCROLL gutter \(point), viewport \(viewport)")
                } else {
                    break
                }
                let room = offset > 0 ? point.y - clear.minY - 16 : clear.maxY - point.y - 16
                guard room >= ContentPan.minimumTravel else { break }
                let travel = min(max(abs(offset) + ContentPan.deadZone, ContentPan.minimumTravel), room)
                let before = button.frame
                print("PUBLISH-SCROLL target \(before), travel \(travel)")
                start.press(forDuration: 0.1,
                            thenDragTo: start.withOffset(CGVector(dx: 0, dy: offset > 0 ? -travel : travel)),
                            withVelocity: .slow, thenHoldForDuration: 0.1)
                captureGeometry("scrolled-\(identifier)")
                XCTAssertEqual(try savedMonth() as NSDictionary, original, "Scrolling must not publish")
                XCTAssertFalse(app.keyboards.firstMatch.exists, "Scrolling must not refocus the note editor")
                guard button.exists else { break }
                waitForStableFrame(button)
                if abs(button.frame.midY - before.midY) < 1 { break }
            }
            captureGeometry("positioned-\(identifier)")
            XCTAssertTrue(button.exists, "The Publish sheet must remain open while scrolling")
            waitForStableFrame(button)
            let window = app.windows.firstMatch.frame
            let top = (app.navigationBars.allElementsBoundByIndex.map { $0.frame.maxY }.max() ?? window.minY)
                + AuditChrome.navigationRamp
            let keyboard = app.keyboards.firstMatch
            let bottom = keyboard.exists ? keyboard.frame.minY : window.maxY - AuditChrome.homeIndicator
            let clear = CGRect(x: window.minX, y: top, width: window.width, height: bottom - top)
            XCTAssertTrue(clear.contains(button.frame), "The entire button must be visible above the keyboard and outside navigation chrome")
            XCTAssertTrue(button.isHittable)
            let frame = button.frame
            let noteFrame = note.frame
            print("PUBLISH-USER-CONTRAST-BEFORE \(category) \(identifier) \(frame), note \(noteFrame), keyboard \(keyboard.exists)")
            captureGeometry("before-\(identifier)")
            try auditScreen(app, auditTypes: .contrast, strictContrastIdentifiers: [identifier])
            captureGeometry("after-\(identifier)")
            XCTAssertEqual(button.frame, frame, "Contrast must not move the button")
            XCTAssertEqual(note.frame, noteFrame, "Contrast must not resize or move the typed note")
            if enterNote { XCTAssertEqual(note.value as? String, text) }
        }
        XCTAssertEqual(try savedMonth() as NSDictionary, original, "Entering a note must not publish")
    }

    @MainActor func testPublishAppendsRevisionAndDeliveredBackupRestoresIt() throws {
        let app = try launchFixture()
        let storage = try LocalFiles.folder()
        let previousFiles = Set(try LocalFiles.backups(in: storage))
        let original = try XCTUnwrap(try savedMonth()["revisions"] as? [NSDictionary])
        tapVisible(app.buttons["rota.makeChanges"], in: app)
        openCell(app, date: "2026-05-01", slot: "junior")
        tapVisible(app.buttons["rota.replace.2026-05-01.junior.junior-1"], in: app)
        tapVisible(app.buttons["rota.candidate.junior-3"], in: app)
        tapVisible(app.buttons["rota.apply"], in: app)
        XCTAssertTrue(app.buttons["rota.replace.2026-05-01.junior.junior-3"].waitForExistence(timeout: 15))
        tapVisible(app.buttons["rota.close"], in: app)
        tapVisible(app.buttons["rota.publication.review"], in: app)
        XCTAssertTrue(app.buttons["rota.publication.confirm"].waitForExistence(timeout: 15))
        let auditElements = [
            app.textFields["rota.publication.note"],
            app.buttons["rota.publication.confirm"],
            app.buttons["rota.publication.refresh"],
        ]
        for element in auditElements { waitForStableFrame(element) }
        let beforeContrast = auditElements.map { $0.frame }
        print("PUBLISH-CONTRAST-BEFORE \(beforeContrast)")
        attachScreen(app, "acceptance-publish-review")
        // Run contrast on stable controls before layout audits exercise text sizing.
        try auditScreen(app, auditTypes: .contrast)
        let afterContrast = auditElements.map { $0.frame }
        print("PUBLISH-CONTRAST-AFTER \(afterContrast)")
        XCTAssertEqual(afterContrast, beforeContrast, "Contrast must sample unchanged Publish controls")
        try auditScreen(app, auditTypes: XCUIAccessibilityAuditType.all.subtracting(.contrast))
        print("PUBLISH-AFTER-LAYOUT-AUDITS \(auditElements.map { $0.frame })")
        XCTAssertFalse(app.buttons["rota.publication.backup"].exists, "Review must not publish")
        tapVisible(app.buttons["rota.publication.confirm"], in: app)
        XCTAssertTrue(app.buttons["rota.publication.backup"].waitForExistence(timeout: 20))
        XCTAssertFalse(app.buttons["rota.publication.confirm"].exists)
        let published = try savedMonth()
        let revisions = try XCTUnwrap(published["revisions"] as? [NSDictionary])
        XCTAssertEqual(revisions.count, 2)
        XCTAssertEqual(revisions.first, original.first)
        XCTAssertEqual(revisions.last?["number"] as? Int, 1)
        XCTAssertEqual(revisions.last?["calls"] as? NSArray, published["draft"] as? NSArray)
        tapVisible(app.buttons["rota.publication.backup"], in: app)
        try saveInExporter(app)
        XCTAssertTrue(app.staticTexts["rota.publication.backup.saved"].waitForExistence(timeout: 15))
        let exported = try XCTUnwrap(try LocalFiles.backups(in: storage).first { !previousFiles.contains($0) })
        let envelope = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: exported)) as? [String: Any])
        let state = try XCTUnwrap(envelope["state"] as? [String: Any])
        let departments = try XCTUnwrap(state["departments"] as? [[String: Any]])
        let months = try XCTUnwrap(departments[0]["months"] as? [String: [String: Any]])
        XCTAssertEqual(months["2026-05"] as NSDictionary?, published as NSDictionary)
        tapVisible(app.buttons["rota.publication.close"], in: app)
        XCTAssertTrue(waitUntil { !app.buttons["rota.publication.close"].exists })
        openSettings(app)
        XCTAssertTrue(waitForLabel(app.staticTexts["save.status"].firstMatch, "All changes saved"))
        selectAcceptanceSection("rota", title: "Rota", in: app)
        XCTAssertTrue(waitForLabel(app.staticTexts["rota.monthTitle"], "May 2026"))
        tapVisible(app.buttons["rota.publication.history"], in: app)
        XCTAssertTrue(app.buttons["rota.revision.1"].waitForExistence(timeout: 15))
        XCTAssertTrue(app.buttons["rota.revision.0"].exists)
        attachScreen(app, "acceptance-append-only-history")
        tapVisible(app.buttons["rota.publication.close"], in: app)

        tapVisible(app.buttons["rota.makeChanges"], in: app)
        openCell(app, date: "2026-05-01", slot: "junior")
        tapVisible(app.buttons["rota.replace.2026-05-01.junior.junior-3"], in: app)
        tapVisible(app.buttons["rota.candidate.junior-4"], in: app)
        tapVisible(app.buttons["rota.apply"], in: app)
        XCTAssertTrue(app.buttons["rota.replace.2026-05-01.junior.junior-4"].waitForExistence(timeout: 15))
        tapVisible(app.buttons["rota.close"], in: app)
        openSettings(app)
        XCTAssertTrue(waitForLabel(app.staticTexts["save.status"].firstMatch, "All changes saved"))
        XCTAssertNotEqual(try savedMonth()["draft"] as? NSArray, published["draft"] as? NSArray)
        tapVisible(app.buttons["backup.restore"], in: app)
        try pick(exported.lastPathComponent, in: app)
        let confirm = app.alerts["Restore from backup?"]
        XCTAssertTrue(confirm.waitForExistence(timeout: 15))
        tapVisible(confirm.buttons["restore.confirm"].firstMatch, in: app)
        XCTAssertTrue(waitUntil { !confirm.exists })
        XCTAssertTrue(waitForLabel(app.staticTexts["save.status"].firstMatch, "All changes saved"))
        XCTAssertEqual(try savedMonth() as NSDictionary, published as NSDictionary)
        app.terminate()
        app.launch()
        openSettings(app)
        XCTAssertTrue(waitForLabel(app.staticTexts["save.status"].firstMatch, "All changes saved"))
        XCTAssertEqual(try savedMonth() as NSDictionary, published as NSDictionary)
    }

    @MainActor func testFairnessMonthlyAndTrainingYearAreReadOnly() throws {
        let app = try launchFixture()
        let original = try savedMonth() as NSDictionary
        tapVisible(app.buttons["rota.fairness"], in: app)
        XCTAssertTrue(waitForLabel(app.staticTexts["insights.month.value"], "2026-05"))
        revealAcceptanceElement(app.otherElements["fairness.doctor.junior-1"], in: app, screen: "screen.fairness")
        XCTAssertTrue(app.otherElements["fairness.doctor.junior-1"].waitForExistence(timeout: 20))
        attachScreen(app, "acceptance-fairness-monthly")
        try auditScreen(app)
        revealAcceptanceElement(app.switches["fairness.trainingYear"], in: app, screen: "screen.fairness", towardEnd: false)
        XCTAssertEqual(app.switches["fairness.trainingYear"].value as? String, "0")
        toggleSwitch(app.switches["fairness.trainingYear"], in: app)
        XCTAssertEqual(app.switches["fairness.trainingYear"].value as? String, "1")
        revealAcceptanceElement(app.otherElements["fairness.year.junior-1"], in: app, screen: "screen.fairness")
        XCTAssertTrue(app.otherElements["fairness.year.junior-1"].waitForExistence(timeout: 15))
        XCTAssertFalse(app.otherElements["fairness.doctor.junior-1"].exists)
        revealAcceptanceElement(app.buttons["fairness.grade"], in: app, screen: "screen.fairness", towardEnd: false)
        tapVisible(app.buttons["fairness.grade"], in: app)
        tapVisible(app.buttons["Specialist"].firstMatch, in: app)
        revealAcceptanceElement(app.otherElements["fairness.year.specialist-1"], in: app, screen: "screen.fairness")
        XCTAssertTrue(app.otherElements["fairness.year.specialist-1"].waitForExistence(timeout: 15))
        XCTAssertFalse(app.otherElements["fairness.year.junior-1"].exists)
        attachScreen(app, "acceptance-fairness-specialist-year")
        revealAcceptanceElement(app.buttons["insights.rota"], in: app, screen: "screen.fairness")
        tapVisible(app.buttons["insights.rota"], in: app)
        XCTAssertTrue(waitForLabel(app.staticTexts["rota.monthTitle"], "May 2026"))
        openSettings(app)
        XCTAssertTrue(waitForLabel(app.staticTexts["save.status"].firstMatch, "All changes saved"))
        XCTAssertEqual(try savedMonth() as NSDictionary, original)
    }

    @MainActor func testCompareOnlyChangesDraftAfterConfirmation() throws {
        let app = try launchFixture()
        let original = try savedMonth() as NSDictionary
        generateComparison(app)
        revealAcceptanceElement(app.buttons["compare.useDraft"], in: app, screen: "screen.compare")
        XCTAssertTrue(app.buttons["compare.useDraft"].waitForExistence(timeout: 120))
        XCTAssertEqual(try savedMonth() as NSDictionary, original)
        let proposal = app.otherElements["compare.proposal"]
        XCTAssertTrue(proposal.buttons["compare.useDraft"].exists, "Audit the proposal's own action")
        guard positionInsightsElementFullyVisible(app.buttons["compare.useDraft"], in: app) else { return }
        attachScreen(app, "acceptance-compare-proposal")
        attachCompareRangePositions(app, name: "compare-before-full-audit")
        // Layout audits can scroll before contrast callbacks resolve their elements.
        try auditScreen(app, auditTypes: .contrast)
        attachCompareRangePositions(app, name: "compare-after-contrast-before-layout-audits")
        try auditScreen(app, auditTypes: XCUIAccessibilityAuditType.all.subtracting(.contrast))
        attachCompareRangePositions(app, name: "compare-after-full-audit")
        attachScreen(app, "acceptance-compare-after-audit")
        revealAcceptanceElement(app.buttons["compare.useDraft"], in: app, screen: "screen.compare")
        XCTAssertTrue(proposal.buttons["compare.useDraft"].exists, "The existing proposal must survive the audit")
        XCTAssertEqual(try savedMonth() as NSDictionary, original)
        tapVisible(app.buttons["compare.useDraft"], in: app)
        let confirm = app.sheets.buttons["compare.confirm"].firstMatch
        XCTAssertTrue(confirm.waitForExistence(timeout: 10))
        XCTAssertEqual(try savedMonth() as NSDictionary, original)
        tapVisible(confirm, in: app)
        XCTAssertTrue(waitForLabel(app.staticTexts["rota.monthTitle"], "May 2026"))
        try assertSavedRevisionsUnchanged(app)
        let applied = try savedMonth()
        XCTAssertNotEqual(applied["draft"] as? NSArray, original["draft"] as? NSArray)
    }

    @MainActor func testRecordedCompareMetricsAccessibilityAfterGeneration() throws {
        try auditRecordedComparison()
    }

    @MainActor func testRecordedCompareContrastDiagnostic() throws {
        try auditRecordedComparison(auditTypes: .contrast)
    }

    @MainActor func testRecordedCompareDynamicTypeDiagnostic() throws {
        try auditRecordedComparison(auditTypes: .dynamicType)
    }

    @MainActor func testCompareProposalContrastDiagnostic() throws {
        let app = try launchFixture()
        let original = try savedMonth() as NSDictionary
        generateComparison(app)
        let action = app.buttons["compare.useDraft"]
        XCTAssertTrue(app.otherElements["compare.proposal"].buttons["compare.useDraft"].exists)
        guard positionInsightsElementFullyVisible(action, in: app) else { return }
        XCTAssertEqual(try savedMonth() as NSDictionary, original)
        attachScreen(app, "compare-proposal-contrast-only")
        attachCompareRangePositions(app, name: "compare-before-contrast-audit")
        try auditScreen(app, auditTypes: .contrast)
        attachCompareRangePositions(app, name: "compare-after-contrast-audit")
        XCTAssertEqual(try savedMonth() as NSDictionary, original)
    }

    @MainActor func testCompareProposalRangeContrastWithoutTargetExemptions() throws {
        let app = try launchFixture()
        let original = try savedMonth() as NSDictionary
        generateComparison(app)
        let identifiers = [
            "compare.proposal.callsRange.specialist.label",
            "compare.proposal.callsRange.specialist.value",
            "compare.proposal.weekendsRange.title",
            "compare.proposal.weekendsRange.consultant.label",
            "compare.proposal.weekendsRange.specialist.label",
            "compare.proposal.weekendsRange.specialist.value",
        ]
        for identifier in identifiers {
            XCTAssertEqual(app.staticTexts.matching(identifier: identifier).count, 1,
                           "Each range text must have one unambiguous identity: \(identifier)")
        }
        let heading = app.staticTexts["compare.proposal.weekendsRange.title"]
        guard positionInsightsElementFullyVisible(heading, in: app) else { return }
        let scroll = app.scrollViews["screen.compare"]
        for _ in 0..<4 {
            waitForStableFrame(heading)
            let band = auditClearBand(app).intersection(scroll.frame)
            let targets = identifiers.map { app.staticTexts[$0].frame }
            if targets.allSatisfy({ AuditContrast.isFullyInWindow($0, window: band) }) { break }
            let bounds = targets.reduce(CGRect.null) { $0.union($1) }
            XCTAssertLessThanOrEqual(bounds.height, band.height, "The complete target group must fit in the clear band")
            guard let moved = panContent(app, by: bounds.midY - band.midY, within: band,
                                         atX: scroll.frame.minX + 24, settling: heading),
                  abs(moved) >= 1 else { break }
        }
        let band = auditClearBand(app).intersection(scroll.frame)
        let originalFrames = identifiers.map { app.staticTexts[$0].frame }
        for identifier in identifiers {
            XCTAssertTrue(AuditContrast.isFullyInWindow(app.staticTexts[identifier].frame, window: band),
                          "Audit the entire text outside system chrome: \(identifier)")
        }
        attachScreen(app, "compare-range-contrast-no-target-exemptions")
        attachCompareRangePositions(app, name: "compare-range-before-contrast")
        try auditScreen(app, auditTypes: .contrast, strictContrastIdentifiers: Set(identifiers))
        attachCompareRangePositions(app, name: "compare-range-after-contrast")
        attachScreen(app, "compare-range-after-contrast")
        let finalBand = auditClearBand(app).intersection(scroll.frame)
        for (identifier, frame) in zip(identifiers, originalFrames) {
            XCTAssertEqual(app.staticTexts[identifier].frame, frame,
                           "Contrast sampling must not move its target: \(identifier)")
            XCTAssertTrue(AuditContrast.isFullyInWindow(app.staticTexts[identifier].frame, window: finalBand),
                          "The strict target must remain outside system chrome: \(identifier)")
        }
        XCTAssertEqual(try savedMonth() as NSDictionary, original)
    }

    @MainActor private func attachCompareRangePositions(_ app: XCUIApplication, name: String) {
        let tree = XCTAttachment(string: app.debugDescription)
        tree.name = name
        tree.lifetime = .keepAlways
        add(tree)
    }

    @MainActor func testInsightsReturnAtLargestText() throws {
        var ordinaryHeights: [String: CGFloat] = [:]
        for category in ["UICTContentSizeCategoryL", "UICTContentSizeCategoryAccessibilityXXXL"] {
            let app = try launchFixture(arguments: [
                "-UIPreferredContentSizeCategoryName", category,
                "-EvenrotaAppearance", "dark",
            ])
            let original = try savedMonth() as NSDictionary
            for section in ["fairness", "compare"] {
                tapVisible(app.buttons["rota.\(section)"], in: app)
                XCTAssertTrue(waitForLabel(app.staticTexts["insights.month.value"], "2026-05"))
                let action = app.buttons["insights.rota"]
                XCTAssertTrue(action.waitForExistence(timeout: 10))
                XCTAssertEqual(action.label, "Rota")
                XCTAssertTrue(action.isHittable)
                XCTAssertFalse(app.scrollViews["screen.\(section)"].buttons["insights.rota"].exists)
                waitForStableFrame(action)
                attachScreen(app, "insights-\(section)-return-dark-\(category)")
                let height = try renderedRotaTextHeight(action, name: "\(section)-\(category)")
                XCTAssertGreaterThan(height, 0)
                if category == "UICTContentSizeCategoryL" {
                    ordinaryHeights[section] = height
                } else {
                    XCTAssertGreaterThan(height, try XCTUnwrap(ordinaryHeights[section]),
                                         "Return label must grow with Dynamic Type")
                }
                XCTAssertGreaterThanOrEqual(action.frame.height, 44)
                XCTAssertLessThanOrEqual(app.scrollViews["screen.\(section)"].frame.maxY, action.frame.minY)
                let previous = app.buttons["insights.month.previous"]
                let next = app.buttons["insights.month.next"]
                for button in [previous, next] {
                    revealAcceptanceElement(button, in: app, screen: "screen.\(section)")
                    guard positionInsightsElementFullyVisible(button, in: app, screen: "screen.\(section)") else { return }
                    waitForStableFrame(button)
                    let viewport = auditClearBand(app).intersection(app.scrollViews["screen.\(section)"].frame)
                    print("INSIGHTS-MONTH-ACTION \(section) \(category) \(button.identifier): \(button.frame), viewport \(app.scrollViews["screen.\(section)"].frame)")
                    attachScreen(app, "insights-\(section)-\(button.identifier)-\(category)")
                    XCTAssertTrue(viewport.contains(button.frame), "The entire month control must be visible")
                    XCTAssertTrue(button.isHittable)
                    XCTAssertGreaterThanOrEqual(button.frame.height, 44)
                    XCTAssertGreaterThanOrEqual(button.frame.minX, 0)
                    XCTAssertLessThanOrEqual(button.frame.maxX, app.frame.maxX)
                }
                if category == "UICTContentSizeCategoryAccessibilityXXXL" {
                    XCTAssertLessThanOrEqual(previous.frame.maxY, next.frame.minY,
                                             "Month actions must stack without overlap at accessibility sizes")
                }
                attachScreen(app, "insights-\(section)-month-actions-dark-\(category)")
                tapVisible(action, in: app)
                XCTAssertTrue(waitForLabel(app.staticTexts["rota.monthTitle"], "May 2026"))
                XCTAssertEqual(try savedMonth() as NSDictionary, original)
            }
            app.terminate()
        }
    }

    @MainActor private func renderedRotaTextHeight(_ button: XCUIElement, name: String) throws -> CGFloat {
        let frame = button.frame
        let screenshot = button.screenshot()
        let attachment = XCTAttachment(screenshot: screenshot)
        attachment.name = "rendered-rota-\(name)"
        attachment.lifetime = .keepAlways
        add(attachment)
        let image = try XCTUnwrap(screenshot.image.cgImage)
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.recognitionLanguages = ["en-US"]
        request.usesLanguageCorrection = false
        try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
        let observations = request.results ?? []
        XCTAssertEqual(observations.count, 1, "The button crop must contain exactly one recognized text line")
        let observation = try XCTUnwrap(observations.first)
        let candidate = try XCTUnwrap(observation.topCandidates(1).first)
        XCTAssertEqual(candidate.string, "Rota", "Do not measure unrelated text")
        XCTAssertGreaterThanOrEqual(candidate.confidence, 0.9)
        let bounds = try XCTUnwrap(candidate.boundingBox(for: candidate.string.startIndex..<candidate.string.endIndex))
        let height = bounds.boundingBox.height * frame.height
        print("ROTA-RENDERED-TEXT name=\(name) button=\(frame) image=\(image.width)x\(image.height) text=\(candidate.string) confidence=\(candidate.confidence) bounds=\(bounds.boundingBox) heightPoints=\(height)")
        return height
    }

    @MainActor private func auditRecordedComparison(auditTypes: XCUIAccessibilityAuditType = .all) throws {
        let app = try launchFixture()
        let original = try savedMonth() as NSDictionary
        generateComparison(app)
        let label = app.staticTexts["compare.real.strictCost.label"]
        revealAcceptanceElement(label, in: app, screen: "screen.compare")
        XCTAssertTrue(label.waitForExistence(timeout: 15))
        guard positionInsightsElementFullyVisible(label, in: app) else { return }
        print("COMPARE-AUDIT-CATEGORY \(auditTypes.rawValue)")
        attachScreen(app, "acceptance-compare-recorded-metrics")
        try auditScreen(app, auditTypes: auditTypes)
        XCTAssertEqual(try savedMonth() as NSDictionary, original)
    }

    @MainActor private func generateComparison(_ app: XCUIApplication) {
        tapVisible(app.buttons["rota.compare"], in: app)
        XCTAssertTrue(waitForLabel(app.staticTexts["insights.month.value"], "2026-05"))
        revealAcceptanceElement(app.buttons["compare.generate"], in: app, screen: "screen.compare")
        tapVisible(app.buttons["compare.generate"], in: app)
        let generationFinished = XCTNSPredicateExpectation(
            predicate: NSPredicate { _, _ in
                MainActor.assumeIsolated {
                    app.buttons["compare.generate"].exists && app.buttons["compare.generate"].isEnabled
                }
            },
            object: app.buttons["compare.generate"]
        )
        XCTAssertEqual(XCTWaiter.wait(for: [generationFinished], timeout: 120), .completed)
        revealAcceptanceElement(app.buttons["compare.useDraft"], in: app, screen: "screen.compare")
        XCTAssertTrue(app.buttons["compare.useDraft"].waitForExistence(timeout: 120))
    }

    @MainActor func testCompareRecordedMetricsGrowAtLargestText() throws {
        var ordinaryHeights: [String: CGFloat] = [:]
        for category in ["UICTContentSizeCategoryL", "UICTContentSizeCategoryAccessibilityXXXL"] {
            let app = try launchFixture(arguments: ["-UIPreferredContentSizeCategoryName", category])
            let original = try savedMonth() as NSDictionary
            tapVisible(app.buttons["rota.compare"], in: app)
            let recorded = app.otherElements["compare.real"]
            revealAcceptanceElement(recorded, in: app, screen: "screen.compare")
            XCTAssertTrue(recorded.waitForExistence(timeout: 15))
            for part in ["label", "value"] {
                let text = app.staticTexts["compare.real.strictCost.\(part)"]
                XCTAssertTrue(text.waitForExistence(timeout: 15))
                XCTAssertTrue(scrollClearForTap(text, in: app))
                waitForStableFrame(text)
                let height = text.frame.height
                XCTAssertTrue(height.isFinite && height > 0)
                print("COMPARE-DYNAMIC-TYPE \(category): \(part) \(text.label) \(text.frame)")
                if let ordinaryHeight = ordinaryHeights[part] {
                    XCTAssertGreaterThan(height, ordinaryHeight, "The same metric \(part) must grow at accessibility text size")
                } else {
                    ordinaryHeights[part] = height
                }
            }
            attachScreen(app, "compare-recorded-metrics-\(category)")
            XCTAssertEqual(try savedMonth() as NSDictionary, original)
            app.terminate()
        }
    }

    @MainActor func testPDFExcelAndHTMLDeliverNamesAndCodesWithoutChangingCalls() throws {
        let exportNamespace = "acceptance-\(UUID().uuidString.lowercased())"
        let app = try launchFixture(exportNamespace: exportNamespace)
        let original = try savedMonth() as NSDictionary
        let storage = try LocalFiles.folder()
        let priorExports = try FileManager.default.contentsOfDirectory(at: storage, includingPropertiesForKeys: [.isRegularFileKey])
            .filter { ["pdf", "xlsx", "html"].contains($0.pathExtension) && (try? $0.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile) == true }
        let priorDigests = try Dictionary(uniqueKeysWithValues: priorExports.map {
            ($0, Data(SHA256.hash(data: try Data(contentsOf: $0))))
        })
        for (format, ext) in [("PDF", "pdf"), ("Excel", "xlsx"), ("HTML", "html")] {
            for codes in [false, true] {
                let before = Set(try FileManager.default.contentsOfDirectory(at: storage, includingPropertiesForKeys: nil))
                tapVisible(app.buttons["rota.export"], in: app)
                XCTAssertTrue(app.buttons["rota.export.prepare"].waitForExistence(timeout: 15))
                tapVisible(app.buttons["rota.export.format"], in: app)
                tapVisible(app.buttons[format].firstMatch, in: app)
                XCTAssertEqual(app.switches["rota.export.codes"].value as? String, "0")
                if codes {
                    toggleSwitch(app.switches["rota.export.codes"], in: app)
                    XCTAssertEqual(app.switches["rota.export.codes"].value as? String, "1")
                }
                if format == "HTML" && !codes {
                    XCTAssertEqual(app.switches["rota.export.phones"].value as? String, "0")
                } else {
                    XCTAssertFalse(app.switches["rota.export.phones"].exists)
                }
                tapVisible(app.buttons["rota.export.prepare"], in: app)
                XCTAssertTrue(app.buttons["rota.export.save"].waitForExistence(timeout: 60))
                let name = app.staticTexts["rota.export.filename"].label
                XCTAssertFalse(name.isEmpty)
                XCTAssertTrue(name.contains(exportNamespace), "Each run must use its own output namespace")
                XCTAssertFalse(FileManager.default.fileExists(atPath: storage.appending(path: name).path),
                               "Preserve prior exports: use an isolated test simulator or archive evidence before an approved rerun")
                attachScreen(app, "acceptance-export-\(ext)-\(codes ? "codes" : "names")")
                tapVisible(app.buttons["rota.export.save"], in: app)
                try saveInExporter(app)
                XCTAssertTrue(app.staticTexts["rota.export.saved"].waitForExistence(timeout: 15))
                let file = try XCTUnwrap(try FileManager.default.contentsOfDirectory(at: storage, includingPropertiesForKeys: nil)
                    .first { !before.contains($0) && $0.lastPathComponent == name && $0.pathExtension == ext })
                let data = try Data(contentsOf: file)
                XCTAssertGreaterThan(data.count, 100)
                if ext == "pdf" {
                    let pdf = try XCTUnwrap(PDFDocument(data: data))
                    XCTAssertGreaterThan(pdf.pageCount, 0)
                } else if ext == "xlsx" {
                    XCTAssertEqual(Array(data.prefix(4)), [0x50, 0x4b, 0x03, 0x04])
                } else {
                    let html = try XCTUnwrap(String(data: data, encoding: .utf8))
                    XCTAssertTrue(html.contains("<table"))
                    XCTAssertFalse(html.contains("tel:"))
                }
                XCTAssertTrue(app.buttons["rota.export.close"].exists, "Delivery must return to the export sheet")
                tapVisible(app.buttons["rota.export.close"], in: app)
                XCTAssertTrue(waitUntil { !app.buttons["rota.export.close"].exists })
            }
        }
        openSettings(app)
        XCTAssertTrue(waitForLabel(app.staticTexts["save.status"].firstMatch, "All changes saved"))
        XCTAssertEqual(try savedMonth() as NSDictionary, original)
        for (file, digest) in priorDigests {
            XCTAssertEqual(Data(SHA256.hash(data: try Data(contentsOf: file))), digest,
                           "Prior export must remain unchanged: \(file.lastPathComponent)")
        }
    }
}

extension XCTestCase {
    @MainActor func positionInsightsElementFullyVisible(_ element: XCUIElement, in app: XCUIApplication,
                                                          screen: String = "screen.compare",
                                                          file: StaticString = #filePath, line: UInt = #line) -> Bool {
        let scroll = app.scrollViews[screen]
        guard scroll.waitForExistence(timeout: 10), scrollClearForTap(element, in: app) else {
            attachScreen(app, "\(screen)-placement-failed")
            XCTFail("Could not reach \(element.identifier) on \(screen)", file: file, line: line)
            return false
        }
        for _ in 0..<4 {
            guard scroll.exists, element.exists else { break }
            waitForStableFrame(element)
            let band = auditClearBand(app).intersection(scroll.frame)
            let frame = element.frame
            guard AuditContrast.isFullyInWindow(band, window: app.windows.firstMatch.frame),
                  AuditContrast.isFullyInWindow(frame, window: app.windows.firstMatch.frame) else { break }
            if band.contains(frame) && element.isHittable {
                print("INSIGHTS-VISIBLE-TARGET \(screen) \(element.identifier): \(frame), viewport \(band)")
                return true
            }
            guard let moved = panContent(app, by: frame.midY - band.midY, within: band,
                                         atX: scroll.frame.minX + 24, settling: element,
                                         file: file, line: line), abs(moved) >= 1 else { break }
        }
        attachScreen(app, "\(screen)-placement-failed")
        XCTFail("\(element.identifier) must be fully visible on \(screen)", file: file, line: line)
        return false
    }
}
