import XCTest
@testable import Evenrota

final class ProjectTests: XCTestCase {
    @MainActor func testBundleIdentifierAndDisplayName() {
        XCTAssertEqual(Bundle.main.bundleIdentifier, "com.faisalpixels.evenrota")
        XCTAssertEqual(Bundle.main.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String, "Evenrota")
    }

    @MainActor func testVersionAndDeploymentTarget() {
        XCTAssertEqual(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String, "1.0")
        XCTAssertEqual(Bundle.main.object(forInfoDictionaryKey: "MinimumOSVersion") as? String, "26.5")
    }

    @MainActor func testSupportLinksRejectPlaceholdersAndAcceptHTTPS() {
        let empty = SupportLinks(infoDictionary: [:])
        XCTAssertNil(empty.privacyPolicyURL)
        XCTAssertNil(empty.supportURL)
        XCTAssertEqual(SupportLinks.supportEmailURL?.absoluteString, "mailto:Faisal1420h@outlook.com")

        let bundled = SupportLinks.current
        if let rawPrivacy = Bundle.main.object(forInfoDictionaryKey: SupportLinks.privacyPolicyKey) as? String,
           !rawPrivacy.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            XCTAssertEqual(bundled.privacyPolicyURL?.scheme?.lowercased(), "https")
        } else {
            XCTAssertNil(bundled.privacyPolicyURL)
        }
        if let rawSupport = Bundle.main.object(forInfoDictionaryKey: SupportLinks.supportKey) as? String,
           !rawSupport.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            XCTAssertEqual(bundled.supportURL?.scheme?.lowercased(), "https")
        } else {
            XCTAssertNil(bundled.supportURL)
        }

        let invalid = SupportLinks(infoDictionary: [
            SupportLinks.privacyPolicyKey: "http://example.com/privacy",
            SupportLinks.supportKey: "https:",
        ])
        XCTAssertNil(invalid.privacyPolicyURL)
        XCTAssertNil(invalid.supportURL)
        XCTAssertNil(SupportLinks.httpsURL(from: "   "))
        XCTAssertNil(SupportLinks.httpsURL(from: "javascript:alert(1)"))
        XCTAssertNil(SupportLinks.httpsURL(from: "localhost"))

        let schemeless = SupportLinks(infoDictionary: [
            SupportLinks.privacyPolicyKey: "example.com/privacy:v2",
            SupportLinks.supportKey: " example.com/support?ref=a:b ",
        ])
        XCTAssertEqual(schemeless.privacyPolicyURL?.absoluteString, "https://example.com/privacy:v2")
        XCTAssertEqual(schemeless.supportURL?.absoluteString, "https://example.com/support?ref=a:b")
        XCTAssertNil(SupportLinks.httpsURL(from: "//example.com/privacy"))

        let valid = SupportLinks(infoDictionary: [
            SupportLinks.privacyPolicyKey: "https://example.com/privacy",
            SupportLinks.supportKey: " https://example.com/support ",
        ])
        XCTAssertEqual(valid.privacyPolicyURL?.absoluteString, "https://example.com/privacy")
        XCTAssertEqual(valid.supportURL?.absoluteString, "https://example.com/support")
    }

    @MainActor func testBundledPrivacyManifest() throws {
        let url = try XCTUnwrap(Bundle.main.url(forResource: "PrivacyInfo", withExtension: "xcprivacy"))
        XCTAssertEqual(url.deletingLastPathComponent(), Bundle.main.bundleURL)
        let data = try Data(contentsOf: url)
        let manifest = try XCTUnwrap(
            PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any])
        XCTAssertEqual(Set(manifest.keys), [
            "NSPrivacyTracking", "NSPrivacyTrackingDomains",
            "NSPrivacyCollectedDataTypes", "NSPrivacyAccessedAPITypes",
        ])
        XCTAssertEqual(manifest["NSPrivacyTracking"] as? Bool, false)
        XCTAssertEqual(try XCTUnwrap(manifest["NSPrivacyTrackingDomains"] as? [String]), [])
        XCTAssertTrue(try XCTUnwrap(manifest["NSPrivacyCollectedDataTypes"] as? [Any]).isEmpty)
        let apis = try XCTUnwrap(manifest["NSPrivacyAccessedAPITypes"] as? [[String: Any]])
        XCTAssertEqual(apis.count, 1)
        let defaults = try XCTUnwrap(apis.first)
        XCTAssertEqual(defaults["NSPrivacyAccessedAPIType"] as? String, "NSPrivacyAccessedAPICategoryUserDefaults")
        XCTAssertEqual(defaults["NSPrivacyAccessedAPITypeReasons"] as? [String], ["CA92.1"])
    }
}
