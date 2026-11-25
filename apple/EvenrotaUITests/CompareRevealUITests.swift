import XCTest

/// "Generate comparison" used to append the proposal far below the fold with no
/// scroll or announcement, so the button looked inert (fix/compare-generate-inert).
/// These tests lock in that the proposal's action is immediately reachable — at
/// the default size, at the largest accessibility text size, and on a second
/// generation that replaces an existing proposal.
final class CompareRevealUITests: XCTestCase {
    override func setUp() {
        super.setUp()
        continueAfterFailure = false
    }

    @MainActor func testOverviewAndDifferencesDoNotSaveCalls() throws {
        XCUIDevice.shared.appearance = .light
        let result = try fixedProposalResult()
        let app = try launchFixture(arguments: [
            "-EvenrotaAppearance", "light", "-EvenrotaCompareSolveResult", result,
        ])
        let original = try savedMonth() as NSDictionary
        generateAndAssertProposalReachable(app)
        for id in ["compare.overview.proposal", "compare.overview.recorded", "compare.differences"] {
            XCTAssertTrue(app.otherElements[id].exists, "the live comparison overview exists")
        }
        let differences = app.otherElements["compare.differences"]
        let expected: [(String, String, String, String)] = [
            ("empty", "Unfilled places", "0", "119"),
            ("strictCost", "Strict cost", "0", "0"),
        ]
        let values = differences.descendants(matching: .any)
        for (id, measure, proposal, recorded) in expected {
            for (sourceId, heading, expectedValue) in [
                ("proposal", "Generated proposal", proposal), ("recorded", "Recorded Rota", recorded),
            ] {
                let cell = values["compare.differences.\(id).\(sourceId).value"]
                XCTAssertTrue(cell.exists)
                XCTAssertEqual(cell.label, "\(measure), \(heading), \(expectedValue)")
            }
        }
        let proposalGap = values["compare.differences.gap.proposal.value"]
        XCTAssertTrue(proposalGap.exists)
        XCTAssertEqual(proposalGap.label, "Shortest Call gap (days), Generated proposal, 3")
        let recordedGap = values["compare.differences.gap.recorded.value"]
        XCTAssertTrue(recordedGap.exists)
        XCTAssertEqual(recordedGap.label, "Shortest Call gap (days), Recorded Rota, No repeated Calls to measure a gap")
        let value = values["compare.differences.strictCost.proposal.value"]
        XCTAssertEqual(try savedMonth() as NSDictionary, original, "a comparison never saves Calls")
        guard positionInsightsElementFullyVisible(value, in: app) else { return }
        let labels = differences.descendants(matching: .any).matching(
            NSPredicate(format: "identifier BEGINSWITH %@ AND identifier ENDSWITH %@",
                        "compare.differences.", ".value")
        ).allElementsBoundByIndex
        XCTAssertEqual(labels.count, 6)
        let scroll = app.scrollViews["screen.compare"]
        let band = auditClearBand(app).intersection(scroll.frame)
        let interior = band.insetBy(dx: 0, dy: 16)
        let labelFrames = labels.map(\.frame).reduce(CGRect.null) { $0.union($1) }
        if !interior.contains(labelFrames) {
            guard let moved = panContent(app, by: labelFrames.midY - interior.midY, within: band,
                                         atX: scroll.frame.minX + 24, settling: value), abs(moved) >= 1 else {
                return XCTFail("Could not move Compare labels away from the audit band edges")
            }
        }
        for label in labels {
            XCTAssertTrue(interior.contains(label.frame), "\(label.label) must clear the audit band edges")
        }
        attachScreen(app, "compare-key-differences")
        try auditScreen(app)
        XCTAssertEqual(try savedMonth() as NSDictionary, original)
    }

    private func fixedProposalResult() throws -> String {
        let slots = ["junior", "senior", "specialist", "consultant"]
        let calls = (1...31).flatMap { day in
            slots.map { slot in
                // Four-day rotations, with May 4 and 5 swapped for the Juniors.
                let rotationDay = slot == "junior" && (4...5).contains(day) ? 9 - day : day
                let doctor = (rotationDay - 1) % 4 + 1
                return ["date": String(format: "2026-05-%02d", day),
                        "slotId": slot, "doctorId": "\(slot)-\(doctor)"]
            }
        }
        let data = try JSONSerialization.data(withJSONObject: ["status": "optimal", "calls": calls])
        return String(decoding: data, as: UTF8.self)
    }

    @MainActor func testOverviewDarkAtLargestText() throws {
        XCUIDevice.shared.appearance = .dark
        defer { XCUIDevice.shared.appearance = .light }
        let app = try launchFixture(arguments: [
            "-EvenrotaAppearance", "dark",
            "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL",
        ])
        tapVisible(app.buttons["rota.compare"], in: app)
        XCTAssertTrue(waitForLabel(app.staticTexts["insights.month.value"], "2026-05"))
        XCTAssertTrue(app.otherElements["compare.overview.proposal"].exists)
        XCTAssertFalse(app.otherElements["compare.differences"].exists, "no invented comparison before generating")
        attachScreen(app, "compare-overview-dark-ax5")
        try auditScreen(app)
    }

    @MainActor func testOverviewRightToLeft() throws {
        XCUIDevice.shared.appearance = .light
        let app = try launchFixture(arguments: [
            "-EvenrotaAppearance", "light", "-AppleTextDirection", "YES", "-NSForceRightToLeftWritingDirection", "YES",
        ])
        tapVisible(app.buttons["rota.compare"], in: app)
        XCTAssertTrue(waitForLabel(app.staticTexts["insights.month.value"], "2026-05"))
        XCTAssertGreaterThan(app.buttons["insights.month.previous"].frame.midX,
                             app.buttons["insights.month.next"].frame.midX)
        attachScreen(app, "compare-overview-rtl")
        try auditScreen(app)
    }

    @MainActor func testGenerateMakesProposalReachable() throws {
        XCUIDevice.shared.appearance = .light
        let app = try launchFixture()
        generateAndAssertProposalReachable(app)
    }

    @MainActor func testGenerateMakesProposalReachableAtLargestTextSize() throws {
        XCUIDevice.shared.appearance = .light
        let app = try launchFixture(arguments: [
            "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL",
        ])
        generateAndAssertProposalReachable(app)
    }

    @MainActor func testSecondGenerateRevealsNewProposal() throws {
        XCUIDevice.shared.appearance = .light
        let app = try launchFixture()
        generateAndAssertProposalReachable(app)
        revealAcceptanceElement(app.buttons["compare.generate"], in: app,
                                screen: "screen.compare", towardEnd: false)
        tapVisible(app.buttons["compare.generate"], in: app)
        let useDraft = app.buttons["compare.useDraft"]
        XCTAssertTrue(useDraft.waitForExistence(timeout: 120),
                      "regenerated proposal should exist")
        XCTAssertTrue(useDraft.isHittable,
                      "second compare.generate must reveal the new proposal again")
    }

    @MainActor private func generateAndAssertProposalReachable(_ app: XCUIApplication,
                                                               file: StaticString = #filePath,
                                                               line: UInt = #line) {
        tapVisible(app.buttons["rota.compare"], in: app)
        XCTAssertTrue(waitForLabel(app.staticTexts["insights.month.value"], "2026-05"),
                      file: file, line: line)
        revealAcceptanceElement(app.buttons["compare.generate"], in: app, screen: "screen.compare")
        tapVisible(app.buttons["compare.generate"], in: app)
        let useDraft = app.buttons["compare.useDraft"]
        XCTAssertTrue(useDraft.waitForExistence(timeout: 120),
                      "compare.proposal should exist after generate", file: file, line: line)
        XCTAssertTrue(useDraft.isHittable,
                      "compare.proposal exists but stays off-screen after compare.generate — no visible feedback",
                      file: file, line: line)
    }
}
