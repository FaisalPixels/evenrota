// Plan 205 step 0 (DECISIONS §42): iPad landscape, proven with geometry
// rather than pictures. Plan 204's landscape screenshots (app.screenshot())
// showed black columns; these assertions settle whether the layout itself
// is wrong:
//   1. in landscape the app's window is wider than it is tall;
//   2. on every section, the main card lies fully inside that window.
// Both kinds of screenshot are attached: the whole screen
// (XCUIScreen.main.screenshot()) and the app's own (app.screenshot()).
import XCTest

final class LandscapeUITests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    override func tearDown() {
        MainActor.assumeIsolated {
            XCUIDevice.shared.orientation = .portrait
        }
    }

    @MainActor func testEverySectionFitsTheWindowInLandscapeOnIPad() throws {
        guard UIDevice.current.userInterfaceIdiom == .pad else {
            throw XCTSkip("the landscape geometry is checked on iPad")
        }
        for orientation in [UIDeviceOrientation.landscapeLeft, .landscapeRight] {
            XCUIDevice.shared.orientation = orientation
            let app = XCUIApplication()
            app.launch()
            let window = app.windows.firstMatch
            XCTAssertTrue(window.waitForExistence(timeout: 10))
            // Rotation is animated; wait until the window reports landscape.
            let wide = NSPredicate { object, _ in
                guard let element = object as? XCUIElement else { return false }
                return element.frame.width > element.frame.height
            }
            expectation(for: wide, evaluatedWith: window)
            waitForExpectations(timeout: 10)
            let windowFrame = window.frame
            print("LANDSCAPE \(orientation == .landscapeLeft ? "left" : "right"): window \(windowFrame), screen \(XCUIScreen.main.screenshot().image.size)")
            XCTAssertGreaterThan(windowFrame.width, windowFrame.height, "the window is wider than tall")
            for (id, title) in ShellUITests.sections {
                app.collectionViews.firstMatch.buttons[title].firstMatch.tap()
                // Any element type, like ShellUITests' walk: monthlyInputs
                // marks its root container, the placeholders a static text.
                XCTAssertTrue(app.descendants(matching: .any)["screen.\(id)"].waitForExistence(timeout: 5), "\(title) is on screen")
                let card = app.descendants(matching: .any)["section.card"].firstMatch
                XCTAssertTrue(card.waitForExistence(timeout: 5), "\(title): the main card exists")
                let cardFrame = card.frame
                print("LANDSCAPE \(id): card \(cardFrame) inside window \(windowFrame): \(windowFrame.contains(cardFrame))")
                XCTAssertFalse(cardFrame.isEmpty, "\(title): the card has a size")
                XCTAssertTrue(windowFrame.contains(cardFrame), "\(title): card \(cardFrame) lies inside window \(windowFrame)")
                let label = "step0-\(orientation == .landscapeLeft ? "left" : "right")-\(id)"
                attach(XCUIScreen.main.screenshot(), "\(label)-screen")
                attach(app.screenshot(), "\(label)-app")
            }
            app.terminate()
        }
    }

    /// iPhone landscape: the section bar must not ride above the keyboard
    /// and cover the field being edited.
    @MainActor func testKeyboardKeepsEditedFieldVisibleInPhoneLandscape() throws {
        guard UIDevice.current.userInterfaceIdiom == .phone else { throw XCTSkip("iPhone layout") }
        let app = XCUIApplication()
        app.launchArguments = ["-EvenrotaResetStore", "YES"]
        app.launch()
        XCTAssertTrue(app.buttons["navigation.setup"].waitForExistence(timeout: 15))
        app.terminate()
        let target = try AppStoreFile.url()
        try FileManager.default.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(contentsOf: fixtureURL).write(to: target, options: .atomic)
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        XCUIDevice.shared.orientation = .landscapeLeft
        let window = app.windows.firstMatch
        XCTAssertTrue(waitUntil { window.frame.width > window.frame.height })
        attach(XCUIScreen.main.screenshot(), "phone-landscape")
        let bar = app.descendants(matching: .any).matching(identifier: "navigation.sections").firstMatch
        guard bar.waitForExistence(timeout: 5) else { throw XCTSkip("regular width: sidebar layout") }
        selectCompactSection("setup", in: app)
        let step = app.buttons["setup.step.department"]
        XCTAssertTrue(step.waitForExistence(timeout: 10))
        for _ in 0..<8 where !step.isHittable { app.swipeUp() }
        step.tap()
        let field = app.textFields["setup.department.name"]
        XCTAssertTrue(field.waitForExistence(timeout: 10))
        field.tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
        XCTAssertTrue(waitUntil { !bar.exists }, "section bar steps aside for the keyboard")
        XCTAssertTrue(field.isHittable, "edited field stays visible above the keyboard")
        attach(XCUIScreen.main.screenshot(), "phone-landscape-keyboard")
        app.keyboards.buttons["Return"].tap()
        XCTAssertTrue(bar.waitForExistence(timeout: 5), "section bar returns after editing")
        attach(XCUIScreen.main.screenshot(), "phone-landscape-after-editing")
    }

    @MainActor private func attach(_ screenshot: XCUIScreenshot, _ name: String) {
        let attachment = XCTAttachment(screenshot: screenshot)
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
