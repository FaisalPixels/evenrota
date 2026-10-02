// Raw JSON text, handled as text (plan 205). The app keeps documents as the
// web's own JSON and never decodes them into a Swift model (ADR 0002), so
// the few things Swift must do to a document are done on the text itself:
//
//   - read or replace one top-level member, byte for byte otherwise;
//   - lay JSON out exactly as JavaScript's JSON.stringify(value, null, 2)
//     does, so an exported backup is byte-identical to the web's
//     serialiseBackup() for the same state;
//   - quote a string exactly as JSON.stringify does.
//
// Numbers and literals are copied verbatim. Strings are re-escaped by
// JSON.stringify's rules (well-formed JSON.stringify, ES2019): \" \\ \b \f
// \n \r \t, other control characters as \u00xx (lower-case hex), lone
// surrogates as \uxxxx, and everything else, U+2028 included, as itself.
import Foundation

nonisolated enum JSONText {
    struct Malformed: Error, Equatable, CustomStringConvertible {
        let offset: Int
        var description: String { "The JSON text is malformed at byte \(offset)." }
    }

    /// The text laid out as JSON.stringify(JSON.parse(text), null, 2) lays it out.
    static func indented(_ data: Data) throws -> Data {
        var scanner = Scanner(bytes: [UInt8](data))
        var out: [UInt8] = []
        out.reserveCapacity(data.count * 2)
        scanner.skipWhitespace()
        try scanner.writeValue(into: &out, depth: 0)
        scanner.skipWhitespace()
        guard scanner.atEnd else { throw Malformed(offset: scanner.index) }
        return Data(out)
    }

    /// The raw text of a top-level member of a JSON object, or nil when it is absent.
    static func member(_ key: String, of data: Data) throws -> Data? {
        let bytes = [UInt8](data)
        guard let range = try memberRange(key, in: bytes).value else { return nil }
        return Data(bytes[range])
    }

    /// The object with one top-level member set to `value` (raw JSON text):
    /// replaced in place when present, appended otherwise. Every other byte is kept.
    static func settingMember(_ key: String, to value: Data, in data: Data) throws -> Data {
        let bytes = [UInt8](data)
        let found = try memberRange(key, in: bytes)
        var out: [UInt8] = []
        out.reserveCapacity(bytes.count + value.count + key.utf8.count + 4)
        if let range = found.value {
            out.append(contentsOf: bytes[..<range.lowerBound])
            out.append(contentsOf: value)
            out.append(contentsOf: bytes[range.upperBound...])
        } else {
            out.append(contentsOf: bytes[..<found.closingBrace])
            if found.hasMembers { out.append(UInt8(ascii: ",")) }
            out.append(contentsOf: quoted(key))
            out.append(UInt8(ascii: ":"))
            out.append(contentsOf: value)
            out.append(contentsOf: bytes[found.closingBrace...])
        }
        return Data(out)
    }

    /// A JSON string literal, exactly as JSON.stringify writes it.
    static func quoted(_ text: String) -> Data {
        var out: [UInt8] = []
        writeString(Array(text.utf16), into: &out)
        return Data(out)
    }

    // MARK: Scanning

    private static func memberRange(_ key: String, in bytes: [UInt8]) throws -> (value: Range<Int>?, closingBrace: Int, hasMembers: Bool) {
        var scanner = Scanner(bytes: bytes)
        scanner.skipWhitespace()
        try scanner.expect(UInt8(ascii: "{"))
        scanner.skipWhitespace()
        let wanted = Array(key.utf16)
        var found: Range<Int>?
        var hasMembers = false
        if scanner.peek == UInt8(ascii: "}") {
            return (nil, scanner.index, false)
        }
        while true {
            hasMembers = true
            let name = try scanner.readString()
            scanner.skipWhitespace()
            try scanner.expect(UInt8(ascii: ":"))
            scanner.skipWhitespace()
            let start = scanner.index
            try scanner.skipValue(depth: 0)
            if name == wanted { found = start..<scanner.index }
            scanner.skipWhitespace()
            if scanner.peek == UInt8(ascii: ",") {
                scanner.index += 1
                scanner.skipWhitespace()
                continue
            }
            guard scanner.peek == UInt8(ascii: "}") else { throw Malformed(offset: scanner.index) }
            return (found, scanner.index, hasMembers)
        }
    }

    fileprivate static func writeString(_ units: [UInt16], into out: inout [UInt8]) {
        out.append(UInt8(ascii: "\""))
        var k = 0
        while k < units.count {
            let unit = units[k]
            if UTF16.isLeadSurrogate(unit), k + 1 < units.count, UTF16.isTrailSurrogate(units[k + 1]) {
                let scalar = Unicode.Scalar(0x10000 + ((UInt32(unit) - 0xD800) << 10) + (UInt32(units[k + 1]) - 0xDC00))!
                UTF8.encode(scalar) { out.append($0) }
                k += 2
                continue
            }
            switch unit {
            case 0x22: out.append(contentsOf: Array(#"\""#.utf8))
            case 0x5C: out.append(contentsOf: Array(#"\\"#.utf8))
            case 0x08: out.append(contentsOf: Array(#"\b"#.utf8))
            case 0x0C: out.append(contentsOf: Array(#"\f"#.utf8))
            case 0x0A: out.append(contentsOf: Array(#"\n"#.utf8))
            case 0x0D: out.append(contentsOf: Array(#"\r"#.utf8))
            case 0x09: out.append(contentsOf: Array(#"\t"#.utf8))
            case 0x00..<0x20, 0xD800...0xDFFF:
                // A control character, or a lone surrogate.
                out.append(contentsOf: Array("\\u".utf8))
                let hex = String(unit, radix: 16)
                out.append(contentsOf: Array((String(repeating: "0", count: 4 - hex.count) + hex).utf8))
            default:
                UTF8.encode(Unicode.Scalar(unit)!) { out.append($0) }
            }
            k += 1
        }
        out.append(UInt8(ascii: "\""))
    }

    private struct Scanner {
        let bytes: [UInt8]
        var index = 0

        init(bytes: [UInt8]) {
            self.bytes = bytes
        }

        var atEnd: Bool { index >= bytes.count }
        var peek: UInt8? { index < bytes.count ? bytes[index] : nil }

        mutating func skipWhitespace() {
            while let b = peek, b == 0x20 || b == 0x09 || b == 0x0A || b == 0x0D { index += 1 }
        }

        mutating func expect(_ byte: UInt8) throws {
            guard peek == byte else { throw Malformed(offset: index) }
            index += 1
        }

        /// Reads a string literal and returns its UTF-16 code units, escapes decoded.
        mutating func readString() throws -> [UInt16] {
            try expect(UInt8(ascii: "\""))
            var units: [UInt16] = []
            var runStart = index
            func flush(_ end: Int) {
                if end > runStart { units.append(contentsOf: String(decoding: bytes[runStart..<end], as: UTF8.self).utf16) }
            }
            while true {
                guard let b = peek else { throw Malformed(offset: index) }
                if b == UInt8(ascii: "\"") {
                    flush(index)
                    index += 1
                    return units
                }
                if b == UInt8(ascii: "\\") {
                    flush(index)
                    index += 1
                    guard let e = peek else { throw Malformed(offset: index) }
                    index += 1
                    switch e {
                    case UInt8(ascii: "\""): units.append(0x22)
                    case UInt8(ascii: "\\"): units.append(0x5C)
                    case UInt8(ascii: "/"): units.append(0x2F)
                    case UInt8(ascii: "b"): units.append(0x08)
                    case UInt8(ascii: "f"): units.append(0x0C)
                    case UInt8(ascii: "n"): units.append(0x0A)
                    case UInt8(ascii: "r"): units.append(0x0D)
                    case UInt8(ascii: "t"): units.append(0x09)
                    case UInt8(ascii: "u"):
                        guard index + 4 <= bytes.count,
                              let value = UInt16(String(decoding: bytes[index..<index + 4], as: UTF8.self), radix: 16) else {
                            throw Malformed(offset: index)
                        }
                        units.append(value)
                        index += 4
                    default:
                        throw Malformed(offset: index - 1)
                    }
                    runStart = index
                    continue
                }
                index += 1
            }
        }

        /// A number or a literal, as its raw bytes.
        mutating func readScalar() throws -> ArraySlice<UInt8> {
            let start = index
            while let b = peek, !(b == UInt8(ascii: ",") || b == UInt8(ascii: "]") || b == UInt8(ascii: "}") || b == 0x20 || b == 0x09 || b == 0x0A || b == 0x0D) {
                index += 1
            }
            let token = bytes[start..<index]
            guard let first = token.first else { throw Malformed(offset: start) }
            let literal = String(decoding: token, as: UTF8.self)
            let isNumber = first == UInt8(ascii: "-") || (UInt8(ascii: "0")...UInt8(ascii: "9")).contains(first)
            guard isNumber || literal == "true" || literal == "false" || literal == "null" else { throw Malformed(offset: start) }
            return token
        }

        mutating func skipValue(depth: Int) throws {
            guard depth < 512, let b = peek else { throw Malformed(offset: index) }
            switch b {
            case UInt8(ascii: "{"), UInt8(ascii: "["):
                let close = b == UInt8(ascii: "{") ? UInt8(ascii: "}") : UInt8(ascii: "]")
                index += 1
                skipWhitespace()
                if peek == close { index += 1; return }
                while true {
                    if b == UInt8(ascii: "{") {
                        _ = try readString()
                        skipWhitespace()
                        try expect(UInt8(ascii: ":"))
                        skipWhitespace()
                    }
                    try skipValue(depth: depth + 1)
                    skipWhitespace()
                    if peek == UInt8(ascii: ",") { index += 1; skipWhitespace(); continue }
                    try expect(close)
                    return
                }
            case UInt8(ascii: "\""):
                _ = try readString()
            default:
                _ = try readScalar()
            }
        }

        mutating func writeValue(into out: inout [UInt8], depth: Int) throws {
            guard depth < 512, let b = peek else { throw Malformed(offset: index) }
            switch b {
            case UInt8(ascii: "{"), UInt8(ascii: "["):
                let isObject = b == UInt8(ascii: "{")
                let close = isObject ? UInt8(ascii: "}") : UInt8(ascii: "]")
                index += 1
                skipWhitespace()
                out.append(b)
                if peek == close {
                    index += 1
                    out.append(close)
                    return
                }
                while true {
                    out.append(0x0A)
                    indent(&out, depth + 1)
                    if isObject {
                        JSONText.writeString(try readString(), into: &out)
                        skipWhitespace()
                        try expect(UInt8(ascii: ":"))
                        skipWhitespace()
                        out.append(UInt8(ascii: ":"))
                        out.append(0x20)
                    }
                    try writeValue(into: &out, depth: depth + 1)
                    skipWhitespace()
                    if peek == UInt8(ascii: ",") {
                        index += 1
                        skipWhitespace()
                        out.append(UInt8(ascii: ","))
                        continue
                    }
                    try expect(close)
                    out.append(0x0A)
                    indent(&out, depth)
                    out.append(close)
                    return
                }
            case UInt8(ascii: "\""):
                JSONText.writeString(try readString(), into: &out)
            default:
                out.append(contentsOf: try readScalar())
            }
        }

        private func indent(_ out: inout [UInt8], _ depth: Int) {
            out.append(contentsOf: repeatElement(0x20, count: depth * 2))
        }
    }
}
