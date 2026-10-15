// Count-only probe shared by the simulator test and the macOS host runner.
// Deliberately independent of ScanRecognizer's traversal: inspect raw Vision
// containers, paragraphs, tables and lists before the conversion can lose data.
import Foundation
import Vision

nonisolated enum ScanVisionDiagnostics {
    static let version = "208-round7-raw-original-v1"

    static func measure(_ observations: [DocumentObservation], width: Double, height: Double) -> [String: Any] {
        // Known drawn layout, expressed in page-top pixels. There are no drawn
        // ruling lines in the original generator; this rectangle bounds its cells.
        let scale = CGAffineTransform(scaleX: width / 1800, y: height / 2050)
        let body = CGRect(x: 60, y: 340, width: 1140, height: 1310).applying(scale)
        let header = CGRect(x: 60, y: 230, width: 1140, height: 110).applying(scale)
        var counts = Dictionary(uniqueKeysWithValues: [
            "documents", "tables", "tableRows", "tableCells", "lists", "listItems",
            "rootLines", "rootWords", "rootParagraphs", "rootParagraphLines",
            "structuredLines", "structuredWords", "structuredParagraphs", "structuredParagraphLines",
            "rootBodyLines", "structuredBodyLines", "paragraphBodyLines", "bodyWords",
            "bodyLineIntersections", "bodyParagraphIntersections", "bodyTableIntersections",
            "bodyCellIntersections", "headerLines", "mainNameRuns",
        ].map { ($0, 0) })
        var tables: [[String: Any]] = []
        var rootGeometry: [[Double]] = []
        func pixel(_ region: NormalizedRegion) -> CGRect {
            let r = region.boundingBox.cgRect
            return CGRect(x: r.minX * width, y: (1 - r.maxY) * height,
                          width: r.width * width, height: r.height * height)
        }
        func geometry(_ r: CGRect) -> [Double] { [r.minX, r.minY, r.width, r.height] }
        func centeredInBody(_ r: CGRect) -> Bool { body.contains(CGPoint(x: r.midX, y: r.midY)) }
        func visit(_ container: DocumentObservation.Container, root: Bool) {
            let prefix = root ? "root" : "structured"
            counts["\(prefix)Lines", default: 0] += container.text.lines.count
            counts["\(prefix)Words", default: 0] += container.text.words?.count ?? 0
            counts["\(prefix)Paragraphs", default: 0] += container.paragraphs.count
            for line in container.text.lines {
                let r = pixel(line.boundingRegion)
                if root { rootGeometry.append(geometry(r)) }
                if r.intersects(body) { counts["bodyLineIntersections", default: 0] += 1 }
                if centeredInBody(r) {
                    counts["\(prefix)BodyLines", default: 0] += 1
                    if ["Doctor A", "Doctor B"].contains(line.transcript) {
                        counts["mainNameRuns", default: 0] += 1
                    }
                }
                if header.contains(CGPoint(x: r.midX, y: r.midY)) { counts["headerLines", default: 0] += 1 }
            }
            counts["bodyWords", default: 0] += (container.text.words ?? []).filter {
                centeredInBody(pixel($0.boundingRegion))
            }.count
            for paragraph in container.paragraphs {
                counts["\(prefix)ParagraphLines", default: 0] += paragraph.lines.count
                if pixel(paragraph.boundingRegion).intersects(body) { counts["bodyParagraphIntersections", default: 0] += 1 }
                counts["paragraphBodyLines", default: 0] += paragraph.lines.filter {
                    centeredInBody(pixel($0.boundingRegion))
                }.count
            }
            for table in container.tables {
                let r = pixel(table.boundingRegion)
                counts["tables", default: 0] += 1
                counts["tableRows", default: 0] += table.rows.count
                if r.intersects(body) { counts["bodyTableIntersections", default: 0] += 1 }
                var seen: Set<DocumentObservation.Container.Table.Cell> = []
                let cells = table.rows.flatMap { $0 }.filter { seen.insert($0).inserted }
                tables.append(["rows": table.rows.count, "columns": table.columns.count,
                               "rowCellCounts": table.rows.map(\.count), "uniqueCells": cells.count,
                               "pageTopRect": geometry(r)])
                counts["tableCells", default: 0] += cells.count
                for cell in cells {
                    if pixel(cell.content.boundingRegion).intersects(body) { counts["bodyCellIntersections", default: 0] += 1 }
                    visit(cell.content, root: false)
                }
            }
            counts["lists", default: 0] += container.lists.count
            for list in container.lists {
                counts["listItems", default: 0] += list.items.count
                for item in list.items { visit(item.content, root: false) }
            }
        }
        counts["documents"] = observations.count
        observations.forEach { visit($0.document, root: true) }
        return ["version": version, "width": width, "height": height,
                "mainBodyRect": geometry(body), "mainHeaderRect": geometry(header),
                "counts": counts, "tables": tables, "rootLineRects": rootGeometry]
    }
}
