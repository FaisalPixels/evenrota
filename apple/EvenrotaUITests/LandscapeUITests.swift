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

    @MainActor private func attach(_ screenshot: XCUIScreenshot, _ name: String) {
        let attachment = XCTAttachment(screenshot: screenshot)
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
