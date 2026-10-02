// Plan 205: raw JSON handled as text. The layout must be JSON.stringify's
// (two-space indent) byte for byte, strings quoted by its rules, and a
// member replaced without touching any other byte.
import XCTest
@testable import Evenrota

final class JSONTextTests: XCTestCase {
    func testIndentationMatchesJSONStringifyWithTwoSpaces() throws {
        // JSON.stringify({a:[],b:{},c:[1,{d:"x"}],e:null,f:-1.5e-7,g:true}, null, 2) in Node:
        let expected = "{\n  \"a\": [],\n  \"b\": {},\n  \"c\": [\n    1,\n    {\n      \"d\": \"x\"\n    }\n  ],\n  \"e\": null,\n  \"f\": -1.5e-7,\n  \"g\": true\n}"
        let compact = #"{"a":[],"b":{},"c":[1,{"d":"x"}],"e":null,"f":-1.5e-7,"g":true}"#
        XCTAssertEqual(String(decoding: try JSONText.indented(Data(compact.utf8)), as: UTF8.self), expected)
        // Whitespace in the input does not matter.
        let spaced = " {\n\"a\" : [ ] , \"b\":{ },\"c\":[1 ,{\"d\":\"x\"}],\"e\":null,\"f\":-1.5e-7,\"g\":true}\n"
        XCTAssertEqual(String(decoding: try JSONText.indented(Data(spaced.utf8)), as: UTF8.self), expected)
    }

    func testStringsAreQuotedAsJSONStringifyQuotesThem() {
        // JSON.stringify of: quote, backslash, slash, \b \f \n \r \t, U+0001, U+001F, DEL, U+2028, é, Arabic digits, an emoji.
        let text = "\"\\/\u{8}\u{C}\n\r\t\u{1}\u{1F}\u{7F}\u{2028}é ٣۴ 😀"
        let expected = #""\"\\/\b\f\n\r\t\u0001\u001f"# + "\u{7F}\u{2028}é ٣۴ 😀\""
        XCTAssertEqual(String(decoding: JSONText.quoted(text), as: UTF8.self), expected)
    }

    func testEscapesAreRewrittenTheWayJSONStringifyWritesThem() throws {
        // Another writer's escapes (\/, \u00e9, \u0041, a pair as \ud83d\ude00, upper-case hex) come out as JSON.stringify writes them.
        let foreign = #"["\/","\u00e9","\u0041","\ud83d\ude00","\u001F","\udc00"]"#
        let expected = "[\n  \"/\",\n  \"é\",\n  \"A\",\n  \"😀\",\n  \"\\u001f\",\n  \"\\udc00\"\n]"
        XCTAssertEqual(String(decoding: try JSONText.indented(Data(foreign.utf8)), as: UTF8.self), expected)
    }

    func testAMemberIsReadAndReplacedWithoutTouchingAnythingElse() throws {
        let doc = Data(#"{"a":1,"lastBackupAt":null,"nested":{"lastBackupAt":"inner"},"z":"٣"}"#.utf8)
        XCTAssertEqual(try JSONText.member("lastBackupAt", of: doc), Data("null".utf8))
        XCTAssertEqual(try JSONText.member("nested", of: doc), Data(#"{"lastBackupAt":"inner"}"#.utf8))
        XCTAssertNil(try JSONText.member("missing", of: doc))
        let replaced = try JSONText.settingMember("lastBackupAt", to: JSONText.quoted("2026-10-02T21:05:00.007Z"), in: doc)
        XCTAssertEqual(String(decoding: replaced, as: UTF8.self), #"{"a":1,"lastBackupAt":"2026-10-02T21:05:00.007Z","nested":{"lastBackupAt":"inner"},"z":"٣"}"#)
        let appended = try JSONText.settingMember("saveVersion", to: Data("7".utf8), in: doc)
        XCTAssertEqual(String(decoding: appended, as: UTF8.self), #"{"a":1,"lastBackupAt":null,"nested":{"lastBackupAt":"inner"},"z":"٣","saveVersion":7}"#)
        XCTAssertEqual(String(decoding: try JSONText.settingMember("k", to: Data("1".utf8), in: Data("{}".utf8)), as: UTF8.self), #"{"k":1}"#)
    }

    func testMalformedTextIsRefused() {
        for bad in ["", "{", #"{"a":}"#, "[1,]", #"{"a":1}x"#, #""unterminated"#, "nope", #"{"a" 1}"#] {
            XCTAssertThrowsError(try JSONText.indented(Data(bad.utf8)), bad)
        }
        XCTAssertThrowsError(try JSONText.settingMember("a", to: Data("1".utf8), in: Data("[1]".utf8)))
    }
}
