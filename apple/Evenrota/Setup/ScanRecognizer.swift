// Plan 208: Vision text runs in the web's PdfPage coordinate convention.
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
    var boxCounts: [String: Int]
}

actor ScanRecognizer {
    enum Failure: Error { case unreadableImage, noLineBoxes }

    /// One page at a time. Vision's default document recognizer is the
    /// accuracy-first request (there is no fast/accurate option on this API).
    func recognize(_ data: Data) async throws -> ScanRecognition {
        try Task.checkCancellation()
        let image = try Self.downscaledImage(data)
        let width = Double(image.width)
        let height = Double(image.height)

        let observations: [DocumentObservation]
        let languages: [String]
#if DEBUG
        if let recorded = try Self.recordedObservations() {
            observations = recorded.observations
            languages = recorded.languages
        } else {
            (observations, languages) = try await Self.liveObservations(on: image)
        }
#else
        (observations, languages) = try await Self.liveObservations(on: image)
#endif
        try Task.checkCancellation()
        let (items, counts) = Self.textItems(observations, width: width, height: height)
        guard !items.isEmpty else { throw Failure.noLineBoxes }
        return ScanRecognition(page: ScanPdfPage(items: items, width: width, height: height), languages: languages,
                               boxCounts: counts)
    }

    /// The host recorder and production recognition use the same live request.
    nonisolated static func liveObservations(on image: CGImage) async throws -> ([DocumentObservation], [String]) {
        var request = RecognizeDocumentsRequest()
        request.textRecognitionOptions.minimumTextHeightFraction = 0
        request.textRecognitionOptions.automaticallyDetectLanguage = true
        request.textRecognitionOptions.useLanguageCorrection = true
        request.barcodeDetectionOptions.enabled = false
        let languages = request.supportedRecognitionLanguages.map(\.minimalIdentifier)
        let observations = try await request.perform(on: image, orientation: .up)
        return (observations, languages)
    }

#if DEBUG
    /// V4 replaces only Vision's output. The same normalized observations
    /// still pass through textItems, the core parser and the unchanged review.
    private nonisolated static func recordedObservations() throws -> RecordedObservations? {
        let args = ProcessInfo.processInfo.arguments
        guard let index = args.firstIndex(of: "-EvenrotaScanRecordedObservations") else { return nil }
        guard index + 1 < args.count, args[index + 1] == "invented-april-ui",
              let url = Bundle.main.url(forResource: args[index + 1], withExtension: "json",
                                        subdirectory: "scan-observations") else {
            throw CocoaError(.fileReadNoSuchFile)
        }
        let recorded = try JSONDecoder().decode(RecordedObservations.self, from: Data(contentsOf: url))
        guard recorded.width > 0, recorded.height > 0, max(recorded.width, recorded.height) <= 2048 else {
            throw CocoaError(.coderInvalidValue)
        }
        return recorded
    }

    private nonisolated struct RecordedObservations: Decodable {
        var width: Int
        var height: Int
        var languages: [String]
        var observations: [DocumentObservation]
    }
#endif

    /// V2: ImageIO decodes a bounded, orientation-normalized thumbnail in
    /// memory. Never upscale, and never retain the original in sheet state.
    nonisolated static func downscaledImage(_ data: Data) throws -> CGImage {
        guard let source = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary),
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let width = properties[kCGImagePropertyPixelWidth] as? Int,
              let height = properties[kCGImagePropertyPixelHeight] as? Int,
              width > 0, height > 0,
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceThumbnailMaxPixelSize: min(2048, max(width, height)),
                kCGImageSourceShouldCacheImmediately: true,
              ] as CFDictionary) else { throw Failure.unreadableImage }
        return image
    }

    nonisolated static func png(_ image: CGImage) throws -> Data {
        let bytes = NSMutableData()
        guard let target = CGImageDestinationCreateWithData(bytes, "public.png" as CFString, 1, nil) else {
            throw Failure.unreadableImage
        }
        CGImageDestinationAddImage(target, image, nil)
        guard CGImageDestinationFinalize(target) else { throw Failure.unreadableImage }
        return bytes as Data
    }

    /// A document line can span several table cells. Ask Vision for each
    /// whitespace-delimited run's real region; never divide a row evenly or
    /// infer columns in Swift. Preserve words separated by ordinary spaces
    /// together, splitting only physical gaps wider than the gridifier joins.
    /// Do not rely on Text.words: Vision can omit detected dates from it.
    nonisolated static func textItems(_ observations: [DocumentObservation], width: Double, height: Double)
        -> ([ScanTextItem], [String: Int]) {
        var items: [ScanTextItem] = []
        var counts: [String: Int] = ["splitLines": 0, "unsplitMultiwordLines": 0, "duplicateRuns": 0]
        func add(_ line: RecognizedTextObservation) {
            let region = line.boundingRegion.boundingBox.cgRect
            let candidate = line.topCandidates(1).first
            let parts = candidate?.string.split(whereSeparator: { $0.isWhitespace }) ?? []
            let runs: [ScanTextItem]
            if let candidate, candidate.string == line.transcript, parts.count > 1 {
                let boxes = parts.compactMap { part -> CGRect? in
                    candidate.boundingBox(for: part.startIndex..<part.endIndex)?.boundingBox.cgRect
                }
                if boxes.count == parts.count {
                    var ranges: [Range<String.Index>] = [parts[0].startIndex..<parts[0].endIndex]
                    for index in 1..<parts.count {
                        let previous = boxes[index - 1]
                        let current = boxes[index]
                        // Page-scaled gaps work for either text direction.
                        // 0.9 glyph heights is the web's neighbouring-run seam.
                        let gap = max(current.minX - previous.maxX, previous.minX - current.maxX) * width
                        if gap < 0.9 * region.height * height {
                            ranges[ranges.count - 1] = ranges.last!.lowerBound..<parts[index].endIndex
                        } else {
                            ranges.append(parts[index].startIndex..<parts[index].endIndex)
                        }
                    }
                    if ranges.count == 1 {
                        runs = [convert(text: line.transcript, normalized: region, width: width, height: height)]
                    } else {
                        // Union measured word regions in each cell-sized run;
                        // no text or width is invented between distant cells.
                        counts["splitLines", default: 0] += 1
                        runs = ranges.map { range in
                            let indices = parts.indices.filter { range.contains(parts[$0].startIndex) }
                            let box = indices.dropFirst().reduce(boxes[indices[0]]) { $0.union(boxes[$1]) }
                            return convert(text: String(candidate.string[range]), normalized: box, width: width, height: height)
                        }
                    }
                } else {
                    counts["unsplitMultiwordLines", default: 0] += 1
                    runs = [convert(text: line.transcript, normalized: region, width: width, height: height)]
                }
            } else {
                if line.transcript.split(whereSeparator: { $0.isWhitespace }).count > 1 {
                    counts["unsplitMultiwordLines", default: 0] += 1
                }
                runs = [convert(text: line.transcript, normalized: region, width: width, height: height)]
            }
            for run in runs {
                // Root text and structured cells may be two views of the same
                // glyphs. Keep one; equal names in different rows stay separate.
                let rect = CGRect(x: run.x, y: run.y, width: run.width, height: run.height)
                let duplicate = items.contains { existing in
                    guard existing.text == run.text else { return false }
                    let other = CGRect(x: existing.x, y: existing.y, width: existing.width, height: existing.height)
                    let overlap = rect.intersection(other)
                    let area = min(rect.width * rect.height, other.width * other.height)
                    return area > 0 && !overlap.isNull && overlap.width * overlap.height / area >= 0.8
                }
                if duplicate { counts["duplicateRuns", default: 0] += 1 }
                else { items.append(run) }
            }
        }
        func visit(_ container: DocumentObservation.Container, root: Bool) {
            let prefix = root ? "root" : "structured"
            counts["\(prefix)Lines", default: 0] += container.text.lines.count
            counts["\(prefix)Words", default: 0] += container.text.words?.count ?? 0
            counts["\(prefix)WideLines", default: 0] += container.text.lines.filter {
                let box = $0.boundingRegion.boundingBox.cgRect
                return box.width * width > 12 * box.height * height
            }.count
            // Visit each merged cell once. Cell content can itself contain
            // tables/lists, so traverse containers instead of just top tables.
            for table in container.tables {
                counts["tables", default: 0] += 1
                counts["tableRows", default: 0] += table.rows.count
                var seen: Set<DocumentObservation.Container.Table.Cell> = []
                for cell in table.rows.flatMap({ $0 }) where seen.insert(cell).inserted {
                    counts["tableCells", default: 0] += 1
                    visit(cell.content, root: false)
                }
            }
            for list in container.lists {
                for item in list.items { visit(item.content, root: false) }
            }
            container.text.lines.forEach(add)
        }
        observations.forEach { visit($0.document, root: true) }
        counts["convertedItems"] = items.count
        return (items, counts)
    }

    /// Vision is normalized from the bottom edge; PdfPage is pixel-scaled
    /// from the top edge. Every run retains its measured glyph geometry.
    nonisolated static func convert(text: String, normalized: CGRect, width: Double, height: Double) -> ScanTextItem {
        ScanTextItem(text: text, x: normalized.minX * width, y: (1 - normalized.maxY) * height,
                     width: normalized.width * width, height: normalized.height * height)
    }
}
