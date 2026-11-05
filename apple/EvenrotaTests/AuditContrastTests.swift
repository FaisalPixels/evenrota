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
        // H3 deliberately includes exactly 1% white; sub-1% outliers stay out.
        let boundary = try XCTUnwrap(AuditContrast.ratio(in: image(background: [0, 0, 0, 255], foreground: [255, 255, 255, 255], brightPixels: 10)))
        XCTAssertEqual(boundary, 21)
        XCTAssertTrue(AuditContrast.qualifies(boundary))
        XCTAssertNil(AuditContrast.ratio(in: try image(background: [0, 0, 0, 255], foreground: [255, 255, 255, 255], brightPixels: 9)))
        let ratio = try XCTUnwrap(AuditContrast.ratio(in: image(background: [18, 26, 28, 255], foreground: [230, 238, 236, 255])))
        XCTAssertEqual(ratio, 14.96, accuracy: 0.02)
        XCTAssertTrue(AuditContrast.qualifies(ratio))
    }

    private func rampImage(background: [UInt8], foreground: [UInt8], solidPixels: Int) throws -> CGImage {
        var pixels = [UInt8]()
        for index in 0..<10000 {
            if index < solidPixels {
                pixels += foreground
            } else if index < solidPixels + 900 {
                // Nine intermediate exact colours, each covering 1%.
                let fraction = Double((index - solidPixels) / 100 + 1) / 10
                pixels += (0..<3).map {
                    UInt8((Double(foreground[$0]) + fraction * Double(Int(background[$0]) - Int(foreground[$0]))).rounded())
                } + [255]
            } else {
                pixels += background
            }
        }
        return try pixelImage(pixels)
    }

    private func pixelImage(_ pixels: [UInt8]) throws -> CGImage {
        let provider = try XCTUnwrap(CGDataProvider(data: Data(pixels) as CFData))
        return try XCTUnwrap(CGImage(width: 100, height: pixels.count / 400, bitsPerComponent: 8, bitsPerPixel: 32,
                                    bytesPerRow: 400, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                    bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.last.rawValue | CGBitmapInfo.byteOrder32Big.rawValue),
                                    provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent))
    }

    func testH3ThinLightTextWithAntialiasRampQualifies() throws {
        let ratio = try XCTUnwrap(AuditContrast.ratio(in: rampImage(background: [255, 255, 255, 255], foreground: [92, 99, 96, 255], solidPixels: 760)))
        XCTAssertEqual(ratio, 6.160699276909439, accuracy: 1e-12)
        XCTAssertTrue(AuditContrast.qualifies(ratio))
    }

    func testH3ThinThreeToOneTextWithSameRampGeometryStaysStrict() throws {
        let ratio = try XCTUnwrap(AuditContrast.ratio(in: rampImage(background: [255, 255, 255, 255], foreground: [149, 149, 149, 255], solidPixels: 760)))
        XCTAssertEqual(ratio, 3, accuracy: 0.01)
        XCTAssertFalse(AuditContrast.qualifies(ratio))
    }

    func testH3ThinDarkModeMirrorQualifies() throws {
        let ratio = try XCTUnwrap(AuditContrast.ratio(in: rampImage(background: [18, 26, 28, 255], foreground: [230, 238, 236, 255], solidPixels: 150)))
        XCTAssertEqual(ratio, 14.96, accuracy: 0.02)
        XCTAssertTrue(AuditContrast.qualifies(ratio))
    }

    func testH3AntialiasOnlyWithoutSecondOnePercentColourIsUnmeasurable() throws {
        // White covers 82%; each of the 200 different ramp colours covers 0.09%.
        var pixels = [UInt8]()
        for index in 0..<10000 {
            let value = UInt8(index % 200)
            pixels += index < 1800 ? [value, value, value, 255] : [255, 255, 255, 255]
        }
        XCTAssertNil(AuditContrast.ratio(in: try pixelImage(pixels)))
        XCTAssertFalse(AuditContrast.qualifies(AuditContrast.ratio(in: try pixelImage(pixels))))
    }

    func testH3ExactFourPointFiveBoundary() {
        // The RGBA8 renderer cannot represent every real-valued WCAG ratio.
        // Exercise the exact unrounded decision boundary directly.
        XCTAssertFalse(AuditContrast.qualifies(4.5.nextDown))
        XCTAssertTrue(AuditContrast.qualifies(4.5))
        XCTAssertTrue(AuditContrast.qualifies(4.5.nextUp))
    }

    func testNonTextAndOtherIssueTypesStayStrict() {
        let frame = CGRect(x: 20, y: 40, width: 80, height: 25)
        let window = CGRect(x: 0, y: 0, width: 375, height: 667)
        XCTAssertTrue(AuditContrast.canMeasure(contrast: true, staticText: true, frame: frame, window: window))
        XCTAssertFalse(AuditContrast.canMeasure(contrast: false, staticText: true, frame: frame, window: window))
        XCTAssertFalse(AuditContrast.canMeasure(contrast: true, staticText: false, frame: frame, window: window))
        XCTAssertFalse(AuditContrast.canMeasure(contrast: true, staticText: true, frame: .null, window: window))
    }

    func testOnlyContentWhollyBeyondItsScrollViewIsClippedOut() {
        // Compare V19: "Rules and balance details" at y 508 below a scroll view ending at 508.
        let scroll = CGRect(x: 0, y: 98, width: 375, height: 410)
        XCTAssertTrue(AuditContrast.isClippedOut(CGRect(x: 32, y: 508, width: 311, height: 28.5), by: scroll))
        XCTAssertTrue(AuditContrast.isClippedOut(CGRect(x: 32, y: 60, width: 80, height: 38), by: scroll))
        for frame in [CGRect(x: 32, y: 453, width: 73.5, height: 20.5),
                      CGRect(x: 32, y: 507.5, width: 311, height: 28.5),
                      CGRect(x: 32, y: 60, width: 80, height: 38.5),
                      CGRect(x: -10, y: 520, width: 400, height: 20),
                      .null, .infinite, .zero] {
            XCTAssertFalse(AuditContrast.isClippedOut(frame, by: scroll), "\(frame)")
        }
        XCTAssertFalse(AuditContrast.isClippedOut(CGRect(x: 32, y: 520, width: 80, height: 20), by: .null))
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
