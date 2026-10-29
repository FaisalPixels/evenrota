// Real native pickers — except V6: on iOS 27 the review walk injects the
// pick, because that OS's remote picker host swallows every synthetic tap.
// V4's review walk uses recorded host Vision observations; live simulator
// Vision stays in ScanSmokeTests and the cancellation walk.
// The ignored raster is invented and seeded by test.sh under its simulator lock.
import UIKit
import VisionKit
import XCTest

final class ScanImportUITests: XCTestCase {
    @MainActor private func launch(_ args: [String] = [], zone: String = "Asia/Riyadh") -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments += ["-EvenrotaResetStore", "YES"] + args
        app.launchEnvironment["TZ"] = zone
        app.launch()
        openSetup(app)
        tapVisible(app.buttons["newDepartment.sample"], in: app)
        XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
        return app
    }
    @MainActor private func open(_ app: XCUIApplication) {
        openSettings(app)
        tapVisible(app.buttons["settings.importRota"], in: app)
        XCTAssertTrue(app.buttons["import.photos"].waitForExistence(timeout: 10))
        // The camera button follows VisionKit's own support flag (the iOS 26
        // simulator reports document scanning as supported); planner ruling V3.
        XCTAssertEqual(app.buttons["import.camera"].exists, VNDocumentCameraViewController.isSupported,
                       "the camera button shows exactly when document scanning is supported")
    }
    /// A measured drag inside the scroll gutter, never a swipe from a sheet's top.
    @MainActor private func tap(_ element: XCUIElement, in app: XCUIApplication) {
        XCTAssertTrue(element.waitForExistence(timeout: 10))
        let scroll = app.scrollViews.firstMatch
        for _ in 0..<24 {
            var band = scroll.frame.intersection(app.windows.firstMatch.frame)
            for bar in app.navigationBars.allElementsBoundByIndex where bar.frame.intersects(band) {
                let top = max(band.minY, bar.frame.maxY)
                band = CGRect(x: band.minX, y: top, width: band.width, height: max(0, band.maxY - top))
            }
            // Fully visible means the whole frame inside the sheet's real
            // viewport (scroll bounds less the navigation bar); the 44-point
            // inset below is only where the finger may drag, never the
            // visibility rule — the files stage's bottom padding is 16 points,
            // so its last row can never clear a 44-point margin (SE run
            // 20261013-152346: Cancel settled at 494-651 of 667, scroll max).
            if element.isHittable && band.contains(element.frame) { element.tap(); return }
            let gutter = band.insetBy(dx: 0, dy: 44)
            let delta = gutter.midY - element.frame.midY
            let distance = min(abs(delta), gutter.height * 0.8)
            guard gutter.height > 20, distance > 0 else { break }
            let origin = app.coordinate(withNormalizedOffset: .zero)
            let startY = delta > 0 ? gutter.minY + 8 : gutter.maxY - 8
            let start = origin.withOffset(CGVector(dx: gutter.minX + 24, dy: startY))
            let end = origin.withOffset(CGVector(dx: gutter.minX + 24, dy: startY + (delta > 0 ? distance : -distance)))
            start.press(forDuration: 0.1, thenDragTo: end, withVelocity: XCUIGestureVelocity(rawValue: 100), thenHoldForDuration: 0.2)
        }
        XCTFail("scan control is fully visible and hittable: \(element.identifier), \(element.frame)")
    }
    @MainActor private func option(_ id: String, _ label: String, in app: XCUIApplication) {
        let picker = app.buttons[id]; tap(picker, in: app)
        let choice = app.buttons[label].firstMatch
        XCTAssertTrue(choice.waitForExistence(timeout: 5)); choice.tap()
        XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: NSPredicate(format: "label CONTAINS %@", label), object: picker)], timeout: 5), .completed)
    }
    @MainActor private func pickPhoto(_ app: XCUIApplication) {
        tap(app.buttons["import.photos"], in: app)
        let cell = app.images.matching(NSPredicate(format: "label BEGINSWITH 'Photo'")).firstMatch
        if !cell.waitForExistence(timeout: 15) { print("SCAN-PHOTO-TREE \(app.debugDescription)"); attachScreen(app, "scan-photo-missing") }
        XCTAssertTrue(cell.exists)
        // iOS 26's remote picker grid cells never pass hit-testing (the hit
        // lands on the PXG grid container), so wait for the grid to settle
        // and tap coordinates inside the cell itself.
        var settled = cell.frame
        for _ in 0..<20 {
            Thread.sleep(forTimeInterval: 0.25)
            if cell.frame == settled { break }
            settled = cell.frame
        }
        // iOS 26's confirm button carries identifier 'Add' with label 'Done'
        // once a photo is selected (run 20261013-152346: '1 Photo, Location
        // Included' shown, identifier 'Add', label 'Done'); the label prefix
        // stays for the 'Add N Photos' shape other revisions present.
        // iOS 27 keeps a bare 'Done' confirm with no identifier, disabled
        // until a selection exists (run 20261014-154041), and swallowed the
        // first synthesized cell tap whole — the grid stayed pristine to the
        // last recording frame. So a tap only counts once the picker itself
        // shows the consequence: the confirm enabling, or a single selection
        // auto-confirming and dismissing straight to the app's file row.
        let confirm = app.buttons.matching(NSPredicate(format: "identifier == 'Add' OR label == 'Done' OR label BEGINSWITH 'Add'")).firstMatch
        let enabled = NSPredicate(format: "isEnabled == true")
        let row = app.staticTexts["import.file.Photo - IMG_0001"]
        var picked = false
        for attempt in 0..<3 {
            if !cell.exists { picked = true; break }
            cell.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
            if row.waitForExistence(timeout: 2) { picked = true; break }
            if XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: enabled, object: confirm)], timeout: 3) == .completed { picked = true; break }
            attachScreen(app, "scan-photo-unselected-\(attempt)")
        }
        XCTAssertTrue(picked, "a photo tap must select: the picker's confirm enables, or the picker auto-confirms to the file row")
        if !row.exists, cell.exists {
            XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: enabled, object: confirm)], timeout: 5), .completed, "the confirm control is enabled for the selected photo")
            confirm.tap()
        }
        // The picker must actually close — its grid cell disappears — for
        // either shape; the read itself stays proven downstream by the
        // import.file.Photo - IMG_0001 assertion.
        XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: cell)], timeout: 10), .completed, "the picker closes after its selection is confirmed")
    }
    /// The queue's invented scan image. test.sh passes an unset variable
    /// through as "", which names no file.
    private func scanMediaPath() throws -> String {
        try XCTUnwrap(ProcessInfo.processInfo.environment["EVENROTA_SCAN_MEDIA"].flatMap { $0.isEmpty ? nil : $0 },
                      "EVENROTA_SCAN_MEDIA names the invented scan image (apple/scripts/invented-scan-ui.swift)")
    }

    @MainActor private func scannedPDF() throws -> URL {
        let path = try scanMediaPath()
        let image = try XCTUnwrap(UIImage(data: Data(contentsOf: URL(fileURLWithPath: path))))
        let bytes = UIGraphicsPDFRenderer(bounds: CGRect(origin: .zero, size: image.size)).pdfData {
            $0.beginPage(); image.draw(in: CGRect(origin: .zero, size: image.size))
        }
        let folder = try LocalFiles.folder()
        let url = folder.appending(path: "evenrota-uitest-scan.pdf")
        try bytes.write(to: url)
        return url
    }
    @MainActor private func review(_ app: XCUIApplication, replacing: Bool) {
        tap(app.buttons["import.continue"], in: app)
        option("import.slot.Consultant.grade", "Consultant", in: app)
        tap(app.buttons["import.continue"], in: app)
        XCTAssertTrue(app.buttons["import.merge.junior:fawaz"].waitForExistence(timeout: 15))
        tap(app.buttons["import.merge.junior:fawaz"], in: app)
        XCTAssertTrue(app.staticTexts["import.merge.junior:fawaz.done"].waitForExistence(timeout: 10))
        option("import.person.consultant:dahban.grade", "Consultant", in: app)
        tap(app.buttons["import.continue"], in: app)
        option("import.unmatched.junior:talal", "Fawwaz", in: app)
        tap(app.buttons["import.continue"], in: app)
        XCTAssertEqual(app.textFields["import.firstMonth"].value as? String, "2026-05")
        XCTAssertTrue(app.staticTexts["import.month.2026-04"].exists)
        if replacing {
            // The identifier is on the whole labelled row; its centre is the
            // label text, and only the native switch toggles (run
            // 20261014-115739: the row-centre tap left value 0 with Confirm
            // disabled behind 'Every month already exists…').
            let row = app.switches["import.replace.2026-04"]
            tap(row.switches.firstMatch, in: app)
            XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == '1'"), object: row)], timeout: 10), .completed, "the replace tick is on")
        }
        tap(app.buttons["import.confirm"], in: app)
        XCTAssertTrue(app.staticTexts["import.doneText"].waitForExistence(timeout: 30))
        tap(app.buttons["import.close"], in: app)
    }

    /// V6: the injected pick's PNG lives in the app's own tmp, so the app
    /// never reads a host path. The queue's EVENROTA_SCAN_MEDIA is the source.
    @MainActor private func stageInjectedPhoto(as name: String) throws {
        let path = try scanMediaPath()
        let tmp = try AppStoreFile.container().appending(path: "tmp")
        try FileManager.default.createDirectory(at: tmp, withIntermediateDirectories: true)
        try Data(contentsOf: URL(fileURLWithPath: path)).write(to: tmp.appending(path: name))
    }

    @MainActor func testPhotoAndScannedPDFReachTheUnchangedReviewInBothTimeZones() throws {
        let pdf = try scannedPDF(); defer { try? FileManager.default.removeItem(at: pdf) }
        // V6: below iOS 27 the real picker stays the proof (round 13's retry
        // logic intact); iOS 27's remote picker host swallows every synthetic
        // tap, so there the Photos button itself injects the invented PNG
        // through the same read a confirmed pick runs. Which path ran is
        // printed for every zone.
        let injected = ProcessInfo.processInfo.operatingSystemVersion.majorVersion >= 27
        let injectedName: String? = injected
            ? (try scanMediaPath() as NSString).lastPathComponent
            : nil
        for zone in ["Asia/Riyadh", "America/New_York"] {
            let app = launch(["-EvenrotaScanRecordedObservations", "invented-april-ui"]
                             + (injectedName.map { ["-EvenrotaScanPickedPhoto", $0] } ?? []), zone: zone)
            print("SCAN-PHOTO-PATH \(injected ? "injected pick (V6)" : "real picker"), iOS \(ProcessInfo.processInfo.operatingSystemVersion.majorVersion), \(zone)")
            if let name = injectedName { try stageInjectedPhoto(as: name) }
            open(app)
            if injected {
                tap(app.buttons["import.photos"], in: app)
            } else {
                pickPhoto(app)
            }
            XCTAssertTrue(app.staticTexts["import.file.Photo - IMG_0001"].waitForExistence(timeout: 30))
            attachScreen(app, "scan-photo-read-\(zone.replacingOccurrences(of: "/", with: "-"))")
            try auditScreen(app)
            review(app, replacing: false)
            open(app); tap(app.buttons["import.file"], in: app); try pick(pdf.lastPathComponent, in: app)
            let offer = app.buttons["import.scanPDF.\(pdf.lastPathComponent)"]
            XCTAssertTrue(offer.waitForExistence(timeout: 30)); tap(offer, in: app)
            XCTAssertTrue(app.staticTexts["import.file.\(pdf.lastPathComponent) (scan)"].waitForExistence(timeout: 30))
            attachScreen(app, "scan-pdf-read"); try auditScreen(app)
            review(app, replacing: true)
            app.terminate()
        }
    }

    @MainActor func testDismissDuringScanLeavesStoreAndReopenedSheetUnchanged() throws {
        let pdf = try scannedPDF(); defer { try? FileManager.default.removeItem(at: pdf) }
        let app = launch(); open(app)
        let store = try AppStoreFile.url()
        let before = try Data(contentsOf: store)
        tap(app.buttons["import.file"], in: app); try pick(pdf.lastPathComponent, in: app)
        let offer = app.buttons["import.scanPDF.\(pdf.lastPathComponent)"]
        XCTAssertTrue(offer.waitForExistence(timeout: 30)); tap(offer, in: app)
        XCTAssertTrue(app.descendants(matching: .any)["import.scanProgress"].waitForExistence(timeout: 5), "recognition is in flight before cancellation")
        tap(app.buttons["import.cancel"], in: app)
        XCTAssertFalse(app.buttons["import.photos"].waitForExistence(timeout: 5))
        open(app)
        XCTAssertFalse(app.buttons["import.continue"].isEnabled)
        XCTAssertFalse(app.staticTexts["import.file.\(pdf.lastPathComponent) (scan)"].exists)
        XCTAssertEqual(try Data(contentsOf: store), before)
        tap(app.buttons["import.cancel"], in: app)
    }

    @MainActor func testCaptureControlsLightDarkAX5RTLAndLandscape() throws {
        for args in [[], ["-EvenrotaAppearance", "dark"], ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"], ["-EvenrotaForceRTL", "YES"]] {
            let app = launch(args); open(app)
            try auditScreen(app); attachScreen(app, "scan-source-\(args.last ?? "light")")
            tap(app.buttons["import.photos"], in: app)
            // The system picker's own Cancel (identifier 'Cancel'); the app's
            // covered Cancel shares the label and can never be hittable beneath
            // the presented picker.
            let cancel = app.buttons.matching(NSPredicate(format: "identifier == 'Cancel'")).firstMatch
            // iOS 27's remote picker host took 16.5 s to show anything once
            // (round 14's Files open, run 20261014-210529) and swallows a
            // synthesized tap whole (the pickPhoto grid, run 20261014-154041).
            // The r3 Pro Max run (20261015-061524) tapped import.photos in the
            // RTL leg and no Cancel existed 15 s later. So iOS 27 gets pick()'s
            // 30 s open budget, plus one retry when the app itself proves no
            // sheet ever presented — import.photos still hittable means the
            // first tap never took, because a presented picker covers it.
            // iOS 26 keeps the exact 15 s the SE runs pass with.
            if #available(iOS 27, *) {
                if !cancel.waitForExistence(timeout: 15) {
                    attachScreen(app, "scan-picker-cancel-missing")
                    if app.buttons["import.photos"].isHittable { app.buttons["import.photos"].tap() }
                }
                XCTAssertTrue(cancel.waitForExistence(timeout: 30))
            } else {
                XCTAssertTrue(cancel.waitForExistence(timeout: 15))
            }
            cancel.tap()
            XCTAssertTrue(app.buttons["import.photos"].waitForExistence(timeout: 10))
            tap(app.buttons["import.cancel"], in: app); app.terminate()
        }
        if UIDevice.current.userInterfaceIdiom == .pad {
            let app = launch()
            XCUIDevice.shared.orientation = .landscapeLeft
            defer { XCUIDevice.shared.orientation = .portrait }
            open(app); try auditScreen(app); attachScreen(app, "scan-source-ipad-landscape")
            tap(app.buttons["import.cancel"], in: app)
        }
    }
}
