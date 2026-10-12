// Plan 208: Vision line regions in the web's PdfPage coordinate convention.
// Only this JSON can enter the core; image data remains native and transient.
import Foundation
import ImageIO
import Vision

nonisolated struct ScanTextItem: Codable, Sendable {
    var text: String
    var x: Double
    var y: Double
    var width: Double
    var height: Double
}

nonisolated struct ScanPdfPage: Codable, Sendable {
    var items: [ScanTextItem]
    var width: Double
    var height: Double
}

nonisolated struct ScanRecognition: Sendable {
    var page: ScanPdfPage
    var languages: [String]
}

actor ScanRecognizer {
    enum Failure: Error { case unreadableImage, noLineBoxes }

    /// One page at a time. Vision's default document recognizer is the
    /// accuracy-first request (there is no fast/accurate option on this API).
    func recognize(_ data: Data) async throws -> ScanRecognition {
        try Task.checkCancellation()
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
            throw Failure.unreadableImage
        }
        let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
        let rawOrientation = (properties?[kCGImagePropertyOrientation] as? UInt32) ?? 1
        let orientation = CGImagePropertyOrientation(rawValue: rawOrientation) ?? .up
        let swapsAxes = [5, 6, 7, 8].contains(rawOrientation)
        let width = Double(swapsAxes ? image.height : image.width)
        let height = Double(swapsAxes ? image.width : image.height)

        var request = RecognizeDocumentsRequest()
        request.textRecognitionOptions.minimumTextHeightFraction = 0
        request.textRecognitionOptions.automaticallyDetectLanguage = true
        request.textRecognitionOptions.useLanguageCorrection = true
        request.barcodeDetectionOptions.enabled = false
        let languages = request.supportedRecognitionLanguages.map(\.minimalIdentifier)
        let observations = try await request.perform(on: image, orientation: orientation)
        try Task.checkCancellation()
        let items = observations.flatMap { observation in
            observation.document.text.lines.map { line in
                Self.convert(text: line.transcript, normalized: line.boundingRegion.boundingBox.cgRect,
                             width: width, height: height)
            }
        }
        guard !items.isEmpty else { throw Failure.noLineBoxes }
        return ScanRecognition(page: ScanPdfPage(items: items, width: width, height: height), languages: languages)
    }

    /// Vision is normalized from the bottom edge; PdfPage is pixel-scaled
    /// from the top edge. Keep line granularity, never paragraph-wide boxes.
    nonisolated static func convert(text: String, normalized: CGRect, width: Double, height: Double) -> ScanTextItem {
        ScanTextItem(text: text, x: normalized.minX * width, y: (1 - normalized.maxY) * height,
                     width: normalized.width * width, height: normalized.height * height)
    }
}
