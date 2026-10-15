import ImageIO
import UIKit
import XCTest
@testable import Evenrota

final class ScanConversionTests: XCTestCase {
    /// Synthetic line observations use the same normalized region seam as
    /// DocumentObservation text lines. Distinct lines remain distinct items.
    func testLineRegionsFlipAndScaleToExactPageJSON() throws {
        let lines = [("Date", CGRect(x: 0.1, y: 0.75, width: 0.2, height: 0.125)),
                     ("ليلى", CGRect(x: 0.5, y: 0.25, width: 0.25, height: 0.125))]
        let page = ScanPdfPage(items: lines.map {
            ScanRecognizer.convert(text: $0.0, normalized: $0.1, width: 800, height: 1600)
        }, width: 800, height: 1600)
        let actual = try JSONSerialization.jsonObject(with: JSONEncoder().encode(page)) as? NSDictionary
        let expected = try JSONSerialization.jsonObject(with: Data("""
        {"width":800,"height":1600,"items":[{"text":"Date","x":80,"y":200,"width":160,"height":200},{"text":"ليلى","x":400,"y":1000,"width":200,"height":200}]}
        """.utf8)) as? NSDictionary
        XCTAssertEqual(actual, expected)
    }

    @MainActor func testV2BoundsNeverUpscaleAndBakeEveryOrientation() throws {
        for (width, height) in [(3240, 3690), (800, 400)] {
            let image = try XCTUnwrap(Self.image(width: width, height: height).cgImage)
            for orientation in 1...8 {
                let bytes = NSMutableData()
                let output = try XCTUnwrap(CGImageDestinationCreateWithData(bytes, "public.jpeg" as CFString, 1, nil))
                CGImageDestinationAddImage(output, image, [kCGImagePropertyOrientation: orientation] as CFDictionary)
                XCTAssertTrue(CGImageDestinationFinalize(output))
                let page = try ScanPage(data: bytes as Data)
                XCTAssertLessThanOrEqual(max(page.width, page.height), min(2048, max(width, height)))
                let ratio = orientation >= 5 ? Double(height) / Double(width) : Double(width) / Double(height)
                XCTAssertEqual(Double(page.width) / Double(page.height), ratio, accuracy: 0.002)
                let retained = try ScanRecognizer.downscaledImage(page.data)
                XCTAssertEqual(retained.width, page.width)
                XCTAssertEqual(retained.height, page.height)
                let source = try XCTUnwrap(CGImageSourceCreateWithData(page.data as CFData, nil))
                let props = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
                XCTAssertTrue((props?[kCGImagePropertyOrientation] as? Int ?? 1) == 1)
            }
        }
    }

    @MainActor func testCancelledRecognitionLeavesDocumentAndDiskByteIdentical() async throws {
        let folder = try StoreFolder.make()
        let session = DocumentSession(store: DocumentStore(directory: folder), engine: { await SharedEngine.get() })
        await session.load()
        let before = session.state
        let disk = try FileManager.default.contentsOfDirectory(atPath: folder.path)
        let recognizer = ScanRecognizer()
        let task = Task {
            withUnsafeCurrentTask { $0?.cancel() }
            return try await recognizer.recognize(Data())
        }
        do { _ = try await task.value; XCTFail("cancelled recognition returned") }
        catch is CancellationError {} // Invalid image must never reach decoding.
        XCTAssertEqual(session.state, before)
        XCTAssertFalse(session.pendingSave)
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: folder.path), disk)
    }

    @MainActor private static func image(width: Int, height: Int) -> UIImage {
        let format = UIGraphicsImageRendererFormat(); format.scale = 1
        return UIGraphicsImageRenderer(size: CGSize(width: width, height: height), format: format).image {
            UIColor.white.setFill(); $0.fill(CGRect(x: 0, y: 0, width: width, height: height))
        }
    }
}
