import XCTest

final class LaunchUITests: XCTestCase {
    func testLaunches() {
        let app = XCUIApplication()
        app.launch()
        XCTAssertTrue(app.staticTexts["Evenrota"].waitForExistence(timeout: 10))
    }
}
