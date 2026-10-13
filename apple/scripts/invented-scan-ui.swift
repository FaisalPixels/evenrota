// Invented 4-row April scan for the native source UI tests, not acceptance OCR.
import CoreGraphics
import CoreText
import Foundation
import ImageIO

@main struct InventedScanUI {
    static func main() throws {
        let width = 1800, height = 1600
        let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                                space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        context.setFillColor(CGColor(gray: 1, alpha: 1)); context.fill(CGRect(x: 0, y: 0, width: width, height: height))
        func text(_ value: String, _ center: Double, _ top: Double, size: Double = 30) {
            let line = CTLineCreateWithAttributedString(NSAttributedString(string: value, attributes: [
                NSAttributedString.Key(kCTFontAttributeName as String): CTFontCreateWithName("Helvetica" as CFString, size, nil),
                NSAttributedString.Key(kCTForegroundColorAttributeName as String): CGColor(gray: 0, alpha: 1),
            ]))
            context.textPosition = CGPoint(x: center - CTLineGetTypographicBounds(line, nil, nil, nil) / 2, y: Double(height) - top - size)
            CTLineDraw(line, context)
        }
        text("Invented Scan Department", 900, 80, size: 42)
        text("April 2026", 900, 150, size: 36)
        let columns: [Double] = [180, 440, 760, 1100, 1460]
        for (i, name) in ["Date", "Day", "Consultant", "Senior", "Jonior ward"].enumerated() { text(name, columns[i], 260) }
        let rows = [["1-Apr-26", "Wed", "Dahban", "Hatal", "Fawwaz"],
                    ["2-Apr-26", "Thu", "Dahban", "Hatal", "Zumar"],
                    ["3-Apr-26", "Fri", "Dahban", "Hatal", "Fawaz"],
                    ["4-Apr-26", "Sat", "Dahban", "Hatal", "Fawwaz"]]
        for (i, row) in rows.enumerated() { for (j, word) in row.enumerated() { text(word, columns[j], Double(360 + i * 80)) } }
        text("Units distribution", 900, 820)
        text("Units", 180, 900); text("Consultant", 760, 900); text("Junior", 1460, 900)
        text("Unit 1", 180, 980); text("Dahban", 760, 980); text("Fawwaz", 1460, 980)
        text("Talal", 1460, 1060)
        let image = context.makeImage()!
        let data = NSMutableData(); let output = CGImageDestinationCreateWithData(data, "public.png" as CFString, 1, nil)!
        CGImageDestinationAddImage(output, image, nil)
        guard CGImageDestinationFinalize(output) else { throw CocoaError(.fileWriteUnknown) }
        try (data as Data).write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
    }
}
