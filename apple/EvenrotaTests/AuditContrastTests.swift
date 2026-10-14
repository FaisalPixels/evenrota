import XCTest
import CoreGraphics

final class AuditContrastTests: XCTestCase {
    private func image(background: [UInt8], foreground: [UInt8], brightPixels: Int = 200) throws -> CGImage {
        var pixels: [UInt8] = []
        for index in 0..<1000 { pixels += index < brightPixels ? foreground : background }
        let provider = try XCTUnwrap(CGDataProvider(data: Data(pixels) as CFData))
        return try XCTUnwrap(CGImage(width: 100, height: 10, bitsPerComponent: 8, bitsPerPixel: 32,
                                    bytesPerRow: 400, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                    bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.last.rawValue | CGBitmapInfo.byteOrder32Big.rawValue),
                                    provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent))
    }

    func testFifteenToOnePasses() throws {
        let ratio = try XCTUnwrap(AuditContrast.ratio(in: image(background: [0, 0, 0, 255], foreground: [218, 218, 218, 255])))
        XCTAssertEqual(ratio, 15, accuracy: 0.05)
        XCTAssertTrue(AuditContrast.qualifies(ratio))
    }

    func testFourPointFourToOneFails() throws {
        let ratio = try XCTUnwrap(AuditContrast.ratio(in: image(background: [120, 120, 120, 255], foreground: [255, 255, 255, 255])))
        XCTAssertEqual(ratio, 4.4, accuracy: 0.05)
        XCTAssertFalse(AuditContrast.qualifies(ratio))
        XCTAssertFalse(AuditContrast.qualifies(4.4))
    }

    func testThreeToOneFails() throws {
        let ratio = try XCTUnwrap(AuditContrast.ratio(in: image(background: [0, 0, 0, 255], foreground: [89, 89, 89, 255])))
        XCTAssertEqual(ratio, 3, accuracy: 0.01)
        XCTAssertFalse(AuditContrast.qualifies(ratio))
        XCTAssertFalse(AuditContrast.qualifies(3.0))
    }

    func testOneColourAndMissingOrTransparentImagesStayStrict() throws {
        XCTAssertNil(AuditContrast.ratio(in: try image(background: [120, 120, 120, 255], foreground: [120, 120, 120, 255])))
        XCTAssertNil(AuditContrast.ratio(in: nil))
        XCTAssertNil(AuditContrast.ratio(in: try image(background: [0, 0, 0, 0], foreground: [255, 255, 255, 255])))
        XCTAssertFalse(AuditContrast.qualifies(nil))
        XCTAssertFalse(AuditContrast.qualifies(.nan))
        XCTAssertFalse(AuditContrast.qualifies(.infinity))
    }

    func testThresholdIsNotRounded() {
        XCTAssertFalse(AuditContrast.qualifies(4.49999))
        XCTAssertTrue(AuditContrast.qualifies(4.5))
    }

    func testPercentilesDoNotUseExtremeOutliers() throws {
        // Only 1% white: the 98th percentile remains the uniform background.
        XCTAssertNil(AuditContrast.ratio(in: try image(background: [0, 0, 0, 255], foreground: [255, 255, 255, 255], brightPixels: 10)))
        let ratio = try XCTUnwrap(AuditContrast.ratio(in: image(background: [18, 26, 28, 255], foreground: [230, 238, 236, 255])))
        XCTAssertEqual(ratio, 14.96, accuracy: 0.02)
        XCTAssertTrue(AuditContrast.qualifies(ratio))
    }

    func testNonTextAndOtherIssueTypesStayStrict() {
        let frame = CGRect(x: 20, y: 40, width: 80, height: 25)
        let window = CGRect(x: 0, y: 0, width: 375, height: 667)
        XCTAssertTrue(AuditContrast.canMeasure(contrast: true, staticText: true, frame: frame, window: window))
        XCTAssertFalse(AuditContrast.canMeasure(contrast: false, staticText: true, frame: frame, window: window))
        XCTAssertFalse(AuditContrast.canMeasure(contrast: true, staticText: false, frame: frame, window: window))
        XCTAssertFalse(AuditContrast.canMeasure(contrast: true, staticText: true, frame: .null, window: window))
    }

    func testOnlyFiniteNonEmptyFullyInWindowFramesQualify() {
        let window = CGRect(x: 10, y: 20, width: 375, height: 667)
        XCTAssertTrue(AuditContrast.isFullyInWindow(window, window: window))
        XCTAssertTrue(AuditContrast.isFullyInWindow(CGRect(x: 20, y: 40, width: 80, height: 25), window: window))
        for frame in [CGRect.null, .infinite, .zero,
                      CGRect(x: 20, y: 40, width: -10, height: 25),
                      CGRect(x: 20, y: 40, width: 80, height: -25),
                      CGRect(x: 20, y: 19, width: 80, height: 25),
                      CGRect(x: 380, y: 40, width: 80, height: 25),
                      CGRect(x: 20, y: 680, width: 80, height: 25),
                      CGRect(x: CGFloat.nan, y: 40, width: 80, height: 25)] {
            XCTAssertFalse(AuditContrast.isFullyInWindow(frame, window: window), "\(frame) stays strict")
        }
        XCTAssertFalse(AuditContrast.isFullyInWindow(window, window: .null))
    }
}
