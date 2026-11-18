// V1: simulator mechanics only. The Mac host harness owns month/row acceptance.
import CoreText
import CryptoKit
import Darwin
import UIKit
import Vision
import XCTest
@testable import Evenrota

final class ScanSmokeTests: XCTestCase {
    /// Keep raw measurements for the realistic-resolution invented image.
    /// This is a diagnostic, not a substitute for the structural smoke gate.
    @MainActor func testInventedJuneVisionStructureDiagnostic() async throws {
        let image = Self.inventedImage()
        let png = try XCTUnwrap(image.pngData())
        let cgImage = try XCTUnwrap(image.cgImage)
        let attachment = XCTAttachment(data: png, uniformTypeIdentifier: "public.png")
        attachment.name = "208-round5-photo-scale-invented-june"
        attachment.lifetime = .keepAlways
        add(attachment)
        TestResults.record("scan-diagnostic-version", [
            "version": ScanVisionDiagnostics.version,
            "converterSourceSHA256": "c19d35abbeb39c4b7a00c63daf7a6562638ec8204c102588af27917c1dc624e0",
            "pngSHA256": SHA256.hash(data: png).map { String(format: "%02x", $0) }.joined(),
            "os": ProcessInfo.processInfo.operatingSystemVersionString,
        ])
        var request = RecognizeDocumentsRequest()
        request.textRecognitionOptions.minimumTextHeightFraction = 0
        request.textRecognitionOptions.automaticallyDetectLanguage = true
        request.textRecognitionOptions.useLanguageCorrection = true
        request.barcodeDetectionOptions.enabled = false
        let observations = try await request.perform(on: cgImage, orientation: .up)
        TestResults.record("scan-diagnostic-raw", ScanVisionDiagnostics.measure(
            observations, width: Double(cgImage.width), height: Double(cgImage.height)))
        let (_, counts) = ScanRecognizer.textItems(observations, width: Double(cgImage.width), height: Double(cgImage.height))
        TestResults.record("scan-diagnostic-conversion", counts)
    }

    @MainActor func testInventedJuneSimulatorMechanicsDoNotWriteTheStore() async throws {
        let image = Self.inventedImage()
        let png = try XCTUnwrap(image.pngData())
        let attachment = XCTAttachment(data: png, uniformTypeIdentifier: "public.png")
        attachment.name = "208-invented-june"
        attachment.lifetime = .keepAlways
        add(attachment)

        let folder = try StoreFolder.make()
        let session = DocumentSession(store: DocumentStore(directory: folder), engine: { await SharedEngine.get() })
        await session.load()
        let before = session.state
        let diskBefore = try FileManager.default.contentsOfDirectory(atPath: folder.path)
        let recognizer = ScanRecognizer()
        TestResults.record("scan-smoke-languages", [
            "supportedRecognitionLanguages": RecognizeDocumentsRequest().supportedRecognitionLanguages.map(\.minimalIdentifier),
        ])
        let baselineBytes = Self.residentBytes()
        XCTAssertGreaterThan(baselineBytes, 0, "the native RSS measurement must be available")
        // Sample the native test process through recognition and core parsing. This is a
        // sampled RSS peak, not a process-lifetime high-water mark or a claim
        // about Vision's separate system-service allocations.
        let memory = Self.startPeakSampler(baseline: baselineBytes)
        let start = ContinuousClock.now
        do {
            let result = try await recognizer.recognize(png)
            let elapsed = start.duration(to: .now)
            let seconds = Double(elapsed.components.seconds) + Double(elapsed.components.attoseconds) / 1e18
            let page = result.page
            let items = page.items.map(\.text)
            XCTAssertFalse(page.items.isEmpty, "no line boxes is a Step 1 STOP")

            let core = ImportCore(engine: { await SharedEngine.get() })
            let rotasData = try await core.readRotaBoxes(pages: [page], grades: [])
            let host = await SharedEngine.get()
            let served = await host.schemeLog().filter { $0.kind == .served }
            XCTAssertFalse(served.isEmpty)
            XCTAssertTrue(served.allSatisfy { $0.url.hasPrefix("evenrota-core://core/") })
            XCTAssertEqual(CoreSchemeHandler.files, Set([
                "host.html", "core.js", "highs.wasm", "pdf.worker.min.mjs",
                "pdf-fonts/FoxitSans.pfb", "pdf-fonts/FoxitSansBold.pfb",
                "pdf-fonts/FoxitSansBoldItalic.pfb", "pdf-fonts/FoxitSansItalic.pfb",
            ]), "207's exact allowlist has no image or OCR asset")
            TestResults.record("scan-scheme-log", ["servedURLs": served.map(\.url), "allowedFiles": CoreSchemeHandler.files.sorted()])
            let rotas = try XCTUnwrap(JSONSerialization.jsonObject(with: rotasData) as? [[String: Any]])
            // A simulator can return no recognized table (V1); parsing must
            // still complete through the actual production multi-page kind.
            let parsed = rotas.first ?? ["rows": [], "slotColumns": [], "month": NSNull()]
            memory.cancel()
            let peakBytes = await memory.value
            TestResults.record("scan-smoke-box-conversion", result.boxCounts)
            var usage = rusage()
            getrusage(RUSAGE_SELF, &usage)
            TestResults.record("scan-smoke-recognition", [
                "supportedRecognitionLanguages": result.languages,
                "recognitionSeconds": seconds,
                "processLifetimePeakBytes": usage.ru_maxrss,
                "pageBaselineResidentBytes": baselineBytes,
                "pageSampledPeakResidentBytes": peakBytes,
                "pageSampledResidentIncreaseBytes": peakBytes - min(peakBytes, baselineBytes),
                "memorySampleIntervalMilliseconds": 10,
                "width": page.width, "height": page.height, "lineBoxes": items.count,
                "pngBytes": png.count,
            ])
            XCTAssertLessThan(peakBytes - min(peakBytes, baselineBytes), 512 * 1024 * 1024,
                              "one-page pipeline must stay within a 512 MiB native RSS increase")
            XCTAssertEqual(session.state, before)
            XCTAssertFalse(session.pendingSave)
            XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: folder.path), diskBefore)
            let rows = try XCTUnwrap(parsed["rows"] as? [[String: Any]])
            let columns = try XCTUnwrap(parsed["slotColumns"] as? [Any])

            let scale = page.height / 2050
            let recognizedNameRuns = page.items.filter {
                $0.x < 1200 * scale && $0.y >= 340 * scale && $0.y < 1650 * scale
                    && ($0.text == "Doctor" || $0.text.hasPrefix("Doctor "))
            }.map(\.text)
            let parsedNames = rows.flatMap { ($0["names"] as? [Any] ?? []).compactMap { $0 as? String } }
            TestResults.record("scan-smoke-parse", [
                "month": parsed["month"] ?? NSNull(), "datedRows": rows.count, "slotColumns": columns.count,
                "drawnMainNames": 60, "recognizedMainNameRuns": recognizedNameRuns.count,
                "parsedMainNameCells": parsedNames.count,
                "unexpectedMainNameCells": parsedNames.filter { !["Doctor A", "Doctor B"].contains($0) }.count,
                "rotas": rotas, "parsed": parsed,
            ])
        } catch {
            memory.cancel()
            let peakBytes = await memory.value
            TestResults.record("scan-smoke-error", [
                "error": String(reflecting: error),
                "pageBaselineResidentBytes": baselineBytes,
                "pageSampledPeakResidentBytes": peakBytes,
                "recognitionElapsed": String(describing: start.duration(to: .now)),
            ])
            throw error // exact Vision failure is retained; never use a fallback
        }
    }

    nonisolated private static func startPeakSampler(baseline: UInt64) -> Task<UInt64, Never> {
        Task.detached {
            var peak = baseline
            while !Task.isCancelled {
                peak = max(peak, residentBytes())
                try? await Task.sleep(for: .milliseconds(10))
            }
            return max(peak, residentBytes())
        }
    }

    nonisolated private static func residentBytes() -> UInt64 {
        var info = mach_task_basic_info()
        var count = mach_msg_type_number_t(MemoryLayout<mach_task_basic_info>.size / MemoryLayout<integer_t>.size)
        let status = withUnsafeMutablePointer(to: &info) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
                task_info(mach_task_self_, task_flavor_t(MACH_TASK_BASIC_INFO), $0, &count)
            }
        }
        return status == KERN_SUCCESS ? UInt64(info.resident_size) : 0
    }

    /// Image pixels only. CoreText draws names and invented phone numbers;
    /// main cells are centred, with a wrapped Assistant header and side tables.
    @MainActor private static func inventedImage() -> UIImage {
        let size = CGSize(width: 1800, height: 2050)
        let format = UIGraphicsImageRendererFormat()
        // Draw the original vector layout directly at 3240 x 3690 pixels,
        // not an enlargement of the old bitmap. Regular 24-point glyphs now
        // occupy 43.2 pixels (about 10.4 pt at a 300 dpi scan), on a 75.6 px
        // row pitch. Keep the same invented content and unruled table layout.
        format.scale = 1.8
        format.opaque = true
        return UIGraphicsImageRenderer(size: size, format: format).image { renderer in
            let context = renderer.cgContext
            UIColor.white.setFill()
            context.fill(CGRect(origin: .zero, size: size))
            func text(_ value: String, _ center: CGFloat, _ top: CGFloat, _ fontSize: CGFloat = 24) {
                let font = CTFontCreateWithName("Helvetica" as CFString, fontSize, nil)
                let line = CTLineCreateWithAttributedString(NSAttributedString(string: value, attributes: [
                    NSAttributedString.Key(kCTFontAttributeName as String): font,
                    NSAttributedString.Key(kCTForegroundColorAttributeName as String): UIColor.black.cgColor,
                ]))
                let width = CGFloat(CTLineGetTypographicBounds(line, nil, nil, nil))
                context.saveGState()
                context.translateBy(x: 0, y: size.height)
                context.scaleBy(x: 1, y: -1)
                context.textPosition = CGPoint(x: center - width / 2, y: size.height - top - fontSize)
                CTLineDraw(line, context)
                context.restoreGState()
            }
            text("Invented Department", 900, 70, 36)
            text("June 2026", 900, 125, 32)
            text("Date", 190, 265)
            text("Day", 405, 265)
            text("Consultant", 675, 265)
            text("Assitant", 1070, 237)
            text("Consultant", 1070, 293)
            text("NAME", 1400, 265)
            text("MOBILE", 1630, 265)
            let days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
            for i in 0..<30 {
                let y = CGFloat(355 + i * 42)
                text("\(i + 1)-Jun-26", 190, y)
                text(days[i % 7], 405, y)
                text("Doctor A", 675, y + 4)
                text("Doctor B", 1070, y + 4)
            }
            text("Doctor A", 1400, 355)
            text("0500000001", 1630, 355)
            text("Doctor B", 1400, 397)
            text("0500000002", 1630, 397)
            text("Units distribution", 1490, 565)
            text("Unit", 1325, 607)
            text("Consultant", 1510, 607)
            text("Unit 1", 1325, 649)
            text("Doctor A", 1510, 649)
            text("Dr Doctor A", 550, 1810)
            text("Head of Department", 550, 1852)
            text("Dr Doctor B", 1220, 1810)
            text("Rota Coordinator", 1220, 1852)
        }
    }
}
