// A tiny .xlsx writer for the tests (plan 206): the smallest workbook ExcelJS
// reads, one sheet per table, every cell a shared string, stored in a ZIP
// without compression. Shared by the unit tests (the core's table reading,
// the parity goldens) and the UI tests (an invented file picked in Files).
// Test targets only; the app never writes .xlsx files.
import Foundation

nonisolated enum XLSXWriter {
    struct Sheet {
        let name: String
        let rows: [[String]]
    }

    static func workbook(_ sheets: [Sheet]) -> Data {
        var strings: [String] = []
        var index: [String: Int] = [:]
        func shared(_ text: String) -> Int {
            if let found = index[text] { return found }
            index[text] = strings.count
            strings.append(text)
            return strings.count - 1
        }
        let declaration = #"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>"# + "\n"
        let main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
        let relationships = "http://schemas.openxmlformats.org/package/2006/relationships"
        let officeRelationships = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
        var parts: [(String, String)] = []

        var sheetParts: [(String, String)] = []
        for (n, sheet) in sheets.enumerated() {
            var rows = ""
            for (r, row) in sheet.rows.enumerated() {
                rows += #"<row r="\#(r + 1)">"#
                // Preserve explicit blanks, as ExcelJS.addRows does. Omitting
                // them changes the sheet width when its widest row ends
                // with blanks, so the shared reader returns a narrower grid.
                for (c, cell) in row.enumerated() {
                    rows += #"<c r="\#(column(c))\#(r + 1)" t="s"><v>\#(shared(cell))</v></c>"#
                }
                rows += "</row>"
            }
            sheetParts.append(("xl/worksheets/sheet\(n + 1).xml", declaration + #"<worksheet xmlns="\#(main)"><sheetData>\#(rows)</sheetData></worksheet>"#))
        }
        let sheetOverrides = sheets.indices.map {
            #"<Override PartName="/xl/worksheets/sheet\#($0 + 1).xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>"#
        }.joined()
        parts.append(("[Content_Types].xml", declaration
            + #"<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">"#
            + #"<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>"#
            + #"<Default Extension="xml" ContentType="application/xml"/>"#
            + #"<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>"#
            + sheetOverrides
            + #"<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>"#))
        parts.append(("_rels/.rels", declaration
            + #"<Relationships xmlns="\#(relationships)"><Relationship Id="rId1" Type="\#(officeRelationships)/officeDocument" Target="xl/workbook.xml"/></Relationships>"#))
        let sheetList = sheets.enumerated().map { n, sheet in
            #"<sheet name="\#(escaped(sheet.name))" sheetId="\#(n + 1)" r:id="rId\#(n + 1)"/>"#
        }.joined()
        parts.append(("xl/workbook.xml", declaration
            + #"<workbook xmlns="\#(main)" xmlns:r="\#(officeRelationships)"><sheets>\#(sheetList)</sheets></workbook>"#))
        let sheetRelationships = sheets.indices.map {
            #"<Relationship Id="rId\#($0 + 1)" Type="\#(officeRelationships)/worksheet" Target="worksheets/sheet\#($0 + 1).xml"/>"#
        }.joined()
        parts.append(("xl/_rels/workbook.xml.rels", declaration
            + #"<Relationships xmlns="\#(relationships)">\#(sheetRelationships)"#
            + #"<Relationship Id="rId\#(sheets.count + 1)" Type="\#(officeRelationships)/sharedStrings" Target="sharedStrings.xml"/></Relationships>"#))
        parts.append(contentsOf: sheetParts)
        let items = strings.map { #"<si><t xml:space="preserve">\#(escaped($0))</t></si>"# }.joined()
        parts.append(("xl/sharedStrings.xml", declaration
            + #"<sst xmlns="\#(main)" count="\#(strings.count)" uniqueCount="\#(strings.count)">\#(items)</sst>"#))
        return zip(parts.map { ($0.0, Data($0.1.utf8)) })
    }

    /// A, B, … Z, AA, AB, …
    static func column(_ index: Int) -> String {
        var n = index + 1
        var letters = ""
        while n > 0 {
            let m = (n - 1) % 26
            letters = String(UnicodeScalar(UInt8(65 + m))) + letters
            n = (n - 1) / 26
        }
        return letters
    }

    static func escaped(_ text: String) -> String {
        text.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;").replacingOccurrences(of: "\"", with: "&quot;")
    }

    // MARK: A stored (uncompressed) ZIP archive

    static func zip(_ files: [(String, Data)]) -> Data {
        var out = Data()
        var central = Data()
        // 1 January 2026, 00:00, in MS-DOS form: every archive is the same bytes.
        let dosTime: UInt16 = 0
        let dosDate: UInt16 = UInt16((2026 - 1980) << 9 | 1 << 5 | 1)
        for (name, data) in files {
            let nameBytes = Data(name.utf8)
            let crc = crc32(data)
            let offset = UInt32(out.count)
            out.append(le32(0x0403_4b50))
            out.append(le16(20)); out.append(le16(0x0800)); out.append(le16(0)) // version, UTF-8 names, stored
            out.append(le16(dosTime)); out.append(le16(dosDate))
            out.append(le32(crc)); out.append(le32(UInt32(data.count))); out.append(le32(UInt32(data.count)))
            out.append(le16(UInt16(nameBytes.count))); out.append(le16(0))
            out.append(nameBytes)
            out.append(data)

            central.append(le32(0x0201_4b50))
            central.append(le16(20)); central.append(le16(20)); central.append(le16(0x0800)); central.append(le16(0))
            central.append(le16(dosTime)); central.append(le16(dosDate))
            central.append(le32(crc)); central.append(le32(UInt32(data.count))); central.append(le32(UInt32(data.count)))
            central.append(le16(UInt16(nameBytes.count))); central.append(le16(0)); central.append(le16(0))
            central.append(le16(0)); central.append(le16(0)); central.append(le32(0))
            central.append(le32(offset))
            central.append(nameBytes)
        }
        let centralOffset = UInt32(out.count)
        out.append(central)
        out.append(le32(0x0605_4b50))
        out.append(le16(0)); out.append(le16(0))
        out.append(le16(UInt16(files.count))); out.append(le16(UInt16(files.count)))
        out.append(le32(UInt32(central.count))); out.append(le32(centralOffset))
        out.append(le16(0))
        return out
    }

    private static let crcTable: [UInt32] = (0..<256).map { n in
        var c = UInt32(n)
        for _ in 0..<8 { c = (c & 1) != 0 ? 0xEDB8_8320 ^ (c >> 1) : c >> 1 }
        return c
    }

    static func crc32(_ data: Data) -> UInt32 {
        var c: UInt32 = 0xFFFF_FFFF
        for byte in data { c = crcTable[Int((c ^ UInt32(byte)) & 0xFF)] ^ (c >> 8) }
        return c ^ 0xFFFF_FFFF
    }

    private static func le16(_ v: UInt16) -> Data { Data([UInt8(v & 0xFF), UInt8(v >> 8)]) }
    private static func le32(_ v: UInt32) -> Data { Data([UInt8(v & 0xFF), UInt8((v >> 8) & 0xFF), UInt8((v >> 16) & 0xFF), UInt8(v >> 24)]) }
}
