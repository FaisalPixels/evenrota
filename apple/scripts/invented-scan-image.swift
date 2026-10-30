// Invented June raster, Mac host raster at the previously measured Round-4 geometry.
import CoreGraphics
import CoreText
import Foundation

nonisolated enum InventedScanImage {
    static func make(scale: CGFloat = 1) -> CGImage {
        let size = CGSize(width: 1800, height: 2050)
        let context = CGContext(data: nil, width: Int(1800 * scale), height: Int(2050 * scale), bitsPerComponent: 8,
                                bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                                bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        context.scaleBy(x: scale, y: scale)
        context.setFillColor(CGColor(gray: 1, alpha: 1))
        context.fill(CGRect(origin: .zero, size: size))
        func text(_ value: String, _ center: CGFloat, _ top: CGFloat, _ fontSize: CGFloat = 24) {
            let font = CTFontCreateWithName("Helvetica" as CFString, fontSize, nil)
            let line = CTLineCreateWithAttributedString(NSAttributedString(string: value, attributes: [
                NSAttributedString.Key(kCTFontAttributeName as String): font,
                NSAttributedString.Key(kCTForegroundColorAttributeName as String): CGColor(gray: 0, alpha: 1),
            ]))
            let width = CGFloat(CTLineGetTypographicBounds(line, nil, nil, nil))
            context.saveGState()
            context.textPosition = CGPoint(x: center - width / 2, y: size.height - top - fontSize)
            CTLineDraw(line, context)
            context.restoreGState()
        }
        text("Invented Department", 900, 70, 36)
        text("June 2026", 900, 125, 32)
        text("Date", 190, 265)
        text("Day", 405, 265)
        text("Consultant", 675, 265)
        text("Assitant", 1070, 237)
        text("Consultant", 1070, 293)
        text("NAME", 1400, 265)
        text("MOBILE", 1630, 265)
        // Row rules keep repeated columns from being read as vertical text.
        context.setStrokeColor(CGColor(gray: 0.55, alpha: 1))
        context.setLineWidth(1)
        for i in 0...30 {
            let y = size.height - CGFloat(349 + i * 42)
            context.move(to: CGPoint(x: 75, y: y))
            context.addLine(to: CGPoint(x: 1200, y: y))
        }
        context.strokePath()
        let days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
        for i in 0..<30 {
            let y = CGFloat(355 + i * 42)
            text("\(i + 1)-Jun-26", 190, y)
            text(days[i % 7], 405, y)
            text("Doctor A", 675, y + 4)
            text("Doctor B", 1070, y + 4)
        }
        text("Doctor A", 1400, 355)
        text("0500000001", 1630, 355)
        text("Doctor B", 1400, 397)
        text("0500000002", 1630, 397)
        text("Units distribution", 1490, 565)
        text("Unit", 1325, 607)
        text("Consultant", 1510, 607)
        text("Unit 1", 1325, 649)
        text("Doctor A", 1510, 649)
        text("Dr Doctor A", 550, 1810)
        text("Head of Department", 550, 1852)
        text("Dr Doctor B", 1220, 1810)
            text("Rota Coordinator", 1220, 1852)
        return context.makeImage()!
    }
}
