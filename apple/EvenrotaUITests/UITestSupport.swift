// Shared helpers for the plan 205 UI tests: Settings, the system's file
// picker and exporter, waiting for labels, the accessibility audit, screenshots,
// the simulator's local Files storage and the app's own store file.
import XCTest

extension XCTestCase {

    @MainActor func openSettings(_ app: XCUIApplication) {
        if app.tabBars.firstMatch.waitForExistence(timeout: 3) {
            app.tabBars.buttons["More"].tap()
            app.buttons["Settings"].firstMatch.tap()
        } else {
            app.collectionViews.firstMatch.buttons["Settings"].firstMatch.tap()
        }
        XCTAssertTrue(app.staticTexts["screen.settings"].waitForExistence(timeout: 5))
        let restore = app.buttons["backup.restore"]
        for _ in 0..<6 where !restore.isHittable {
            app.swipeUp()
        }
        XCTAssertTrue(restore.isHittable, "the backup buttons are on screen")
    }

    /// Picks a file in the system's document picker, under "On My iPhone" / "On My iPad".
    @MainActor func pick(_ name: String, in app: XCUIApplication) throws {
        // Always through Browse ▸ On My iPhone/iPad: Recents can list a stale
        // entry for a file an earlier run deleted and copied again.
        // iPhone: Recents / Shared / Browse tabs. iPad: a sidebar of locations, no Browse tab.
        let browse = app.buttons["Browse"].firstMatch
        let sidebarLocation = app.cells.matching(NSPredicate(format: "label BEGINSWITH 'On My'")).firstMatch
        let picker = NSPredicate { _, _ in browse.exists || sidebarLocation.exists }
        XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: picker, object: nil)], timeout: 15), .completed, "the file picker")
        if browse.exists, !browse.isSelected { browse.tap() }
        let title = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'On My'")).firstMatch
        let inFolder = app.otherElements.matching(NSPredicate(format: "identifier CONTAINS 'Source: com.apple.FileProvider.LocalStorage'")).firstMatch
        if !inFolder.waitForExistence(timeout: 3) {
            let location = app.cells.matching(NSPredicate(format: "label BEGINSWITH 'On My'")).firstMatch
            if location.waitForExistence(timeout: 5) { location.tap() } else if title.exists { title.tap() }
        }
        // The picker lists a file as a cell labelled "<full name, extension included>, json, <date>, <size>".
        // The cell is tapped, not its name: a tap on the name can start renaming it.
        let file = app.collectionViews["File View"].cells.matching(NSPredicate(format: "label BEGINSWITH %@", name + ",")).firstMatch
        if !file.waitForExistence(timeout: 10) {
            print("PICKER-TREE \(app.debugDescription)")
        }
        XCTAssertTrue(file.exists, "\(name) is listed in the picker")
        file.tap()
        // Some layouts select first and open with a button.
        let open = app.buttons["Open"].firstMatch
        if open.waitForExistence(timeout: 2), open.isEnabled { open.tap() }
    }

    /// Saves the exported file wherever the exporter opens ("On My iPhone/iPad" on a simulator).
    @MainActor func saveInExporter(_ app: XCUIApplication) throws {
        let save = app.buttons.matching(NSPredicate(format: "label IN {'Save', 'Move', 'Done'}")).firstMatch
        let browse = app.buttons["Browse"].firstMatch
        if !save.waitForExistence(timeout: 10) || !save.isEnabled {
            if browse.exists { browse.tap() }
        }
        let location = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'On My'")).firstMatch
        if location.waitForExistence(timeout: 3) { location.tap() }
        attachScreen(app, "exporter")
        if !save.waitForExistence(timeout: 10) {
            print("EXPORTER-TREE \(app.debugDescription)")
        }
        XCTAssertTrue(save.exists, "the exporter's Save button")
        save.tap()
    }

    @MainActor func waitForLabel(_ element: XCUIElement, _ label: String) -> Bool {
        let predicate = NSPredicate(format: "label == %@", label)
        return XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: predicate, object: element)], timeout: 15) == .completed
    }

    @MainActor func waitForLabel(_ element: XCUIElement, notEqualTo label: String) -> Bool {
        let predicate = NSPredicate(format: "label != %@", label)
        return XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: predicate, object: element)], timeout: 15) == .completed
    }

    /// Back to the top, where nothing sits under the translucent navigation bar,
    /// then lets scrolling and sheet animations finish before a screenshot or an audit.
    @MainActor func settle(_ app: XCUIApplication) {
        for _ in 0..<4 { app.swipeDown() }
        _ = app.otherElements["evenrota.never"].waitForExistence(timeout: 1.5)
    }

    @MainActor func waitForLabel(_ element: XCUIElement, prefix: String) -> Bool {
        let predicate = NSPredicate(format: "label BEGINSWITH %@", prefix)
        return XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: predicate, object: element)], timeout: 15) == .completed
    }

    /// performAccessibilityAudit(), with every issue printed. Two kinds of issue are handled:
    ///   - a contrast reading on an element that lies partly under the system's floating,
    ///     translucent tab bar is ignored and printed (plan 204): content scrolls beneath that
    ///     glass, so the pixels sampled there are the glass;
    ///   - an issue whose element no longer exists by the time it is reported (a List row
    ///     recycled while the audit scrolled) cannot be located, so the whole audit is run
    ///     again, up to three times. On the last run nothing is excused: a real issue
    ///     recurs on a located element, and an unlocatable one still fails.
    @MainActor func auditScreen(_ app: XCUIApplication) throws {
        for attempt in 1...3 {
            let chrome = app.tabBars.allElementsBoundByIndex.map(\.frame)
            var unlocatable = 0
            try app.performAccessibilityAudit { issue in
                let frame = issue.element?.frame ?? .null
                let underChrome = issue.auditType == .contrast && chrome.contains { $0.intersects(frame) }
                let lost = (frame.isNull || frame.isInfinite) && attempt < 3
                if lost { unlocatable += 1 }
                let verdict = underChrome ? "ignored (under the tab bar)" : lost ? "unlocatable (audit run again)" : "FAILED"
                print("AUDIT-ISSUE \(verdict): \(issue.compactDescription); "
                    + "element \(issue.element?.label ?? "?") frame \(frame); \(issue.detailedDescription)"
                    + (issue.element == nil ? "" : "; \(issue.element!.debugDescription.prefix(300))"))
                return underChrome || lost
            }
            if unlocatable == 0 { return }
            print("AUDIT-RETRY attempt \(attempt + 1) after \(unlocatable) unlocatable issue(s)")
        }
    }

    @MainActor func attachScreen(_ app: XCUIApplication, _ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}

/// The simulator's "On My iPhone/iPad" storage (the local Files provider), on this Mac's disk.
enum LocalFiles {
    static func folder() throws -> URL {
        // The runner's home is <device>/data/Containers/Data/Application/<id>.
        let data = URL(fileURLWithPath: NSHomeDirectory()).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
        let groups = data.appending(path: "Containers/Shared/AppGroup")
        for group in (try? FileManager.default.contentsOfDirectory(at: groups, includingPropertiesForKeys: nil)) ?? [] {
            let metadata = group.appending(path: ".com.apple.mobile_container_manager.metadata.plist")
            guard let plist = NSDictionary(contentsOf: metadata),
                  plist["MCMMetadataIdentifier"] as? String == "group.com.apple.FileProvider.LocalStorage" else { continue }
            let storage = group.appending(path: "File Provider Storage")
            try FileManager.default.createDirectory(at: storage, withIntermediateDirectories: true)
            return storage
        }
        throw XCTSkip("the simulator's local Files storage was not found under \(groups.path)")
    }

    /// The backups an export saved there, newest first.
    static func backups(in folder: URL) throws -> [URL] {
        try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: [.contentModificationDateKey])
            .filter { $0.lastPathComponent.hasPrefix("rota-backup-") }
            .sorted { $0.lastPathComponent > $1.lastPathComponent }
    }

    /// Removes this test's files: its goldens and any exported backups.
    static func clean(_ folder: URL) throws {
        for url in try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)
        where url.lastPathComponent.hasPrefix("evenrota-uitest-") || url.lastPathComponent.hasPrefix("rota-backup-") {
            try FileManager.default.removeItem(at: url)
        }
    }
}

/// The app's own store on the simulator (Application Support/Evenrota/state.json), on this Mac's disk.
enum AppStoreFile {
    static func url() throws -> URL {
        let data = URL(fileURLWithPath: NSHomeDirectory()).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
        let apps = data.appending(path: "Containers/Data/Application")
        for app in (try? FileManager.default.contentsOfDirectory(at: apps, includingPropertiesForKeys: nil)) ?? [] {
            let metadata = app.appending(path: ".com.apple.mobile_container_manager.metadata.plist")
            guard let plist = NSDictionary(contentsOf: metadata),
                  plist["MCMMetadataIdentifier"] as? String == "com.faisalpixels.evenrota" else { continue }
            return app.appending(path: "Library/Application Support/Evenrota/state.json")
        }
        throw XCTSkip("the app's container was not found under \(apps.path)")
    }
}
