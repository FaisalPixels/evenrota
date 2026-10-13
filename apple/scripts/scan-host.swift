// Compiled with the production converter, not a port or a test double.
import Foundation
import ImageIO
import Vision

@main struct ScanHost {
    static func main() async throws {
        let image = InventedScanImage.make()
        let bytes = NSMutableData()
        guard let target = CGImageDestinationCreateWithData(bytes, "public.png" as CFString, 1, nil) else {
            throw CocoaError(.fileWriteUnknown)
        }
        CGImageDestinationAddImage(target, image, nil)
        guard CGImageDestinationFinalize(target) else { throw CocoaError(.fileWriteUnknown) }
        let started = ContinuousClock.now
        let input = CommandLine.arguments.count > 2
            ? try Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[2])) : bytes as Data
        let bounded = try ScanRecognizer.downscaledImage(input)
        let result = try await ScanRecognizer().recognize(input)
        try JSONEncoder().encode([result.page]).write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
        print("host Vision: normalized \(bounded.width)x\(bounded.height), \(result.boxCounts), elapsed \(started.duration(to: .now))")
        print("supportedRecognitionLanguages: \(result.languages)")
    }
}
