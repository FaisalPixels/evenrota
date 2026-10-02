// Plan 205 step 1.5 (UI): two windows of the app on iPad, each with its own
// copy of the document.
//   1. The front window saves and closes; the other window comes back
//      blocked, with the web's conflict message (for windows) instead of its
//      content; the conflict view passes the accessibility audit; Reload
//      brings it up to date.
//   2. Another writer saves under that window: its next save is refused,
//      writes nothing, and Reload shows the newer document.
// The second window is opened by the app itself (-EvenrotaSecondWindow, Debug
// builds) through SwiftUI's openWindow, as File ▸ New Window does, and closed
// through dismissWindow, as the window's close control does. Both windows fill
// the screen with the same layout, so a tap on either copy of a control lands
// on the front window's.
import XCTest

final class MultiWindowUITests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    @MainActor func testASaveInOneWindowBlocksTheOther() throws {
        guard UIDevice.current.userInterfaceIdiom == .pad else {
            throw XCTSkip("two windows of one app are an iPad (and Mac) feature")
        }
        #if targetEnvironment(simulator)
        // On the iOS 27.0 iPad simulator (24A434), the system's render server
        // (backboardd) aborts as a second window of the app opens: an assertion
        // in Metal's texture-descriptor validation under Core Animation's
        // flatten pass. It took the test runner down in 9 of 11 runs, with the
        // engine's web view in or out of the window alike (plans/reports/205.md).
        // The same test runs and passes on the iOS 26.0 iPad simulator.
        if ProcessInfo.processInfo.operatingSystemVersion.majorVersion >= 27 {
            throw XCTSkip("the iOS 27.0 iPad simulator's backboardd aborts when a second window opens (plans/reports/205.md)")
        }
        #endif
        let storage = try LocalFiles.folder()
        try LocalFiles.clean(storage)
        let app = XCUIApplication()
        app.launchArguments += ["-EvenrotaResetStore", "YES", "-EvenrotaSecondWindow", "YES"]
        app.launch()
        XCTAssertTrue(app.windows.element(boundBy: 1).waitForExistence(timeout: 15), "the second window opened")
        let copies = app.staticTexts.matching(identifier: "screen.home")
        XCTAssertTrue(waitForCount(copies, 2), "two windows, each with its own copy: \(copies.count)")
        attachScreen(app, "two-windows")
        // Both windows fill the screen with the same layout, so a tap on either
        // copy of a control lands on the front window's.
        app.collectionViews.firstMatch.buttons["Settings"].firstMatch.tap()
        XCTAssertTrue(app.buttons["backup.export"].firstMatch.waitForExistence(timeout: 5))
        let copiesOfSettings = app.staticTexts.matching(identifier: "screen.settings")
        XCTAssertEqual(copiesOfSettings.count, 1, "only the front window shows Settings")

        // 1. The front window saves (an export records lastBackupAt), then closes.
        app.buttons["backup.export"].firstMatch.tap()
        try saveInExporter(app)
        XCTAssertTrue(waitForLabel(app.staticTexts["backup.last"].firstMatch, prefix: "Last backup: "), app.staticTexts["backup.last"].firstMatch.label)
        let saved = app.staticTexts["backup.last"].firstMatch.label
        app.buttons["debug.closeWindow"].firstMatch.tap()
        XCTAssertTrue(waitForCount(copiesOfSettings, 0), "the window that saved has closed")
        // The other window was blocked while in the background (its tree already
        // holds the conflict view), and comes back blocked when the app is opened again.
        let conflict = app.descendants(matching: .any)["conflict.view"].firstMatch
        XCTAssertTrue(conflict.waitForExistence(timeout: 10), "the other window is blocked")
        app.activate()
        XCTAssertTrue(app.buttons["conflict.reload"].firstMatch.waitForExistence(timeout: 10))
        XCTAssertTrue(waitForHittable(app.buttons["conflict.reload"].firstMatch), "the blocked window is on screen")
        XCTAssertTrue(app.staticTexts["This Rota was changed in another window. Reload to see the latest version."].exists)
        XCTAssertTrue(app.buttons["conflict.saveCopy"].firstMatch.isHittable)
        XCTAssertEqual(app.staticTexts.matching(identifier: "screen.home").count, 0, "its content is replaced by the conflict view")
        settle(app)
        attachScreen(app, "conflict")
        try auditScreen(app)
        app.buttons["conflict.reload"].firstMatch.tap()
        let last = app.staticTexts["backup.last"].firstMatch
        XCTAssertTrue(last.waitForExistence(timeout: 10), "Reload unblocks the window")
        XCTAssertTrue(waitForLabel(last, saved), "the reloaded copy is the latest: \(last.label)")
        XCTAssertFalse(conflict.exists)

        // 2. Another writer saves under this window: its next save is refused and writes nothing.
        let file = try AppStoreFile.url()
        var document = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any])
        let version = try XCTUnwrap(document["saveVersion"] as? Int)
        XCTAssertEqual(version, 1)
        document["saveVersion"] = version + 1
        document["lastBackupAt"] = "2026-01-15T08:00:00.000Z"
        let theirs = try JSONSerialization.data(withJSONObject: document)
        try theirs.write(to: file, options: .atomic)
        try LocalFiles.clean(storage) // the same minute's file name would ask to replace the first export
        app.collectionViews.firstMatch.buttons["Settings"].firstMatch.tap()
        app.buttons["backup.export"].firstMatch.tap()
        try saveInExporter(app)
        XCTAssertTrue(conflict.waitForExistence(timeout: 10), "blocked again")
        XCTAssertEqual(try Data(contentsOf: file), theirs, "the refused save wrote nothing")
        app.buttons["conflict.reload"].firstMatch.tap()
        XCTAssertTrue(waitForLabel(last, prefix: "Last backup: 15 Jan 2026"), "the reloaded copy is the latest: \(last.label)")
        attachScreen(app, "after-reload")
        try LocalFiles.clean(storage)
    }

    @MainActor private func waitForHittable(_ element: XCUIElement) -> Bool {
        let predicate = NSPredicate(format: "hittable == true")
        return XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: predicate, object: element)], timeout: 15) == .completed
    }

    @MainActor private func waitForCount(_ query: XCUIElementQuery, _ count: Int) -> Bool {
        let predicate = NSPredicate { _, _ in query.count == count }
        return XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: predicate, object: nil)], timeout: 15) == .completed
    }
}
