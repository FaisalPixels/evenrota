// Option B: does the web app's <input type=file> open the system picker
// inside the WKWebView shell, and does a file chosen there reach the import?
import XCTest

@MainActor
final class FileInputUITests: XCTestCase {
    func testRotaImportFileInputOpensThePicker() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-autorun", "uitest", "-runLabel", "uitest"]
        app.launch()
        let chooser = app.webViews.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'choose'")).firstMatch
        XCTAssertTrue(chooser.waitForExistence(timeout: 60), "file input button")
        chooser.tap()
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.lifetime = .keepAlways
        add(shot)
        // WebKit offers a menu (Photo Library / Take Photo / Choose File) or goes straight to the document picker.
        let chooseFile = app.buttons["Choose File"].firstMatch
        if chooseFile.waitForExistence(timeout: 5) { chooseFile.tap() }
        let browse = app.buttons["Browse"].firstMatch
        let picker = app.otherElements["DOC.itemCollectionView"].firstMatch
        // iPhone shows a Browse tab; iPad shows a sidebar picker with an Open button.
        let open = app.buttons["Open"].firstMatch
        let recents = app.staticTexts["Recents"].firstMatch
        XCTAssertTrue(browse.waitForExistence(timeout: 15) || picker.exists || open.exists || recents.exists, "document picker shown")
        let shot2 = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot2.lifetime = .keepAlways
        add(shot2)
    }
}
