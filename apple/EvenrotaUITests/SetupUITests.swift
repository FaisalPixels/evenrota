// Plan 206 step 4 (UI): the setup steps 1–3 and the doctor import, on
// iPhone and iPad. Plan 206b extends it with steps 4–6 and the set-up
// checks. Invented data only:
//   - create a department (the sample) and walk steps 1–3, audited in light
//     and in dark mode at the largest accessibility text size;
//   - add a doctor through the form;
//   - import doctors from pasted text and from a hand-built invented .xlsx
//     (a stored-zip workbook written into the simulator's Files storage);
//   - walk steps 4–6: a template Slot, the Slot form (saved and refused),
//     move and remove, the Academic Day, a rule's strength and weight, a
//     cleared Grade limit, an Opening Balance cell and total, Finish setup;
//   - the set-up checks on a clean department and on one the engine
//     complains about;
//   - right-to-left mirroring of the step navigation;
//   - iPad landscape geometry for the setup card.
import XCTest

/// Choose an in-content audit position where totals captions do not straddle
/// the top sampling band. This changes scroll placement, never audit policy.
enum HolidayCaptionAuditPlacement {
    private static func finitePositive(_ frame: CGRect) -> Bool {
        [frame.minX, frame.minY, frame.maxX, frame.maxY, frame.width, frame.height].allSatisfy(\.isFinite)
            && frame.size.width > 0 && frame.size.height > 0
    }

    static func clearsNavigation(_ frames: [CGRect], navigationBottom: CGFloat, contentBand: CGRect, clearance: CGFloat = 8) -> Bool {
        !frames.isEmpty && navigationBottom.isFinite && finitePositive(contentBand) && frames.allSatisfy {
            finitePositive($0) && ($0.maxY <= navigationBottom - clearance || $0.minY >= contentBand.minY + clearance)
        }
    }

    static func targetY(caption: CGRect, captions: [CGRect], window: CGRect, navigationBottom: CGFloat, contentBand: CGRect) -> CGFloat? {
        let frames = [caption, window, contentBand] + captions
        guard !captions.isEmpty, frames.allSatisfy(finitePositive), navigationBottom.isFinite,
              navigationBottom >= window.minY, navigationBottom <= contentBand.minY else { return nil }
        let lower = contentBand.minY + caption.height / 2 + 16
        let upper = contentBand.maxY - caption.height / 2 - 16
        guard lower <= upper else { return nil }
        func clamped(_ value: CGFloat) -> CGFloat { min(upper, max(lower, value)) }
        // The nearest safe position is either the center or a boundary where
        // one caption is wholly under chrome or clear of its sampling edge.
        var candidates = [clamped(contentBand.midY), lower, upper]
        for frame in captions {
            candidates.append(clamped(navigationBottom - 16 - (frame.maxY - caption.midY)))
            candidates.append(clamped(contentBand.minY + 16 - (frame.minY - caption.midY)))
        }
        return candidates.filter { target in
            let moved = captions.map { $0.offsetBy(dx: 0, dy: target - caption.midY) }
            return clearsNavigation(moved, navigationBottom: navigationBottom, contentBand: contentBand, clearance: 16)
        }.min { abs($0 - contentBand.midY) < abs($1 - contentBand.midY) }
    }
}

/// 220b rounds 4-5: pick a Slot-form scroll offset with no visible
/// text in the navigation sampling band, anchored on the weekday
/// count field alone (round 5: the 137 pt "Doctors required" heading
/// at AX5 is not what the staffing audit measures, and requiring it
/// in content made the dark-AX5 SE site unsatisfiable). Pure
/// geometry, so the search failures are pinned by unit checks.
enum SlotFormAuditPlacement {
    struct Run: Equatable {
        let start: CGFloat
        let width: CGFloat
        var midpoint: CGFloat { start + width / 2 }
    }

    private static func finitePositive(_ frame: CGRect) -> Bool {
        [frame.minX, frame.minY, frame.maxX, frame.maxY, frame.width, frame.height].allSatisfy(\.isFinite)
            && frame.size.width > 0 && frame.size.height > 0
    }

    /// s moves the content up by s (negative s moves it down).
    private static func clears(_ frames: [CGRect], at s: CGFloat, navigationBottom: CGFloat, contentBand: CGRect, clearance: CGFloat) -> Bool {
        frames.allSatisfy {
            $0.maxY - s <= navigationBottom - clearance || $0.minY - s >= contentBand.minY + clearance
        }
    }

    /// Valid scroll positions, sampled every 2 pt over -320...960,
    /// grouped into runs exactly as the round-3 search sampled them.
    static func validRuns(frames: [CGRect], navigationBottom: CGFloat, contentBand: CGRect, clearance: CGFloat = 8) -> [Run] {
        guard !frames.isEmpty, frames.allSatisfy(finitePositive), navigationBottom.isFinite,
              finitePositive(contentBand) else { return [] }
        var runs: [Run] = []
        var runStart: CGFloat?
        var s: CGFloat = -320
        while s <= 960 {
            let ok = clears(frames, at: s, navigationBottom: navigationBottom, contentBand: contentBand, clearance: clearance)
            if ok {
                if runStart == nil { runStart = s }
            } else if let start = runStart {
                runs.append(Run(start: start, width: s - start))
                runStart = nil
            }
            s += 2
        }
        if let start = runStart { runs.append(Run(start: start, width: 962 - start)) }
        return runs
    }

    /// The round-3 policy, kept so its failure stays pinned: the
    /// smallest move with a run at least 16 pt wide, either direction.
    /// On the measured SE entry that rejected every nearby 12-14 pt
    /// window and chose -234, down toward the scroll top, where the
    /// resting layout itself violates the clearance.
    static func legacyTarget(in runs: [Run]) -> CGFloat? {
        let wide = runs.filter { $0.width >= 16 }
        let pool = wide.isEmpty ? runs : wide
        return pool.min { abs($0.midpoint) < abs($1.midpoint) }?.midpoint
    }

    /// The fallback floor (round 5): at least this much of the
    /// weekday field inside the content band. 44 is the field's full
    /// height at the default text size (and the minimum tap target),
    /// so an audit at this placement still samples a complete,
    /// hittable field in content while no text crosses the band.
    static let minimumWeekdayVisible: CGFloat = 44

    /// After moving up by s, the weekday count field is wholly in
    /// the content band, below the clearance at its top.
    static func weekdayInContent(at s: CGFloat, weekday: CGRect?, contentBand: CGRect, clearance: CGFloat = 8) -> Bool {
        guard let weekday else { return false }
        return finitePositive(weekday) && weekday.minY - s >= contentBand.minY + clearance
            && weekday.maxY - s <= contentBand.maxY
    }

    /// How much of the weekday field lies inside the content band
    /// after moving up by s (0 when the field is missing).
    static func weekdayVisibleHeight(at s: CGFloat, weekday: CGRect?, contentBand: CGRect) -> CGFloat {
        guard let weekday, finitePositive(weekday), finitePositive(contentBand) else { return 0 }
        return max(0, min(weekday.maxY - s, contentBand.maxY) - max(weekday.minY - s, contentBand.minY))
    }

    /// The acceptance the caller asserts: the weekday field wholly
    /// in content, or - only where no clearing window achieves
    /// that - at least the fallback floor of it in content.
    static func weekdayAnchorSatisfied(at s: CGFloat, weekday: CGRect?, contentBand: CGRect, clearance: CGFloat = 8) -> Bool {
        weekdayInContent(at: s, weekday: weekday, contentBand: contentBand, clearance: clearance)
            || weekdayVisibleHeight(at: s, weekday: weekday, contentBand: contentBand) >= minimumWeekdayVisible
    }

    /// Candidate offsets for one anchor stage: the s interval the
    /// stage allows, intersected with each wide clearing run.
    /// Forward candidates centre on their run (a 12 pt card-gap
    /// window is used from its middle, as round 4 proved on the
    /// SE light frames), clamped into the stage interval and inset
    /// 4 pt when an anchor edge binds; backward candidates are the
    /// smallest return (the feasible offset nearest zero, inset
    /// 4 pt), as round 4's return did. Each candidate is verified
    /// against the actual clearing and stage predicates.
    private static func candidates(in runs: [Run], frames: [CGRect], navigationBottom: CGFloat, contentBand: CGRect,
                                   clearance: CGFloat, stageLow: CGFloat, stageHigh: CGFloat,
                                   stageOK: (CGFloat) -> Bool) -> [CGFloat] {
        var out: [CGFloat] = []
        for run in runs {
            let runLast = run.start + run.width - 2
            let low = max(run.start, stageLow)
            let high = min(runLast, stageHigh)
            guard low <= high else { continue }
            func verified(_ s: CGFloat) -> CGFloat? {
                clears(frames, at: s, navigationBottom: navigationBottom, contentBand: contentBand, clearance: clearance)
                    && stageOK(s) ? s : nil
            }
            if high > 0 {
                var s = min(max(run.midpoint, max(low, 0)), high)
                if s == high, high < runLast, s - 4 >= low { s -= 4 }
                if s == low, low > run.start, s > 0, s + 4 <= high { s += 4 }
                if s > 0, let s = verified(s) { out.append(s) }
            }
            if low < 0 {
                var s = min(high, -2)
                if s - 4 >= low, verified(s - 4) != nil { s -= 4 }
                if let s = verified(s) { out.append(s) }
            }
            if low <= 0, high >= 0, let s = verified(0) { out.append(s) }
        }
        return out
    }

    /// Pick from one stage: forward windows first - a forward move
    /// only reveals new text deep in content, while a backward move
    /// reveals unmeasured text above and can hit the scroll top
    /// (round 4) - ranked by distance from the current offset in
    /// either direction within that order. Where forward still
    /// picks round 4's window (the SE light frames) the pick is
    /// unchanged; a backward return is taken only when no forward
    /// window satisfies the stage.
    private static func pick(_ candidates: [CGFloat]) -> CGFloat? {
        if candidates.contains(0) { return 0 }
        if let nearest = candidates.filter({ $0 > 0 }).min() { return nearest }
        return candidates.filter { $0 < 0 }.max()
    }

    /// The offset to drag to, or nil when no clearing window keeps
    /// the weekday field: stage 1 keeps it wholly in content;
    /// stage 2 (the round-5 AX5 case, where stage 1 is disjoint
    /// from every clearing run) keeps at least
    /// `minimumWeekdayVisible` of it in content. Never an
    /// unanchored window: round 4's final fallback returned the
    /// nearest forward run whatever it did to the field and the
    /// staffing section scrolled 1000 pt away. Nil means the
    /// caller fails at once with the frames. Offsets model only
    /// the measured frames, so the caller re-measures after a drag.
    static func target(frames: [CGRect], navigationBottom: CGFloat, contentBand: CGRect, window: CGRect,
                       weekday: CGRect?, clearance: CGFloat = 8, minimumRunWidth: CGFloat = 12) -> CGFloat? {
        guard finitePositive(window) else { return nil }
        let wide = validRuns(frames: frames, navigationBottom: navigationBottom, contentBand: contentBand, clearance: clearance)
            .filter { $0.width >= minimumRunWidth }
        guard !wide.isEmpty else { return nil }
        guard let weekday else {
            // No anchor frame imposes no constraint (pure-geometry
            // callers only; the staffing helper fails on a missing
            // field before consulting this).
            return pick(candidates(in: wide, frames: frames, navigationBottom: navigationBottom, contentBand: contentBand,
                                   clearance: clearance, stageLow: -.infinity, stageHigh: .infinity) { _ in true })
        }
        guard finitePositive(weekday) else { return nil }
        let wholly = candidates(in: wide, frames: frames, navigationBottom: navigationBottom, contentBand: contentBand,
                                clearance: clearance, stageLow: weekday.maxY - contentBand.maxY,
                                stageHigh: weekday.minY - (contentBand.minY + clearance)) {
            weekdayInContent(at: $0, weekday: weekday, contentBand: contentBand, clearance: clearance)
        }
        if let picked = pick(wholly) { return picked }
        guard weekday.height >= minimumWeekdayVisible else { return nil }
        let visible = candidates(in: wide, frames: frames, navigationBottom: navigationBottom, contentBand: contentBand,
                                 clearance: clearance, stageLow: weekday.minY - (contentBand.maxY - minimumWeekdayVisible),
                                 stageHigh: weekday.maxY - (contentBand.minY + minimumWeekdayVisible)) {
            weekdayVisibleHeight(at: $0, weekday: weekday, contentBand: contentBand) >= minimumWeekdayVisible
        }
        return pick(visible)
    }
}

/// Keep live captions out of the status strip before the burden audit.
/// H1 deliberately does not excuse a wholly positive-y caption there.
/// This chooses a scroll position; it changes no audit eligibility.
enum BurdenAuditPlacement {
    static func hasStatusText(_ frames: [CGRect], statusBottom: CGFloat) -> Bool {
        frames.contains { $0.minY >= 0 && $0.maxY <= statusBottom }
    }

    static func target(frames: [CGRect], anchor: CGRect, band: CGRect, statusBottom: CGFloat) -> CGFloat? {
        guard !frames.isEmpty, !anchor.isEmpty, !band.isEmpty,
              ([anchor, band] + frames).allSatisfy({ frame in
                  !frame.isNull && !frame.isInfinite && !frame.isEmpty
                      && [frame.minX, frame.minY, frame.maxX, frame.maxY].allSatisfy(\.isFinite)
              }), statusBottom.isFinite else { return nil }
        func valid(_ offset: CGFloat) -> Bool {
            band.contains(anchor.offsetBy(dx: 0, dy: -offset))
                && !hasStatusText(frames.map { $0.offsetBy(dx: 0, dy: -offset) }, statusBottom: statusBottom)
        }
        if valid(0) { return 0 }
        // A 34 pt content move plus the pan's 10 pt dead zone crosses the
        // gesture threshold. Prefer forward, then the nearest safe return.
        for direction in [CGFloat(1), CGFloat(-1)] {
            for distance in stride(from: CGFloat(34), through: 320, by: 2) {
                let offset = direction * distance
                if valid(offset) { return offset }
            }
        }
        return nil
    }
}

/// Keep each audited target fully visible without sampling text wholly
/// covered by the status bar or partially covered by bottom navigation.
enum SetupOverviewAuditPlacement {
    static func clears(_ frames: [CGRect], windowTop: CGFloat, top: CGFloat, bottom: CGFloat) -> Bool {
        frames.allSatisfy { frame in
            frame.maxY <= top || frame.minY >= bottom
                || (frame.minY >= top + 1 && frame.maxY <= bottom - 1)
        }
    }

    static func offset(frames: [CGRect], anchor: CGRect, windowTop: CGFloat,
                       top: CGFloat, bottom: CGFloat, forward: Bool = true, backward: Bool = true,
                       centered: Bool = false) -> CGFloat? {
        guard !frames.isEmpty, ([anchor] + frames).allSatisfy({
            !$0.isEmpty && !$0.isNull && !$0.isInfinite
                && [$0.minY, $0.maxY].allSatisfy(\.isFinite)
        }), [windowTop, top, bottom].allSatisfy(\.isFinite), top >= windowTop, bottom > top else { return nil }
        let low = max(anchor.maxY - bottom + 1, backward ? -CGFloat.greatestFiniteMagnitude : 0)
        let high = min(anchor.minY - top - 1, forward ? CGFloat.greatestFiniteMagnitude : 0)
        guard low <= high else { return nil }
        let candidates = Array(stride(from: ceil(low), through: floor(high), by: CGFloat(1)))
        let preferred = centered ? anchor.midY - (top + bottom) / 2 : 0
        return candidates.filter { offset in
            clears(frames.map { $0.offsetBy(dx: 0, dy: -offset) }, windowTop: windowTop, top: top, bottom: bottom)
        }.min {
            let first = abs($0 - preferred)
            let second = abs($1 - preferred)
            return first == second ? abs($0) < abs($1) : first < second
        }
    }
}

final class SetupUITests: XCTestCase {
    @MainActor func testSetupOverviewReferenceLight() throws {
        try captureSetupOverview(appearance: "light")
    }

    @MainActor func testSetupOverviewReferenceDark() throws {
        try captureSetupOverview(appearance: "dark")
    }

    @MainActor func testSetupOverviewRemainsReachableInPhoneLandscape() throws {
        guard UIDevice.current.userInterfaceIdiom == .phone else {
            throw XCTSkip("the phone overview keeps its routes in landscape")
        }
        let app = try launchSetupOverview(appearance: "light")
        defer { XCUIDevice.shared.orientation = .portrait }
        goToStep(app, "rules")
        XCTAssertTrue(waitForLabel(app.staticTexts["setup.stepTitle"], "Rules"))
        returnToSetupOverview(app)
        for orientation in [UIDeviceOrientation.landscapeLeft, .landscapeRight] {
            XCUIDevice.shared.orientation = orientation
            XCTAssertTrue(app.staticTexts["setup.overview.subtitle"].waitForExistence(timeout: 10))
            for id in ["setup.step.department", "setup.step.people", "setup.step.residents",
                       "setup.step.slots", "setup.step.rules", "setup.step.opening",
                       "setup.overview.importDoctors", "setup.overview.importRota", "setup.overview.continue"] {
                let button = app.buttons[id]
                XCTAssertTrue(button.waitForExistence(timeout: 5))
                XCTAssertTrue(scrollClearForTap(button, in: app))
                XCTAssertTrue(button.isHittable)
            }
            attachScreen(app, "setup-phone-landscape-\(orientation.rawValue)")
            tapVisible(app.buttons["setup.overview.continue"], in: app)
            XCTAssertTrue(waitForLabel(app.staticTexts["setup.stepTitle"], "Rules"))
            returnToSetupOverview(app)
        }
        XCUIDevice.shared.orientation = .portrait
        XCTAssertTrue(app.staticTexts["setup.overview.subtitle"].waitForExistence(timeout: 10))
        tapVisible(app.buttons["setup.overview.continue"], in: app)
        XCTAssertTrue(waitForLabel(app.staticTexts["setup.stepTitle"], "Rules"))
    }

    @MainActor private func launchSetupOverview(appearance: String, arguments: [String] = []) throws -> XCUIApplication {
        XCUIDevice.shared.orientation = .portrait
        XCUIDevice.shared.appearance = appearance == "dark" ? .dark : .light
        let app = XCUIApplication()
        app.launchArguments = ["-EvenrotaResetStore", "YES"]
        app.launch()
        XCTAssertTrue(app.descendants(matching: .any)["screen.home"].waitForExistence(timeout: 15))
        app.terminate()
        let target = try AppStoreFile.url()
        try FileManager.default.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(contentsOf: fixtureURL).write(to: target, options: .atomic)
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-EvenrotaAppearance", appearance] + arguments
        app.launch()
        XCTAssertTrue(app.buttons["home.doctorCount"].waitForExistence(timeout: 30))
        if app.buttons["navigation.home"].exists {
            tapVisible(app.buttons["home.doctorCount"], in: app)
        } else {
            let setup = app.collectionViews.buttons["Setup"].firstMatch
            XCTAssertTrue(setup.waitForExistence(timeout: 10))
            setup.tap()
        }
        XCTAssertTrue(app.staticTexts["screen.setup"].waitForExistence(timeout: 15))
        return app
    }

    @MainActor private func captureSetupOverview(appearance: String) throws {
        let app = try launchSetupOverview(appearance: appearance)
        XCTAssertEqual(app.staticTexts["setup.departmentName"].label,
                       "Example General Hospital: General Surgery (invented)")
        attachScreen(app, "setup-\(appearance)-top")
        goToStep(app, "department")
        XCTAssertTrue(app.navigationBars.firstMatch.waitForExistence(timeout: 5))
        let statusBottom = app.navigationBars.firstMatch.frame.minY
        returnToSetupOverview(app)
        let overviewScroll = app.scrollViews.containing(.staticText, identifier: "setup.departmentName").firstMatch
        XCTAssertGreaterThanOrEqual(overviewScroll.frame.minY, statusBottom,
                                    "Setup's scroll viewport must not extend behind the status-bar cover")
        XCTAssertEqual(app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH %@", "setup.shortcut.")).count, 0)
        try auditSetupOverview(app, anchor: app.staticTexts["setup.overview.subtitle"], top: statusBottom)
        try auditSetupOverview(app, anchor: app.buttons["setup.step.department"], top: statusBottom)
        let people = app.descendants(matching: .any).matching(identifier: "setup.overview.people").firstMatch
        XCTAssertTrue(scrollClearForTap(people, in: app))
        for grade in ["junior", "senior", "specialist", "consultant"] {
            let metric = app.descendants(matching: .any).matching(identifier: "setup.overview.grade.\(grade)").firstMatch
            XCTAssertTrue(metric.waitForExistence(timeout: 5))
            XCTAssertTrue(metric.label.contains("4"), "The acceptance fixture has four Doctors in each Grade")
        }
        attachScreen(app, "setup-\(appearance)-people")
        try auditSetupOverview(app, anchor: people, top: statusBottom)
        try auditSetupOverview(app, anchor: app.buttons["setup.step.slots"], top: statusBottom)
        XCTAssertTrue(scrollClearForTap(app.buttons["setup.step.rules"], in: app))
        XCTAssertEqual(app.staticTexts["setup.overview.slotCount"].label, "4")
        attachScreen(app, "setup-\(appearance)-rules")
        try auditSetupOverview(app, anchor: app.buttons["setup.step.rules"], top: statusBottom)
        let imports = app.descendants(matching: .any).matching(identifier: "setup.overview.imports").firstMatch
        try auditSetupOverview(app, anchor: imports, top: statusBottom)
        let continueButton = app.buttons["setup.overview.continue"]
        XCTAssertTrue(scrollClearForTap(continueButton, in: app))
        assertContinueClearsNavigation(app)
        let continueDestination = try XCTUnwrap(continueButton.staticTexts.allElementsBoundByIndex.last)
        try placeSetupOverviewForAudit(app, anchor: continueDestination, top: statusBottom)
        attachScreen(app, "setup-\(appearance)-imports-opening")
        let tracked = ["setup.step.people", "setup.step.residents", "setup.overview.continue"]
        let before = tracked.map { app.buttons[$0].frame }
        for (identifier, frame) in zip(tracked, before) {
            print("SETUP-FINAL-BEFORE \(identifier) \(frame)")
        }
        // Layout audits can scroll before contrast callbacks resolve their frames.
        try auditScreen(app, auditTypes: .contrast)
        attachScreen(app, "setup-final-after-audit")
        for (identifier, frame) in zip(tracked, before) {
            print("SETUP-FINAL-AFTER \(identifier) \(app.buttons[identifier].frame)")
            XCTAssertEqual(app.buttons[identifier].frame, frame, "Contrast sampling must keep its measured position")
        }
        try auditScreen(app, auditTypes: XCUIAccessibilityAuditType.all.subtracting(.contrast))
    }

    @MainActor private func auditSetupOverview(_ app: XCUIApplication, anchor: XCUIElement, top: CGFloat) throws {
        try placeSetupOverviewForAudit(app, anchor: anchor, top: top)
        let before = anchor.frame
        print("SETUP-CONTRAST-BEFORE \(anchor.identifier) \(before)")
        try auditScreen(app, auditTypes: .contrast)
        print("SETUP-CONTRAST-AFTER \(anchor.identifier) \(anchor.frame)")
        XCTAssertEqual(anchor.frame, before, "Contrast sampling must keep its measured position")
        try auditScreen(app, auditTypes: XCUIAccessibilityAuditType.all.subtracting(.contrast))
    }

    @MainActor private func placeSetupOverviewForAudit(_ app: XCUIApplication, anchor: XCUIElement, top: CGFloat) throws {
        XCTAssertTrue(anchor.exists)
        let navigation = app.descendants(matching: .any).matching(identifier: "navigation.sections").firstMatch
        let window = app.windows.firstMatch.frame
        let scroll = app.scrollViews.containing(.staticText, identifier: "setup.departmentName").firstMatch
        XCTAssertTrue(scroll.exists)
        let top = max(top, scroll.frame.minY)
        let bottom = min(navigation.frame.minY, scroll.frame.maxY)
        let band = CGRect(x: window.minX, y: top, width: window.width, height: bottom - top)
        var forward = true
        var backward = true
        for _ in 0..<8 {
            let frames = scroll.staticTexts.allElementsBoundByIndex.map(\.frame).filter {
                !$0.isEmpty && !$0.isNull && !$0.isInfinite
            }
            let offset = try XCTUnwrap(SetupOverviewAuditPlacement.offset(frames: frames, anchor: anchor.frame,
                windowTop: window.minY, top: top, bottom: bottom, forward: forward, backward: backward,
                centered: anchor.identifier == "setup.overview.people"),
                "No unclipped audit exposure for \(anchor.identifier): \(anchor.frame)")
            if offset == 0 {
                XCTAssertTrue(band.contains(anchor.frame))
                XCTAssertTrue(SetupOverviewAuditPlacement.clears(frames, windowTop: window.minY, top: top, bottom: bottom))
                print("SETUP-AUDIT-EXPOSURE \(anchor.identifier) \(anchor.frame), band \(band)")
                attachScreen(app, "setup-audit-exposure-\(anchor.identifier.isEmpty ? anchor.label : anchor.identifier)")
                return
            }
            let moved = try XCTUnwrap(panContent(app, by: offset, within: band.insetBy(dx: 0, dy: band.height * 0.1),
                                               atX: band.minX + 24, settling: anchor))
            if abs(moved) < 1 {
                if offset > 0 { forward = false } else { backward = false }
            }
        }
        XCTFail("Could not place the complete target for audit: \(anchor.identifier)")
    }

    func testSetupOverviewAuditPlacementKeepsTargetsVisible() throws {
        let clippedSlotNames = CGRect(x: 32, y: 12.5, width: 284.5, height: 58)
        let continueButton = CGRect(x: 16, y: 467.5, width: 343, height: 86)
        let finalFrames = [clippedSlotNames, continueButton]
        XCTAssertFalse(SetupOverviewAuditPlacement.clears(finalFrames,
            windowTop: 0, top: 36, bottom: 569.5))
        let finalOffset = try XCTUnwrap(SetupOverviewAuditPlacement.offset(frames: finalFrames,
            anchor: continueButton, windowTop: 0, top: 36, bottom: 569.5))
        XCTAssertNotEqual(finalOffset, 0, "A tappable Continue does not imply an unclipped audit exposure")
        XCTAssertTrue(SetupOverviewAuditPlacement.clears(finalFrames.map { $0.offsetBy(dx: 0, dy: -finalOffset) },
            windowTop: 0, top: 36, bottom: 569.5))
        XCTAssertTrue(CGRect(x: 0, y: 36, width: 375, height: 533.5)
            .contains(continueButton.offsetBy(dx: 0, dy: -finalOffset)))
        let continueDestination = CGRect(x: 32, y: 525.5, width: 177, height: 18)
        let bottomFrames = [clippedSlotNames, continueDestination]
        XCTAssertNil(SetupOverviewAuditPlacement.offset(frames: bottomFrames, anchor: continueButton,
            windowTop: 0, top: 36, bottom: 569.5, forward: false))
        let bottomOffset = try XCTUnwrap(SetupOverviewAuditPlacement.offset(frames: bottomFrames,
            anchor: continueDestination, windowTop: 0, top: 36, bottom: 569.5, forward: false))
        XCTAssertTrue(SetupOverviewAuditPlacement.clears(bottomFrames.map { $0.offsetBy(dx: 0, dy: -bottomOffset) },
            windowTop: 0, top: 36, bottom: 569.5))
        XCTAssertFalse(SetupOverviewAuditPlacement.clears([CGRect(x: 0, y: 19, width: 90, height: 20)],
            windowTop: 0, top: 20, bottom: 587), "Text crossing the top content edge is not fully exposed")
        XCTAssertFalse(SetupOverviewAuditPlacement.clears([CGRect(x: 0, y: 30, width: 90, height: 12)],
            windowTop: 0, top: 36, bottom: 587), "Text crossing the scroll viewport top is not fully exposed")
        XCTAssertTrue(SetupOverviewAuditPlacement.clears([CGRect(x: 0, y: 20, width: 90, height: 12)],
            windowTop: 0, top: 36, bottom: 587), "Wholly off-viewport text has no visible fragment")
        let subtitle = CGRect(x: 16, y: 13.6667, width: 171, height: 20.3333)
        let consultant = CGRect(x: 226, y: 412, width: 75, height: 18)
        let slot = CGRect(x: 32, y: 829, width: 125, height: 18)
        let frames = [subtitle, consultant, slot]
        XCTAssertFalse(SetupOverviewAuditPlacement.clears(frames, windowTop: 0, top: 62, bottom: 842))
        let offset = try XCTUnwrap(SetupOverviewAuditPlacement.offset(frames: frames, anchor: consultant,
                                                                    windowTop: 0, top: 62, bottom: 842))
        let shifted = frames.map { $0.offsetBy(dx: 0, dy: -offset) }
        XCTAssertTrue(SetupOverviewAuditPlacement.clears(shifted, windowTop: 0, top: 62, bottom: 842))
        XCTAssertTrue(CGRect(x: 0, y: 62, width: 440, height: 780).contains(consultant.offsetBy(dx: 0, dy: -offset)))
        XCTAssertNil(SetupOverviewAuditPlacement.offset(frames: frames, anchor: CGRect(x: 0, y: 0, width: 440, height: 900),
                                                       windowTop: 0, top: 62, bottom: 842))
        let people = CGRect(x: 16, y: 334, width: 343, height: 233)
        let labels = [CGRect(x: 32, y: 380, width: 90, height: 20)]
        let centered = try XCTUnwrap(SetupOverviewAuditPlacement.offset(frames: labels, anchor: people,
            windowTop: 0, top: 20, bottom: 587, centered: true))
        XCTAssertEqual(people.midY - centered, (20 + 587) / CGFloat(2), accuracy: 1)
        XCTAssertTrue(SetupOverviewAuditPlacement.clears(labels.map { $0.offsetBy(dx: 0, dy: -centered) },
            windowTop: 0, top: 20, bottom: 587))
        let header = CGRect(x: 16, y: 145, width: 171.5, height: 20.5)
        let headerFrames = [CGRect(x: 16, y: 36, width: 122.5, height: 28),
                            CGRect(x: 16, y: 80, width: 43, height: 16),
                            CGRect(x: 16, y: 100, width: 91.5, height: 41),
                            header, CGRect(x: 32, y: 572, width: 147.5, height: 44)]
        let headerOffset = try XCTUnwrap(SetupOverviewAuditPlacement.offset(frames: headerFrames, anchor: header,
            windowTop: 0, top: 36, bottom: 587, backward: false))
        XCTAssertEqual(headerOffset, 30)
        XCTAssertTrue(CGRect(x: 0, y: 36, width: 375, height: 551)
            .contains(header.offsetBy(dx: 0, dy: -headerOffset)))
    }

    @MainActor func testSetupOverviewRoutesImportsAndLiveSummary() throws {
        let app = try launchSetupOverview(appearance: "light")
        for step in ["department", "people", "residents", "slots", "rules", "opening"] {
            goToStep(app, step)
            returnToSetupOverview(app)
        }
        tapVisible(app.buttons["setup.overview.continue"], in: app)
        XCTAssertTrue(waitForLabel(app.staticTexts["setup.stepTitle"], "Opening Balance"))
        returnToSetupOverview(app)
        let before = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: AppStoreFile.url())) as? NSDictionary)
        for id in ["setup.overview.importDoctors", "setup.overview.importRota"] {
            tapVisible(app.buttons[id], in: app)
            XCTAssertTrue(app.buttons["import.file"].waitForExistence(timeout: 10))
            attachScreen(app, id)
            tapVisible(app.buttons["import.cancel"], in: app)
            XCTAssertTrue(app.staticTexts["screen.setup"].waitForExistence(timeout: 10))
            let after = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: AppStoreFile.url())) as? NSDictionary)
            XCTAssertEqual(after, before)
        }
        goToStep(app, "department")
        let name = "Example General Hospital: Teaching Unit (invented)"
        clearAndType(app.textFields["setup.department.name"], name, in: app)
        returnToSetupOverview(app)
        XCTAssertTrue(waitForLabel(app.staticTexts["setup.departmentName"], name))
    }

    @MainActor func testSetupOverviewLargestTextAndRTL() throws {
        for appearance in ["light", "dark"] {
            var arguments = ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
            if appearance == "dark" {
                arguments += ["-AppleTextDirection", "YES", "-NSForceRightToLeftWritingDirection", "YES", "-EvenrotaForceRTL", "YES"]
            }
            let app = try launchSetupOverview(appearance: appearance, arguments: arguments)
            attachScreen(app, "setup-\(appearance)-largest-top")
            for step in ["department", "people", "residents", "slots", "rules", "opening"] {
                let button = app.buttons["setup.step.\(step)"]
                XCTAssertTrue(button.waitForExistence(timeout: 5))
                XCTAssertTrue(scrollClearForTap(button, in: app))
                XCTAssertTrue(button.isHittable)
                attachScreen(app, "setup-\(appearance)-largest-\(step)")
            }
            for id in ["setup.overview.importDoctors", "setup.overview.importRota", "setup.overview.continue"] {
                let button = app.buttons[id]
                XCTAssertTrue(scrollClearForTap(button, in: app))
                XCTAssertTrue(button.isHittable)
            }
            assertContinueClearsNavigation(app)
            let openingHint = app.buttons["setup.step.opening"].staticTexts["Review previous Calls and starting totals."]
            try auditSetupOverview(app, anchor: openingHint, top: app.windows.firstMatch.frame.minY)
            goToStep(app, "rules")
            returnToSetupOverview(app)
            tapVisible(app.buttons["setup.overview.continue"], in: app)
            XCTAssertTrue(waitForLabel(app.staticTexts["setup.stepTitle"], "Rules"))
            app.terminate()
        }
        XCUIDevice.shared.appearance = .light
    }

    @MainActor private func assertContinueClearsNavigation(_ app: XCUIApplication) {
        let button = app.buttons["setup.overview.continue"]
        let navigation = app.descendants(matching: .any).matching(identifier: "navigation.sections").firstMatch
        XCTAssertTrue(navigation.exists)
        XCTAssertLessThanOrEqual(button.frame.maxY, navigation.frame.minY,
                                 "The whole Continue setup button must scroll above navigation")
        attachScreen(app, "setup-continue-clear-of-navigation")
    }

    @MainActor private func returnToSetupOverview(_ app: XCUIApplication) {
        let back = app.navigationBars.buttons["BackButton"].firstMatch
        XCTAssertTrue(back.waitForExistence(timeout: 5))
        tapVisible(back, in: app)
        XCTAssertTrue(app.staticTexts["screen.setup"].waitForExistence(timeout: 10))
    }

    override func setUp() {
        continueAfterFailure = false
    }

    override func tearDown() {
        MainActor.assumeIsolated {
            XCUIDevice.shared.orientation = .portrait
            XCUIDevice.shared.appearance = .light
        }
    }

    func testBurdenAuditPlacementClearsThePositiveStatusCaption() throws {
        let weekend = CGRect(x: 44, y: 0.6691579633170477, width: 102.3333, height: 17.6667)
        let holiday = CGRect(x: 44, y: 82.6692, width: 100, height: 17.6667)
        let anchor = CGRect(x: 44, y: 748, width: 350, height: 61)
        let band = CGRect(x: 0, y: 140, width: 440, height: 693)
        let frames = [weekend, holiday, anchor]
        XCTAssertTrue(BurdenAuditPlacement.hasStatusText(frames, statusBottom: 62))
        let offset = try XCTUnwrap(BurdenAuditPlacement.target(frames: frames, anchor: anchor, band: band, statusBottom: 62))
        XCTAssertEqual(offset, 34)
        XCTAssertFalse(BurdenAuditPlacement.hasStatusText(frames.map { $0.offsetBy(dx: 0, dy: -offset) }, statusBottom: 62))
        XCTAssertTrue(band.contains(anchor.offsetBy(dx: 0, dy: -offset)))
        XCTAssertNil(BurdenAuditPlacement.target(frames: frames, anchor: anchor,
                                                band: CGRect(x: 0, y: 140, width: 440, height: 20), statusBottom: 62))
    }

    /// H1 is a measured Contrast boundary, never a general clipping excuse.
    func testTopEdgeContrastRuleStaysStrict() {
        let window = CGRect(x: 0, y: 0, width: 440, height: 956)
        let nav = CGRect(x: 0, y: 62, width: 440, height: 54)
        let caption = CGRect(x: 44, y: -8.522716456057879, width: 80.6667, height: 17.6667)
        func excused(_ frame: CGRect, contrast: Bool = true, navs: [CGRect]? = nil) -> Bool {
            TopEdgeAuditBand.contains(frame, contrast: contrast, window: window, navigationBars: navs ?? [nav])
        }
        XCTAssertTrue(excused(caption), "the measured Holiday Calls status-band sliver")
        XCTAssertTrue(excused(CGRect(x: 44, y: -8, width: 80, height: 70)), "ending exactly at navigation top")
        XCTAssertFalse(excused(CGRect(x: 44, y: -8, width: 80, height: 70.1)), "reaching below navigation top stays strict")
        XCTAssertFalse(excused(caption, contrast: false), "every non-contrast issue stays strict")
        for invalid in [CGRect.null, CGRect.infinite,
                        CGRect(x: CGFloat.nan, y: -8, width: 80, height: 18),
                        CGRect(x: 44, y: -8, width: CGFloat.infinity, height: 18),
                        CGRect(x: 44, y: -8, width: 80, height: CGFloat.nan)] {
            XCTAssertFalse(excused(invalid), "non-finite frame stays strict: \(invalid)")
        }
        XCTAssertFalse(excused(CGRect(x: 44, y: 0, width: 80, height: 18)), "fully in-window caption is audited")
        XCTAssertFalse(excused(CGRect(x: 44, y: 108, width: 96, height: 58.5)),
                       "the round-7 SE Calls finding reaches content and cannot qualify for H1")
        XCTAssertFalse(excused(CGRect(x: 44, y: -18, width: 80, height: 18)), "must end below window top")
        XCTAssertFalse(excused(CGRect(x: -1, y: -8, width: 80, height: 18)), "horizontal overflow stays strict")
        XCTAssertFalse(excused(CGRect(x: 400, y: -8, width: 80, height: 18)), "trailing overflow stays strict")
        XCTAssertFalse(excused(CGRect(x: 44, y: -8, width: 0, height: 18)), "positive size is required")
        XCTAssertFalse(excused(CGRect(x: 44, y: -8, width: -20, height: 18)), "negative raw width stays strict")
        XCTAssertFalse(excused(CGRect(x: 44, y: 10, width: 80, height: -18)), "negative raw height stays strict")
        XCTAssertFalse(excused(caption, navs: []), "a measured navigation bar is required")
        XCTAssertFalse(excused(caption, navs: [CGRect(x: 200, y: 62, width: 240, height: 54)]), "navigation must overlap horizontally")
        XCTAssertFalse(excused(caption, navs: [CGRect(x: 0, y: 0, width: 440, height: 54)]), "navigation must start below window top")
        let shiftedWindow = CGRect(x: 10, y: 20, width: 440, height: 956)
        XCTAssertTrue(TopEdgeAuditBand.contains(caption.offsetBy(dx: 10, dy: 20), contrast: true,
                                              window: shiftedWindow, navigationBars: [nav.offsetBy(dx: 10, dy: 20)]),
                      "uses measured window origin")
    }

    /// Review 2026-10-21: one pan rule, one switch-touch rule and one clear
    /// band on every device, from measured geometry only.
    func testSharedGestureGeometryHasNoDeviceBranch() {
        for offset: CGFloat in [-300, -34, -33.999999999999986, -12, -1, 1, 5, 33, 33.999999999999986, 34, 120] {
            let legs = ContentPan.legs(for: offset)
            XCTAssertEqual(legs.reduce(0, +), offset, accuracy: 0.001, "the legs sum to the correction \(offset)")
            XCTAssertTrue(legs.allSatisfy { ContentPan.fingerTravel(for: $0) >= ContentPan.minimumTravel },
                          "every leg crosses the pan threshold: \(legs)")
        }
        XCTAssertEqual(ContentPan.legs(for: 12), [46, -34])
        let measuredReturn: CGFloat = 28 - 61.999999999999986
        XCTAssertEqual(ContentPan.legs(for: measuredReturn), [-34],
                       "rounding must not turn the return leg into another overshoot")
        XCTAssertEqual(ContentPan.legs(for: -measuredReturn), [34])
        XCTAssertEqual(ContentPan.legs(for: 0), [])
        XCTAssertEqual(ContentPan.legs(for: .nan), [])

        // A leg that moved nothing is tried once more further in; every try
        // stays 16 pt inside the band (the SE Slot-form band, matrix 2026-10-28).
        let slotBand = CGRect(x: 0, y: 132, width: 375, height: 404)
        XCTAssertEqual(ContentPan.starts(leg: -136, band: slotBand, travel: 146), [148, 249])
        XCTAssertEqual(ContentPan.starts(leg: 76, band: slotBand, travel: 86), [520, 419])
        XCTAssertEqual(ContentPan.starts(leg: 400, band: slotBand, travel: 372), [520, 520], "no room: the same start again")
        for (leg, travel) in [(-136, 146), (76, 86), (-24, 44), (362, 372)] as [(CGFloat, CGFloat)] {
            for start in ContentPan.starts(leg: leg, band: slotBand, travel: travel) {
                let end = start + (leg > 0 ? -travel : travel)
                XCTAssertTrue([start, end].allSatisfy { $0 >= slotBand.minY + 16 && $0 <= slotBand.maxY - 16 },
                              "leg \(leg) from \(start) to \(end) stays inside the band")
            }
        }

        // Left-to-right: the switch is trailing (right); off rests left.
        let ltrRow = CGRect(x: 16, y: 300, width: 400, height: 44)
        let ltr = CGRect(x: 349, y: 306, width: 51, height: 31)
        XCTAssertEqual(SwitchTouch.point(native: ltr, row: ltrRow, isOn: false).x, 349 + 51 * 0.75, accuracy: 0.001)
        XCTAssertEqual(SwitchTouch.point(native: ltr, row: ltrRow, isOn: true).x, 349 + 51 * 0.25, accuracy: 0.001)
        // Right-to-left mirrors both the switch's place and its thumb.
        let rtl = CGRect(x: 32, y: 306, width: 51, height: 31)
        XCTAssertEqual(SwitchTouch.point(native: rtl, row: ltrRow, isOn: false).x, 32 + 51 * 0.25, accuracy: 0.001)
        XCTAssertEqual(SwitchTouch.point(native: rtl, row: ltrRow, isOn: true).x, 32 + 51 * 0.75, accuracy: 0.001)
        XCTAssertEqual(SwitchTouch.point(native: ltr, row: ltrRow, isOn: false).y, ltr.midY)

        // The audit's own reserves: tab bar glass, else home-indicator glass.
        let window = CGRect(x: 0, y: 0, width: 375, height: 667)
        XCTAssertEqual(AuditChrome.clearBand(window: window, navigationBottom: 96, tabBarTop: 618),
                       CGRect(x: 0, y: 120, width: 375, height: 458))
        XCTAssertEqual(AuditChrome.clearBand(window: window, navigationBottom: 56, tabBarTop: nil).maxY, 667 - 65)
        XCTAssertEqual(SwitchTouch.band(clear: CGRect(x: 0, y: 100, width: 375, height: 400)),
                       CGRect(x: 0, y: 200, width: 375, height: 200))

        // A tall row with its switch at the bottom (AX5): centring the switch
        // alone leaves the row's top under chrome, so the move is clamped to
        // keep both, 4 pt inside the limit (review 2026-10-28).
        let clear = CGRect(x: 0, y: 100, width: 375, height: 400)
        let tallRow = CGRect(x: 16, y: 60, width: 343, height: 260)
        let bottomSwitch = CGRect(x: 300, y: 289, width: 51, height: 31)
        XCTAssertEqual(SwitchTouch.offset(native: bottomSwitch, row: tallRow, clear: clear), -44)
        // A row that already fits takes the plain centring move.
        let shortRow = CGRect(x: 16, y: 280, width: 343, height: 50)
        XCTAssertEqual(SwitchTouch.offset(native: bottomSwitch, row: shortRow, clear: clear), 4.5)
        // A row taller than the band, its switch at one end, cannot satisfy both.
        XCTAssertNil(SwitchTouch.offset(native: CGRect(x: 300, y: 560, width: 51, height: 31),
                                        row: CGRect(x: 16, y: 0, width: 343, height: 600), clear: clear))
        // The SE's last Slot-form card (2026-10-28 run): its switch at 547...575
        // cannot reach the middle half, but sits in the touch-safe band.
        let safe = SwitchTouch.safeBand(window: window, navigationBottom: 100)
        XCTAssertEqual(safe, CGRect(x: 0, y: 112, width: 375, height: 519))
        XCTAssertTrue(safe.contains(CGRect(x: 282, y: 547, width: 63, height: 28)))

        // ListEdge, from the SE's dark AX5 Engine check trees (2026-10-28).
        // Warmup: the calls cell crosses the bottom edge with no text in the
        // window, so the rows rest as they are (that audit passed).
        let engineBand = CGRect(x: 0, y: 98, width: 375, height: 446)
        func cell(_ minY: CGFloat, _ height: CGFloat, _ texts: [(CGFloat, CGFloat)]) -> ListEdge.Cell {
            (CGRect(x: 16, y: minY, width: 343, height: height),
             texts.map { CGRect(x: 32, y: $0.0, width: 100, height: $0.1) })
        }
        let warmupPlace = [cell(5.5, 172, [(20.5, 69), (93.5, 69)]), cell(177.5, 240, [(192.5, 137), (333.5, 69)]),
                           cell(417.5, 240, [(432.5, 137), (573.5, 69)]), cell(657.5, 172, [(672.5, 69), (745.5, 69)])]
        XCTAssertEqual(ListEdge.shownTexts(window: window, cells: warmupPlace), 0)
        XCTAssertEqual(ListEdge.moves(target: warmupPlace[1].cell, band: engineBand, window: window,
                                      cells: warmupPlace).first, 0)
        // Calls: the warmup cell crosses the top edge with both texts shown
        // (the two phantoms). The nearest clean place moves content up 111.
        let callsPlace = [cell(-116, 240, [(-101, 137), (40, 69)]), cell(124, 240, [(139, 137), (280, 69)]),
                          cell(364, 172, [(379, 69), (452, 69)])]
        XCTAssertEqual(ListEdge.shownTexts(window: window, cells: callsPlace), 2)
        XCTAssertEqual(ListEdge.moves(target: callsPlace[2].cell, band: engineBand, window: window,
                                      cells: callsPlace).first, 111)
        // Review 2026-10-28: the nearest move each way is offered, so a
        // blocked direction still leaves the other.
        let reviewBand = CGRect(x: 0, y: 100, width: 375, height: 400)
        let both = ListEdge.moves(target: CGRect(x: 16, y: 300, width: 343, height: 100), band: reviewBand,
                                  window: window, cells: [cell(-30, 50, [(-20, 30)])])
        XCTAssertEqual(both.first, 12)
        XCTAssertEqual(both.first { $0 < 0 }, -32)
        // A tall cell across both edges whose texts are both outside the
        // window is harmless: the gap between them is not text.
        let gap = [cell(-100, 900, [(-90, 10), (780, 10)])]
        XCTAssertEqual(ListEdge.shownTexts(window: window, cells: gap), 0)
        XCTAssertEqual(ListEdge.moves(target: CGRect(x: 16, y: 200, width: 343, height: 100), band: engineBand,
                                      window: window, cells: gap).first, 0)
        // A place 1 pt wide is found at its exact limits when the 2 pt
        // margins would rule it out.
        let narrow = ListEdge.moves(target: CGRect(x: 16, y: 300, width: 343, height: 100), band: reviewBand,
                                    window: window, cells: [cell(-150, 200, [(-140, 190)]), cell(51, 249, [(60, 230)])])
        XCTAssertEqual(narrow.first, 50)
        // A row taller than the band, or a crossing cell shown wherever the
        // row fits, has no clean place.
        XCTAssertEqual(ListEdge.moves(target: CGRect(x: 16, y: 0, width: 343, height: 600), band: engineBand,
                                      window: window, cells: []), [])
        XCTAssertEqual(ListEdge.moves(target: CGRect(x: 16, y: 300, width: 343, height: 100), band: engineBand,
                                      window: window, cells: [cell(-400, 700, [(-390, 680)])]), [])
    }

    func testHolidayCaptionPlacementClearsNavigationBand() throws {
        let window = CGRect(x: 0, y: 0, width: 375, height: 667)
        let band = CGRect(x: 0, y: 106, width: 375, height: 430)
        let holiday = CGRect(x: 44, y: 292, width: 252.5, height: 58.5)
        let calls = CGRect(x: 44, y: 108, width: 96, height: 58.5)
        let target = try XCTUnwrap(HolidayCaptionAuditPlacement.targetY(caption: holiday, captions: [calls, holiday],
                                                                      window: window, navigationBottom: 74, contentBand: band))
        let moved = [calls, holiday].map { $0.offsetBy(dx: 0, dy: target - holiday.midY) }
        XCTAssertTrue(band.contains(moved[1]), "the same Holiday Calls caption remains entirely in content")
        XCTAssertGreaterThanOrEqual(moved[0].minY, band.minY + 16, "Calls clears the nav edge without an exemption")
        XCTAssertTrue(HolidayCaptionAuditPlacement.clearsNavigation(moved, navigationBottom: 74, contentBand: band))
        XCTAssertFalse(HolidayCaptionAuditPlacement.clearsNavigation([calls, holiday], navigationBottom: 74, contentBand: band))
        let offscreen = CGRect(x: 44, y: -80, width: 96, height: 58.5)
        XCTAssertTrue(HolidayCaptionAuditPlacement.clearsNavigation([offscreen, holiday], navigationBottom: 74, contentBand: band))
        let crossing = CGRect(x: 44, y: 60, width: 96, height: 58.5)
        XCTAssertFalse(HolidayCaptionAuditPlacement.clearsNavigation([crossing, holiday], navigationBottom: 74, contentBand: band))
        XCTAssertFalse(HolidayCaptionAuditPlacement.clearsNavigation([.null], navigationBottom: 74, contentBand: band))
        XCTAssertNil(HolidayCaptionAuditPlacement.targetY(caption: holiday, captions: [], window: window, navigationBottom: 74, contentBand: band))
        XCTAssertNil(HolidayCaptionAuditPlacement.targetY(caption: holiday, captions: [.null], window: window, navigationBottom: 74, contentBand: band))
        XCTAssertNil(HolidayCaptionAuditPlacement.targetY(caption: holiday, captions: [holiday], window: window, navigationBottom: 74,
                                                         contentBand: CGRect(x: 0, y: 106, width: 375, height: 60)))
    }

    /// 220b rounds 4-5: the Slot-form search must take the forward
    /// 12 pt card-gap window over the round-3 policy's -234, which
    /// dragged toward the scroll top (SE log 20261016-160545:1293).
    /// Round 5 anchors on the weekday row alone; on these SE light
    /// frames every pick below is round 4's pick, unchanged.
    func testSlotFormPlacementPicksForwardAnchorWindow() throws {
        let window = CGRect(x: 0, y: 0, width: 375, height: 667)
        let band = CGRect(x: 0, y: 132, width: 375, height: 404)
        // The measured SE entry frames, iteration 1 of the round-3 run:
        // "Call type" 72, "Presence"/"Call tier" 106.5, their values
        // 139.5, "Doctors required" 220.5, "Weekday doctors" 255, the
        // staffing rows below, and -9 above the window.
        let entry = [CGRect(x: 32, y: 72, width: 70, height: 22.5), CGRect(x: 32, y: 106.5, width: 58, height: 18),
                     CGRect(x: 191.5, y: 106.5, width: 48, height: 18), CGRect(x: 32, y: 220.5, width: 134.5, height: 22.5),
                     CGRect(x: 32, y: 255, width: 107.5, height: 18), CGRect(x: 32, y: 373, width: 108.5, height: 18),
                     CGRect(x: 32, y: 491, width: 98, height: 18), CGRect(x: 32, y: 569, width: 289, height: 58),
                     CGRect(x: 32, y: 335.75, width: 228.5, height: 22.5), CGRect(x: 32, y: 453.75, width: 221.5, height: 22.5),
                     CGRect(x: 32, y: -9, width: 215, height: 22.5), CGRect(x: 32, y: 139.5, width: 127.5, height: 22.5),
                     CGRect(x: 191.5, y: 139.5, width: 127.5, height: 22.5)]
        let runs = SlotFormAuditPlacement.validRuns(frames: entry, navigationBottom: 100, contentBand: band)
        XCTAssertEqual(runs, [SlotFormAuditPlacement.Run(start: -320, width: 172), SlotFormAuditPlacement.Run(start: -78, width: 12),
                              SlotFormAuditPlacement.Run(start: 70, width: 12), SlotFormAuditPlacement.Run(start: 182, width: 14),
                              SlotFormAuditPlacement.Run(start: 300, width: 14), SlotFormAuditPlacement.Run(start: 418, width: 12),
                              SlotFormAuditPlacement.Run(start: 536, width: 426)],
                       "the runs the failing run logged")
        XCTAssertEqual(try XCTUnwrap(SlotFormAuditPlacement.legacyTarget(in: runs)), -234,
                       "the round-3 policy chose -234, down toward the scroll top")
        let weekday = CGRect(x: 32, y: 255, width: 107.5, height: 18)
        let target = try XCTUnwrap(SlotFormAuditPlacement.target(frames: entry, navigationBottom: 100, contentBand: band,
                                                                 window: window, weekday: weekday))
        XCTAssertEqual(target, 76, "the centre of the 12 pt forward window between the Call-type values and the heading")
        XCTAssertGreaterThan(target, 0, "the content moves up, never toward the scroll top")
        let moved = entry.map { $0.offsetBy(dx: 0, dy: -target) }
        XCTAssertTrue(HolidayCaptionAuditPlacement.clearsNavigation(moved, navigationBottom: 100, contentBand: band),
                      "every moved text is wholly under the band or wholly in content")
        XCTAssertTrue(SlotFormAuditPlacement.weekdayInContent(at: target, weekday: weekday, contentBand: band),
                      "the weekday row stays wholly in content for the audit")
        XCTAssertEqual(try XCTUnwrap(SlotFormAuditPlacement.target(frames: entry, navigationBottom: 100, contentBand: band,
                                                                   window: window, weekday: nil)), 76,
                       "unanchored, the nearest forward window is still the same card gap")

        // The measured scroll-top resting frames (iterations 3-4):
        // "Name" rests at 132, exactly band.minY, so no backward move
        // can clear it. The old policy repeated -163 there.
        let top = [CGRect(x: 32, y: 132, width: 36, height: 18), CGRect(x: 32, y: 210, width: 97, height: 18),
                   CGRect(x: 32, y: 240, width: 310, height: 58), CGRect(x: 32, y: 320.75, width: 85.5, height: 22.5),
                   CGRect(x: 32, y: 366, width: 77, height: 18), CGRect(x: 32, y: 480, width: 70, height: 22.5),
                   CGRect(x: 32, y: 514.5, width: 58, height: 18), CGRect(x: 191.5, y: 514.5, width: 48, height: 18),
                   CGRect(x: 32, y: 628.5, width: 134.5, height: 22.5), CGRect(x: 32, y: 663, width: 107.5, height: 18),
                   CGRect(x: 32, y: 399, width: 215, height: 22.5), CGRect(x: 32, y: 547.5, width: 127.5, height: 22.5),
                   CGRect(x: 191.5, y: 547.5, width: 127.5, height: 22.5)]
        let topRuns = SlotFormAuditPlacement.validRuns(frames: top, navigationBottom: 100, contentBand: band)
        XCTAssertEqual(try XCTUnwrap(SlotFormAuditPlacement.legacyTarget(in: topRuns)), -163,
                       "the old policy repeated -163 against the scroll bound")
        let topTarget = try XCTUnwrap(SlotFormAuditPlacement.target(frames: top, navigationBottom: 100, contentBand: band, window: window,
                                                                    weekday: CGRect(x: 32, y: 663, width: 107.5, height: 18)))
        XCTAssertEqual(topTarget, 336, "forward from the top, the first window that also lifts the staffing rows into the band")
        XCTAssertTrue(HolidayCaptionAuditPlacement.clearsNavigation(top.map { $0.offsetBy(dx: 0, dy: -topTarget) },
                                                                    navigationBottom: 100, contentBand: band))

        // Already overshot (the weekday row under the band): only
        // the smallest backward move returns it, 4 pt inside the
        // clearance, and the heading above it clears with it.
        let overshot = [CGRect(x: 32, y: 40, width: 134.5, height: 22.5), CGRect(x: 32, y: 110, width: 107.5, height: 18),
                        CGRect(x: 32, y: 300, width: 100, height: 18)]
        let back = try XCTUnwrap(SlotFormAuditPlacement.target(frames: overshot, navigationBottom: 100, contentBand: band, window: window,
                                                               weekday: overshot[1]))
        XCTAssertEqual(back, -104, "the heading comes back to 144, just inside the content clearance, not to the scroll top")
        XCTAssertEqual(overshot[0].minY - back, 144, accuracy: 0.001)
        XCTAssertTrue(SlotFormAuditPlacement.weekdayInContent(at: back, weekday: overshot[1], contentBand: band))
        XCTAssertTrue(HolidayCaptionAuditPlacement.clearsNavigation(overshot.map { $0.offsetBy(dx: 0, dy: -back) },
                                                                    navigationBottom: 100, contentBand: band))
        XCTAssertEqual(SlotFormAuditPlacement.validRuns(frames: [.null], navigationBottom: 100, contentBand: band), [])
        XCTAssertNil(SlotFormAuditPlacement.target(frames: [], navigationBottom: 100, contentBand: band, window: window,
                                                   weekday: nil))
    }

    /// 220b round 5: the measured dark-AX5 SE frames at iteration 2
    /// of the round-4 run (SE log 20261016-183817:4219). The heading
    /// (145-282) and the weekday field (414.5-505) both sit in the
    /// band, but a text at 28-97 crosses the clearance. Wholly
    /// keeping the weekday field needs s in [-31, 274.5]
    /// (414.5 - s >= 140 and 505 - s <= 536), which is disjoint from
    /// every clearing run - the only exact solution, s = 5, balances
    /// the 28-97 text's bottom on 92 and the heading's top on 140
    /// across their 48 pt gap, the width of the forbidden zone
    /// itself, a zero-width window no drag can hold. Round 4
    /// returned the unanchored run centre +349 and walked the
    /// staffing section 1000 pt away; round 5 takes the fallback
    /// window: no crossing, at least 44 pt of the field in content.
    func testSlotFormPlacementAX5FallsBackToVisibleWeekday() throws {
        let window = CGRect(x: 0, y: 0, width: 375, height: 667)
        let band = CGRect(x: 0, y: 132, width: 375, height: 404)
        let frames = [CGRect(x: 32, y: -34.5, width: 146.5, height: 58.5), CGRect(x: 32, y: 145, width: 199, height: 137),
                      CGRect(x: 32, y: 294, width: 188.5, height: 116.5), CGRect(x: 32, y: 517, width: 235, height: 204.5),
                      CGRect(x: 32, y: 28, width: 252.5, height: 69)]
        let weekdayField = CGRect(x: 32, y: 414.5, width: 311, height: 90.5)
        let runs = SlotFormAuditPlacement.validRuns(frames: frames, navigationBottom: 100, contentBand: band)
        XCTAssertEqual(runs, [SlotFormAuditPlacement.Run(start: -320, width: 146), SlotFormAuditPlacement.Run(start: 320, width: 58),
                              SlotFormAuditPlacement.Run(start: 630, width: 332)],
                       "the clearing runs the failing run logged")
        for run in runs {
            XCTAssertTrue(run.start + run.width <= -31 || run.start >= 274.5,
                          "wholly in content (-31...274.5) is disjoint from every clearing run: \(run)")
        }
        let target = try XCTUnwrap(SlotFormAuditPlacement.target(frames: frames, navigationBottom: 100, contentBand: band,
                                                                 window: window, weekday: weekdayField))
        XCTAssertEqual(target, 325,
                       "inside the 58 pt forward run, inset from the 44 pt edge (329) so the field keeps 48 pt in content")
        XCTAssertTrue(HolidayCaptionAuditPlacement.clearsNavigation(frames.map { $0.offsetBy(dx: 0, dy: -target) },
                                                                    navigationBottom: 100, contentBand: band),
                      "every moved text is wholly under the band or wholly in content")
        XCTAssertFalse(SlotFormAuditPlacement.weekdayInContent(at: target, weekday: weekdayField, contentBand: band),
                       "wholly is the unsatisfiable stage here, by the arithmetic above")
        XCTAssertEqual(SlotFormAuditPlacement.weekdayVisibleHeight(at: target, weekday: weekdayField, contentBand: band), 48,
                       accuracy: 0.001, "at least the 44 pt fallback floor of the field sits in content")
        XCTAssertTrue(SlotFormAuditPlacement.weekdayAnchorSatisfied(at: target, weekday: weekdayField, contentBand: band))

        // A field far below every clearing run: no window keeps
        // it, so nil and the caller fails at once instead of
        // wandering forward.
        let stranded = CGRect(x: 32, y: 414.5 + 1200, width: 311, height: 90.5)
        XCTAssertNil(SlotFormAuditPlacement.target(frames: frames, navigationBottom: 100, contentBand: band,
                                                   window: window, weekday: stranded),
                     "never an unanchored forward window")
        XCTAssertNil(SlotFormAuditPlacement.target(frames: frames, navigationBottom: 100, contentBand: band,
                                                   window: window, weekday: .null))
    }

    /// Audit the exact S1 caption from round 3 after all its pixels are in
    /// content, clear of every measured chrome sampling band.
    @MainActor func testHolidayCallsCaptionAuditedInContent() throws {
        for darkAX5 in [false, true] {
            XCUIDevice.shared.orientation = .portrait
            XCUIDevice.shared.appearance = darkAX5 ? .dark : .light
            let app = XCUIApplication()
            app.launchArguments += ["-EvenrotaResetStore", "YES"]
            if darkAX5 {
                app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL", "-EvenrotaAppearance", "dark"]
            }
            app.launch()
            openSetup(app)
            tapVisible(app.buttons["newDepartment.sample"], in: app)
            XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
            goToStep(app, "opening")
            let field = app.textFields["setup.opening.total.s1.holiday"]
            XCTAssertTrue(field.waitForExistence(timeout: 10))
            let row = app.otherElements["setup.opening.total.s1"]
            let caption = row.staticTexts["Holiday Calls"].firstMatch
            XCTAssertTrue(caption.waitForExistence(timeout: 10), "the same S1 totals caption")
            let band = positionCaptionForAudit(caption, in: app)
            let top = band.minY
            let bottom = band.maxY
            let frame = stableCaptionFrame(caption, in: app)
            XCTAssertTrue(app.windows.firstMatch.frame.contains(frame), "the entire caption is in-window")
            XCTAssertGreaterThanOrEqual(frame.minY, top, "below the navigation sampling band")
            XCTAssertLessThanOrEqual(frame.maxY, bottom, "above the tab sampling band")
            XCTAssertTrue(caption.isHittable)
            XCTAssertFalse(TopEdgeAuditBand.contains(frame, contrast: true, window: app.windows.firstMatch.frame,
                                                    navigationBars: app.navigationBars.allElementsBoundByIndex.map(\.frame)))
            let totalsCaptions = totalCaptionFrames(in: app)
            XCTAssertGreaterThanOrEqual(totalsCaptions.count, 3, "measure the real totals captions, including Calls")
            XCTAssertTrue(HolidayCaptionAuditPlacement.clearsNavigation(totalsCaptions, navigationBottom: navigationBottom(in: app),
                                                                       contentBand: band),
                          "no totals caption occupies the navigation sampling band")
            print("HOLIDAY-CONTENT-AUDIT s1 Holiday Calls: \(frame); content \(top)...\(bottom); darkAX5 \(darkAX5)")
            print("HOLIDAY-CONTENT-PEERS: \(totalsCaptions)")
            attachScreen(app, darkAX5 ? "holiday-calls-s1-in-content-dark-AX5" : "holiday-calls-s1-in-content-light")
            try auditScreen(app)
            app.terminate()
        }
    }

    @MainActor func testShiftRulesRowsAndParametersAreLive() throws {
        let app = XCUIApplication()
        app.launchArguments += ["-EvenrotaResetStore", "YES"]
        app.launch(); openSetup(app)
        tapVisible(app.buttons["newDepartment.sample"], in: app)
        XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
        goToStep(app, "rules"); settle(app)
        let shiftRules = ["noQuickReturn", "postCallOff", "maxConsecutiveNights", "maxConsecutiveLongShifts", "maxConsecutiveDays", "rollingHours", "dayOffPer7", "maxShiftLength"]
        // Two passes (DECISIONS §77): every row to Strict, then every row
        // back to Off. Reopening the same menu seconds after choosing from
        // it intermittently drops the second choice on the iPhone 17 Pro
        // Max (iOS 27); each row still proves both values and its caption.
        for id in shiftRules {
            try chooseMenuOption(pickerId: "setup.rule.\(id).strength", option: "Strict", in: app)
            assertRuleStrength(id, "Strict", in: app)
            let row = app.descendants(matching: .any)["setup.rule.\(id)"].firstMatch
            XCTAssertTrue(row.staticTexts["Broken only if the Slot would otherwise be empty."].waitForExistence(timeout: 10))
        }
        for id in shiftRules {
            try chooseMenuOption(pickerId: "setup.rule.\(id).strength", option: "Off", in: app)
            assertRuleStrength(id, "Off", in: app)
        }
        clearAndType(app.textFields["setup.rule.maxConsecutiveNights.max"], "3", in: app)
        XCTAssertEqual(app.textFields["setup.rule.maxConsecutiveNights.max"].value as? String, "3")
        try chooseMenuOption(pickerId: "setup.rule.dayOffPer7.mode", option: "Four free days in each 28", in: app)
        // Arbitrarily small positive hours are valid; negative weights
        // must never create a document the schema refuses to reopen.
        clearAndType(app.textFields["setup.rule.noQuickReturn.hours"], "0.0000001", in: app)
        clearAndType(app.textFields["setup.rule.noQuickReturn.weight"], "-1", in: app)
        goToStep(app, "slots"); goToStep(app, "rules"); settle(app)
        XCTAssertEqual(app.textFields["setup.rule.noQuickReturn.weight"].value as? String, "300")
        XCTAssertEqual(Double(app.textFields["setup.rule.noQuickReturn.hours"].value as? String ?? ""), 0.0000001)
        clearAndType(app.textFields["setup.rule.noQuickReturn.weight"], "0", in: app)
        goToStep(app, "slots"); goToStep(app, "rules"); settle(app)
        XCTAssertEqual(app.textFields["setup.rule.noQuickReturn.weight"].value as? String, "0")
        attachScreen(app, "216b-shift-rule-rows")
        try auditScreen(app)
    }

    @MainActor private func assertRuleStrength(_ id: String, _ strength: String, in app: XCUIApplication) {
        let picker = app.buttons["setup.rule.\(id).strength"]
        let expected = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label == %@", "Strength, \(strength)"), object: picker)
        let changed = XCTWaiter.wait(for: [expected], timeout: 10) == .completed
        let detail = XCTAttachment(string: app.descendants(matching: .any)["setup.rule.\(id)"].firstMatch.debugDescription)
        detail.name = "216b-\(id)-after-\(strength)-hierarchy"
        detail.lifetime = .keepAlways
        add(detail)
        attachScreen(app, "216b-\(id)-after-\(strength)")
        XCTAssertTrue(changed, "\(id)'s own picker changes to \(strength)")
    }

    @MainActor func testStartingPresetsAndSlotOverridesAreLive() throws {
        for (preset, nightId) in [
            ("Emergency: three 8-hour shifts (editable starting point, not a compliance standard)", "er-night"),
            ("Medicine: two 12-hour shifts (editable starting point, not a compliance standard)", "medicine-night"),
        ] {
            let app = XCUIApplication()
            app.launchArguments += ["-EvenrotaResetStore", "YES"]
            app.launch(); openSetup(app)
            focusAndType(app.textFields["newDepartment.name"], "Shift department", in: app)
            if app.keyboards.buttons["Return"].exists { app.keyboards.buttons["Return"].tap() }
            try chooseMenuOption(pickerId: "newDepartment.preset", option: preset, in: app)
            tapVisible(app.buttons["newDepartment.create"], in: app)
            XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
            goToStep(app, "slots"); settle(app)
            let edit = app.buttons["setup.slot.\(nightId).edit"]
            tapVisible(edit, in: app)
            XCTAssertTrue(app.otherElements["setup.slot.form"].waitForExistence(timeout: 10))
            tapOverride("setup.slot.gapOverride", in: app)
            tapSettled(app.buttons["setup.slot.save"], in: app)
            XCTAssertTrue(app.staticTexts["Enter a positive whole number, or turn off the override to inherit."].waitForExistence(timeout: 10))
            clearAndType(app.textFields["setup.slot.gap"], "٣", in: app)
            revealAndDismiss(app, "setup.slot.save")
            tapOverride("setup.slot.nightOverride", in: app)
            clearAndType(app.textFields["setup.slot.nightCap"], "۲", in: app)
            revealAndDismiss(app, "setup.slot.save")
            assertLabelsClear(app, [
                ("setup.slot.gap", "textField", "Call Gap for this Slot"),
                ("setup.slot.nightCap", "textField", "Maximum consecutive nights in this Slot"),
            ])
            positionOverrideFieldsForAudit(app)
            attachScreen(app, "216b-\(nightId)-overrides")
            try auditScreen(app)
            tapSettled(app.buttons["setup.slot.save"], in: app)
            XCTAssertTrue(app.otherElements["setup.slot.form"].waitForNonExistence(timeout: 15))
            try assertStoredSlot(nightId, phase: "overrides-saved", gap: 3, nightCap: 2)
            // Reopen the stored department, then clear both overrides back to inheritance.
            app.terminate(); app.launchArguments = []; app.launch(); openSetup(app)
            XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
            goToStep(app, "slots"); settle(app)
            tapVisible(app.buttons["setup.slot.\(nightId).edit"], in: app)
            XCTAssertEqual(app.textFields["setup.slot.gap"].value as? String, "3")
            XCTAssertEqual(app.textFields["setup.slot.nightCap"].value as? String, "2")
            tapOverride("setup.slot.gapOverride", in: app)
            tapOverride("setup.slot.nightOverride", in: app)
            tapSettled(app.buttons["setup.slot.save"], in: app)
            XCTAssertTrue(app.otherElements["setup.slot.form"].waitForNonExistence(timeout: 15))
            try assertStoredSlot(nightId, phase: "overrides-cleared", gap: nil, nightCap: nil)
            tapVisible(app.buttons["setup.slot.\(nightId).edit"], in: app)
            XCTAssertFalse(app.textFields["setup.slot.gap"].exists)
            XCTAssertFalse(app.textFields["setup.slot.nightCap"].exists)
            attachScreen(app, "216b-\(nightId)-inherited")
            tapVisible(app.buttons["setup.slot.cancel"], in: app)
            app.terminate()
        }
    }

    /// Probe actual frame stability, rather than assuming a fixed pause
    /// stopped a scroll or a Dynamic Type relayout. An unstable frame fails.
    @MainActor private func stableCaptionFrame(_ caption: XCUIElement, in app: XCUIApplication) -> CGRect {
        var previous = caption.frame
        var matches = 0
        let deadline = Date().addingTimeInterval(3)
        while Date() < deadline {
            Thread.sleep(forTimeInterval: 0.1)
            let current = caption.frame
            if abs(current.minX - previous.minX) <= 0.5,
               abs(current.minY - previous.minY) <= 0.5,
               abs(current.width - previous.width) <= 0.5,
               abs(current.height - previous.height) <= 0.5 {
                matches += 1
                if matches == 3 { return current }
            } else {
                matches = 0
            }
            previous = current
        }
        attachScreen(app, "holiday-calls-frame-unstable")
        XCTFail("the caption frame must stop moving before placement or audit")
        return previous
    }

    @MainActor private func navigationBottom(in app: XCUIApplication) -> CGFloat {
        app.navigationBars.allElementsBoundByIndex.map(\.frame.maxY).max() ?? app.windows.firstMatch.frame.minY
    }

    @MainActor private func totalCaptionFrames(in app: XCUIApplication) -> [CGRect] {
        app.otherElements["setup.opening.totals"].staticTexts
            .matching(NSPredicate(format: "label IN %@", ["Calls", "Weekends worked", "Holiday Calls"]))
            .allElementsBoundByIndex.map(\.frame)
    }

    /// Page the measured distance to S1, then place its caption in content.
    /// AX5 on SE starts more than 9,000 pt down: twelve half-page drags
    /// cannot reach it. The page budget comes from that actual distance;
    /// Each accepted scroll step must make progress. A no-op gets bounded
    /// settling/retries, and all original final bounds stay strict.
    @MainActor private func positionCaptionForAudit(_ caption: XCUIElement, in app: XCUIApplication) -> CGRect {
        func contentBand() -> CGRect {
            let window = app.windows.firstMatch.frame
            let bars = app.tabBars.allElementsBoundByIndex.map(\.frame)
            let top = navigationBottom(in: app) + 24 + 8
            let bottom = (bars.map(\.minY).min() ?? window.maxY - 25) - 40 - 8
            return CGRect(x: window.minX, y: top, width: window.width, height: bottom - top)
        }
        var band = contentBand()
        var frame = stableCaptionFrame(caption, in: app)
        XCTAssertGreaterThan(band.height, frame.height, "the caption fits in normal content")
        // Budget for the smallest fallback step too, so a taken short retry
        // cannot exhaust a budget calculated only for full-page gestures.
        let page = min(180, band.height - 32)
        guard page > 10, frame.minY.isFinite, frame.height.isFinite else {
            XCTFail("finite caption and positive content band required")
            return band
        }
        // The measured drag loses about 10 pt before scrolling begins.
        let pages = Int(ceil(abs(frame.midY - band.midY) / (page - 10))) + 2
        for _ in 0..<pages {
            band = contentBand()
            let window = app.windows.firstMatch.frame
            let peers = totalCaptionFrames(in: app)
            guard let target = HolidayCaptionAuditPlacement.targetY(caption: frame, captions: peers,
                                                                    window: window, navigationBottom: navigationBottom(in: app), contentBand: band) else {
                attachScreen(app, "holiday-calls-no-clear-audit-position")
                XCTFail("a measured in-content caption position clear of other nav-edge captions is required")
                return band
            }
            let correction = frame.midY - target
            if abs(correction) <= 4, frame.minY >= band.minY, frame.maxY <= band.maxY, caption.isHittable,
               HolidayCaptionAuditPlacement.clearsNavigation(peers, navigationBottom: navigationBottom(in: app), contentBand: band) { return band }
            let before = frame
            var next = before
            for attempt in 0..<3 {
                if app.keyboards.firstMatch.exists {
                    let done = app.buttons["Done"].firstMatch
                    XCTAssertTrue(done.exists && done.isHittable, "dismiss an unexpected keyboard before caption scrolling")
                    done.tap()
                    XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 3))
                }
                // Do not call settle(): its top-reset swipes undo placement.
                // After a no-op, let transitions finish, remeasure, and use
                // the opposite gutter with a shorter, longer-held drag.
                if attempt > 0 { pause(app) }
                next = stableCaptionFrame(caption, in: app)
                if abs(next.midY - before.midY) > 0.5 { break }
                let remaining = next.midY - target
                let limit = attempt == 2 ? min(180, band.height - 32) : band.height - 32
                let distance = min(abs(remaining) + 10, limit)
                let startY = remaining > 0 ? band.maxY - 16 : band.minY + 16
                let endY = startY + (remaining > 0 ? -distance : distance)
                let origin = app.coordinate(withNormalizedOffset: .zero)
                let x: CGFloat = attempt == 0 ? window.width - 12 : 12
                let start = origin.withOffset(CGVector(dx: x, dy: startY - window.minY))
                let end = origin.withOffset(CGVector(dx: x, dy: endY - window.minY))
                print("HOLIDAY-POSITION S1: \(next); band \(band); target \(target); correction \(remaining); attempt \(attempt + 1)")
                start.press(forDuration: attempt == 0 ? 0.1 : 0.25, thenDragTo: end,
                            withVelocity: .slow, thenHoldForDuration: 0.1)
                next = stableCaptionFrame(caption, in: app)
                if abs(next.midY - before.midY) > 0.5 { break }
                print("HOLIDAY-POSITION no-op: attempt \(attempt + 1); frame \(next)")
            }
            // No-op retries never consume another measured page. Persistent
            // no movement and movement away still fail this progress check.
            XCTAssertLessThan(abs(next.midY - target), abs(correction), "each accepted caption scroll approaches the in-content audit target")
            frame = next
        }
        attachScreen(app, "holiday-calls-placement-failed")
        XCTFail("the measured page budget must center the entire S1 caption")
        return band
    }

    @MainActor private func tapOverride(_ identifier: String, in app: XCUIApplication) {
        // SwiftUI exposes the labelled row and the smaller native switch;
        // the shared helper places and touches the native one, once.
        let row = app.switches[identifier].firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 10))
        attachOverride(row, phase: "before-tap", in: app)
        toggleSwitch(row, in: app)
        attachOverride(row, phase: "after-tap", in: app)
    }

    /// The label-clearance check can succeed with both fields offscreen.
    /// Place the real labels and stored values in content before auditing.
    @MainActor private func positionOverrideFieldsForAudit(_ app: XCUIApplication) {
        let targets = [
            (app.textFields["setup.slot.gap"], "Call Gap for this Slot"),
            (app.textFields["setup.slot.nightCap"], "Maximum consecutive nights in this Slot"),
        ]
        for (field, _) in targets { XCTAssertTrue(field.waitForExistence(timeout: 10)) }
        guard let scroll = app.scrollViews.containing(.any, identifier: "setup.slot.gap").allElementsBoundByIndex.last else {
            XCTFail("the override fields have an owning scroll view"); return
        }
        func anchor() -> CGRect? {
            var bounds = CGRect.null
            for (field, text) in targets {
                let frame = field.frame
                let labels = scroll.staticTexts.matching(NSPredicate(format: "label == %@", text)).allElementsBoundByIndex
                guard let label = labels.filter({ $0.frame.maxY <= frame.minY + 8 })
                    .max(by: { $0.frame.maxY < $1.frame.maxY }) else {
                    XCTFail("the override field has its preceding visible caption: \(text)"); return nil
                }
                bounds = bounds.union(frame).union(label.frame)
            }
            guard !bounds.isEmpty && !bounds.isNull && !bounds.isInfinite else {
                XCTFail("the override labels and fields have finite bounds"); return nil
            }
            return bounds
        }
        for _ in 0..<8 {
            guard let bounds = anchor() else { return }
            let band = auditClearBand(app)
            print("OVERRIDE-AUDIT-PLACE labels+fields \(bounds), band \(band)")
            guard bounds.height <= band.height else {
                XCTFail("the complete override labels and fields fit the clear band"); return
            }
            if band.contains(bounds) && targets.allSatisfy({ $0.0.isHittable }) {
                for (field, _) in targets { waitForStableFrame(field) }
                guard let settled = anchor() else { return }
                XCTAssertTrue(band.contains(settled), "the complete override labels and values stay clear of chrome")
                return
            }
            panContent(app, by: bounds.midY - band.midY, within: band, atX: scroll.frame.minX + 24,
                       settling: targets[0].0)
        }
        XCTFail("the complete override labels and values never reached the clear band")
    }

    @MainActor private func attachOverride(_ control: XCUIElement, phase: String, in app: XCUIApplication) {
        let detail = XCTAttachment(string: control.debugDescription + "\nNavigation bars:\n" + app.navigationBars.debugDescription)
        detail.name = "\(control.identifier)-\(phase)-hierarchy"
        detail.lifetime = .keepAlways
        add(detail)
        attachScreen(app, "\(control.identifier)-\(phase)")
    }

    @MainActor private func assertStoredSlot(_ slotId: String, phase: String, gap: Int?, nightCap: Int?) throws {
        // This walk resets the store and creates invented departments only.
        // Read the actual saved document, retaining only the tested Slot.
        let storeURL = try XCTUnwrap(try? AppStoreFile.url(), "the invented test document's app container must be found")
        let data = try Data(contentsOf: storeURL)
        let state = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        let departments = try XCTUnwrap(state["departments"] as? [[String: Any]])
        let active = try XCTUnwrap(state["activeDepartmentId"] as? String)
        let record = try XCTUnwrap(departments.first { ($0["department"] as? [String: Any])?["id"] as? String == active })
        let department = try XCTUnwrap(record["department"] as? [String: Any])
        let slots = try XCTUnwrap(department["slots"] as? [[String: Any]])
        let slot = try XCTUnwrap(slots.first { $0["id"] as? String == slotId })
        let detail = XCTAttachment(data: try JSONSerialization.data(withJSONObject: slot, options: [.prettyPrinted, .sortedKeys]), uniformTypeIdentifier: "public.json")
        detail.name = "216b-\(slotId)-\(phase)-stored-slot"
        detail.lifetime = .keepAlways
        add(detail)
        if let gap {
            XCTAssertEqual(slot["callGapMinDays"] as? Int, gap, "the gap override is saved in the document")
        } else {
            XCTAssertNil(slot["callGapMinDays"], "clearing the gap removes its stored key")
        }
        if let nightCap {
            XCTAssertEqual(slot["maxConsecutiveNights"] as? Int, nightCap, "the night cap is saved in the document")
        } else {
            XCTAssertNil(slot["maxConsecutiveNights"], "clearing the night cap removes its stored key")
        }
    }

    // MARK: Walking steps 1–3

    @MainActor func testCreateDepartmentAndWalkSteps123() throws {
        let app = XCUIApplication()
        app.launchArguments += ["-EvenrotaResetStore", "YES"]
        app.launch()
        openSetup(app)
        XCTAssertTrue(app.buttons["newDepartment.sample"].waitForExistence(timeout: 10))
        settle(app)
        attachScreen(app, "setup-empty")
        try auditScreen(app)

        // Creating with an empty name explains instead of disabling.
        tapVisible(app.buttons["newDepartment.create"], in: app)
        XCTAssertTrue(app.staticTexts["Name is required"].waitForExistence(timeout: 5), "the required-name error")

        tapVisible(app.buttons["newDepartment.sample"], in: app)
        XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15), "the sample department opens setup")
        settle(app)
        attachScreen(app, "setup-root")

        // Rename through the department name field: the header updates only
        // once the core has applied the edit and autosaved it. The short name
        // also keeps the field's value inside the audit's single-line width.
        goToStep(app, "department")
        let nameField = app.textFields["setup.department.name"]
        clearAndType(nameField, "Test Dept", in: app)
        XCTAssertEqual(nameField.value as? String, "Test Dept", "the field takes the new name")
        app.navigationBars.buttons.firstMatch.tap()
        XCTAssertTrue(waitForLabel(app.staticTexts["setup.departmentName"].firstMatch, "Test Dept"), "the renamed department autosaves")

        for step in ["department", "people", "residents"] {
            goToStep(app, step)
            settle(app)
            attachScreen(app, "setup-\(step)")
            try auditScreen(app)
        }

        // Left to right, Back sits leading of Next.
        goToStep(app, "people")
        let back = app.buttons["setup.back"].firstMatch
        let next = app.buttons["setup.next"].firstMatch
        XCTAssertTrue(back.waitForExistence(timeout: 5))
        XCTAssertLessThan(back.frame.midX, next.frame.midX)

        // Dark mode at the largest accessibility text size: every step again.
        app.terminate()
        XCUIDevice.shared.appearance = .dark
        let again = XCUIApplication()
        again.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL", "-EvenrotaAppearance", "dark"]
        again.launch()
        openSetup(again)
        XCTAssertTrue(again.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
        for step in ["department", "people", "residents"] {
            goToStep(again, step)
            settle(again)
            attachScreen(again, "setup-\(step)-dark-AX5")
            try auditScreen(again)
        }
        XCUIDevice.shared.appearance = .light
    }

    /// Audit the four real session fields together, away from both chrome
    /// sampling bands. Gutter drags never focus a field or change its value.
    @MainActor private func positionSessionFieldsForAudit(in app: XCUIApplication) {
        let fields = ["orDay", "opdAm", "opdPm", "academicDay"].map {
            app.textFields["setup.department.sessionHours.\($0)"]
        }
        let labels = ["OR day hours", "OPD morning hours", "OPD afternoon hours", "Academic Day hours"].map { app.staticTexts[$0] }
        let elements = fields + labels
        for element in elements { XCTAssertTrue(element.waitForExistence(timeout: 5)) }
        for _ in 0..<6 {
            let window = app.windows.firstMatch.frame
            let viewport = app.scrollViews.containing(.any, identifier: fields[0].identifier)
                .allElementsBoundByIndex.last?.frame ?? window
            let top = max(viewport.minY, navigationBottom(in: app) + 24) + 8
            let bottom = min(viewport.maxY, (app.tabBars.allElementsBoundByIndex.map(\.frame.minY).min() ?? window.maxY - 25) - 40) - 8
            let band = CGRect(x: viewport.minX + 16, y: top, width: viewport.width - 32, height: bottom - top)
            let frames = elements.map { stableCaptionFrame($0, in: app) }
            let group = frames.reduce(CGRect.null) { $0.union($1) }
            XCTAssertGreaterThan(band.height, group.height, "all session labels and controls fit in the audit viewport")
            if frames.allSatisfy({ band.contains($0) }) {
                XCTAssertTrue(fields.allSatisfy(\.isHittable), "every session field is exposed for the audit")
                print("SESSION-AUDIT frames \(frames); band \(band)")
                return
            }
            let correction = group.midY - band.midY
            let distance = min(abs(correction) + 10, band.height - 32)
            let startY = correction > 0 ? band.maxY - 16 : band.minY + 16
            let endY = startY + (correction > 0 ? -distance : distance)
            let origin = app.coordinate(withNormalizedOffset: .zero)
            let gutterX = viewport.minX - window.minX + 12
            origin.withOffset(CGVector(dx: gutterX, dy: startY - window.minY))
                .press(forDuration: 0.25,
                       thenDragTo: origin.withOffset(CGVector(dx: gutterX, dy: endY - window.minY)),
                       withVelocity: .slow, thenHoldForDuration: 0.1)
        }
        attachScreen(app, "218b-session-audit-placement-failed")
        XCTFail("all four session fields and labels must settle clear of chrome before auditing")
    }

    @MainActor func testSessionHourDraftsRefuseAndRemoveThroughSharedCore() throws {
        let app = XCUIApplication()
        app.launchArguments += ["-EvenrotaResetStore", "YES"]
        app.launch(); openSetup(app)
        // This draft-only journey needs no sample Doctors, Slots or Grades.
        focusAndType(app.textFields["newDepartment.name"], "Hours", in: app)
        app.keyboards.buttons["Return"].tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 5))
        tapVisible(app.buttons["newDepartment.create"], in: app)
        XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
        goToStep(app, "department")
        // Generic still supplies three Grades. Their editable rows made the
        // SE's captured Department tree five pages / 2,300 pt, even without
        // Doctors. Remove only this test's unused data through real core edits.
        let unusedGrades = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'setup.grade.' AND identifier ENDSWITH '.remove'"))
        let gradeIds = unusedGrades.allElementsBoundByIndex.map(\.identifier)
        for id in gradeIds {
            tapVisible(app.buttons[id], in: app)
            XCTAssertTrue(app.buttons[id].waitForNonExistence(timeout: 5), "the unused Grade is removed")
        }
        XCTAssertEqual(unusedGrades.count, 0, "the session audit fixture has no unused Grade editors")
        let field = app.textFields["setup.department.sessionHours.orDay"]
        clearAndType(field, "25", in: app)
        tapVisible(app.buttons["setup.keyboard.done"], in: app)
        XCTAssertTrue(app.staticTexts["Enter hours from 0 to 24, or clear to remove the default."].waitForExistence(timeout: 10))
        attachScreen(app, "218b-session-refused")
        clearAndType(field, "8", in: app)
        tapVisible(app.buttons["setup.keyboard.done"], in: app)
        goToStep(app, "people"); goToStep(app, "department")
        XCTAssertEqual(field.value as? String, "8")
        clearAndType(field, "25", in: app)
        tapVisible(app.buttons["setup.keyboard.done"], in: app)
        XCTAssertTrue(app.staticTexts["Enter hours from 0 to 24, or clear to remove the default."].waitForExistence(timeout: 10))
        clearAndType(field, "8", in: app)
        tapVisible(app.buttons["setup.keyboard.done"], in: app)
        XCTAssertTrue(app.staticTexts["Enter hours from 0 to 24, or clear to remove the default."].waitForNonExistence(timeout: 10), "correcting to the stored value clears the refusal")
        XCTAssertEqual(field.value as? String, "8")
        XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 5), "the session pad is down for the audit")
        // The phone shell exposes its save status in Settings, not in a
        // pushed Setup step. The iPad sidebar keeps the same status visible.
        let phone = usesTabBar(app)
        if phone { openSettings(app) }
        XCTAssertTrue(waitForLabel(app.staticTexts["save.status"].firstMatch, "All changes saved"), "session edits have autosaved before the audit")
        if phone {
            attachScreen(app, "218b-session-autosaved")
            app.tabBars.buttons["Setup"].tap()
            goToStep(app, "department")
            XCTAssertTrue(field.waitForExistence(timeout: 5), "return to the saved session field")
            XCTAssertEqual(field.value as? String, "8")
        }
        positionSessionFieldsForAudit(in: app)
        pause(app)
        let auditFrame = field.frame
        pause(app)
        XCTAssertEqual(field.frame, auditFrame, "the saved session field has a settled frame")
        attachScreen(app, "218b-session-saved")
        XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 5), "the settled audit view has no keyboard")
        print("SESSION-AUDIT tree: \(app.debugDescription)")
        try auditScreen(app)
        clearField(field, in: app)
        tapVisible(app.buttons["setup.keyboard.done"], in: app)
        goToStep(app, "people"); goToStep(app, "department")
        XCTAssertNotEqual(field.value as? String, "8")
        let stored = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: AppStoreFile.url())) as? [String: Any])
        let records = try XCTUnwrap(stored["departments"] as? [[String: Any]])
        XCTAssertTrue(records.allSatisfy { ($0["department"] as? [String: Any])?["sessionHours"] == nil })
    }

    // MARK: The doctor form

    @MainActor func testAddDoctorThroughTheForm() throws {
        let app = XCUIApplication()
        app.launchArguments += ["-EvenrotaResetStore", "YES"]
        app.launch()
        openSetup(app)
        tapVisible(app.buttons["newDepartment.sample"], in: app)
        XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
        goToStep(app, "people")

        tapVisible(app.buttons["setup.doctor.add"], in: app)
        XCTAssertTrue(app.otherElements["doctor.form"].waitForExistence(timeout: 10), "the doctor form opens")
        pause(app)
        attachScreen(app, "setup-doctor-form")
        try auditScreen(app)

        focusAndType(app.textFields["doctor.name"], "Test Doctor H", in: app)
        // The phone pad has no Return key and a tap while it is up races
        // focus, so put the keyboard down first (the proven tap-to-type path).
        if app.keyboards.buttons["Return"].exists { app.keyboards.buttons["Return"].tap() }
        focusAndType(app.textFields["doctor.phone"], "0500000008", in: app)
        try chooseMenuOption(pickerId: "doctor.grade", option: "Consultant", in: app)
        pause(app)
        clearAndType(app.textFields["doctor.fte"], "0", in: app)
        XCTAssertEqual(app.buttons.matching(identifier: "setup.keyboard.done").count, 1, "the focused doctor field has exactly one keyboard Done")
        tapVisible(app.buttons["setup.keyboard.done"], in: app)
        XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 5), "the FTE pad puts down before Save")
        tapVisible(app.buttons["doctor.save"], in: app)
        XCTAssertTrue(app.staticTexts["Enter a fraction greater than 0 and no more than 1."].waitForExistence(timeout: 10))
        attachScreen(app, "218b-fte-refused")
        clearAndType(app.textFields["doctor.fte"], "0.6", in: app)
        XCTAssertEqual(app.buttons.matching(identifier: "setup.keyboard.done").count, 1, "the corrected doctor field still has exactly one keyboard Done")
        tapVisible(app.buttons["setup.keyboard.done"], in: app)
        XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 5), "the corrected FTE pad puts down before Save")
        tapVisible(app.buttons["doctor.save"], in: app)
        XCTAssertTrue(app.staticTexts["Test Doctor H"].waitForExistence(timeout: 20), "the saved doctor is listed")
        settle(app)
        let stored = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: AppStoreFile.url())) as? [String: Any])
        let records = try XCTUnwrap(stored["departments"] as? [[String: Any]])
        let doctors = records.flatMap { ($0["department"] as? [String: Any])?["doctors"] as? [[String: Any]] ?? [] }
        XCTAssertEqual(doctors.first { $0["name"] as? String == "Test Doctor H" }?["contractedFraction"] as? Double, 0.6)
        attachScreen(app, "setup-doctor-saved")
        try auditScreen(app)

        // Dark mode at the largest accessibility text size: the form again.
        app.terminate()
        XCUIDevice.shared.appearance = .dark
        let dark = XCUIApplication()
        dark.launchArguments += ["-EvenrotaResetStore", "YES", "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL", "-EvenrotaAppearance", "dark"]
        dark.launch()
        openSetup(dark)
        tapVisible(dark.buttons["newDepartment.sample"], in: dark)
        XCTAssertTrue(dark.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
        goToStep(dark, "people")
        tapVisible(dark.buttons["setup.doctor.add"], in: dark)
        XCTAssertTrue(dark.otherElements["doctor.form"].waitForExistence(timeout: 10))
        pause(dark)
        attachScreen(dark, "setup-doctor-form-dark-AX5")
        try auditScreen(dark)
        XCUIDevice.shared.appearance = .light
    }

    // MARK: Import from pasted text

    @MainActor func testImportDoctorsFromPaste() throws {
        let app = XCUIApplication()
        app.launchArguments += ["-EvenrotaResetStore", "YES"]
        app.launch()
        openSetup(app)
        tapVisible(app.buttons["newDepartment.sample"], in: app)
        XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
        goToStep(app, "people")

        tapVisible(app.buttons["setup.importDoctors"], in: app)
        let paste = app.textViews["import.paste"]
        XCTAssertTrue(paste.waitForExistence(timeout: 10))
        focusAndType(paste, "Name,Grade,Phone\nTest Doctor J,Consultant,0500000010\nTest Doctor K,Consultant,0500000011\n", in: app)
        tapVisible(app.buttons["import.continue"], in: app)
        XCTAssertTrue(app.otherElements["import.columns"].waitForExistence(timeout: 15), "the columns stage")
        pause(app)
        attachScreen(app, "setup-import-columns")
        try auditScreen(app)

        tapVisible(app.buttons["import.continue"], in: app)
        XCTAssertTrue(app.staticTexts["import.summary"].waitForExistence(timeout: 15), "the review summary")
        pause(app)
        attachScreen(app, "setup-import-review")
        try auditScreen(app)

        tapVisible(app.buttons["import.confirm"], in: app)
        XCTAssertTrue(app.staticTexts["import.doneText"].waitForExistence(timeout: 20), "the import confirms")
        attachScreen(app, "setup-import-done")
        tapVisible(app.buttons["import.close"], in: app)
        XCTAssertTrue(app.staticTexts["Test Doctor J"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.staticTexts["Test Doctor K"].waitForExistence(timeout: 10))

        // Dark mode at the largest accessibility text size: source, columns
        // and review again.
        app.terminate()
        XCUIDevice.shared.appearance = .dark
        let dark = XCUIApplication()
        dark.launchArguments += ["-EvenrotaResetStore", "YES", "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL", "-EvenrotaAppearance", "dark"]
        dark.launch()
        openSetup(dark)
        tapVisible(dark.buttons["newDepartment.sample"], in: dark)
        XCTAssertTrue(dark.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
        goToStep(dark, "people")
        tapVisible(dark.buttons["setup.importDoctors"], in: dark)
        let darkPaste = dark.textViews["import.paste"]
        XCTAssertTrue(darkPaste.waitForExistence(timeout: 10))
        focusAndType(darkPaste, "Name,Grade,Phone\nTest Doctor J,Consultant,0500000010\n", in: dark)
        tapVisible(dark.buttons["import.continue"], in: dark)
        XCTAssertTrue(dark.otherElements["import.columns"].waitForExistence(timeout: 15))
        pause(dark)
        assertColumnPickersClear(dark)
        attachScreen(dark, "setup-import-columns-dark-AX5")
        try auditScreen(dark)
        tapVisible(dark.buttons["import.continue"], in: dark)
        XCTAssertTrue(dark.staticTexts["import.summary"].waitForExistence(timeout: 15))
        pause(dark)
        // A wrapping caption must not widen the review card and push its
        // controls beyond the phone, even when the contrast audit passes.
        let reviewWindow = dark.windows.firstMatch.frame
        for control in [dark.buttons["import.row.0.grade"], dark.buttons["import.row.0.level"],
                        dark.buttons["import.row.0.unit"], dark.textFields["import.row.0.phone"]] {
            XCTAssertTrue(control.waitForExistence(timeout: 10))
            XCTAssertGreaterThanOrEqual(control.frame.minX, reviewWindow.minX)
            XCTAssertLessThanOrEqual(control.frame.maxX, reviewWindow.maxX)
        }
        attachScreen(dark, "setup-import-review-dark-AX5")
        try auditScreen(dark)
        print("SETUP-PASTE-COMPLETE: dark AX5 review audit returned")
        XCUIDevice.shared.appearance = .light
    }

    // MARK: Import from an invented .xlsx

    @MainActor func testImportDoctorsFromXlsx() throws {
        let storage = try LocalFiles.folder()
        try LocalFiles.clean(storage)
        let name = "evenrota-uitest-doctors.xlsx"
        try MinimalXLSX.doctors.write(to: storage.appending(path: name))

        let app = XCUIApplication()
        app.launchArguments += ["-EvenrotaResetStore", "YES"]
        app.launch()
        openSetup(app)
        tapVisible(app.buttons["newDepartment.sample"], in: app)
        XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
        goToStep(app, "people")

        tapVisible(app.buttons["setup.importDoctors"], in: app)
        XCTAssertTrue(app.buttons["import.file"].waitForExistence(timeout: 10))
        tapVisible(app.buttons["import.file"], in: app)
        try pick(name, in: app)
        XCTAssertTrue(app.staticTexts["import.fileLoaded"].waitForExistence(timeout: 20), "the workbook is read")
        XCTAssertFalse(app.otherElements["import.sheet"].exists, "one sheet needs no sheet picker")
        pause(app)
        attachScreen(app, "setup-import-xlsx-source")

        tapVisible(app.buttons["import.continue"], in: app)
        XCTAssertTrue(app.otherElements["import.columns"].waitForExistence(timeout: 15))
        tapVisible(app.buttons["import.continue"], in: app)
        XCTAssertTrue(app.staticTexts["import.summary"].waitForExistence(timeout: 15))
        pause(app)
        attachScreen(app, "setup-import-xlsx-review")
        try auditScreen(app)

        tapVisible(app.buttons["import.confirm"], in: app)
        XCTAssertTrue(app.staticTexts["import.doneText"].waitForExistence(timeout: 20))
        tapVisible(app.buttons["import.close"], in: app)
        XCTAssertTrue(app.staticTexts["Test Doctor L"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.staticTexts["Test Doctor M"].waitForExistence(timeout: 10))
        try LocalFiles.clean(storage)
    }

    // MARK: Right to left

    @MainActor func testStepNavigationMirrorsInRightToLeft() throws {
        let app = XCUIApplication()
        app.launchArguments += ["-EvenrotaResetStore", "YES", "-AppleTextDirection", "YES",
                                "-NSForceRightToLeftWritingDirection", "YES", "-EvenrotaForceRTL", "YES"]
        app.launch()
        openSetup(app)
        tapVisible(app.buttons["newDepartment.sample"], in: app)
        XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
        goToStep(app, "people")
        let back = app.buttons["setup.back"].firstMatch
        let next = app.buttons["setup.next"].firstMatch
        XCTAssertTrue(back.waitForExistence(timeout: 5))
        // Mirrored: Back sits trailing (right) of Next.
        XCTAssertGreaterThan(back.frame.midX, next.frame.midX)
        settle(app)
        attachScreen(app, "setup-rtl")
        try auditScreen(app)
    }

    // MARK: iPad landscape

    @MainActor func testSetupFitsTheWindowInLandscapeOnIPad() throws {
        guard UIDevice.current.userInterfaceIdiom == .pad else {
            throw XCTSkip("the setup landscape geometry is checked on iPad")
        }
        for orientation in [UIDeviceOrientation.landscapeLeft, .landscapeRight] {
            XCUIDevice.shared.orientation = orientation
            let app = XCUIApplication()
            app.launchArguments += ["-EvenrotaResetStore", "YES"]
            app.launch()
            let window = app.windows.firstMatch
            XCTAssertTrue(window.waitForExistence(timeout: 10))
            let wide = NSPredicate { object, _ in
                guard let element = object as? XCUIElement else { return false }
                return element.frame.width > element.frame.height
            }
            expectation(for: wide, evaluatedWith: window)
            waitForExpectations(timeout: 10)
            openSetup(app)
            tapVisible(app.buttons["newDepartment.sample"], in: app)
            XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
            for step in ["department", "people", "residents"] {
                goToStep(app, step)
                let card = app.descendants(matching: .any)["section.card"].firstMatch
                XCTAssertTrue(card.waitForExistence(timeout: 5), "\(step): the step card exists")
                XCTAssertFalse(card.frame.isEmpty, "\(step): the card has a size")
                XCTAssertTrue(window.frame.contains(card.frame), "\(step): card \(card.frame) lies inside window \(window.frame)")
                attachScreen(app, "setup-landscape-\(step)")
            }
            app.terminate()
        }
    }

    // MARK: Menu pickers

    /// The import column pickers keep each label clear of its value: at the
    /// largest text size "— not read —" wraps onto several lines, and no
    /// value line may touch the label above it (plan 206 round 3).
    @MainActor func assertColumnPickersClear(_ app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        let labels = ["name": "Name", "grade": "Grade", "level": "Training Level", "phone": "Phone", "unit": "Unit"]
        var problems: [String] = []
        for id in ["name", "grade", "level", "phone", "unit"] {
            let picker = app.buttons["import.column.\(id)"]
            guard picker.waitForExistence(timeout: 10) else {
                problems.append("\(id): the picker is missing")
                continue
            }
            let expected = labels[id]!
            let valueTexts = picker.descendants(matching: .staticText).allElementsBoundByIndex.filter { $0.label != expected }
            let labelCandidates = app.staticTexts.matching(NSPredicate(format: "label == %@", expected)).allElementsBoundByIndex
            print("PICKER-GEOMETRY \(id): button \(picker.frame); value "
                + valueTexts.map { "\($0.label.debugDescription) \($0.frame)" }.joined(separator: " | ")
                + "; label " + labelCandidates.map { "\($0.frame)" }.joined(separator: " | "))
            // The label rendered for this row: the match nearest above (or
            // overlapping) the picker's button.
            let labelElement = labelCandidates
                .filter { $0.frame.maxY <= picker.frame.minY + 8 }
                .max { $0.frame.maxY < $1.frame.maxY } ?? labelCandidates.first
            guard let label = labelElement, let value = valueTexts.first else {
                problems.append("\(id): label or value element missing")
                continue
            }
            if label.frame.intersects(value.frame) {
                problems.append("\(id): label \(label.frame) meets value \(value.frame)")
            }
        }
        XCTAssertTrue(problems.isEmpty,
                      "every column label stays clear of its value: " + problems.joined(separator: "; "),
                      file: file, line: line)
    }

    /// Taps a menu picker and chooses the option with this label. A tap that
    /// lands while the view re-renders (a commit just changed the state)
    /// opens nothing, so the tap is repeated once before failing.
    @MainActor func chooseMenuOption(pickerId: String, option label: String, in app: XCUIApplication,
                                    scrollAnchor: String? = nil) throws {
        let picker = app.buttons[pickerId]
        XCTAssertTrue(picker.waitForExistence(timeout: 5), "the \(pickerId) picker")
        // Identifier subscripting also matches a picker's descendant value
        // text. A taller phone can expose several background pickers with
        // the same value while the menu is open. Match the menu action's
        // exact label, excluding our identified picker controls.
        let menuAction = NSPredicate(format: "label == %@ AND NOT (identifier BEGINSWITH 'setup.') AND NOT (identifier BEGINSWITH 'newDepartment.') AND NOT (identifier BEGINSWITH 'doctor.')", label)
        func requestedOption() -> XCUIElement {
            if scrollAnchor != nil {
                return app.descendants(matching: .any).matching(menuAction).firstMatch
            }
            return app.buttons.matching(menuAction).firstMatch
        }
        raiseMenuPicker(picker, in: app)
        var option = requestedOption()
        for _ in 0..<2 {
            scrollClearForTap(picker, in: app)
            picker.tap()
            if option.waitForExistence(timeout: 5) { break }
            if let scrollAnchor,
               let anchor = app.descendants(matching: .any)
                .matching(NSPredicate(format: "label BEGINSWITH %@", scrollAnchor))
                .allElementsBoundByIndex.first(where: { $0.isHittable }) {
                // At AX5 the SE's native menu shows only its first options.
                // Scroll inside the open popup, not the underlying screen.
                let window = app.windows.firstMatch.frame
                let frame = anchor.frame.intersection(window)
                let origin = app.coordinate(withNormalizedOffset: .zero)
                let startY = min(frame.midY, window.maxY - 96)
                let start = origin.withOffset(CGVector(dx: frame.midX, dy: startY))
                let end = origin.withOffset(CGVector(dx: frame.midX, dy: max(window.minY + 88, startY - 210)))
                for _ in 0..<6 where !option.exists || !option.isHittable {
                    start.press(forDuration: 0.1, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 0.1)
                    option = requestedOption()
                }
                break
            }
            print("MENU-RETRY \(pickerId) for \(label): the menu did not open")
            print("MENU-STATE enabled=\(picker.isEnabled) frame=\(picker.frame)")
            attachScreen(app, "menu-missing-\(pickerId.replacingOccurrences(of: ".", with: "-"))")
            option = requestedOption()
        }
        if !option.exists {
            print("MENU-TREE \(app.debugDescription.prefix(3000))")
        }
        XCTAssertTrue(option.exists, "the \(label) option")
        waitForStableFrame(option)
        let detail = XCTAttachment(string: option.debugDescription)
        detail.name = "216b-\(pickerId)-menu-\(label)"
        detail.lifetime = .keepAlways
        add(detail)
        option.tap()
    }

    /// Low on a tall phone a menu opens upwards and its last action overlaps
    /// the picker that opened it; a synthesized tap there does not select the
    /// action (216b round 7, iPhone 17 Pro Max: Strict at y 617–659 selects,
    /// Off at 701–743 over the picker at 731–753 does not; DECISIONS §77).
    /// Lifting the picker into the upper part of the screen first makes the
    /// menu open below it. Slow drags start in the list's left margin,
    /// outside every card, so they only scroll; there is no swipe down from
    /// the top (settle), which would undo the lift and can dismiss a sheet.
    @MainActor func raiseMenuPicker(_ picker: XCUIElement, in app: XCUIApplication) {
        let window = app.windows.firstMatch.frame
        guard !window.isEmpty, picker.waitForExistence(timeout: 5) else { return }
        let navBottom = app.navigationBars.allElementsBoundByIndex.map(\.frame.maxY).max() ?? window.minY
        let top = max(navBottom, window.minY) + 24
        let upper = window.minY + window.height * 0.45
        let target = (top + upper) / 2
        let origin = app.coordinate(withNormalizedOffset: .zero)
        for _ in 0..<14 {
            let mid = picker.frame.midY
            if mid >= top && mid <= upper { return }
            let step = window.height * 0.45
            let delta = max(-step, min(step, mid - target))
            // Content moves up for a positive delta: start low and drag up.
            let y = delta > 0 ? window.minY + window.height * 0.8 : window.minY + window.height * 0.5
            let start = origin.withOffset(CGVector(dx: window.minX + 12, dy: y))
            start.press(forDuration: 0.05, thenDragTo: start.withOffset(CGVector(dx: 0, dy: -delta)),
                        withVelocity: .slow, thenHoldForDuration: 0.1)
            pause(app)
        }
        print("MENU-LIFT \(picker.identifier) left at y \(picker.frame.midY)")
    }

    // MARK: Walking steps 4–6 (plan 206b)

    @MainActor func testWalkSteps456() throws {
        let app = XCUIApplication()
        app.launchArguments += ["-EvenrotaResetStore", "YES"]
        app.launch()
        openSetup(app)
        tapVisible(app.buttons["newDepartment.sample"], in: app)
        XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
        goToStep(app, "slots")
        settle(app)

        // The sample's four Slots are listed, and its checks are clean.
        for name in ["Consultant", "Senior", "Junior Ward", "Junior ER"] {
            XCTAssertTrue(app.staticTexts[name].waitForExistence(timeout: 10), "\(name) is listed")
        }
        XCTAssertTrue(app.staticTexts["No problems found"].waitForExistence(timeout: 10), "the clean checks card")
        attachScreen(app, "setup-slots")
        try auditScreen(app)

        // A template Slot, from the menu.
        try chooseMenuOption(pickerId: "setup.slots.template", option: "Night Float (Sun–Thu)", in: app)
        XCTAssertTrue(app.staticTexts["Night Float"].waitForExistence(timeout: 20), "the template Slot lands")
        settle(app)

        // A Slot through the form, with its Call Hours reading.
        tapVisible(app.buttons["setup.slots.add"], in: app)
        XCTAssertTrue(app.otherElements["setup.slot.form"].waitForExistence(timeout: 10), "the Slot form opens")
        focusAndType(app.textFields["setup.slot.name"], "Test Ward", in: app)
        if app.keyboards.buttons["Return"].exists { app.keyboards.buttons["Return"].tap() }
        try addSlotGrade("Junior Resident", id: "junior", in: app)
        print("SLOT-SAVE-STATE: name=\(app.textFields["setup.slot.name"].value ?? "nil"); junior=\(app.buttons["setup.slot.grade.junior.remove"].exists)")
        attachScreen(app, "setup-slot-ready-to-save")
        tapSettled(app.buttons["setup.slot.save"], in: app)
        XCTAssertTrue(app.staticTexts["Test Ward"].waitForExistence(timeout: 20), "the saved Slot is listed")
        XCTAssertTrue(containsText(app, "07:00–07:00 next day (24 h)", timeout: 20), "the Call Hours reading")
        settle(app)
        attachScreen(app, "setup-slot-saved")
        try auditScreen(app)

        // The refusals: an empty name, a taken name, no hours.
        tapSettled(app.buttons["setup.slots.add"], in: app)
        XCTAssertTrue(app.otherElements["setup.slot.form"].waitForExistence(timeout: 10))
        tapVisible(app.buttons["setup.slot.save"], in: app)
        XCTAssertTrue(app.staticTexts["Name is required"].waitForExistence(timeout: 5), "the name refusal")
        focusAndType(app.textFields["setup.slot.name"], "Test Ward", in: app)
        if app.keyboards.buttons["Return"].exists { app.keyboards.buttons["Return"].tap() }
        try addSlotGrade("Junior Resident", id: "junior", in: app)
        tapVisible(app.buttons["setup.slot.save"], in: app)
        XCTAssertTrue(app.staticTexts["A Slot with this name already exists"].waitForExistence(timeout: 5), "the taken-name refusal")
        // Hours first so the name field is typed last: its keyboard has a
        // Return key, which puts the pad down (the decimal pad has none), so
        // Save scrolls into view hittable. Junior Resident is already in this
        // form from the refusal above, so the menu offers another Grade.
        clearAndType(app.textFields["setup.slot.hours.weekday.hours"], "0", in: app)
        clearAndType(app.textFields["setup.slot.name"], "No Hours", in: app)
        if app.keyboards.buttons["Return"].exists { app.keyboards.buttons["Return"].tap() }
        try addSlotGrade("Senior Resident", id: "senior", in: app)
        tapSettled(app.buttons["setup.slot.save"], in: app)
        XCTAssertTrue(app.staticTexts["Call Hours must be more than zero"].waitForExistence(timeout: 15), "the hours refusal")
        tapVisible(app.buttons["setup.slot.cancel"], in: app)

        // Move the first Slot down a row, then remove the added Slot (found
        // by its VoiceOver label, which names the Slot).
        let consRow = app.descendants(matching: .any)["setup.slot.cons"].firstMatch
        let seniorRow = app.descendants(matching: .any)["setup.slot.senior"].firstMatch
        XCTAssertTrue(consRow.waitForExistence(timeout: 5))
        XCTAssertLessThan(consRow.frame.minY, seniorRow.frame.minY, "Consultant starts first")
        tapVisible(app.buttons["setup.slot.cons.moveDown"], in: app)
        XCTAssertTrue(waitForOrder(app, first: seniorRow, second: consRow), "Senior moves above Consultant")
        tapVisible(app.buttons["Remove Test Ward"].firstMatch, in: app)
        tapVisible(app.alerts.buttons["setup.slot.remove.confirm"].firstMatch, in: app)
        XCTAssertFalse(app.staticTexts["Test Ward"].waitForExistence(timeout: 3), "the removed Slot is gone")
        settle(app)

        // The Academic Day: on, re-weekdayed, a Grade unticked and reticked.
        // Settled taps: a missed toggle tap is silent (the state just never
        // flips), so these assert hittability first.
        // The switch itself, not the row's center: tapping the label end of
        // a Toggle row is silently ignored often enough to matter here.
        let toggle = app.switches["setup.academic.toggle"].firstMatch
        XCTAssertTrue(toggle.waitForExistence(timeout: 10), "the Academic Day toggle")
        for _ in 0..<8 where !toggle.isHittable { app.swipeUp() }
        pause(app)
        // The r4 Pro Max tap on the wide accessibility row left the native
        // switch off near the bottom of the viewport. Settle it well inside
        // content, then tap the real UISwitch rather than guessing its x.
        scrollClearForTap(toggle, in: app, clearance: 80)
        waitForStableFrame(toggle)
        let nativeSwitch = toggle.switches.firstMatch
        XCTAssertTrue(nativeSwitch.waitForExistence(timeout: 5), "the native Academic Day switch")
        waitForStableFrame(nativeSwitch)
        XCTAssertTrue(nativeSwitch.isHittable, "the settled Academic Day switch is hittable")
        XCTAssertEqual(toggle.value as? String, "0", "Academic Day starts off")
        attachScreen(app, "setup-academic-before-toggle")
        toggleSwitch(toggle, in: app)
        XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == '1'"), object: toggle)], timeout: 10),
                       .completed, "the Academic Day switch turns on")
        XCTAssertTrue(app.buttons["setup.academic.weekday"].waitForExistence(timeout: 10), "the Academic Day opens")
        try chooseMenuOption(pickerId: "setup.academic.weekday", option: "Monday", in: app)
        for _ in 0..<2 {
            let grade = app.switches["setup.academic.grade.senior"].firstMatch
            XCTAssertTrue(grade.waitForExistence(timeout: 10), "the senior Grade toggle")
            scrollClearForTap(grade, in: app, clearance: 80)
            let nativeGrade = grade.switches.firstMatch
            XCTAssertTrue(nativeGrade.waitForExistence(timeout: 5), "the native senior Grade switch")
            waitForStableFrame(nativeGrade)
            XCTAssertTrue(nativeGrade.isHittable, "the settled senior Grade switch is hittable")
            // Each untick and retick must itself flip the value (the helper
            // fails otherwise); before, only the final audit followed.
            toggleSwitch(grade, in: app)
            pause(app)
        }
        settle(app)
        attachScreen(app, "setup-academic")
        try auditScreen(app)

        // Rules: a strength with its explanation, a weight, a cleared Grade limit.
        goToStep(app, "rules")
        settle(app)
        try chooseMenuOption(pickerId: "setup.rule.callGap.strength", option: "Soft", in: app)
        XCTAssertTrue(app.staticTexts["Weighed against fairness and other wishes."].waitForExistence(timeout: 10), "the strength explanation")
        clearAndType(app.textFields["setup.rule.callGap.weight"], "50", in: app)
        XCTAssertEqual(app.textFields["setup.rule.callGap.weight"].value as? String, "50", "the weight lands")
        clearAndType(app.textFields["setup.rule.maxCallsPerMonth.grade.junior"], "5", in: app)
        XCTAssertEqual(app.textFields["setup.rule.maxCallsPerMonth.grade.junior"].value as? String, "5", "the Grade limit lands")
        clearField(app.textFields["setup.rule.maxCallsPerMonth.grade.junior"], in: app)
        XCTAssertTrue(((app.textFields["setup.rule.maxCallsPerMonth.grade.junior"].value as? String) ?? "") != "5", "clearing removes the limit")
        revealAndDismiss(app, "setup.rules.reset")
        // Reset to Preset, through its confirm: the strength and the weight
        // the walk changed both return to the Preset's.
        tapVisible(app.buttons["setup.rules.reset"], in: app)
        tapVisible(app.alerts.buttons["setup.rules.reset.confirm"].firstMatch, in: app)
        // Reset reflows the rule groups. Query its restored explanation only
        // after bringing the actual row back into the visible viewport.
        let restoredStrength = app.buttons["setup.rule.callGap.strength"]
        scrollClearForTap(restoredStrength, in: app)
        print("RESET-STATE: strength=\(restoredStrength.label); weight=\(app.textFields["setup.rule.callGap.weight"].value ?? "nil"); alerts=\(app.alerts.count)")
        attachScreen(app, "setup-rules-reset")
        let callGapRow = app.descendants(matching: .any)["setup.rule.callGap"].firstMatch
        XCTAssertTrue(callGapRow.waitForExistence(timeout: 5), "the callGap row")
        XCTAssertTrue(callGapRow.staticTexts["Broken only if the Slot would otherwise be empty."].waitForExistence(timeout: 10),
                      "the reset returns the Preset's Strict strength")
        XCTAssertEqual(app.textFields["setup.rule.callGap.weight"].value as? String, "200", "the reset returns the Preset's weight")
        settle(app)
        attachScreen(app, "setup-rules")
        try auditScreen(app)

        // The Opening Balance: a cell, a total, Finish setup. The month and
        // year pickers are driven even though the sample already ships with
        // April 2026 (factory.ts): the choice re-commits it and pins the
        // window's dates below to the last three days of March 2026.
        goToStep(app, "opening")
        settle(app)
        XCTAssertTrue(app.buttons["setup.opening.month"].waitForExistence(timeout: 10), "the first-month picker")
        try chooseMenuOption(pickerId: "setup.opening.month", option: "April", in: app)
        try chooseMenuOption(pickerId: "setup.opening.year", option: "2026", in: app)
        settle(app)
        try chooseMenuOption(pickerId: "setup.opening.cell.2026-03-29.cons", option: "C1", in: app)
        clearAndType(app.textFields["setup.opening.total.c1.total"], "12", in: app)
        XCTAssertTrue(app.buttons["setup.opening.finish"].waitForExistence(timeout: 10))
        XCTAssertTrue(waitForEnabled(app.buttons["setup.opening.finish"]), "a filled cell resolves the step")
        revealAndDismiss(app, "setup.opening.finish")
        settle(app)
        attachScreen(app, "setup-opening")
        try auditScreen(app)
        tapVisible(app.buttons["setup.opening.finish"], in: app)
        XCTAssertTrue(app.staticTexts["inputs.monthTitle"].waitForExistence(timeout: 10), "Finish setup opens Monthly Inputs")
        XCTAssertEqual(app.staticTexts["inputs.monthTitle"].label, "April 2026", "the landing adopts Setup's first month")

        // Dark mode at the largest accessibility text size: steps 4–6 and the Slot form again.
        app.terminate()
        XCUIDevice.shared.appearance = .dark
        let dark = XCUIApplication()
        dark.launchArguments += ["-EvenrotaResetStore", "YES", "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL", "-EvenrotaAppearance", "dark"]
        dark.launch()
        openSetup(dark)
        tapVisible(dark.buttons["newDepartment.sample"], in: dark)
        XCTAssertTrue(dark.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
        for step in ["slots", "rules", "opening"] {
            goToStep(dark, step)
            settle(dark)
            if step == "slots" {
                // Audit the actions with their complete pixels clear of
                // system glass, as the AX5 action-geometry test does.
                for id in ["setup.slots.template", "setup.slots.add"] {
                    let action = dark.buttons[id]
                    scrollClearForTap(action, in: dark)
                    XCTAssertTrue(action.isHittable, "the AX5 action is visible for its audit")
                }
            }
            attachScreen(dark, "setup-\(step)-dark-AX5")
            try auditScreen(dark)
        }
        goToStep(dark, "slots")
        tapVisible(dark.buttons["setup.slots.add"], in: dark)
        XCTAssertTrue(dark.otherElements["setup.slot.form"].waitForExistence(timeout: 10))
        pause(dark)
        assertSlotFormClear(dark)
        attachScreen(dark, "setup-slot-form-dark-AX5")
        try auditScreen(dark)
        print("SETUP-WALK-COMPLETE: dark AX5 Slot form audit returned")
        XCUIDevice.shared.appearance = .light
    }

    // MARK: The set-up checks on a department the engine complains about

    @MainActor func testSetupChecksListProblems() throws {
        let app = XCUIApplication()
        app.launchArguments += ["-EvenrotaResetStore", "YES"]
        app.launch()
        openSetup(app)
        focusAndType(app.textFields["newDepartment.name"], "Test Empty", in: app)
        // Follow the same Return-before-Create path as the shift-preset
        // walk. A whole-app swipe with this keyboard up stays on the name
        // field on SE rather than revealing the creation controls.
        app.keyboards.buttons["Return"].tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 5), "name entry ends before creating the department")
        pause(app)
        attachScreen(app, "218b-checks-before-create")
        tapVisible(app.buttons["newDepartment.create"], in: app)
        XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
        goToStep(app, "slots")
        settle(app)
        XCTAssertTrue(app.otherElements["setup.checks"].waitForExistence(timeout: 10), "the checks card")
        XCTAssertTrue(app.staticTexts["The department has no Slots."].waitForExistence(timeout: 10), "the engine's complaint, readable")
        let card = app.descendants(matching: .any)["setup.checks"].firstMatch
        XCTAssertTrue(card.staticTexts["1"].waitForExistence(timeout: 5), "the problem count")
        attachScreen(app, "setup-checks-problems")
        try auditScreen(app)
    }

    // MARK: Steps 4–6 right to left and in landscape

    @MainActor func testSlotsMirrorInRightToLeft() throws {
        let app = XCUIApplication()
        app.launchArguments += ["-EvenrotaResetStore", "YES", "-AppleTextDirection", "YES",
                                "-NSForceRightToLeftWritingDirection", "YES", "-EvenrotaForceRTL", "YES"]
        app.launch()
        openSetup(app)
        tapVisible(app.buttons["newDepartment.sample"], in: app)
        XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
        goToStep(app, "slots")
        settle(app)
        let back = app.buttons["setup.back"].firstMatch
        let next = app.buttons["setup.next"].firstMatch
        XCTAssertTrue(back.waitForExistence(timeout: 5))
        XCTAssertGreaterThan(back.frame.midX, next.frame.midX, "mirrored: Back sits trailing of Next")
        attachScreen(app, "setup-slots-rtl")
        try auditScreen(app)
    }

    @MainActor func testSteps456FitTheWindowInLandscapeOnIPad() throws {
        guard UIDevice.current.userInterfaceIdiom == .pad else {
            throw XCTSkip("the setup landscape geometry is checked on iPad")
        }
        for orientation in [UIDeviceOrientation.landscapeLeft, .landscapeRight] {
            XCUIDevice.shared.orientation = orientation
            let app = XCUIApplication()
            app.launchArguments += ["-EvenrotaResetStore", "YES"]
            app.launch()
            let window = app.windows.firstMatch
            XCTAssertTrue(window.waitForExistence(timeout: 10))
            let wide = NSPredicate { object, _ in
                guard let element = object as? XCUIElement else { return false }
                return element.frame.width > element.frame.height
            }
            expectation(for: wide, evaluatedWith: window)
            waitForExpectations(timeout: 10)
            openSetup(app)
            tapVisible(app.buttons["newDepartment.sample"], in: app)
            XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
            for step in ["slots", "rules", "opening"] {
                goToStep(app, step)
                let card = app.descendants(matching: .any)["section.card"].firstMatch
                XCTAssertTrue(card.waitForExistence(timeout: 5), "\(step): the step card exists")
                XCTAssertFalse(card.frame.isEmpty, "\(step): the card has a size")
                XCTAssertTrue(window.frame.contains(card.frame), "\(step): card \(card.frame) lies inside window \(window.frame)")
                // Every Slot row lies inside the window too: swipe each into
                // view first (tapping would move or delete it).
                if step == "slots" {
                    for slot in ["cons", "senior", "ward", "er"] {
                        let row = app.descendants(matching: .any)["setup.slot.\(slot)"].firstMatch
                        XCTAssertTrue(row.waitForExistence(timeout: 5), "the \(slot) row exists")
                        for _ in 0..<8 where !window.frame.contains(row.frame) { app.swipeUp() }
                        XCTAssertTrue(window.frame.contains(row.frame), "the \(slot) row \(row.frame) lies inside window \(window.frame)")
                    }
                }
                attachScreen(app, "setup-456-landscape-\(step)")
            }
            app.terminate()
        }
    }

    // MARK: Slot form geometry

    /// Every new time picker and field of the Slot form keeps its visible
    /// label clear of its control at the largest text size (plan 206b's AX5
    /// rule): the label above, the control below, never intersecting.
    @MainActor func assertSlotFormClear(_ app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        assertLabelsClear(app, [
            ("setup.slot.name", "textField", "Name"),
            ("setup.slot.hours.weekday.start", "any", "Weekday"),
            ("setup.slot.hours.weekday.hours", "textField", "Weekday"),
            ("setup.slot.runsOn.0", "button", "Runs on"),
            ("setup.slot.grades.add", "button", "Add a Grade"),
            ("setup.slot.balanceGroup", "textField", "Balance group"),
        ], file: file, line: line)
    }

    /// 220b rounds 3-5: audit the Slot form with no visible text in the
    /// navigation sampling band. The staffing audits land with the 220b
    /// Call-type card at the form's top: its "Call type" heading inside the
    /// navigation bars and "Presence"/"Call tier" crossing the blur ramp
    /// below them (measured SE frames 72–94.5 and 106.5–124.5 against bars
    /// 20–74 and 46–100), and the audit's text detection then reported
    /// rendered text with no accessibility element — element ?, frame
    /// infinite — on both iPhones, unlocatable across all three audit runs.
    /// That is a scroll position, not a product fault, so the Holiday
    /// caption rule is applied to every visible form text: scroll until
    /// each frame is wholly under the band or wholly in content, then
    /// assert that placement, so a regression fails here with frames
    /// instead of as an unlocatable audit issue. Round 3 searched either
    /// direction for the smallest move at least 16 pt wide; on the SE that
    /// rejected the nearby 12-14 pt card-gap windows and dragged down to
    /// the scroll top, whose resting first text sits exactly at band.minY
    /// and can never clear. Round 4 anchored on the "Doctors required"
    /// heading too; at dark AX5 on the SE that heading is 137 pt tall and
    /// heading-plus-field in content is disjoint from every clearing
    /// window, so round 5 anchors on the weekday count field alone -
    /// wholly in content where a window allows it, otherwise at least
    /// 44 pt of it in content (its full default-size height, so the audit
    /// still samples a complete field) with the no-crossing rule
    /// unweakened - and fails at once when no window satisfies either,
    /// instead of wandering (see SlotFormAuditPlacement, pinned with the
    /// measured light and AX5 frames). Placement only: the r4t Pro Max
    /// leg converged here and its light audit still reported the phantom,
    /// which is investigated separately (testSlotFormCallTypeCardAudit).
    @MainActor func positionSlotFormTextsClearOfNavigation(_ app: XCUIApplication,
                                                           file: StaticString = #filePath, line: UInt = #line) {
        let clearance: CGFloat = 8
        let scrollView = app.scrollViews.containing(.any, identifier: "setup.slot.form").allElementsBoundByIndex.last
        func visibleFormTextFrames(_ window: CGRect) -> [CGRect] {
            (scrollView ?? app).staticTexts.allElementsBoundByIndex.map(\.frame).filter {
                [$0.minX, $0.minY, $0.maxX, $0.maxY, $0.width, $0.height].allSatisfy(\.isFinite)
                    && $0.width > 0 && $0.height > 0 && window.intersects($0)
            }
        }
        func finiteFrame(of element: XCUIElement) -> CGRect? {
            guard element.exists else { return nil }
            let frame = element.frame
            let finite = [frame.minX, frame.minY, frame.maxX, frame.maxY, frame.width, frame.height].allSatisfy(\.isFinite)
            return finite && frame.width > 0 && frame.height > 0 ? frame : nil
        }
        func measure() -> (navBottom: CGFloat, band: CGRect, window: CGRect, frames: [CGRect], weekday: CGRect?) {
            let window = app.windows.firstMatch.frame
            let navBottom = navigationBottom(in: app)
            let bars = app.tabBars.allElementsBoundByIndex.map(\.frame)
            let top = navBottom + 24 + 8
            let bottom = (bars.map(\.minY).min() ?? window.maxY - 25) - 40 - 8
            return (navBottom, CGRect(x: window.minX, y: top, width: window.width, height: bottom - top), window,
                    visibleFormTextFrames(window),
                    finiteFrame(of: app.textFields["setup.slot.count.weekday"]))
        }
        func crossingFrames(_ measured: (navBottom: CGFloat, band: CGRect, window: CGRect, frames: [CGRect], weekday: CGRect?)) -> [CGRect] {
            measured.frames.filter {
                !($0.maxY <= measured.navBottom - clearance || $0.minY >= measured.band.minY + clearance)
            }
        }
        if app.keyboards.firstMatch.exists {
            let done = app.buttons["Done"].firstMatch
            XCTAssertTrue(done.exists && done.isHittable, "dismiss an unexpected keyboard before Slot-form audit scrolling")
            done.tap()
            XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 3))
        }
        var satisfied = false
        var moves = 0
        var nonImprovingMoves = 0
        var previousCrossingCount: Int?
        var previousWeekdayVisible: CGFloat?
        for _ in 0..<6 where !satisfied {
            let current = measure()
            let crossing = crossingFrames(current)
            let weekdayVisible = SlotFormAuditPlacement.weekdayVisibleHeight(at: 0, weekday: current.weekday,
                                                                             contentBand: current.band)
            print("SLOT-FORM-PLACE navBottom \(current.navBottom); band \(current.band); "
                + "weekday \(String(describing: current.weekday)); weekdayVisible \(weekdayVisible); "
                + "crossing \(crossing); frames \(current.frames)")
            guard current.weekday != nil else {
                XCTFail("the weekday count field (setup.slot.count.weekday) has no finite frame, so the staffing "
                    + "audit placement has no anchor; frames \(current.frames); navBottom \(current.navBottom); "
                    + "band \(current.band)", file: file, line: line)
                return
            }
            let clears = !current.frames.isEmpty && crossing.isEmpty
            let anchored = SlotFormAuditPlacement.weekdayAnchorSatisfied(at: 0, weekday: current.weekday,
                                                                         contentBand: current.band)
            if clears && anchored { satisfied = true; break }
            // Never wander: a move that improves neither the crossing
            // count nor the weekday field's visible height may happen
            // once (a backward return can reveal an unmeasured text
            // above, as at AX5 iteration 2, and the next measured
            // target recovers); a second such move fails here, located.
            if moves > 0, let previousCrossingCount, let previousWeekdayVisible {
                let improved = crossing.count < previousCrossingCount || weekdayVisible > previousWeekdayVisible
                nonImprovingMoves = improved ? 0 : nonImprovingMoves + 1
                if nonImprovingMoves > 1 {
                    XCTFail("Slot-form placement is not converging: \(moves) moves without the weekday anchor or the "
                        + "crossing count improving; crossing \(crossing); weekday \(String(describing: current.weekday)); "
                        + "weekdayVisible \(weekdayVisible); frames \(current.frames); navBottom \(current.navBottom); "
                        + "band \(current.band)", file: file, line: line)
                    return
                }
            }
            previousCrossingCount = crossing.count
            previousWeekdayVisible = weekdayVisible
            // Offsets model only the measured frames: moving up can
            // only bring new text in at the bottom, deep in content,
            // and the loop re-measures and corrects any miss. The drag
            // adds back the ~10 pt a press loses before scrolling, so
            // a held Slow drag lands within a point or two of the
            // 12 pt window's centre.
            let runs = SlotFormAuditPlacement.validRuns(frames: current.frames, navigationBottom: current.navBottom,
                                                        contentBand: current.band)
            guard let target = SlotFormAuditPlacement.target(frames: current.frames, navigationBottom: current.navBottom,
                                                             contentBand: current.band, window: current.window,
                                                             weekday: current.weekday) else {
                XCTFail("no clearing Slot-form window keeps the weekday count field wholly in content or at least "
                    + "\(SlotFormAuditPlacement.minimumWeekdayVisible) pt of it in content; runs \(runs); "
                    + "crossing \(crossing); weekday \(String(describing: current.weekday)); "
                    + "weekdayVisible \(weekdayVisible); frames \(current.frames); navBottom \(current.navBottom); "
                    + "band \(current.band)", file: file, line: line)
                return
            }
            // Drag from the far band edge so even a large forward move
            // stays inside the window in one gesture; a move longer
            // than the band is capped and the loop re-measures.
            let travel = (current.band.maxY - 16) - (current.band.minY + 16)
            guard travel > 20, target != 0 else {
                XCTFail("Slot-form placement cannot drag to target \(target) within band \(current.band); "
                    + "frames \(current.frames)", file: file, line: line)
                return
            }
            // One gesture on every device (review 2026-10-21: no OS branch).
            // x=8 is outside the padded form's painted cards; R9's 186/76 pt
            // gestures there moved the measured content only +1.33/-3 pt on
            // iOS 27. Use the card's 16...32 pt inner gutter: inside its hit
            // surface, still outside the fields and expanded action bounds at
            // x=32. A correction under the pan threshold goes as two legs
            // (ContentPan), so it never lands as a tap or a no-op.
            let gutterX = (scrollView?.frame.minX ?? current.window.minX) + 24
            print("SLOT-FORM-SCROLL target \(target); runs \(runs)")
            panContent(app, by: target, within: current.band, atX: gutterX,
                       settling: app.textFields["setup.slot.count.weekday"])
            var previous = visibleFormTextFrames(app.windows.firstMatch.frame)
            var settled = 0
            for _ in 0..<20 {
                Thread.sleep(forTimeInterval: 0.15)
                let frames = visibleFormTextFrames(app.windows.firstMatch.frame)
                settled = frames == previous ? settled + 1 : 0
                if settled >= 2 { break }
                previous = frames
            }
            moves += 1
            if previous == current.frames {
                XCTFail("Slot-form placement drag to target \(target) made no progress; frames unchanged: "
                    + "\(current.frames)", file: file, line: line)
                return
            }
        }
        if satisfied { return }
        let final = measure()
        let finalCrossing = crossingFrames(final)
        let finalVisible = SlotFormAuditPlacement.weekdayVisibleHeight(at: 0, weekday: final.weekday,
                                                                       contentBand: final.band)
        let anchoredFinal = SlotFormAuditPlacement.weekdayAnchorSatisfied(at: 0, weekday: final.weekday,
                                                                          contentBand: final.band)
        XCTAssertTrue(!final.frames.isEmpty && finalCrossing.isEmpty && anchoredFinal,
                      "every visible Slot-form text is wholly under the navigation band or wholly in content "
                          + "before its audit (220b rounds 3-5), with the weekday count field in content or at least "
                          + "\(SlotFormAuditPlacement.minimumWeekdayVisible) pt of it visible there; "
                          + "crossing \(finalCrossing); weekday \(String(describing: final.weekday)); "
                          + "weekdayVisible \(finalVisible); frames \(final.frames); navBottom \(final.navBottom); "
                          + "band \(final.band)",
                      file: file, line: line)
    }

    /// The Rules step's new controls: the Strength picker, the Weight field
    /// and the per-Grade limit fields.
    @MainActor func assertRulesLabelsClear(_ app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        assertLabelsClear(app, [
            ("setup.rule.callGap.strength", "button", "Strength"),
            ("setup.rule.callGap.weight", "textField", "Weight"),
            ("setup.rule.maxCallsPerMonth.default", "textField", "Default maximum"),
            ("setup.rule.maxCallsPerMonth.grade.junior", "textField", "Per Grade: Junior Resident"),
        ], file: file, line: line)
    }

    /// The Opening Balance's new controls: the month and year pickers, one
    /// required cell picker and the year-to-date totals fields.
    @MainActor func assertOpeningLabelsClear(_ app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        // The sample department ships with its own first month, April 2026
        // (state/factory.ts), so its required window is fixed: the last three
        // days of March 2026.
        assertLabelsClear(app, [
            ("setup.opening.month", "button", "Month"),
            ("setup.opening.year", "button", "Year"),
            ("setup.opening.cell.2026-03-29.cons", "button", "Consultant"),
            ("setup.opening.total.c1.total", "textField", "Calls"),
        ], file: file, line: line)
    }

    /// For each pair, the visible label nearest above the control may not
    /// intersect it: at the largest text sizes a control that cannot grow
    /// (a menu-style value, a single-line field) draws over its label
    /// (plan 206 round 3's picker bug; plan 206b checks every new control).
    @MainActor func assertLabelsClear(_ app: XCUIApplication, _ pairs: [(id: String, kind: String, label: String)],
                                      file: StaticString = #filePath, line: UInt = #line) {
        var problems: [String] = []
        for (id, kind, label) in pairs {
            let control: XCUIElement
            switch kind {
            case "button": control = app.buttons[id]
            case "textField": control = app.textFields[id]
            default: control = app.descendants(matching: .any)[id]
            }
            guard control.waitForExistence(timeout: 10) else {
                problems.append("\(id): the control is missing")
                continue
            }
            // A presented sheet and its covered step can both expose the
            // same label in the AX tree. Compare within the control's own
            // scroll view, never against text on a different presentation.
            guard let scrollView = app.scrollViews.containing(.any, identifier: id).allElementsBoundByIndex.last else {
                problems.append("\(id): the owning scroll view is missing")
                continue
            }
            let candidates = scrollView.staticTexts.matching(NSPredicate(format: "label == %@", label)).allElementsBoundByIndex
            print("LABEL-GEOMETRY \(id): control \(control.frame); labels " + candidates.map { "\($0.frame)" }.joined(separator: " | "))
            let labelElement = candidates
                .filter { $0.frame.maxY <= control.frame.minY + 8 }
                .max { $0.frame.maxY < $1.frame.maxY } ?? candidates.first
            guard let labelElement else {
                problems.append("\(id): no \(label) label")
                continue
            }
            if labelElement.frame.intersects(control.frame) {
                problems.append("\(id): label \(labelElement.frame) meets control \(control.frame)")
            }
        }
        XCTAssertTrue(problems.isEmpty,
                      "every label stays clear of its control: " + problems.joined(separator: "; "),
                      file: file, line: line)
    }

    /// The new controls of steps 4–6 at the largest accessibility text size:
    /// every label clear of its control (the geometry rule above), one
    /// standalone test so the rule can be shown to fail on the pre-fix views.
    @MainActor func testNewControlsKeepLabelsClearAtAX5() throws {
        XCUIDevice.shared.appearance = .dark
        let app = XCUIApplication()
        app.launchArguments += ["-EvenrotaResetStore", "YES", "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL", "-EvenrotaAppearance", "dark"]
        app.launch()
        openSetup(app)
        tapVisible(app.buttons["newDepartment.sample"], in: app)
        XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))

        goToStep(app, "slots")
        settle(app)
        // Both actions must fit horizontally and answer real taps on a
        // small phone at AX5. Wrapping alone previously left Add off-screen.
        let template = app.buttons["setup.slots.template"]
        let add = app.buttons["setup.slots.add"]
        let window = app.windows.firstMatch.frame
        for action in [template, add] {
            XCTAssertTrue(action.waitForExistence(timeout: 10))
            XCTAssertGreaterThanOrEqual(action.frame.minX, window.minX)
            XCTAssertLessThanOrEqual(action.frame.maxX, window.maxX)
        }
        XCTAssertFalse(template.frame.intersects(add.frame), "the Slots actions stay separate")
        scrollClearForTap(template, in: app)
        scrollClearForTap(add, in: app)
        print("SLOTS-ACTIONS: template \(template.frame); Add \(add.frame)")
        attachScreen(app, "setup-slots-actions-dark-AX5")
        let navigationFrames = app.navigationBars.allElementsBoundByIndex.map(\.frame)
        for action in [template, add] {
            XCTAssertTrue(action.isHittable, "both Slots actions are hittable at AX5")
            XCTAssertFalse(navigationFrames.contains { $0.intersects(action.frame) }, "both actions clear the navigation bar")
            let tabBar = app.tabBars.firstMatch
            if tabBar.exists {
                XCTAssertFalse(tabBar.frame.intersects(action.frame), "both actions clear the tab bar")
            }
        }
        try chooseMenuOption(pickerId: "setup.slots.template", option: "Night Float (Sun–Thu)", in: app, scrollAnchor: "Consultant")
        XCTAssertTrue(app.staticTexts["Night Float"].waitForExistence(timeout: 20), "the AX5 template action works")
        tapVisible(add, in: app)
        XCTAssertTrue(app.otherElements["setup.slot.form"].waitForExistence(timeout: 10))
        pause(app)
        // A Grade is picked first: in the half-width row the value "Junior
        // Resident" wraps at this text size, the one value on these screens
        // that can overrun a control that does not grow with it.
        try chooseMenuOption(pickerId: "setup.slot.grades.add", option: "Junior Resident", in: app)
        assertSlotFormClear(app)
        // This is the long Slot sheet, not the underlying tab's scroll
        // view. Its measured reveal handles the AX5 form's full length.
        let cancel = app.buttons["setup.slot.cancel"]
        cycleReveal(cancel, in: app, measuredPan: true)
        XCTAssertTrue(cancel.isHittable, "Cancel is clear of the sheet chrome")
        attachScreen(app, "setup-slot-cancel-dark-AX5")
        cancel.tap()
        XCTAssertTrue(app.otherElements["setup.slot.form"].waitForNonExistence(timeout: 15),
                      "Cancel closes the Slot sheet before returning to the stepper")

        goToStep(app, "rules")
        settle(app)
        assertRulesLabelsClear(app)

        goToStep(app, "opening")
        settle(app)
        assertOpeningLabelsClear(app)
        XCUIDevice.shared.appearance = .light
    }

    @MainActor func addSlotGrade(_ name: String, id: String, in app: XCUIApplication,
                                 file: StaticString = #filePath, line: UInt = #line) throws {
        try chooseMenuOption(pickerId: "setup.slot.grades.add", option: name, in: app)
        let add = app.buttons["setup.slot.grades.addButton"]
        XCTAssertTrue(waitForEnabled(add, timeout: 5), "the selected Grade enables Add", file: file, line: line)
        tapSettled(add, in: app, file: file, line: line)
        XCTAssertTrue(app.buttons["setup.slot.grade.\(id).remove"].waitForExistence(timeout: 5),
                      "the Grade is in the form before Save", file: file, line: line)
    }

    // MARK: Small waiting helpers

    /// Whether any element's label contains this text within the timeout.
    @MainActor func containsText(_ app: XCUIApplication, _ text: String, timeout: TimeInterval) -> Bool {
        let found = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
        return found.waitForExistence(timeout: timeout)
    }

    /// Whether `first` ends up above `second`.
    @MainActor func waitForOrder(_ app: XCUIApplication, first: XCUIElement, second: XCUIElement, timeout: TimeInterval = 10) -> Bool {
        let ordered = NSPredicate { _, _ in first.frame.minY < second.frame.minY }
        return XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: ordered, object: nil)], timeout: timeout) == .completed
    }

    /// Whether the button enables within the timeout.
    @MainActor func waitForEnabled(_ element: XCUIElement, timeout: TimeInterval = 15) -> Bool {
        let enabled = NSPredicate { object, _ in (object as? XCUIElement)?.isEnabled == true }
        return XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: enabled, object: element)], timeout: timeout) == .completed
    }

    /// Puts the keyboard down before a tap or an audit that needs clean
    /// pixels: the pad's own Done button (decimal and number pads carry one
    /// on their toolbar; text fields use their Return key before this is
    /// reached). With the pad up, sampled frames at its top edge read
    /// keyboard pixels as content, and covered taps never fire. Pass any
    /// control on the screen; it is only used to prove the screen settled.
    @MainActor func revealAndDismiss(_ app: XCUIApplication, _ buttonId: String, file: StaticString = #filePath, line: UInt = #line) {
        guard app.keyboards.firstMatch.exists else { return }
        let element = app.buttons[buttonId].firstMatch
        XCTAssertTrue(element.waitForExistence(timeout: 10), "\(buttonId) exists", file: file, line: line)
        for _ in 0..<12 {
            if element.isHittable { break }
            let window = app.windows.firstMatch.frame
            if element.frame.minY < window.midY / 2 { app.swipeDown() } else { app.swipeUp() }
        }
        pause(app)
        // Decimal and number pads have no Return key; the fields put a Done
        // button on the pad's own toolbar, which resigns focus and puts the
        // pad down deterministically. Where no pad is up (or the field had a
        // Return key already used), there is nothing to do.
        let done = app.buttons["setup.keyboard.done"].firstMatch
        if app.keyboards.firstMatch.exists, done.waitForExistence(timeout: 2) {
            done.tap()
        }
        XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 5), "the pad puts down", file: file, line: line)
    }

    /// Taps after sheet/audit transitions finish, with the tap point
    /// clear of chrome and a measured stable frame. One tap only.
    @MainActor func tapSettled(_ element: XCUIElement, in app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(element.waitForExistence(timeout: 10), "\(element) exists", file: file, line: line)
        guard scrollClearForTap(element, in: app) else {
            XCTFail("Could not safely reach \(element); no tap sent", file: file, line: line)
            return
        }
        pause(app)
        waitForStableFrame(element)
        if !element.isHittable {
            print("TAP-SETTLED keyboard \(app.keyboards.firstMatch.exists), frame \(element.frame), "
                + "save \(app.buttons["setup.slot.save"].firstMatch.frame)")
        }
        XCTAssertTrue(element.isHittable, "\(element) is hittable after settling", file: file, line: line)
        element.tap()
    }

    /// Clears a field, proving the old text is gone: an empty field reports
    /// its label as its value, so emptiness itself is unobservable — the
    /// proof is that the previous text no longer reads.
    @MainActor func clearField(_ element: XCUIElement, in app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        tapUntilKeyboard(element, in: app, file: file, line: line)
        let before = element.value as? String ?? ""
        deleteContents(element, in: app, file: file, line: line)
        var landed = before.isEmpty
        for _ in 0..<25 {
            if ((element.value as? String) ?? "") != before { landed = true; break }
            Thread.sleep(forTimeInterval: 0.2)
        }
        XCTAssertTrue(landed, "the field no longer reads \(before.debugDescription)", file: file, line: line)
    }
}

/// A minimal single-sheet workbook (stored zip entries, inline strings) with
/// invented doctors, written into the simulator's Files storage so the import
/// picks it through the system's file picker. No binary is committed.
enum MinimalXLSX {
    static let doctors: Data = workbook(rows: [
        ["Name", "Grade", "Phone"],
        ["Test Doctor L", "Consultant", "0500000012"],
        ["Test Doctor M", "Consultant", "0500000013"],
    ])

    static func workbook(rows: [[String]]) -> Data {
        let sheet = sheetXML(rows: rows)
        let files: [(String, Data)] = [
            ("[Content_Types].xml", Data(contentTypes.utf8)),
            ("_rels/.rels", Data(rootRels.utf8)),
            ("xl/workbook.xml", Data(workbookXML.utf8)),
            ("xl/_rels/workbook.xml.rels", Data(workbookRels.utf8)),
            ("xl/worksheets/sheet1.xml", Data(sheet.utf8)),
        ]
        var out = Data()
        var central = Data()
        for (name, bytes) in files {
            let offset = out.count
            out.append(localHeader(name: name, bytes: bytes))
            out.append(bytes)
            central.append(centralHeader(name: name, bytes: bytes, offset: offset))
        }
        let centralStart = out.count
        out.append(central)
        out.append(endOfCentral(count: files.count, centralStart: centralStart, centralSize: central.count))
        return out
    }

    private static func sheetXML(rows: [[String]]) -> String {
        var xml = #"<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>"#
        for (r, row) in rows.enumerated() {
            xml += #"<row r="\#(r + 1)">"#
            for (c, cell) in row.enumerated() {
                let ref = "\(column(c))\(r + 1)"
                xml += #"<c r="\#(ref)" t="inlineStr"><is><t>\#(escaped(cell))</t></is></c>"#
            }
            xml += "</row>"
        }
        return xml + "</sheetData></worksheet>"
    }

    private static func column(_ index: Int) -> String {
        var name = ""
        var i = index
        repeat {
            name = String(UnicodeScalar(65 + i % 26)!) + name
            i = i / 26 - 1
        } while i >= 0
        return name
    }

    private static func escaped(_ text: String) -> String {
        text.replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;")
    }

    private static let contentTypes = #"""
        <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
        <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>
        """#

    private static let rootRels = #"""
        <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
        <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>
        """#

    private static let workbookXML = #"""
        <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
        <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Doctors" sheetId="1" r:id="rId1"/></sheets></workbook>
        """#

    private static let workbookRels = #"""
        <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
        <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>
        """#

    // MARK: Stored zip entries (no compression)

    private static func localHeader(name: String, bytes: Data) -> Data {
        var header = Data()
        header.appendUInt32(0x04034B50)
        header.appendUInt16(20)
        header.appendUInt16(0)
        header.appendUInt16(0) // stored
        header.appendUInt16(0)
        header.appendUInt16(0)
        header.appendUInt32(crc32(bytes))
        header.appendUInt32(UInt32(bytes.count))
        header.appendUInt32(UInt32(bytes.count))
        let nameBytes = Data(name.utf8)
        header.appendUInt16(UInt16(nameBytes.count))
        header.appendUInt16(0)
        header.append(nameBytes)
        return header
    }

    private static func centralHeader(name: String, bytes: Data, offset: Int) -> Data {
        var header = Data()
        header.appendUInt32(0x02014B50)
        header.appendUInt16(20)
        header.appendUInt16(20)
        header.appendUInt16(0)
        header.appendUInt16(0) // stored
        header.appendUInt16(0)
        header.appendUInt16(0)
        header.appendUInt32(crc32(bytes))
        header.appendUInt32(UInt32(bytes.count))
        header.appendUInt32(UInt32(bytes.count))
        let nameBytes = Data(name.utf8)
        header.appendUInt16(UInt16(nameBytes.count))
        header.appendUInt16(0)
        header.appendUInt16(0)
        header.appendUInt16(0)
        header.appendUInt16(0)
        header.appendUInt32(0)
        header.appendUInt32(UInt32(offset))
        header.append(nameBytes)
        return header
    }

    private static func endOfCentral(count: Int, centralStart: Int, centralSize: Int) -> Data {
        var end = Data()
        end.appendUInt32(0x06054B50)
        end.appendUInt16(0)
        end.appendUInt16(0)
        end.appendUInt16(UInt16(count))
        end.appendUInt16(UInt16(count))
        end.appendUInt32(UInt32(centralSize))
        end.appendUInt32(UInt32(centralStart))
        end.appendUInt16(0)
        return end
    }

    private static func crc32(_ data: Data) -> UInt32 {
        var table = [UInt32](repeating: 0, count: 256)
        for i in 0..<256 {
            var c = UInt32(i)
            for _ in 0..<8 { c = c & 1 == 1 ? 0xEDB88320 ^ (c >> 1) : c >> 1 }
            table[i] = c
        }
        var crc: UInt32 = 0xFFFF_FFFF
        for byte in data { crc = table[Int((crc ^ UInt32(byte)) & 0xFF)] ^ (crc >> 8) }
        return crc ^ 0xFFFF_FFFF
    }
}

private extension Data {
    mutating func appendUInt16(_ value: UInt16) {
        append(UInt8(value & 0xFF))
        append(UInt8((value >> 8) & 0xFF))
    }

    mutating func appendUInt32(_ value: UInt32) {
        append(UInt8(value & 0xFF))
        append(UInt8((value >> 8) & 0xFF))
        append(UInt8((value >> 16) & 0xFF))
        append(UInt8((value >> 24) & 0xFF))
    }
}

extension XCTestCase {
    /// Waits until the element's frame stops moving (a menu animating open).
    @MainActor func waitForStableFrame(_ element: XCUIElement) {
        var last = element.frame
        var matches = 0
        for _ in 0..<12 {
            Thread.sleep(forTimeInterval: 0.15)
            let now = element.frame
            if now == last {
                matches += 1
                if matches == 3 { return }
            } else {
                matches = 0
            }
            last = now
        }
        XCTFail("the element frame must stop moving before a tap: \(element.identifier) \(last)")
    }

    /// Scrolls clear of both bars before tapping. A field under a sheet's
    /// navigation bar can report hittable while its tap never reaches it.
    @MainActor func tapVisible(_ element: XCUIElement, in app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        guard element.waitForExistence(timeout: 10) else {
            XCTFail("\(element) exists", file: file, line: line)
            return
        }
        guard scrollClearForTap(element, in: app) else {
            attachScreen(app, "tap-target-not-reachable")
            XCTFail("Could not safely reach \(element); no tap sent", file: file, line: line)
            return
        }
        waitForStableFrame(element)
        guard element.exists && element.isHittable && element.isEnabled else {
            XCTFail("Tap target changed or is disabled: \(element)", file: file, line: line)
            return
        }
        element.tap()
    }

    @discardableResult
    @MainActor func scrollClearForTap(_ element: XCUIElement, in app: XCUIApplication, clearance: CGFloat = 8) -> Bool {
        let scrollView = element.identifier.isEmpty ? nil
            : app.scrollViews.containing(.any, identifier: element.identifier).allElementsBoundByIndex.last
        for _ in 0..<12 {
            guard element.exists else { return false }
            let window = app.windows.firstMatch.frame
            let viewport = (scrollView?.frame ?? window).intersection(window)
            let frame = element.frame
            guard !frame.isEmpty && !frame.isInfinite && !frame.isNull else { return false }
            let navigationFrames = app.navigationBars.allElementsBoundByIndex.map(\.frame)
                .filter { !$0.isEmpty }
            // Membership, not geometric containment: scrolled content can
            // lie entirely under chrome while still reporting hittable.
            let barControls = app.navigationBars.allElementsBoundByIndex
                + app.tabBars.allElementsBoundByIndex + app.toolbars.allElementsBoundByIndex
            let isBarControl = !element.identifier.isEmpty && barControls.contains {
                $0.descendants(matching: .any).matching(identifier: element.identifier).firstMatch.exists
            }
            if isBarControl && element.isHittable { return true }
            let top = max(viewport.minY, navigationFrames
                .filter { $0.maxX > frame.minX && $0.minX < frame.maxX }
                .map(\.maxY).max() ?? viewport.minY) + clearance
            var bottom = viewport.maxY - clearance
            // A sheet may cover a tab bar that remains in the accessibility tree.
            let visibleTabBars = app.tabBars.allElementsBoundByIndex.filter {
                $0.buttons.allElementsBoundByIndex.contains { $0.isHittable }
            }
            for bar in visibleTabBars { bottom = min(bottom, bar.frame.minY - clearance) }
            let sections = app.descendants(matching: .any).matching(identifier: "navigation.sections").firstMatch
            if sections.exists && sections.buttons.allElementsBoundByIndex.contains(where: { $0.isHittable }) {
                bottom = min(bottom, sections.frame.minY - clearance)
            }
            let keyboard = app.keyboards.firstMatch
            if keyboard.exists { bottom = min(bottom, keyboard.frame.minY - clearance) }
            // A clipped edge does not require a drag when the actual tap
            // point is already clear of chrome.
            if frame.midY >= top && frame.midY <= bottom &&
                frame.midX >= viewport.minX && frame.midX <= viewport.maxX && element.isHittable {
                return true
            }
            guard let scrollView, scrollView.exists, bottom - top >= 160 else { return false }
            let band = CGRect(x: viewport.minX, y: top, width: viewport.width, height: bottom - top)
            let offset = frame.midY - band.midY
            print("SCROLL-CLEAR \(element.identifier): \(frame), viewport \(band), offset \(offset)")
            // Keep drag origins away from edge chrome even when a hidden
            // navigation bar leaves the scroll frame extending behind it.
            let dragBand = band.insetBy(dx: 0, dy: band.height * 0.1)
            // Split-view scroll frames can span the sidebar. Pan inside the
            // target's column, not at the window's leading edge.
            let targetColumn = CGRect(x: frame.minX, y: band.minY, width: frame.width, height: band.height)
                .intersection(band)
            guard !targetColumn.isNull, targetColumn.width > 0 else { return false }
            let dragX = targetColumn.minX + min(24, targetColumn.width / 2)
            guard let moved = panContent(app, by: offset, within: dragBand,
                                         atX: dragX, settling: element, singleStep: true),
                  abs(moved) >= 1 else { return false }
        }
        return false
    }

    /// The measured band clear of the audit's chrome on this screen.
    @MainActor func auditClearBand(_ app: XCUIApplication) -> CGRect {
        let window = app.windows.firstMatch.frame
        let navigationBottom = app.navigationBars.allElementsBoundByIndex.map(\.frame.maxY).max() ?? window.minY
        let bar = app.tabBars.firstMatch
        return AuditChrome.clearBand(window: window, navigationBottom: navigationBottom,
                                     tabBarTop: bar.exists ? bar.frame.minY : nil)
    }

    /// Moves content by `offset` (positive moves it up) with held, slow
    /// drags at `x`, starting inside `band` and never leaving it. Every drag
    /// crosses the pan threshold (ContentPan); a band too short for that
    /// fails rather than risk a tap. Each next leg comes from how far
    /// `element`, which sits in the panned content, actually moved, so a leg
    /// capped by the band or clamped at a scroll boundary never sends the
    /// planned return leg the wrong way. A leg that moves nothing is tried
    /// once more further in (ContentPan.starts), since a dropped drag and a
    /// scroll boundary look the same. Callers re-measure and repeat.
    /// Returns how far `element` moved in all (0 at a scroll boundary), or
    /// nil when that could not be measured.
    @discardableResult
    @MainActor func panContent(_ app: XCUIApplication, by offset: CGFloat, within band: CGRect, atX x: CGFloat,
                               settling element: XCUIElement, singleStep: Bool = false, file: StaticString = #filePath,
                               line: UInt = #line) -> CGFloat? {
        let room = band.height - 32
        guard room >= ContentPan.minimumTravel else {
            XCTFail("band \(band) leaves \(room) pt to drag, under the \(ContentPan.minimumTravel) pt pan threshold",
                    file: file, line: line)
            return nil
        }
        let window = app.windows.firstMatch.frame
        let origin = app.coordinate(withNormalizedOffset: .zero)
        func measurable(_ rect: CGRect) -> Bool { !rect.isNull && !rect.isInfinite && !rect.isEmpty }
        // waitForStableFrame, but an element that leaves the tree while the
        // content moves is "unmeasured" (nil), never a failed frame query.
        func settledFrame() -> CGRect? {
            var last: CGRect?
            var matches = 0
            for _ in 0..<12 {
                Thread.sleep(forTimeInterval: 0.15)
                guard element.exists else { return nil }
                let now = element.frame
                if now == last {
                    matches += 1
                    if matches == 3 { return now }
                } else {
                    matches = 0
                }
                last = now
            }
            XCTFail("the element frame must stop moving after a pan: \(element.identifier) \(String(describing: last))",
                    file: file, line: line)
            return nil
        }
        var remaining = offset
        var total: CGFloat = 0
        // The planned pair, plus one more leg when the band capped one.
        for _ in 0..<3 {
            guard let leg = ContentPan.legs(for: remaining).first else { return total }
            let travel = min(ContentPan.fingerTravel(for: leg), room)
            var moved: CGFloat = 0
            for startY in ContentPan.starts(leg: leg, band: band, travel: travel) {
                let endY = startY + (leg > 0 ? -travel : travel)
                let before = element.exists ? element.frame : .null
                print("PAN leg \(leg) of \(remaining): x \(x), y \(startY) -> \(endY)")
                origin.withOffset(CGVector(dx: x - window.minX, dy: startY - window.minY)).press(forDuration: 0.1,
                    thenDragTo: origin.withOffset(CGVector(dx: x - window.minX, dy: endY - window.minY)),
                    withVelocity: .slow, thenHoldForDuration: 0.1)
                // Unmeasured movement: the caller re-measures before any return leg.
                guard let after = settledFrame(), measurable(before), measurable(after) else { return nil }
                moved = before.midY - after.midY
                print("PAN moved \(moved)")
                if abs(moved) >= 1 { break }
            }
            // No movement from either start: a scroll boundary.
            guard abs(moved) >= 1 else { return total }
            total += moved
            if singleStep { return total }
            remaining -= moved
            guard abs(remaining) >= 1 else { return total }
        }
        return total
    }

    /// A native switch's value as the row reports it: "0" or "1", else nil.
    func switchBoolean(_ raw: Any?) -> String? {
        if let value = raw as? String, value == "0" || value == "1" { return value }
        if let value = raw as? NSNumber, value == 0 || value == 1 { return value == 0 ? "0" : "1" }
        return nil
    }

    /// The one switch activation for every Setup toggle (review 2026-10-21):
    /// put the native switch in the middle half of the measured clear band,
    /// touch the unoccupied end of its track once, and wait for the row's
    /// value to flip; otherwise fail, with before/after evidence. There is
    /// no re-touch and no OS branch: the band comes from measured chrome, the
    /// touch side from the measured layout direction and value.
    @MainActor func toggleSwitch(_ row: XCUIElement, in app: XCUIApplication,
                                 file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(row.waitForExistence(timeout: 10), "\(row.identifier) exists", file: file, line: line)
        let native = row.descendants(matching: .switch).firstMatch
        XCTAssertTrue(native.waitForExistence(timeout: 5), "\(row.identifier) exposes its native switch", file: file, line: line)
        if app.keyboards.firstMatch.exists {
            let done = app.buttons["Done"].firstMatch
            XCTAssertTrue(done.exists && done.isHittable, "dismiss the keyboard before a switch touch", file: file, line: line)
            done.tap()
            XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 5), "the keyboard closes", file: file, line: line)
        }
        let scroll = app.scrollViews.containing(.any, identifier: row.identifier).allElementsBoundByIndex.last
        // Two pans in a row that move nothing: the content is at its end
        // (the last card of a form), so the middle-half rule cannot hold.
        var stillPans = 0
        var atBoundary = false
        for _ in 0..<8 {
            waitForStableFrame(native)
            let clear = auditClearBand(app)
            let frame = native.frame
            let rowFrame = row.frame
            if native.isHittable && SwitchTouch.band(clear: clear).contains(frame) && clear.contains(rowFrame) { break }
            // Both the touch rule (switch in the middle half) and the
            // pre-touch proof (whole row clear) must hold; a row that cannot
            // fit both fails here, measured, rather than at the assertion.
            guard let offset = SwitchTouch.offset(native: frame, row: rowFrame, clear: clear) else {
                XCTFail("no scroll puts \(row.identifier)'s switch in the middle of the clear band with its whole row "
                    + "clear: row \(rowFrame), switch \(frame), clear \(clear)", file: file, line: line)
                return
            }
            // Pan from the gutter on the side away from the switch, just
            // inside the scroll view (the sheet cards' 16...32 pt gutter).
            let viewport = scroll?.frame ?? app.windows.firstMatch.frame
            let x = frame.midX > viewport.midX ? viewport.minX + 24 : viewport.maxX - 24
            let moved = panContent(app, by: offset, within: clear, atX: x, settling: native)
            if let moved, abs(moved) < 1 { stillPans += 1 } else { stillPans = 0 }
            if stillPans >= 2 { atBoundary = true; break }
        }
        waitForStableFrame(native)
        let window = app.windows.firstMatch.frame
        let navigationBottom = app.navigationBars.allElementsBoundByIndex.map(\.frame.maxY).max() ?? window.minY
        // At the content's end the switch and its row must still sit wholly
        // in the touch-safe band phase-2's SE override path required; off
        // the end, the middle half of the clear band and the row clear of
        // chrome, as above.
        let clear = atBoundary ? SwitchTouch.safeBand(window: window, navigationBottom: navigationBottom)
            : auditClearBand(app)
        let band = atBoundary ? clear : SwitchTouch.band(clear: clear)
        if atBoundary {
            print("SWITCH-BOUNDARY \(row.identifier): content at its end; switch \(native.frame), row \(row.frame), "
                + "touch-safe band \(clear)")
        }
        let systemUI = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        XCTAssertTrue(native.isEnabled, "\(row.identifier)'s switch is enabled", file: file, line: line)
        XCTAssertTrue(native.isHittable, "\(row.identifier)'s switch is hittable", file: file, line: line)
        XCTAssertTrue(band.contains(native.frame), atBoundary
                      ? "\(row.identifier)'s switch is in the touch-safe band at the content's end: \(native.frame) in \(band)"
                      : "\(row.identifier)'s switch is in the middle of the clear band: \(native.frame) in \(band)",
                      file: file, line: line)
        XCTAssertFalse(app.keyboards.firstMatch.exists || app.alerts.firstMatch.exists || app.menus.firstMatch.exists
                       || systemUI.alerts.firstMatch.exists, "nothing covers \(row.identifier)", file: file, line: line)
        XCTAssertEqual(app.state, .runningForeground, "the app is in front for \(row.identifier)", file: file, line: line)
        // The old draft path's pre-touch proof, kept for the one touch: the
        // row and its native switch agree, both frames are finite and clear
        // of chrome, and capturing the evidence changes none of it (so a
        // value that flips on its own cannot pass as a delivered touch).
        func snapshot() -> (row: String?, native: String?, rowFrame: CGRect, nativeFrame: CGRect) {
            (row.value as? String, switchBoolean(native.value), row.frame, native.frame)
        }
        let state = snapshot()
        let before = state.row
        XCTAssertTrue(before == "0" || before == "1", "\(row.identifier) exposes a Boolean value", file: file, line: line)
        XCTAssertEqual(state.native, before, "\(row.identifier)'s native switch agrees with its row", file: file, line: line)
        XCTAssertTrue([state.rowFrame, state.nativeFrame].allSatisfy {
            !$0.isNull && !$0.isInfinite && !$0.isEmpty && [$0.minX, $0.minY, $0.maxX, $0.maxY].allSatisfy(\.isFinite)
        }, "\(row.identifier)'s row and switch have finite frames", file: file, line: line)
        XCTAssertTrue(clear.contains(state.rowFrame),
                      "\(row.identifier)'s row is clear of chrome: \(state.rowFrame) in \(clear)", file: file, line: line)
        let expected = before == "1" ? "0" : "1"
        let point = SwitchTouch.point(native: state.nativeFrame, row: state.rowFrame, isOn: before == "1")
        let beforeScreen = app.screenshot()
        let beforeTree = row.debugDescription
        XCTAssertTrue(snapshot() == state, "capturing the evidence leaves \(row.identifier) unchanged", file: file, line: line)
        print("SWITCH-TOUCH \(row.identifier): value \(before ?? "nil"); row \(state.rowFrame); native \(state.nativeFrame); "
            + "clear \(clear); band \(band); point \(point); hold 0.2")
        // Fix the measured screen point before injection: anchoring on the
        // child makes XCTest resolve that node again while synthesizing.
        let appFrame = app.frame
        app.coordinate(withNormalizedOffset: .zero)
            .withOffset(CGVector(dx: point.x - appFrame.minX, dy: point.y - appFrame.minY))
            .press(forDuration: 0.2)
        let result = XCTWaiter.wait(for: [XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "value == %@", expected), object: row)], timeout: 10)
        print("SWITCH-RESULT \(row.identifier): \(before ?? "nil") -> \(String(describing: row.value)); expected \(expected); result \(result.rawValue)")
        if result == .completed { return }
        let name = "switch-no-activation-\(row.identifier)-\(UUID().uuidString)"
        let proof = XCTAttachment(string: "Wait: \(result.rawValue), 10 s; point \(point); band \(band)\n"
            + "BEFORE\n\(beforeTree)\nAFTER\n\(row.debugDescription)")
        proof.name = name + "-proof"; proof.lifetime = .keepAlways; add(proof)
        for (phase, screen) in [("before", beforeScreen), ("after", app.screenshot())] {
            let image = XCTAttachment(screenshot: screen)
            image.name = name + "-" + phase; image.lifetime = .keepAlways; add(image)
        }
        XCTFail("\(row.identifier) changes from \(before ?? "nil") to \(expected) after one switch touch: \(name)",
                file: file, line: line)
    }

    @MainActor func usesTabBar(_ app: XCUIApplication) -> Bool {
        app.tabBars.firstMatch.waitForExistence(timeout: 3)
    }

    /// Taps a field and types once the first character lands, which proves
    /// focus moved there. Typing the instant after a tap races focus when the
    /// keyboard is already up (including across keyboard layouts); a first
    /// tap into a long scroll can also land while the content is still
    /// settling, so the tap is repeated until the pad opens.
    @MainActor func focusAndType(_ element: XCUIElement, _ text: String, in app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        tapUntilKeyboard(element, in: app, file: file, line: line)
        let first = String(text.prefix(1))
        element.typeText(first)
        var landed = false
        for _ in 0..<25 {
            if (element.value as? String) == first { landed = true; break }
            Thread.sleep(forTimeInterval: 0.2)
        }
        XCTAssertTrue(landed, "focus moves to \(element)", file: file, line: line)
        element.typeText(String(text.dropFirst()))
    }

    /// Taps the field until its keyboard opens (a tap into a long scroll can
    /// land while the content is still settling).
    @MainActor func tapUntilKeyboard(_ element: XCUIElement, in app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        for _ in 0..<3 {
            tapVisible(element, in: app, file: file, line: line)
            if app.keyboards.firstMatch.waitForExistence(timeout: 3) { return }
            print("KEYBOARD-RETRY \(element) at frame \(element.frame)")
        }
        XCTFail("the keyboard opens for \(element)", file: file, line: line)
    }

    @MainActor func openSetup(_ app: XCUIApplication) {
        if app.buttons["navigation.setup"].waitForExistence(timeout: 3) {
            selectCompactSection("setup", in: app)
        } else if usesTabBar(app) {
            app.tabBars.buttons["Setup"].tap()
        } else {
            app.collectionViews.firstMatch.buttons["Setup"].firstMatch.tap()
        }
        XCTAssertTrue(app.staticTexts["screen.setup"].waitForExistence(timeout: 10), "Setup is on screen")
    }

    /// iPhone: pushes the step from the stepper. iPad: selects it in the step list.
    @MainActor func goToStep(_ app: XCUIApplication, _ id: String) {
        if app.buttons["navigation.setup"].exists || usesTabBar(app), !app.buttons["setup.step.\(id)"].exists {
            let back = app.navigationBars.buttons["BackButton"].firstMatch
            let stepper = app.staticTexts["screen.setup"]
            // The r2 AX5 recording stays on Rules after the raw Back tap.
            // Target the actual navigation control and settle before each
            // tap; repeat only while the pushed step still owns that button.
            for _ in 0..<3 where back.exists && !stepper.exists {
                pause(app)
                waitForStableFrame(back)
                XCTAssertTrue(back.isHittable, "the settled navigation Back button is hittable")
                back.tap()
                if stepper.waitForExistence(timeout: 5) { break }
            }
            XCTAssertTrue(stepper.waitForExistence(timeout: 5), "Back returns to the Setup stepper")
        }
        let button = app.buttons["setup.step.\(id)"]
        XCTAssertTrue(button.waitForExistence(timeout: 5), "the step \(id) in the stepper")
        scrollClearForTap(button, in: app)
        waitForStableFrame(button)
        XCTAssertTrue(button.isHittable, "the step \(id) is clear of chrome before tapping")
        button.tap()
        XCTAssertTrue(app.staticTexts["setup.stepTitle"].waitForExistence(timeout: 5))
    }
}

extension SetupUITests {
    /// Plan 215b: real count controls and per-holder Opening Balance pickers.
    @MainActor func testStaffingCountsAndOpeningLists() throws {
        XCUIDevice.shared.orientation = .portrait
        let app = XCUIApplication()
        app.launchArguments += ["-EvenrotaResetStore", "YES"]
        app.launch()
        openSetup(app)
        tapVisible(app.buttons["newDepartment.sample"], in: app)
        XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
        goToStep(app, "slots")
        // The populated sample on every device (review 2026-10-21): this is
        // the audit of the full sample. iOS 27's Code -56 here was XCTest's
        // 15 s audit limit, now AuditBudget; AUDIT-TIME logs each audit.
        tapVisible(app.buttons["setup.slot.cons.edit"], in: app)
        clearAndType(app.textFields["setup.slot.count.weekday"], "2", in: app)
        tapVisible(app.buttons["setup.keyboard.done"], in: app)
        let weekend = app.switches["setup.slot.count.weekendDifferent"].firstMatch
        for _ in 0..<12 where !weekend.isHittable { app.swipeUp() }
        pause(app)
        attachScreen(app, "staffing-switch-before")
        print("STAFFING-SWITCH \(weekend.frame) value \(String(describing: weekend.value))")
        tapStaffingSwitchOn(weekend, in: app)
        clearAndType(app.textFields["setup.slot.count.weekend"], "3", in: app)
        tapVisible(app.buttons["setup.keyboard.done"], in: app)
        let holiday = app.switches["setup.slot.count.holidayDifferent"].firstMatch
        for _ in 0..<12 where !holiday.isHittable { app.swipeUp() }
        pause(app)
        tapStaffingSwitchOn(holiday, in: app)
        clearAndType(app.textFields["setup.slot.count.holiday"], "1", in: app)
        if app.buttons["setup.keyboard.done"].exists { tapVisible(app.buttons["setup.keyboard.done"], in: app) }
        tapSettled(app.buttons["setup.slot.save"], in: app)
        XCTAssertTrue(app.buttons["setup.slot.cons.edit"].waitForExistence(timeout: 10))
        tapVisible(app.buttons["setup.slot.cons.edit"], in: app)
        for id in ["weekday", "weekend", "holiday"] {
            let field = app.textFields["setup.slot.count.\(id)"]
            XCTAssertTrue(field.waitForExistence(timeout: 5))
            XCTAssertEqual(field.value as? String, id == "weekday" ? "2" : id == "weekend" ? "3" : "1")
        }
        tapVisible(app.textFields["setup.slot.count.weekday"], in: app)
        if app.buttons["setup.keyboard.done"].exists { tapVisible(app.buttons["setup.keyboard.done"], in: app) }
        positionSlotFormTextsClearOfNavigation(app)
        attachScreen(app, "staffing-count-form")
        try auditScreen(app)
        tapVisible(app.buttons["setup.slot.cancel"], in: app)
        goToStep(app, "opening")
        try chooseMenuOption(pickerId: "setup.opening.month", option: "April", in: app)
        try chooseMenuOption(pickerId: "setup.opening.year", option: "2026", in: app)
        let cell = "setup.opening.cell.2026-03-29.cons"
        try chooseMenuOption(pickerId: cell, option: "C1", in: app)
        XCTAssertTrue(app.buttons[cell + ".c1"].waitForExistence(timeout: 10))
        try chooseMenuOption(pickerId: cell, option: "C2", in: app)
        XCTAssertTrue(app.buttons[cell + ".c2"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.buttons[cell + ".c1"].exists, "adding a teammate retains C1")
        try chooseMenuOption(pickerId: cell + ".c2", option: "C3", in: app)
        XCTAssertTrue(app.buttons[cell + ".c3"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.buttons[cell + ".c1"].exists, "replacing C2 retains C1")
        try chooseMenuOption(pickerId: cell + ".c3", option: "Remove", in: app)
        XCTAssertTrue(app.buttons[cell].waitForExistence(timeout: 10), "removing one creates a vacancy")
        XCTAssertTrue(app.buttons[cell + ".c1"].exists)
        try chooseMenuOption(pickerId: cell, option: "C2", in: app)
        attachScreen(app, "staffing-opening-list")
        try auditScreen(app)
        if UIDevice.current.userInterfaceIdiom == .pad {
            XCUIDevice.shared.orientation = .landscapeLeft
            pause(app)
            attachScreen(app, "staffing-opening-landscape")
            XCTAssertGreaterThan(app.windows.firstMatch.frame.width, app.windows.firstMatch.frame.height)
            try auditScreen(app)
            XCUIDevice.shared.orientation = .portrait
        }
        app.terminate()
        XCUIDevice.shared.appearance = .dark
        let dark = XCUIApplication()
        dark.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL", "-EvenrotaAppearance", "dark"]
        dark.launch()
        openSetup(dark)
        goToStep(dark, "opening")
        for _ in 0..<12 where !dark.buttons[cell + ".c1"].isHittable { dark.swipeUp() }
        pause(dark)
        attachScreen(dark, "staffing-opening-dark-AX5")
        try auditScreen(dark)
        goToStep(dark, "slots")
        tapVisible(dark.buttons["setup.slot.cons.edit"], in: dark)
        tapVisible(dark.textFields["setup.slot.count.weekday"], in: dark)
        if dark.buttons["setup.keyboard.done"].exists { tapVisible(dark.buttons["setup.keyboard.done"], in: dark) }
        XCTAssertEqual(dark.textFields["setup.slot.count.weekday"].value as? String, "2")
        positionSlotFormTextsClearOfNavigation(dark)
        attachScreen(dark, "staffing-count-dark-AX5")
        try auditScreen(dark)
        tapVisible(dark.buttons["setup.slot.cancel"], in: dark)
        XCUIDevice.shared.appearance = .light
    }

    @MainActor private func tapStaffingSwitchOn(_ row: XCUIElement, in app: XCUIApplication) {
        XCTAssertEqual(row.value as? String, "0", "the staffing override starts off")
        toggleSwitch(row, in: app)
        XCTAssertEqual(row.value as? String, "1", "\(row.identifier) turns on after one switch touch")
    }
}

extension SetupUITests {
    /// 220b round 5 diagnostic (bisectable; no product change rides
    /// with it): is the staffing audit's unlocatable "Potentially
    /// inaccessible text" caused by text crossing the navigation
    /// band, or by the Call-type card itself? Open the sample
    /// department's Consultant Slot form fresh, at the scroll top,
    /// light at the default size, edit nothing, prove from the
    /// logged frames that the Call-type card is wholly in content
    /// and no visible form text straddles the navigation band or
    /// its 24 pt blur ramp, then audit once. If the phantom still
    /// fires, band crossing is not the cause: the prime suspect is
    /// then SetupPicker's accessibility-hidden visible label with
    /// the label carried by its Menu, laid out side by side for
    /// Presence and Call tier - the only side-by-side SetupPickers
    /// in the app at this commit (their frames are logged). The
    /// r4t Pro Max leg converged its placement and still failed
    /// this way with only a faint "Name" wholly under the bar.
    @MainActor func testSlotFormCallTypeCardAudit() throws {
        XCUIDevice.shared.orientation = .portrait
        XCUIDevice.shared.appearance = .light
        let app = XCUIApplication()
        app.launchArguments += ["-EvenrotaResetStore", "YES"]
        app.launch()
        openSetup(app)
        tapVisible(app.buttons["newDepartment.sample"], in: app)
        XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
        goToStep(app, "slots")
        tapVisible(app.buttons["setup.slot.cons.edit"], in: app)
        XCTAssertTrue(app.otherElements["setup.slot.form"].waitForExistence(timeout: 10), "the Slot form sheet")
        pause(app)

        // Fresh sheet, scroll top, no editing: measure only.
        let window = app.windows.firstMatch.frame
        let navBottom = navigationBottom(in: app)
        let bandTop = navBottom + 24 + 8
        let scrollView = app.scrollViews.containing(.any, identifier: "setup.slot.form").allElementsBoundByIndex.last
        let frames = (scrollView ?? app).staticTexts.allElementsBoundByIndex.map(\.frame).filter {
            [$0.minX, $0.minY, $0.maxX, $0.maxY, $0.width, $0.height].allSatisfy(\.isFinite)
                && $0.width > 0 && $0.height > 0 && window.intersects($0)
        }
        let heading = (scrollView ?? app).staticTexts
            .matching(NSPredicate(format: "label == %@", "Call type")).firstMatch
        let presence = app.buttons["setup.slot.presence"].firstMatch
        let tier = app.buttons["setup.slot.tier"].firstMatch
        XCTAssertTrue(heading.exists, "the Call type heading")
        XCTAssertTrue(presence.exists && tier.exists, "the Presence and Call tier pickers")
        print("CALLTYPE-DIAG window \(window); navBottom \(navBottom); bandTop \(bandTop); "
            + "heading \(heading.frame) label '\(heading.label)'; "
            + "presence \(presence.frame) label '\(presence.label)'; tier \(tier.frame) label '\(tier.label)'; "
            + "sideBySide \(presence.frame.minY == tier.frame.minY); frames \(frames)")
        for (name, frame) in [("Call type heading", heading.frame), ("Presence picker", presence.frame),
                              ("Call tier picker", tier.frame)] {
            XCTAssertTrue(frame.minY >= bandTop && frame.maxY <= window.maxY && window.contains(frame),
                          "\(name) is wholly in content at the scroll top: \(frame)")
        }
        let straddling = frames.filter { !($0.maxY <= navBottom || $0.minY >= navBottom + 24) }
        XCTAssertTrue(straddling.isEmpty,
                      "diagnostic precondition: no visible Slot-form text straddles the navigation band "
                          + "or its blur ramp; straddling \(straddling); frames \(frames)")
        attachScreen(app, "slot-form-calltype-diag")
        try auditScreen(app)
        tapVisible(app.buttons["setup.slot.cancel"], in: app)
    }
}

extension SetupUITests {
    /// Plan 219b: the actual sheet controls, reopened from the saved invented document.
    @MainActor func testCycleSlotControlsSaveReopenAndRemove() throws {
        for dark in [false, true] {
            let app = XCUIApplication()
            app.launchArguments = ["-EvenrotaResetStore", "YES"]
            if dark {
                app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL", "-EvenrotaAppearance", "dark", "-EvenrotaForceRTL", "YES"]
            }
            XCUIDevice.shared.appearance = dark ? .dark : .light
            app.launch(); openSetup(app)
            tapVisible(app.buttons["newDepartment.sample"], in: app)
            XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
            goToStep(app, "slots")
            tapVisible(app.buttons["setup.slot.cons.edit"], in: app)
            XCTAssertTrue(app.otherElements["setup.slot.form"].waitForExistence(timeout: 10))
            cycleTapSwitch(app, "setup.slot.cycle")
            for (id, value) in [("anchor", "2026-03-29"), ("on", "7"), ("off", "7")] {
                let field = app.textFields["setup.slot.cycle.\(id)"]
                cycleReveal(field, in: app); field.tap()
                XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
                field.typeText(value)
                XCTAssertEqual(field.value as? String, value)
                let done = app.buttons["setup.keyboard.done"].firstMatch
                if done.exists { done.tap() }
                XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 5))
                cycleStable(field)
            }
            let fairness = app.buttons["setup.slot.cycle.fairness"]
            cycleReveal(fairness, in: app)
            try chooseMenuOption(pickerId: "setup.slot.cycle.fairness", option: "Blocks (total only)", in: app)
            let add = app.buttons["setup.slot.cycle.addPhase"]
            cycleReveal(add, in: app); add.tap()
            let doctor = app.buttons["setup.slot.cycle.phase.0.doctor"]
            cycleReveal(doctor, in: app)
            try chooseMenuOption(pickerId: "setup.slot.cycle.phase.0.doctor", option: "C1", in: app)
            let line = app.textFields["setup.slot.cycle.phase.0.line"]
            cycleReveal(line, in: app); line.tap(); line.typeText("1")
            XCTAssertEqual(line.value as? String, "1")
            if app.buttons["setup.keyboard.done"].exists { app.buttons["setup.keyboard.done"].tap() }
            XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 5))
            cycleReveal(line, in: app)
            cycleRefreshFrames(app, backTo: line)
            attachScreen(app, "219b-cycle-\(dark ? "dark-AX5-rtl" : "light")")
            try auditScreen(app)
            let save = app.buttons["setup.slot.save"]
            cycleReveal(save, in: app); save.tap()
            XCTAssertTrue(app.otherElements["setup.slot.form"].waitForNonExistence(timeout: 15))
            app.terminate(); app.launchArguments.removeFirst(2); app.launch(); openSetup(app)
            XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
            goToStep(app, "slots"); tapVisible(app.buttons["setup.slot.cons.edit"], in: app)
            cycleWaitForSheet(app)
            XCTAssertEqual(app.textFields["setup.slot.cycle.anchor"].value as? String, "2026-03-29")
            XCTAssertEqual(app.textFields["setup.slot.cycle.on"].value as? String, "7")
            XCTAssertEqual(app.textFields["setup.slot.cycle.phase.0.line"].value as? String, "1")
            let remove = app.buttons["setup.slot.cycle.phase.0.remove"]
            cycleReveal(remove, in: app); remove.tap()
            XCTAssertTrue(remove.waitForNonExistence(timeout: 5))
            cycleTapSwitch(app, "setup.slot.cycle")
            XCTAssertFalse(app.textFields["setup.slot.cycle.anchor"].exists)
            cycleReveal(save, in: app); save.tap()
            XCTAssertTrue(app.otherElements["setup.slot.form"].waitForNonExistence(timeout: 15))
            tapVisible(app.buttons["setup.slot.cons.edit"], in: app)
            cycleWaitForSheet(app)
            XCTAssertFalse(app.textFields["setup.slot.cycle.on"].exists)
            let cancel = app.buttons["setup.slot.cancel"]
            cycleReveal(cancel, in: app); cancel.tap()
            app.terminate()
        }
    }

    /// The reopened sheet can present seconds behind its own accessibility
    /// nodes, which already answer queries; a reveal started that early drags
    /// the page beneath instead of the form. Wait for the form to exist, for
    /// its top control to be hittable, and for it to stop moving.
    @MainActor private func cycleWaitForSheet(_ app: XCUIApplication) {
        let form = app.otherElements["setup.slot.form"]
        XCTAssertTrue(form.waitForExistence(timeout: 10))
        let name = app.textFields["setup.slot.name"]
        let appeared = XCTNSPredicateExpectation(predicate: NSPredicate(format: "hittable == YES"), object: name)
        XCTAssertEqual(XCTWaiter.wait(for: [appeared], timeout: 30), .completed)
        cycleStable(name)
    }

    /// The audit walks every element's accessibility frame, including the
    /// fields scrolled offscreen, and a bridged UIKitTextField keeps the
    /// last frame its accessibility bridge published: measured in the p3
    /// xcresult, the weekday-hours field still carried its keyboard-era
    /// mid-viewport frame, so the audit sampled the Remove Start line
    /// button's label against the sheet surface (1.04:1) instead of the
    /// field's own colours (15:1). A bridged text field's frame is
    /// re-published only while it is on screen, so scroll the form to its
    /// top and back down: every field above the audit point passes through
    /// the keyboard-less viewport and its kept frame ends clipped at the
    /// top edge, where the audit's existing chrome excuse applies, never
    /// mid-viewport over unrelated pixels.
    @MainActor private func cycleRefreshFrames(_ app: XCUIApplication, backTo line: XCUIElement) {
        cycleReveal(app.textFields["setup.slot.name"], in: app)
        cycleReveal(line, in: app)
    }

    /// Sample the target frame after every drag; never reset a sheet by swiping down.
    @MainActor private func cycleStable(_ element: XCUIElement) {
        var previous = element.frame
        var same = 0
        for _ in 0..<30 {
            Thread.sleep(forTimeInterval: 0.15)
            let current = element.frame
            same = current == previous ? same + 1 : 0
            if same >= 3 { return }
            previous = current
        }
        XCTFail("cycle control frame never stopped moving: \(element.identifier)")
    }

    @MainActor private func cycleReveal(_ element: XCUIElement, in app: XCUIApplication, measuredPan: Bool = false) {
        XCTAssertTrue(element.waitForExistence(timeout: 10))
        // 221b's burden card lengthened the AX5 RTL form past thirty
        // half-screen drags: the pre-audit name reveal landed one drag
        // short of clear of the sheet's chrome line.
        for _ in 0..<40 {
            cycleStable(element)
            let window = app.windows.firstMatch.frame
            let top = app.navigationBars.allElementsBoundByIndex.map { $0.frame.maxY }.max() ?? window.minY
            let visible = CGRect(x: window.minX + 8, y: top + 12, width: window.width - 16, height: window.maxY - top - 44)
            if element.isHittable && visible.contains(element.frame) { return }
            let direction: CGFloat = element.frame.minY < visible.minY ? 1 : -1
            let before = element.frame
            if measuredPan {
                // Start at the opposite clear edge, so a distant control can
                // traverse almost the whole viewport. For a nearby control,
                // move only its measured correction instead of overshooting
                // into the navigation band with a fixed half-screen drag.
                let correction = direction > 0
                    ? visible.minY - before.minY : before.maxY - visible.maxY
                let travel = min(max(correction + 10, 44), visible.height - 32)
                let startY = direction > 0 ? visible.minY + 16 : visible.maxY - 16
                let origin = app.coordinate(withNormalizedOffset: .zero)
                // Match the shared helper's outer gutter. At x=12 an AX5
                // Remove button's expanded hit region can consume the press.
                let start = origin.withOffset(CGVector(dx: window.minX + 8, dy: startY))
                print("CYCLE-REVEAL \(element.identifier): \(before), band \(visible), travel \(direction * travel)")
                start.press(forDuration: 0.1,
                            thenDragTo: start.withOffset(CGVector(dx: 0, dy: direction * travel)),
                            withVelocity: .slow, thenHoldForDuration: 0.1)
            } else {
                // Preserve the existing cycle journey's mid-viewport pan.
                // The measured edge pan is only needed by the long Cancel
                // reveal; beside an AX5 Remove action it can hit the action.
                let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0.58))
                    .withOffset(CGVector(dx: 12, dy: 0))
                let startY = window.minY + window.height * 0.58
                let travel = max(120, min(visible.height * 0.6, startY - top - 24, window.maxY - 8 - startY))
                start.press(forDuration: 0.05,
                            thenDragTo: start.withOffset(CGVector(dx: 0, dy: direction * travel)))
            }
            XCTAssertTrue(element.exists, "a reveal pan keeps its target present: \(element.identifier)")
            cycleStable(element)
            // At the end of the scroll the form's last row cannot rise further. A sheet has no tab bar,
            // and a home-button phone has no home indicator, so the bottom reserve holds no chrome there.
            if direction < 0 && element.frame == before && element.frame.minY >= visible.minY
                && element.isHittable && window.contains(element.frame) { return }
        }
        XCTFail("cycle control is not wholly clear of sheet chrome: \(element.identifier), \(element.frame)")
    }

    @MainActor private func cycleTapSwitch(_ app: XCUIApplication, _ id: String) {
        let row = app.switches[id].firstMatch
        let child = row.descendants(matching: .switch).firstMatch
        let control = child.exists ? child : row
        cycleReveal(control, in: app)
        let before = row.value as? String
        XCTAssertTrue(before == "0" || before == "1")
        // The shared one-touch helper asserts the value flips after one touch.
        toggleSwitch(row, in: app)
        let expected = before == "1" ? "0" : "1"
        let changed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == %@", expected), object: row)
        XCTAssertEqual(XCTWaiter.wait(for: [changed], timeout: 10), .completed)
    }

    @MainActor private func positionBurdenForAudit(_ app: XCUIApplication, row: XCUIElement, weight: XCUIElement) {
        for _ in 0..<4 {
            let window = app.windows.firstMatch.frame
            let nav = app.navigationBars.firstMatch.frame
            let band = auditClearBand(app)
            let scroll = app.scrollViews.firstMatch
            let frames = (scroll.staticTexts.allElementsBoundByIndex + scroll.buttons.allElementsBoundByIndex)
                .map(\.frame).filter {
                    !$0.isNull && !$0.isInfinite && !$0.isEmpty
                        && [$0.minX, $0.minY, $0.maxX, $0.maxY].allSatisfy(\.isFinite)
                }
            let anchor = row.frame.union(weight.frame)
            guard let offset = BurdenAuditPlacement.target(frames: frames, anchor: anchor, band: band,
                                                           statusBottom: nav.minY) else {
                XCTFail("No burden audit placement clears the status captions with name and price whole: \(anchor); frames \(frames)")
                return
            }
            if offset == 0 { return }
            let startY = offset > 0 ? band.maxY - 16 : band.minY + 16
            let distance = min(abs(offset) + 10, band.height - 32)
            let origin = app.coordinate(withNormalizedOffset: .zero)
            print("BURDEN-AUDIT-PLACEMENT anchor \(anchor); statusBottom \(nav.minY); offset \(offset); frames \(frames)")
            origin.withOffset(CGVector(dx: window.minX + 8, dy: startY)).press(
                forDuration: 0.1,
                thenDragTo: origin.withOffset(CGVector(dx: window.minX + 8, dy: startY + (offset > 0 ? -distance : distance))),
                withVelocity: .slow, thenHoldForDuration: 0.1)
            waitForStableFrame(weight)
        }
        XCTFail("Burden audit placement did not clear the status strip with name and price whole")
    }

    /// Plan 221b's burden-class list (the fairness row of the Rules step):
    /// add a class under an invented Arabic name, price it through the
    /// shared operation, relaunch and read both back. The row keeps one
    /// hittable, unclipped element at both text sizes (the class rows stack
    /// at accessibility sizes, DECISIONS §82), and the Rules screen's
    /// accessibility audit runs with the class present, probe included.
    @MainActor func testFairnessBurdenClassSavesAndReopens() throws {
        let className = "فئة عبء تجريبية ٤"
        let rowName = "setup.rule.fairness.burden.\(className)"
        let weightId = "setup.rule.fairness.burden.\(className).weight"
        for dark in [false, true] {
            let app = XCUIApplication()
            app.launchArguments = ["-EvenrotaResetStore", "YES"]
            if dark {
                app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL", "-EvenrotaAppearance", "dark", "-EvenrotaForceRTL", "YES"]
            }
            XCUIDevice.shared.appearance = dark ? .dark : .light
            app.launch(); openSetup(app)
            // Keep this focused on the burden controls, in a new department.
            // The populated sample's audit is testStaffingCountsAndOpeningLists;
            // the Code -56 that first motivated this fixture was XCTest's 15 s
            // audit limit (AuditBudget). This still creates, edits and persists
            // through the real UI.
            focusAndType(app.textFields["newDepartment.name"], "Burden Audit", in: app)
            if app.keyboards.buttons["Return"].exists {
                app.keyboards.buttons["Return"].tap()
            } else {
                tapVisible(app.buttons["setup.keyboard.done"], in: app)
            }
            XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 5))
            tapVisible(app.buttons["newDepartment.create"], in: app)
            XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
            goToStep(app, "rules"); settle(app)

            // Add the class: the form refuses blanks and duplicates, so a
            // landed name and a fresh row prove the add went through.
            focusAndType(app.textFields["setup.rule.fairness.burden.name"], className, in: app)
            XCTAssertEqual(app.textFields["setup.rule.fairness.burden.name"].value as? String, className, "the class name lands")
            // At AX5/RTL the Add row sits partly under the open pad, and a
            // correction drag that starts over the name field selects text
            // instead of scrolling, so the tap landed on the pad itself. Put
            // the pad down first, as the weight step below already does.
            let done = app.buttons["setup.keyboard.done"].firstMatch
            if app.keyboards.firstMatch.exists {
                XCTAssertTrue(done.waitForExistence(timeout: 5), "the pad's Done button")
                done.tap()
                XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 5), "the pad puts down")
            }
            tapVisible(app.buttons["setup.rule.fairness.burden.add"], in: app)
            let row = app.staticTexts[rowName]
            XCTAssertTrue(row.waitForExistence(timeout: 10), "the burden-class row appears")

            // Price it; the weight commits through setBurdenWeight, not a local draft.
            clearAndType(app.textFields[weightId], "2.5", in: app)
            XCTAssertEqual(app.textFields[weightId].value as? String, "2.5", "the weight lands")
            revealAndDismiss(app, "setup.rule.fairness.burden.add")
            settle(app)

            // The row reads as a single element, hittable and wholly in-window
            // (the Arabic name wraps and the row stacks, never clips).
            XCTAssertEqual(app.staticTexts.matching(identifier: rowName).count, 1, "one element for the class row")
            let weight = app.textFields[weightId]
            // The name alone can clear while its field remains under the
            // floating tab bar (r6's light capture). Audit the actual price
            // as well, with both controls settled clear of the glass.
            scrollClearForTap(weight, in: app, clearance: 40)
            scrollClearForTap(row, in: app, clearance: 40)
            positionBurdenForAudit(app, row: row, weight: weight)
            waitForStableFrame(row)
            waitForStableFrame(weight)
            XCTAssertTrue(row.isHittable, "the class row is hittable")
            XCTAssertTrue(app.windows.firstMatch.frame.contains(row.frame), "the whole class row is in-window")
            XCTAssertTrue(weight.isHittable, "the priced field is hittable for its audit")
            XCTAssertEqual(weight.value as? String, "2.5", "the audited field still carries its price")
            XCTAssertGreaterThanOrEqual(weight.frame.minY, app.navigationBars.firstMatch.frame.maxY + 24,
                                        "the burden price is clear of navigation glass")
            XCTAssertLessThanOrEqual(weight.frame.maxY, auditClearBand(app).maxY,
                                     "the burden price is clear of bottom chrome")
            attachScreen(app, "221b-burden-\(dark ? "dark-AX5-rtl" : "light")")
            try auditScreen(app)

            // Relaunch without the reset flag: the class and its price persist.
            app.terminate(); app.launchArguments.removeFirst(2); app.launch(); openSetup(app)
            XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
            goToStep(app, "rules"); settle(app)
            XCTAssertTrue(app.staticTexts[rowName].waitForExistence(timeout: 10), "the burden class persisted")
            scrollClearForTap(app.textFields[weightId], in: app)
            XCTAssertEqual(app.textFields[weightId].value as? String, "2.5", "the weight persisted")

            // Remove the class; the row and its field go with it.
            tapVisible(app.buttons["setup.rule.fairness.burden.\(className).remove"], in: app)
            XCTAssertTrue(row.waitForNonExistence(timeout: 5), "the removed class is gone")
            app.terminate()
            XCUIDevice.shared.appearance = .light
        }
    }
}
