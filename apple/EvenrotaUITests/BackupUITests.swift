// Plan 205 step 5 (UI): backups through the system's own Files pickers.
//   - restore a web-made golden picked in Files ("On My iPhone/iPad"), with
//     the confirmation naming what it replaces;
//   - export through the system exporter, saved to the same place; the
//     "Last backup" label updates and survives a relaunch;
//   - the accessibility audit on Settings with data, light and AX5 dark.
// The golden is copied into the simulator's local Files storage first (the
// simulator's files are on this Mac's disk); never into the app.
import XCTest

final class BackupUITests: XCTestCase {
    static let goldenName = "evenrota-uitest-v2-sample.json"
    static let departmentName = "قسم التجربة ٢٠٢٦ ۲۰۲۶"

    override func setUp() {
        continueAfterFailure = false
    }

    override func tearDown() {
        MainActor.assumeIsolated {
            XCUIDevice.shared.appearance = .light
        }
    }

    @MainActor func testRestoreAndExportThroughFiles() throws {
        let storage = try LocalFiles.folder()
        try LocalFiles.clean(storage)
        let golden = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "EvenrotaTests/Fixtures/backup-v2-sample.json")
        try FileManager.default.copyItem(at: golden, to: storage.appending(path: Self.goldenName))

        let app = XCUIApplication()
        app.launchArguments += ["-EvenrotaResetStore", "YES"]
        app.launch()
        openSettings(app)
        XCTAssertEqual(app.staticTexts["backup.last"].firstMatch.label, "No backup taken yet")
        attachScreen(app, "settings-empty")

        // Restore: the system's file picker, then our confirmation.
        app.buttons["backup.restore"].tap()
        try pick(Self.goldenName, in: app)
        let alert = app.alerts["Restore from backup?"]
        XCTAssertTrue(alert.waitForExistence(timeout: 20), "the confirmation")
        let message = alert.staticTexts.allElementsBoundByIndex.map(\.label).joined(separator: " ")
        XCTAssertTrue(message.contains("This replaces everything on this device: 1 departments"), message)
        XCTAssertTrue(message.contains(Self.departmentName), message)
        XCTAssertTrue(message.contains("Now on this device: 0 departments."), message)
        attachScreen(app, "restore-confirm")
        alert.buttons["restore.confirm"].firstMatch.tap()
        XCTAssertTrue(waitForLabel(app.staticTexts["save.status"].firstMatch, "All changes saved"))

        // The restored document's own last backup (26 March 2026, from the web).
        let last = app.staticTexts["backup.last"].firstMatch
        XCTAssertTrue(waitForLabel(last, prefix: "Last backup: "), last.label)
        let restoredLabel = last.label
        XCTAssertTrue(restoredLabel.contains("2026"), restoredLabel)

        // Export: the system's exporter, saved next to the golden.
        app.buttons["backup.export"].tap()
        try saveInExporter(app)
        XCTAssertTrue(waitForLabel(last, notEqualTo: restoredLabel), "the label updates: \(last.label)")
        XCTAssertTrue(last.label.hasPrefix("Last backup: "), last.label)
        XCTAssertTrue(app.staticTexts["save.status"].firstMatch.waitForExistence(timeout: 5))
        XCTAssertTrue(waitForLabel(app.staticTexts["save.status"].firstMatch, "All changes saved"))
        settle(app)
        attachScreen(app, "settings-after-export")
        try auditScreen(app)

        let exported = try XCTUnwrap(try LocalFiles.backups(in: storage).first, "the exported file is in Files")
        XCTAssertTrue(exported.lastPathComponent.hasPrefix("rota-backup-"))
        let text = try String(contentsOf: exported, encoding: .utf8)
        XCTAssertTrue(text.hasPrefix("{\n  \"app\": \"rota\",\n  \"schemaVersion\": 11,\n  \"exportedAt\": \""), "the web's envelope")
        XCTAssertTrue(text.contains(Self.departmentName))

        // Persisted: a relaunch shows the same last backup, and the dark AX5 Settings passes the audit.
        let label = last.label
        app.terminate()
        XCUIDevice.shared.appearance = .dark
        let again = XCUIApplication()
        again.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL", "-EvenrotaAppearance", "dark"]
        again.launch()
        openSettings(again)
        XCTAssertTrue(waitForLabel(again.staticTexts["backup.last"].firstMatch, label), "after relaunch: \(again.staticTexts["backup.last"].firstMatch.label)")
        settle(again)
        attachScreen(again, "settings-dark-AX5")
        try auditScreen(again)
        try LocalFiles.clean(storage)
    }

    /// A file that is not a backup is refused with the web's message, and nothing changes.
    @MainActor func testANonBackupFileIsRefused() throws {
        let storage = try LocalFiles.folder()
        try LocalFiles.clean(storage)
        try Data(#"{"app":"something-else","schemaVersion":2,"state":{}}"#.utf8).write(to: storage.appending(path: "evenrota-uitest-not-a-backup.json"))
        let app = XCUIApplication()
        app.launchArguments += ["-EvenrotaResetStore", "YES"]
        app.launch()
        openSettings(app)
        app.buttons["backup.restore"].tap()
        try pick("evenrota-uitest-not-a-backup.json", in: app)
        let error = app.staticTexts["restore.error"]
        XCTAssertTrue(error.waitForExistence(timeout: 20))
        XCTAssertEqual(error.label, "Could not restore this file: This file is not an Evenrota backup.")
        XCTAssertFalse(app.alerts.firstMatch.exists)
        XCTAssertEqual(app.staticTexts["backup.last"].firstMatch.label, "No backup taken yet")
        settle(app)
        attachScreen(app, "restore-refused")
        try auditScreen(app)
        try LocalFiles.clean(storage)
    }
}
