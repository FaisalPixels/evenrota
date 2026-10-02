import XCTest
@testable import Evenrota

final class ProjectTests: XCTestCase {
    @MainActor func testBundleIdentifierAndDisplayName() {
        XCTAssertEqual(Bundle.main.bundleIdentifier, "com.faisalpixels.evenrota")
        XCTAssertEqual(Bundle.main.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String, "Evenrota")
    }
}
