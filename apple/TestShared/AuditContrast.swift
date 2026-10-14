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
        var luminances: [Double] = []
        luminances.reserveCapacity(image.width * image.height)
        for offset in stride(from: 0, to: pixels.count, by: 4) {
            guard pixels[offset + 3] == 255 else { return nil }
            luminances.append(0.2126 * linear[Int(pixels[offset])]
                              + 0.7152 * linear[Int(pixels[offset + 1])]
                              + 0.0722 * linear[Int(pixels[offset + 2])])
        }
        luminances.sort()
        // Nearest-rank percentiles, retaining every pixel, including antialiasing.
        func percentile(_ fraction: Double) -> Double {
            luminances[max(0, Int(ceil(Double(luminances.count) * fraction)) - 1)]
        }
        let background = percentile(0.10)
        let foreground = percentile(0.98)
        guard foreground > background else { return nil }
        return (foreground + 0.05) / (background + 0.05)
    }
}
