// Compiled with the production converter, not a port or a test double.
import Foundation
import ImageIO
import Vision

@main struct ScanHost {
    static func main() async throws {
        if CommandLine.arguments.dropFirst().first == "--convert-recorded" {
            let fixture = try JSONDecoder().decode(RecordedObservations.self,
                from: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[2])))
            guard fixture.width > 0, fixture.height > 0, max(fixture.width, fixture.height) <= 2048 else {
                throw CocoaError(.coderInvalidValue)
            }
            let (items, _) = ScanRecognizer.textItems(fixture.observations,
                width: Double(fixture.width), height: Double(fixture.height))
            let page = ScanPdfPage(items: items, width: Double(fixture.width), height: Double(fixture.height))
            try JSONEncoder().encode([page]).write(to: URL(fileURLWithPath: CommandLine.arguments[3]))
            print("V5 committed observations converted through production textItems: \(items.count) items")
            return
        }
        if CommandLine.arguments.dropFirst().first == "--record-ui" {
            try await recordUI()
            return
        }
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

    /// Record the actual Vision converter input, never parsed rota output or
    /// authored boxes. Decode it again before checking conversion and parsing.
    static func recordUI() async throws {
        let input = try Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[2]))
        let image = try ScanRecognizer.downscaledImage(input)
        guard max(image.width, image.height) <= 2048 else { throw CocoaError(.coderInvalidValue) }
        let (observations, languages) = try await ScanRecognizer.liveObservations(on: image)
        let recorded = RecordedObservations(width: image.width, height: image.height,
                                            languages: languages, observations: observations)
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
        let bytes = try encoder.encode(recorded)
        try bytes.write(to: URL(fileURLWithPath: CommandLine.arguments[3]))
        let decoded = try JSONDecoder().decode(RecordedObservations.self, from: bytes)
        let (items, counts) = ScanRecognizer.textItems(decoded.observations,
            width: Double(decoded.width), height: Double(decoded.height))
        let (liveItems, liveCounts) = ScanRecognizer.textItems(observations,
            width: Double(image.width), height: Double(image.height))
        guard try encoder.encode(items) == encoder.encode(liveItems), counts == liveCounts else {
            throw CocoaError(.coderInvalidValue)
        }
        if CommandLine.arguments.count > 5 {
            let fixture = try JSONDecoder().decode(RecordedObservations.self,
                from: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[5])))
            let (fixtureItems, fixtureCounts) = ScanRecognizer.textItems(fixture.observations,
                width: Double(fixture.width), height: Double(fixture.height))
            guard try encoder.encode(items) == encoder.encode(fixtureItems), counts == fixtureCounts else {
                throw CocoaError(.coderInvalidValue)
            }
            print("V4 committed observations reproduce exact live converter items and counts: PASS")
        }
        let page = ScanPdfPage(items: items, width: Double(image.width), height: Double(image.height))
        try encoder.encode([page]).write(to: URL(fileURLWithPath: CommandLine.arguments[4]))
        print("V4 host recorded observations: \(image.width)x\(image.height), \(counts); Codable converter round-trip: PASS")
    }

    struct RecordedObservations: Codable {
        var width: Int
        var height: Int
        var languages: [String]
        var observations: [DocumentObservation]
    }
}
