import XCTest

/// "Generate comparison" used to append the proposal far below the fold with no
/// scroll or announcement, so the button looked inert (fix/compare-generate-inert).
/// These tests lock in that the proposal's action is immediately reachable — at
/// the default size, at the largest accessibility text size, and on a second
/// generation that replaces an existing proposal.
final class CompareRevealUITests: XCTestCase {

    @MainActor func testGenerateMakesProposalReachable() throws {
        let app = try launchFixture()
        generateAndAssertProposalReachable(app)
    }

    @MainActor func testGenerateMakesProposalReachableAtLargestTextSize() throws {
        let app = try launchFixture(arguments: [
            "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL",
        ])
        generateAndAssertProposalReachable(app)
    }

    @MainActor func testSecondGenerateRevealsNewProposal() throws {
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
