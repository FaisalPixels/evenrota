// Compiled with the production converter, not a port or a test double.
import Foundation
import ImageIO
import Vision

@main struct ScanHost {
    static func main() async throws {
        let image = InventedScanImage.make(scale: 1.8)
        let bytes = NSMutableData()
        guard let target = CGImageDestinationCreateWithData(bytes, "public.png" as CFString, 1, nil) else {
            throw CocoaError(.fileWriteUnknown)
        }
        CGImageDestinationAddImage(target, image, nil)
        guard CGImageDestinationFinalize(target) else { throw CocoaError(.fileWriteUnknown) }
        let started = ContinuousClock.now
        let input = CommandLine.arguments.count > 2
            ? try Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[2])) : bytes as Data
        let source = CGImageSourceCreateWithData(input as CFData, nil)!
        let props = CGImageSourceCopyPropertiesAtIndex(source, 0, nil)! as NSDictionary
        guard props[kCGImagePropertyPixelWidth] as? Int == 3240,
              props[kCGImagePropertyPixelHeight] as? Int == 3690 else { throw CocoaError(.coderInvalidValue) }
        let bounded = try ScanRecognizer.downscaledImage(input)
        guard max(bounded.width, bounded.height) <= 2048 else { throw CocoaError(.coderInvalidValue) }
        let converted = ScanRecognizer.convert(text: "Date", normalized: CGRect(x: 0.1, y: 0.75, width: 0.2, height: 0.125), width: 800, height: 1600)
        guard converted.x == 80, converted.y == 200, converted.width == 160, converted.height == 200 else {
            throw CocoaError(.coderInvalidValue)
        }
        print("V2 original: 3240x3690; synthetic y-flip/scale: PASS")
        let result = try await ScanRecognizer().recognize(input)
        try JSONEncoder().encode([result.page]).write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
        print("host Vision: normalized \(bounded.width)x\(bounded.height), \(result.boxCounts), elapsed \(started.duration(to: .now))")
        print("supportedRecognitionLanguages: \(result.languages)")
    }
}
