// Shared helpers for the plan 205 UI tests: Settings, the system's file
// picker and exporter, waiting for labels, the accessibility audit, screenshots,
// the simulator's local Files storage and the app's own store file.
import XCTest

/// Plan 206b H1: the visible sliver is wholly in measured top system chrome.
enum TopEdgeAuditBand {
    static func contains(_ frame: CGRect, contrast: Bool, window: CGRect, navigationBars: [CGRect]) -> Bool {
        func finitePositive(_ rect: CGRect) -> Bool {
            [rect.origin.x, rect.origin.y, rect.size.width, rect.size.height, rect.maxX, rect.maxY].allSatisfy(\.isFinite)
                && rect.size.width > 0 && rect.size.height > 0
        }
        guard contrast, finitePositive(frame), finitePositive(window),
              frame.minY < window.minY, frame.maxY > window.minY,
              frame.minX >= window.minX, frame.maxX <= window.maxX else { return false }
        return navigationBars.contains { nav in
            finitePositive(nav) && nav.maxX > frame.minX && nav.minX < frame.maxX
                && nav.minY > window.minY && frame.maxY <= nav.minY
        }
    }
}

/// The audit's own chrome reserves (runAudit), shared with placement code so
/// a placed element is measured against the same bands the audit excuses.
enum AuditChrome {
    /// The home-indicator strip, treated as chrome on every device.
    static let homeIndicator: CGFloat = 25
    /// Liquid Glass washes content this far above a bottom bar (plan 206).
    static let barGlass: CGFloat = 40
    /// The navigation bar's blur ramp below its frame (plan 206).
    static let navigationRamp: CGFloat = 24

    /// Below the lowest navigation bar's ramp; above the tab bar's glass, or
    /// above the home-indicator strip's glass where there is no tab bar.
    static func clearBand(window: CGRect, navigationBottom: CGFloat, tabBarTop: CGFloat?) -> CGRect {
        let top = navigationBottom + navigationRamp
        let bottom = (tabBarTop ?? window.maxY - homeIndicator) - barGlass
        return CGRect(x: window.minX, y: top, width: window.width, height: bottom - top)
    }
}

/// The audit's time budget. Private XCTest behaviour, read from the Xcode 27.0
/// (27A266a) framework binaries on 2026-10-23, not documented by Apple and
/// liable to change: XCAXAuditConfiguration's init stores a 15 s timeout;
/// XCUIAccessibilityAudit replaces it with the test's effective
/// executionTimeAllowance (whole minutes, at least 60 s) only when test
/// timeouts are on; setting the allowance resets the test's timer. test.sh
/// turns test timeouts on with a one-hour allowance. Each audit runs with
/// this budget, and the previous allowance is restored after it, which
/// restarts the timer: the hang guard is an hour from the last audit, not
/// from the test's start. 221b's Code -56 ("Audit failed to complete in
/// time") was an audit over the 15 s limit; a larger tree takes longer, so
/// AUDIT-TIME records each audit's element count and duration.
enum AuditBudget {
    static let seconds: TimeInterval = 180
}

/// One content pan. The finger first travels a dead zone before content
/// moves, and a finger travel under the pan threshold can land as a tap
/// (r4: a 10 pt correction opened Residents). A small correction is
/// therefore split into two legs that each cross the threshold and sum to
/// the correction. The same rule on every device: no OS branch.
enum ContentPan {
    static let deadZone: CGFloat = 10
    static let minimumTravel: CGFloat = 44

    /// Content moves (positive moves content up) that sum to `offset`,
    /// each needing at least `minimumTravel` of finger travel.
    static func legs(for offset: CGFloat) -> [CGFloat] {
        guard offset.isFinite, offset != 0 else { return [] }
        let floor = minimumTravel - deadZone
        if abs(offset) >= floor { return [offset] }
        let sign: CGFloat = offset > 0 ? 1 : -1
        // Measured frames can leave a return leg just below the threshold
        // through rounding. Keep it one safe pan instead of overshooting again.
        if floor - abs(offset) <= 0.001 { return [sign * floor] }
        return [offset + sign * floor, -sign * floor]
    }

    static func fingerTravel(for leg: CGFloat) -> CGFloat { abs(leg) + deadZone }

    /// Where each try of one leg starts: at the band's far edge, so the
    /// longest move fits, then once more further in when that try moved
    /// nothing. A drag the simulator drops looks exactly like a scroll
    /// boundary (SE matrix 2026-10-28: the same -136 pt leg from the same
    /// state moved 136 pt in one run and 0 in the next), so a boundary is
    /// believed only after both. Every try stays 16 pt inside the band.
    static func starts(leg: CGFloat, band: CGRect, travel: CGFloat) -> [CGFloat] {
        let shift = min(max(0, band.height - 32 - travel), band.height / 4)
        return leg > 0 ? [band.maxY - 16, band.maxY - 16 - shift] : [band.minY + 16, band.minY + 16 + shift]
    }
}

/// Where one switch touch goes (review 2026-10-21: one rule for every
/// Setup switch on every device, from measured geometry, not the OS).
enum SwitchTouch {
    /// The middle half of the clear band: the r9/r10 touches that were
    /// not delivered sat in its outer quarters, near the sheet's bottom.
    static func band(clear: CGRect) -> CGRect { clear.insetBy(dx: 0, dy: clear.height / 4) }

    /// Where a touch is still safe when content cannot scroll further: 12 pt
    /// below the lowest navigation bar to 36 pt above the window's bottom,
    /// phase-2's SE override band (the last card of a form ends there).
    static func safeBand(window: CGRect, navigationBottom: CGFloat) -> CGRect {
        CGRect(x: window.minX, y: navigationBottom + 12, width: window.width,
               height: window.maxY - 36 - (navigationBottom + 12))
    }

    /// The unoccupied end of the track. The thumb rests at the trailing end
    /// when on; trailing is right unless the switch sits in the left half
    /// of its row (a right-to-left layout).
    static func point(native: CGRect, row: CGRect, isOn: Bool) -> CGPoint {
        let rightToLeft = native.midX < row.midX
        let thumbOnRight = isOn != rightToLeft
        return CGPoint(x: native.minX + native.width * (thumbOnRight ? 0.25 : 0.75), y: native.midY)
    }

    /// The content move (positive moves content up) that puts the native
    /// switch in the middle half of `clear` AND its whole row inside
    /// `clear`: the switch centred when both allow it, else the nearest
    /// move that keeps both, aimed up to 4 pt inside the limit because a
    /// pan lands within a point or two. Nil when no vertical move satisfies
    /// both (a row taller than the band allows, with its switch at one end).
    static func offset(native: CGRect, row: CGRect, clear: CGRect) -> CGFloat? {
        let middle = band(clear: clear)
        let low = max(native.maxY - middle.maxY, row.maxY - clear.maxY)
        let high = min(native.minY - middle.minY, row.minY - clear.minY)
        guard low <= high else { return nil }
        let margin = min(4, (high - low) / 2)
        return min(max(native.midY - clear.midY, low + margin), high - margin)
    }
}

/// Where an audited List row may rest (221b, 2026-10-28). The audit's size
/// probe recycles a List cell that crosses the window's top or bottom edge,
/// so an issue on a text of that cell that shows in the window has no
/// element: r9's phantom was the warmup value across the Pro Max's bottom
/// edge, and the SE's dark AX5 calls audit reported exactly the two texts of
/// the warmup cell across the top edge (cell -116...124, all three attempts).
/// The warmup audit in the same run had a cell across the bottom edge with
/// no text in the window, and passed. A crossing cell is harmless when none
/// of its text is inside the window. Moves are content moves; positive
/// moves content up.
enum ListEdge {
    typealias Cell = (cell: CGRect, texts: [CGRect])

    private static func finite(_ rect: CGRect) -> Bool {
        !rect.isNull && !rect.isInfinite && rect.minY.isFinite && rect.maxY.isFinite
    }

    /// Open intervals of moves after which a text shows in the window while
    /// its cell crosses a window edge: per text and per edge.
    static func unsafeMoves(window: CGRect, cells: [Cell]) -> [(CGFloat, CGFloat)] {
        cells.filter { finite($0.cell) }.flatMap { cell, texts in
            let crossings = [(cell.minY - window.minY, cell.maxY - window.minY),
                             (cell.minY - window.maxY, cell.maxY - window.maxY)]
            return texts.filter(finite).flatMap { text in
                let shown = (text.minY - window.maxY, text.maxY - window.minY)
                return crossings.map { (max($0.0, shown.0), min($0.1, shown.1)) }.filter { $0.0 < $0.1 }
            }
        }
    }

    /// How many texts of edge-crossing cells show in the window as the rows rest.
    static func shownTexts(window: CGRect, cells: [Cell]) -> Int {
        cells.filter { finite($0.cell) }.reduce(0) { count, cell in
            count + cell.texts.filter { text in
                unsafeMoves(window: window, cells: [(cell.cell, [text])]).contains { $0.0 < 0 && 0 < $0.1 }
            }.count
        }
    }

    /// Every move that keeps `target` inside `band` and shows no text of an
    /// edge-crossing cell. Moves 2 pt clear of each limit (the band's too,
    /// where it has room) come first, nearest first, because a pan lands
    /// within a point or two; exact limits follow, so a narrow place is
    /// still found. Empty when no move inside the band does.
    static func moves(target: CGRect, band: CGRect, window: CGRect, cells: [Cell]) -> [CGFloat] {
        let fullLow = target.maxY - band.maxY, fullHigh = target.minY - band.minY
        guard fullLow <= fullHigh else { return [] }
        let unsafe = unsafeMoves(window: window, cells: cells)
        var found: [CGFloat] = []
        for margin: CGFloat in [2, 0] {
            let room = min(margin, (fullHigh - fullLow) / 2)
            let low = fullLow + room, high = fullHigh - room
            let widened = unsafe.map { ($0.0 - margin, $0.1 + margin) }
            let candidates = [min(max(0, low), high), low, high] + widened.flatMap { [$0.0, $0.1] }
            let safe = candidates.filter { move in
                move >= low && move <= high && !widened.contains { $0.0 < move && move < $0.1 }
            }
            for move in safe.sorted(by: { abs($0) < abs($1) }) where !found.contains(where: { abs($0 - move) < 0.5 }) {
                found.append(move)
            }
        }
        return found
    }
}

extension XCTestCase {

    @MainActor func selectCompactSection(_ id: String, in app: XCUIApplication) {
        let button = app.buttons["navigation.\(id)"]
        guard button.waitForExistence(timeout: 15) else {
            XCTFail("Missing navigation destination: \(id)")
            return
        }
        let bar = app.descendants(matching: .any).matching(identifier: "navigation.sections").firstMatch
        func visible() -> Bool {
            !button.frame.isEmpty && app.windows.firstMatch.frame.contains(button.frame) && button.isHittable
        }
        for forward in [true, false] {
            for _ in 0..<12 where !visible() {
                guard bar.exists else { XCTFail("Missing section navigation"); return }
                if forward { bar.swipeLeft() } else { bar.swipeRight() }
            }
        }
        guard visible() else { XCTFail("Navigation destination is not visible: \(id)"); return }
        button.tap()
    }

    @MainActor func openSettings(_ app: XCUIApplication) {
        let settingsScreen = app.staticTexts["screen.settings"]
        if app.buttons["navigation.settings"].exists {
            selectCompactSection("settings", in: app)
        } else if app.tabBars.firstMatch.waitForExistence(timeout: 3) {
            let more = app.tabBars.buttons["More"]
            guard more.waitForExistence(timeout: 5), more.isHittable, more.isEnabled else {
                XCTFail("More must be available before opening Settings")
                return
            }
            more.tap()
            guard waitUntil({
                settingsScreen.exists || app.navigationBars["More"].exists
            }) else {
                XCTFail("More must show its list or the retained Settings destination")
                return
            }
            if !settingsScreen.exists {
                let settings = app.collectionViews.buttons["Settings"].firstMatch
                guard settings.waitForExistence(timeout: 5), settings.isHittable, settings.isEnabled else {
                    XCTFail("Settings must be available in the More list")
                    return
                }
                settings.tap()
            }
        } else {
            let settings = app.collectionViews.firstMatch.buttons["Settings"].firstMatch
            guard settings.waitForExistence(timeout: 5), settings.isHittable, settings.isEnabled else {
                XCTFail("Settings must be available in navigation")
                return
            }
            settings.tap()
        }
        guard settingsScreen.waitForExistence(timeout: 5) else {
            XCTFail("Settings did not open")
            return
        }
        let restore = app.buttons["backup.restore"]
        let surface = app.scrollViews.containing(.staticText, identifier: "screen.settings").firstMatch
        for _ in 0..<6 where !restore.isHittable {
            guard surface.exists else {
                XCTFail("Settings scroll surface is unavailable")
                return
            }
            surface.swipeUp()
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
        // iOS 27 also reopens straight inside the location the previous pick
        // left (round 14, 20261014-210529: no Browse tab and no location cell,
        // the file rows already listed), and its remote picker host took
        // 16.5 s of that run's first open to show anything. So on iOS 27 the
        // item view itself proves the picker is open, with twice the budget.
        // iOS 26 keeps the exact predicate and budget the SE runs pass with.
        var picker = NSPredicate { _, _ in browse.exists || sidebarLocation.exists }
        var openBudget = 15.0
        if #available(iOS 26.5, *) {
            let fileView = app.collectionViews["File View"].firstMatch
            picker = NSPredicate { _, _ in browse.exists || sidebarLocation.exists || fileView.exists }
            openBudget = 30
        }
        XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: picker, object: nil)], timeout: openBudget), .completed, "the file picker")
        if browse.exists, !browse.isSelected { browse.tap() }
        let title = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'On My'")).firstMatch
        let inFolder = app.otherElements.matching(NSPredicate(format: "identifier CONTAINS 'Source: com.apple.FileProvider.LocalStorage'")).firstMatch
        if !inFolder.waitForExistence(timeout: 3) {
            let location = app.cells.matching(NSPredicate(format: "label BEGINSWITH 'On My'")).firstMatch
            if location.waitForExistence(timeout: 5) { location.tap() } else if title.exists { title.tap() }
        }
        // iOS 26.5 ships the same backported picker as 27: the icon Cell's
        // Image is not hittable there either (SE3@26.5 stage-B failures), so
        // the modern path starts at 26.5, not 27.
        if #available(iOS 26.5, *) {
            // iOS 27's icon Cell is actionable, but its Image is not. In
            // icon mode the cell center can hit the wrapped, editable name,
            // and in the list mode another plan's runs leave behind the row
            // label drops the extension entirely ("april, Office Open XML
            // spreadsheet, 9:10 PM - 4 KB", round 14, 20261014-210529). So
            // drive Files to its own list layout and open the actual row,
            // matched by full name or stem. This mirrors 218b's 2dd35a1 so
            // the helpers converge when phase-2 merges its helper.
            let fileView = app.collectionViews["File View"].firstMatch
            XCTAssertTrue(fileView.waitForExistence(timeout: 5), "the Files item view")
            if (fileView.value as? String) != "List Mode" {
                let more = app.buttons["OverflowBarButtonItem"].firstMatch
                XCTAssertTrue(more.waitForExistence(timeout: 5), "Files view options")
                more.tap()
                let list = app.buttons["List"].firstMatch
                XCTAssertTrue(list.waitForExistence(timeout: 5), "Files list view option")
                list.tap()
            }
            let listed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == %@", "List Mode"), object: fileView)
            XCTAssertEqual(XCTWaiter.wait(for: [listed], timeout: 5), .completed, "Files changes to list view")
            let stem = (name as NSString).deletingPathExtension
            let file = fileView.cells.matching(NSPredicate(format: "label CONTAINS %@ OR identifier CONTAINS %@", name, stem)).firstMatch
            // iOS 26.5: the matched row can start below the fold — the cell is
            // only materialized once scrolled on screen, and it can stop at the
            // fold edge (exists but not hittable), so scroll until it is really
            // tappable; waitForExistence alone times out in a fuller folder
            // (rota-backup-* sorts last).
            for _ in 0..<20 {
                if file.exists && file.isHittable { break }
                fileView.swipeUp()
            }
            XCTAssertTrue(file.waitForExistence(timeout: 5), "\(name) is listed in the picker")
            waitForStableFrame(file)
            XCTAssertTrue(file.isEnabled, "the file row is enabled")
            XCTAssertTrue(file.isHittable, "the file opening target is hittable")
            let detail = XCTAttachment(string: file.debugDescription)
            detail.name = "picker-file-row"
            detail.lifetime = .keepAlways
            add(detail)
            file.tap()
        } else {
            // List rows are cells, tapped directly (never the name: a tap on the
            // name can start renaming it). Icon thumbnails are images above their
            // names (the name wraps without its extension there).
            let cell = app.descendants(matching: .cell).matching(NSPredicate(format: "label CONTAINS %@", name)).firstMatch
            let stem = ((name as NSString).deletingPathExtension as NSString).lastPathComponent
            let label = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", stem)).firstMatch
            let fileView = app.collectionViews["File View"].firstMatch
            for _ in 0..<12 {
                if cell.exists || label.exists { break }
                guard fileView.exists else { break }
                let before = fileView.cells.allElementsBoundByIndex.map { "\($0.identifier):\($0.frame)" }
                fileView.swipeUp()
                if cell.exists || label.exists { break }
                let after = fileView.cells.allElementsBoundByIndex.map { "\($0.identifier):\($0.frame)" }
                if !before.isEmpty && before == after { break }
            }
            if cell.waitForExistence(timeout: 5) {
                // Preserve the iOS 26 opening target used by the SE runs.
                let thumbnail = cell.images.firstMatch
                let target = thumbnail.exists ? thumbnail : cell
                waitForStableFrame(target)
                XCTAssertTrue(target.isHittable, "the file opening target is hittable")
                target.tap()
            } else {
                if !label.waitForExistence(timeout: 5) {
                    print("PICKER-TREE \(app.debugDescription)")
                    attachScreen(app, "picker-missing")
                }
                XCTAssertTrue(label.exists, "\(name) is listed in the picker")
                // The thumbnail sits above its name; tapping the name itself can
                // start renaming it.
                label.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.0)).withOffset(CGVector(dx: 0, dy: -60)).tap()
            }
        }
        // Some layouts select first and open with a button.
        let open = app.buttons["Open"].firstMatch
        if open.waitForExistence(timeout: 2), open.isEnabled { open.tap() }
        XCTAssertTrue(inFolder.waitForNonExistence(timeout: 5), "choosing the file dismisses the document picker")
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

    @MainActor func waitUntil(_ condition: @escaping () -> Bool) -> Bool {
        let predicate = NSPredicate { _, _ in MainActor.assumeIsolated { condition() } }
        return XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: predicate, object: nil)],
                             timeout: 15) == .completed
    }

    /// Clears a field and types, proving the result: select-all can miss
    /// (a keyboard switch drops it), so every existing character is also
    /// deleted one by one, then the landed value must read exactly as typed.
    @MainActor func clearAndType(_ element: XCUIElement, _ text: String, in app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        tapUntilKeyboard(element, in: app, file: file, line: line)
        deleteContents(element, in: app, file: file, line: line)
        element.typeText(text)
        var landed = false
        for _ in 0..<25 {
            if (element.value as? String) == text { landed = true; break }
            Thread.sleep(forTimeInterval: 0.2)
        }
        XCTAssertTrue(landed, "the field reads \(text.debugDescription)", file: file, line: line)
    }

    /// Selects all text and deletes it with the keyboard's own delete key
    /// (typing XCUIKeyboardKey.delete's raw value writes text, it does not
    /// delete). One tap per character, so a missed select-all still clears.
    @MainActor func deleteContents(_ element: XCUIElement, in app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        let current = element.value as? String ?? ""
        element.tap(withNumberOfTaps: 3, numberOfTouches: 1)
        // Keyboard keys carry labels, not identifiers, and the case differs
        // by keyboard ("delete" vs "Delete"): match either.
        let delete = app.keyboards.keys.matching(NSPredicate(format: "label ==[c] %@", "delete")).firstMatch
        XCTAssertTrue(delete.waitForExistence(timeout: 5), "the delete key", file: file, line: line)
        for _ in current {
            delete.tap()
        }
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
    /// Never on an open sheet: swiping down from the top can dismiss it.
    @MainActor func settle(_ app: XCUIApplication) {
        for _ in 0..<4 { app.swipeDown() }
        pause(app)
    }

    /// Lets sheet animations finish without touching the content.
    @MainActor func pause(_ app: XCUIApplication) {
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
    ///     again, up to three times. On the last run nothing is excused: an unlocatable
    ///     issue still fails. Located failures from every run are kept and recorded.
    ///
    /// On an iPad simulator the audit's sampling is a known-bad measurer
    /// (DECISIONS §52): the audit runs inside a non-strict expected failure,
    /// so its issues still print and record, but the walk continues to its
    /// final assertion. iPhones stay strict; a real iPad recompiles without
    /// targetEnvironment(simulator), so it is strict there too.
    ///
    /// `edgeTexts` (DECISIONS §88) is how many texts of List cells crossing a
    /// window edge show in the window, measured by the caller (ListEdge)
    /// where no reachable place avoids them. Up to that many contrast issues
    /// still unlocatable on the last attempt are expected, not failed.
    /// Located and non-contrast issues, and any more phantoms, stay strict.
    @MainActor func auditScreen(_ app: XCUIApplication, edgeTexts: Int = 0,
                               auditTypes: XCUIAccessibilityAuditType = .all,
                               strictContrastIdentifiers: Set<String> = []) throws {
        #if targetEnvironment(simulator)
        if UIDevice.current.userInterfaceIdiom == .pad {
            // Expected audit findings must not abort the rest of the walk.
            // Restore strict stopping before any subsequent flow assertion.
            let previous = continueAfterFailure
            continueAfterFailure = true
            defer { continueAfterFailure = previous }
            try XCTExpectFailure(
                "iPad simulator audit sampling — DECISIONS §52; recheck on a real iPad",
                options: .nonStrict()
            ) {
                try runAudit(app, edgeTexts: edgeTexts, auditTypes: auditTypes,
                             strictContrastIdentifiers: strictContrastIdentifiers)
            }
            return
        }
        #endif
        try runAudit(app, edgeTexts: edgeTexts, auditTypes: auditTypes,
                     strictContrastIdentifiers: strictContrastIdentifiers)
    }

    /// The audit itself: three attempts, excusing measured system chrome,
    /// fully off-viewport elements and unlocatable issues that vanish between
    /// runs. Pixel ratios are diagnostic only: an element crop can contain
    /// another control's pixels. One more case is not excused but expected: a contrast
    /// issue on the element labelled exactly "Grade" is the planner-verified
    /// sampling false positive (plan 206 round 3: near-white pixels on dark,
    /// far above 4.5:1). Plan 216b round 7 adds two more, pixel-verified the
    /// same way: "Balance group" (16.7:1) and the "Training Level for …"
    /// picker heading (15:1). They are matched by element label AND issue
    /// type only. DECISIONS §88 adds the "Add request" button (7.90:1),
    /// matched by its label, identifier and Button type too. All are
    /// re-raised after the audit as a non-strict expected failure, so every
    /// other issue stays strict.
    nonisolated static func isVerifiedContrastFalsePositive(_ label: String, identifier: String = "",
                                                            type: XCUIElement.ElementType = .any) -> Bool {
        label == "Grade" || label == "Balance group" || label.hasPrefix("Training Level for ")
            || (label == "Add request" && identifier == "inputs.requests.add" && type == .button)
    }

    /// Each attempt is one sample: an unlocatable issue triggers the bounded
    /// retry, which re-samples only what could not be located. Every located,
    /// unexcused issue from every attempt is carried forward (review
    /// 2026-10-21: a retry used to discard them; 221b r9's Add request failure
    /// passed that way) and recorded after the last attempt, with the attempt
    /// that saw it. The same element and issue in the same place on a later
    /// attempt is recorded once; any other look-alike is recorded on its own.
    /// An issue still unlocatable on attempt 3 is recorded too, and an audit
    /// that throws records what it carried before its error is rethrown,
    /// except up to `edgeTexts` contrast phantoms (auditScreen).
    @MainActor private func runAudit(_ app: XCUIApplication, edgeTexts: Int,
                                    auditTypes: XCUIAccessibilityAuditType,
                                    strictContrastIdentifiers: Set<String>) throws {
        print("AUDIT-TYPES \(auditTypes.rawValue)")
        var gradeContrast: String?
        var edgePhantoms: [String] = []
        var carried: [String: XCTIssue] = [:]
        var carriedOrder: [String] = []
        func carry(_ key: String, _ issue: XCTIssue) {
            if carried[key] == nil { carriedOrder.append(key); carried[key] = issue }
        }
        // Records every carried issue exactly once. With `stopping`, the
        // last one is recorded under the caller's continueAfterFailure, so
        // it stops the test as any strict failure would, with no extra issue.
        func recordCarried(stopping: Bool) {
            let previous = continueAfterFailure
            continueAfterFailure = true
            for (index, key) in carriedOrder.enumerated() {
                let issue = carried[key]!
                print("AUDIT-ISSUE FAILED (recorded): \(issue.compactDescription); \(issue.detailedDescription ?? "")")
                if stopping && index == carriedOrder.count - 1 { continueAfterFailure = previous }
                record(issue)
            }
            continueAfterFailure = previous
            carriedOrder = []
        }
        for attempt in 1...3 {
            var occurrences: [String: Int] = [:]
            // System translucent chrome: content scrolls beneath the floating
            // tab bar and the navigation bars, so pixels sampled there are glass.
            let bars = app.tabBars.allElementsBoundByIndex.map(\.frame)
            let navs = app.navigationBars.allElementsBoundByIndex.map(\.frame)
            print("AUDIT-CHROME bars \(bars) navs \(navs)")
            var chrome = bars + navs
            // The home indicator lives over the bottom edge on every device.
            let window = app.windows.firstMatch.frame
            if !window.isEmpty {
                chrome.append(CGRect(x: window.minX, y: window.maxY - AuditChrome.homeIndicator,
                                     width: window.width, height: AuditChrome.homeIndicator))
            }
            // Liquid Glass refracts content just above the floating tab bar:
            // thin light text there samples washed out even when its own pair
            // passes by a margin (plan 206: white on Accent is 6.3:1, yet the
            // lowest weekend chip fails where it nears the bar while its twin
            // 60pt higher passes, and designed 4.5:1 pairs fail outright under
            // the bar in the same run). The wash reaches about 35pt above the
            // bar's reported frame on the SE; 40pt covers it with a margin.
            // Elements there are excused like under-bar content, and printed.
            let glass = chrome.map { CGRect(x: $0.minX, y: $0.minY - AuditChrome.barGlass, width: $0.width,
                                            height: $0.height + AuditChrome.barGlass) }
            // The navigation bar's blur ramps below its reported frame; top
            // content sampled there reads washed out (plan 206: marginal
            // pairs fail at 18.5pt below the bar while strong pairs survive).
            let navGlass = navs.map { CGRect(x: $0.minX, y: $0.maxY, width: $0.width, height: AuditChrome.navigationRamp) }
            let windowFrame = app.windows.firstMatch.frame
            let scrollViews = app.scrollViews.allElementsBoundByIndex
            var unlocatable = 0
            // Tree size and audit time for every attempt, so a slow audit is
            // measured, never guessed (review 2026-10-21, Code -56).
            let elements = app.descendants(matching: .any).count
            let allowance = executionTimeAllowance
            executionTimeAllowance = AuditBudget.seconds
            let started = Date()
            var firstCallback: Date?
            var capturedFailureTypes = Set<String>()
            func elapsed(_ end: Date?) -> String { end.map { String(format: "%.2f", $0.timeIntervalSince(started)) } ?? "-" }
            defer { executionTimeAllowance = allowance }
            do {
                try app.performAccessibilityAudit(for: auditTypes) { issue in
                    if firstCallback == nil { firstCallback = Date() }
                    let frame = issue.element?.frame ?? .null
                    let strictContrast = issue.auditType == .contrast
                        && strictContrastIdentifiers.contains(issue.element?.identifier ?? "")
                    // Fully off-viewport content has no pixels to sample: the
                    // same element passes where a taller viewport shows it (the
                    // four-device matrix covers every part somewhere). Layout
                    // correctness itself is proven by the geometry assertions,
                    // not by sampling here. A partly visible element intersects
                    // the window and is audited as before.
                    let outsideWindow = !frame.isNull && !frame.isInfinite && !windowFrame.isEmpty && !windowFrame.intersects(frame)
                    // Contrast on text laid out wholly beyond the scroll view
                    // that contains it (same type, label and frame inside that
                    // scroll view) samples other pixels; it has none of its own.
                    let clipped = !outsideWindow && issue.auditType == .contrast && issue.element.map { element in
                        scrollViews.contains { scroll in
                            AuditContrast.isClippedOut(frame, by: scroll.frame)
                                && scroll.descendants(matching: element.elementType)
                                    .matching(NSPredicate(format: "label == %@", element.label))
                                    .allElementsBoundByIndex.contains { $0.frame == frame }
                        }
                    } ?? false
                    let offscreen = outsideWindow || clipped
                    let underChrome = issue.auditType == .contrast && chrome.contains { $0.intersects(frame) }
                    let inTabGlass = issue.auditType == .contrast && !underChrome && glass.contains { $0.intersects(frame) }
                    let inNavGlass = issue.auditType == .contrast && !underChrome && !inTabGlass && navGlass.contains { $0.intersects(frame) }
                    // H1: only the visible sliver wholly above a measured nav bar.
                    // Reaching below its top, invalid frames and other issue types
                    // do not qualify. No label-specific excuse is added.
                    let inTopEdge = TopEdgeAuditBand.contains(frame, contrast: issue.auditType == .contrast,
                                                             window: windowFrame, navigationBars: navs)
                    // The planner-verified Grade false positive (round 3): matched
                    // by element label AND issue type only, and only where the
                    // measured-chrome excuses above do not already cover it (a
                    // Grade label in the tab-bar glass is glass wash, excused as
                    // such). Recorded, not failed; re-raised as expected below.
                    if !strictContrast && !offscreen && !underChrome && !inTabGlass && !inNavGlass && !inTopEdge
                        && issue.auditType == .contrast, let element = issue.element,
                        Self.isVerifiedContrastFalsePositive(element.label, identifier: element.identifier,
                                                             type: element.elementType) {
                        let label = element.label
                        print("AUDIT-ISSUE expected (planner-verified false positive): \(issue.compactDescription); "
                            + "element \(label) frame \(frame); \(issue.detailedDescription)")
                        gradeContrast = "\(label) frame \(frame): \(issue.detailedDescription)"
                        return true
                    }
                    // A crop alone cannot establish target identity or occlusion.
                    // Retain measurements as evidence, never as a waiver.
                    if !offscreen && !underChrome && !inTabGlass && !inNavGlass && !inTopEdge,
                       let element = issue.element,
                       AuditContrast.canMeasure(contrast: issue.auditType == .contrast,
                                                staticText: element.elementType == .staticText,
                                                frame: frame, window: windowFrame) {
                        let context = XCTAttachment(screenshot: app.screenshot())
                        context.name = "Contrast context (unverified target): \(element.label)"
                        context.lifetime = .keepAlways
                        self.add(context)
                        let screenshot = element.screenshot()
                        let attachment = XCTAttachment(screenshot: screenshot)
                        attachment.name = "Contrast crop (unverified target): \(element.label)"
                        attachment.lifetime = .keepAlways
                        self.add(attachment)
                        let ratio = AuditContrast.ratio(in: screenshot.image.cgImage)
                        print("AUDIT-H2 diagnostic only; finding stays strict: "
                            + "\(ratio.map { String(format: "%.4f", $0) } ?? "unmeasurable"); "
                            + "\(issue.compactDescription); element \(element.label) frame \(frame); target identity unverified")
                    }
                    let lost = frame.isNull || frame.isInfinite
                    if lost { unlocatable += 1 }
                    if lost && attempt == 3 {
                        // The tree around a persistent phantom, bounded: the
                        // element list names what IS represented, so the missing
                        // pixels can be found by difference.
                        print("AUDIT-PHANTOM tree: \(app.debugDescription.prefix(3000))")
                    }
                    if !strictContrast && lost && attempt == 3 && issue.auditType == .contrast && edgePhantoms.count < edgeTexts {
                        print("AUDIT-ISSUE expected (List edge cell, DECISIONS §88): \(issue.compactDescription); "
                            + "\(issue.detailedDescription)")
                        edgePhantoms.append("\(issue.compactDescription): \(issue.detailedDescription)")
                        return true
                    }
                    let ignored = !strictContrast && (offscreen || inTopEdge || underChrome || inTabGlass || inNavGlass)
                    let verdict = strictContrast ? "FAILED (strict target)" : clipped ? "ignored (clipped by its scroll view)" : offscreen ? "ignored (off viewport)" : inTopEdge ? "ignored (top edge)" : underChrome ? "ignored (under the tab bar)" : inTabGlass ? "ignored (in the tab bar glass)" : inNavGlass ? "ignored (in the nav bar glass)" : lost && attempt < 3 ? "unlocatable (audit run again)" : "FAILED"
                    print("AUDIT-ISSUE \(verdict): \(issue.compactDescription); "
                        + "element \(issue.element?.label ?? "?") frame \(frame); \(issue.detailedDescription)"
                        + (issue.element == nil ? "" : "; \(issue.element!.debugDescription.prefix(300))"))
                    if !ignored && (!lost || attempt == 3) {
                        let category = String(describing: issue.auditType.rawValue)
                        if capturedFailureTypes.insert(category).inserted {
                            let hierarchy = XCTAttachment(string: app.debugDescription)
                            hierarchy.name = "Strict audit failure hierarchy, category \(category), attempt \(attempt)"
                            hierarchy.lifetime = .keepAlways
                            self.add(hierarchy)
                            self.attachScreen(app, "strict-audit-failure-category-\(category)-attempt-\(attempt)")
                        }
                        let element = issue.element
                        // Located: the element's type, identity, text and place, so
                        // look-alikes elsewhere never merge; the same element in
                        // the same place on a retry does. Moved, it counts again
                        // (over-reporting, never under-reporting).
                        let base = lost ? "unlocatable|\(issue.auditType.rawValue)|\(issue.compactDescription)|\(issue.detailedDescription)"
                            : "\(issue.auditType.rawValue)|\(element?.elementType.rawValue ?? 0)|\(element?.identifier ?? "")|"
                                + "\(element?.label ?? "")|\(issue.compactDescription)|\(frame.integral)"
                        // The nth exact repeat in this attempt stays distinct; a
                        // later attempt's nth matches this one's.
                        let occurrence = occurrences[base, default: 0]
                        occurrences[base] = occurrence + 1
                        carry("\(base)#\(occurrence)", XCTIssue(type: .assertionFailure,
                            compactDescription: issue.compactDescription,
                            detailedDescription: "attempt \(attempt): element \(element?.label ?? "?") "
                                + "(\(element?.identifier ?? "")) frame \(frame); \(issue.detailedDescription)",
                            sourceCodeContext: XCTSourceCodeContext(), associatedError: nil, attachments: []))
                    }
                    // Every issue is recorded below, after all callbacks, never
                    // by XCTest mid-audit.
                    return true
                }
            } catch {
                print("AUDIT-TIME attempt \(attempt): threw after \(elapsed(Date())) s; \(elements) elements; "
                    + "budget \(Int(AuditBudget.seconds)) s; \(error)")
                recordCarried(stopping: false)
                throw error
            }
            print("AUDIT-TIME attempt \(attempt): audit \(elapsed(firstCallback ?? Date())) s, with callbacks "
                + "\(elapsed(Date())) s; \(elements) elements; budget \(Int(AuditBudget.seconds)) s")
            if unlocatable == 0 || attempt == 3 { break }
            print("AUDIT-RETRY attempt \(attempt + 1) after \(unlocatable) unlocatable issue(s); "
                + "carrying \(carried.count) located failure(s) forward")
        }
        if let detail = gradeContrast {
            // With continueAfterFailure=false, even this already-expected
            // XCTFail terminates the test before the next screen is audited.
            let previous = continueAfterFailure
            continueAfterFailure = true
            defer { continueAfterFailure = previous }
            XCTExpectFailure(
                "Audit false positive, pixel-verified by the planner — DECISIONS §52 and §77",
                options: .nonStrict()
            ) {
                XCTFail(detail)
            }
        }
        if !edgePhantoms.isEmpty {
            let previous = continueAfterFailure
            continueAfterFailure = true
            defer { continueAfterFailure = previous }
            XCTExpectFailure("Unlocatable contrast issue in a List cell across a window edge — DECISIONS §88",
                             options: .nonStrict()) {
                edgePhantoms.forEach { XCTFail($0) }
            }
        }
        recordCarried(stopping: true)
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

/// The app's own container and store on the simulator, on this Mac's disk.
enum AppStoreFile {
    /// The app's data container, by its install metadata.
    static func container() throws -> URL {
        let data = URL(fileURLWithPath: NSHomeDirectory()).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
        let apps = data.appending(path: "Containers/Data/Application")
        for app in (try? FileManager.default.contentsOfDirectory(at: apps, includingPropertiesForKeys: nil)) ?? [] {
            let metadata = app.appending(path: ".com.apple.mobile_container_manager.metadata.plist")
            guard let plist = NSDictionary(contentsOf: metadata),
                  plist["MCMMetadataIdentifier"] as? String == "com.faisalpixels.evenrota" else { continue }
            return app
        }
        throw XCTSkip("the app's container was not found under \(apps.path)")
    }

    /// Application Support/Evenrota/state.json.
    static func url() throws -> URL {
        try container().appending(path: "Library/Application Support/Evenrota/state.json")
    }
}
