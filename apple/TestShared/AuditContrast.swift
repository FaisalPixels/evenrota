import Foundation
import CoreGraphics

/// H2, planner ruling 2026-10-14. Measure only the reported text's own pixels.
/// WCAG 2.x sRGB luminance: https://www.w3.org/TR/WCAG22/#dfn-relative-luminance
nonisolated enum AuditContrast {
    static func isFullyInWindow(_ frame: CGRect, window: CGRect) -> Bool {
        func valid(_ rect: CGRect) -> Bool {
            [rect.origin.x, rect.origin.y, rect.size.width, rect.size.height, rect.maxX, rect.maxY].allSatisfy(\.isFinite)
                && rect.size.width > 0 && rect.size.height > 0
        }
        return valid(frame) && valid(window) && window.contains(frame)
    }

    static func canMeasure(contrast: Bool, staticText: Bool, frame: CGRect, window: CGRect) -> Bool {
        contrast && staticText && isFullyInWindow(frame, window: window)
    }

    /// Content laid out wholly beyond its own scroll view's clipping frame has
    /// no pixels on screen; the audit then samples whatever lies there instead.
    /// Any overlap, an element wider than the scroll view, or an invalid frame
    /// stays strict. The caller must establish that the scroll view contains it.
    static func isClippedOut(_ frame: CGRect, by scrollView: CGRect) -> Bool {
        func valid(_ rect: CGRect) -> Bool {
            [rect.origin.x, rect.origin.y, rect.size.width, rect.size.height, rect.maxX, rect.maxY].allSatisfy(\.isFinite)
                && rect.size.width > 0 && rect.size.height > 0
        }
        guard valid(frame), valid(scrollView) else { return false }
        let withinColumn = frame.minX >= scrollView.minX && frame.maxX <= scrollView.maxX
        return withinColumn && (frame.minY >= scrollView.maxY || frame.maxY <= scrollView.minY)
    }

    static func qualifies(_ ratio: Double?) -> Bool {
        guard let ratio, ratio.isFinite else { return false }
        return ratio >= 4.5 // Compare the measurement, never its rounded log text.
    }

    /// Render at native resolution into explicit sRGB RGBA. A missing image,
    /// failed conversion or transparent pixel is unmeasurable, never excused.
    static func ratio(in image: CGImage?) -> Double? {
        guard let image, image.width > 0, image.height > 0,
              image.width <= Int.max / 4,
              image.height <= Int.max / (image.width * 4),
              let space = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
        let rowBytes = image.width * 4
        var pixels = [UInt8](repeating: 0, count: rowBytes * image.height)
        let rendered = pixels.withUnsafeMutableBytes { buffer -> Bool in
            guard let context = CGContext(data: buffer.baseAddress, width: image.width, height: image.height,
                                          bitsPerComponent: 8, bytesPerRow: rowBytes, space: space,
                                          bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue)
            else { return false }
            context.setBlendMode(.copy)
            context.interpolationQuality = .none
            context.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
            return true
        }
        guard rendered else { return nil }
        let linear = (0...255).map { value -> Double in
            let channel = Double(value) / 255
            return channel <= 0.04045 ? channel / 12.92 : pow((channel + 0.055) / 1.055, 2.4)
        }
        var colours: [UInt32: Int] = [:]
        for offset in stride(from: 0, to: pixels.count, by: 4) {
            guard pixels[offset + 3] == 255 else { return nil }
            let colour = UInt32(pixels[offset]) << 16
                | UInt32(pixels[offset + 1]) << 8
                | UInt32(pixels[offset + 2])
            colours[colour, default: 0] += 1
        }
        // H3: count exact sRGB colours, then take the luminance extremes among
        // colours covering at least 1%. Integer ceiling keeps the cutoff exact.
        let pixelCount = image.width * image.height
        let minimumCount = pixelCount / 100 + (pixelCount % 100 == 0 ? 0 : 1)
        var luminances: [Double] = []
        for (colour, count) in colours where count >= minimumCount {
            luminances.append(0.2126 * linear[Int((colour >> 16) & 255)]
                              + 0.7152 * linear[Int((colour >> 8) & 255)]
                              + 0.0722 * linear[Int(colour & 255)])
        }
        guard luminances.count >= 2,
              let low = luminances.min(), let high = luminances.max() else { return nil }
        return (high + 0.05) / (low + 0.05)
    }
}
