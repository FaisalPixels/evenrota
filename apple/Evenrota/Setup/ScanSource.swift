// Plan 208: native capture only. Originals are temporary local values;
// sheet state can hold only the bounded, orientation-normalized ScanPage.
import SwiftUI
import UIKit
import VisionKit
import PDFKit

nonisolated struct ScanPage: Sendable {
    let data: Data
    let width: Int
    let height: Int

    init(data: Data) throws {
        let image = try ScanRecognizer.downscaledImage(data)
        self.data = try ScanRecognizer.png(image)
        width = image.width
        height = image.height
    }
}

/// A captured source owns its pages only while it is being recognized.
/// This actor also keeps PDF rasterization and photo normalization off UI.
actor ScanSource {
    func photo(_ data: Data) throws -> ScanPage {
        try Task.checkCancellation()
        return try ScanPage(data: data)
    }

    func pdf(_ data: Data) throws -> [ScanPage] {
        guard let document = PDFDocument(data: data) else { throw ScanRecognizer.Failure.unreadableImage }
        var pages: [ScanPage] = []
        for index in 0..<document.pageCount {
            try Task.checkCancellation()
            guard let page = document.page(at: index) else { throw ScanRecognizer.Failure.unreadableImage }
            // PDFKit honors the page rotation in its thumbnail. Limit the
            // render itself, then send it through the same V2 normalizer.
            let bounds = page.bounds(for: .mediaBox)
            guard bounds.width > 0, bounds.height > 0 else { throw ScanRecognizer.Failure.unreadableImage }
            let factor = min(1, 2048 / max(bounds.width, bounds.height))
            let image = page.thumbnail(of: CGSize(width: bounds.width * factor, height: bounds.height * factor), for: .mediaBox)
            guard let bytes = image.pngData() else { throw ScanRecognizer.Failure.unreadableImage }
            pages.append(try ScanPage(data: bytes))
        }
        guard !pages.isEmpty else { throw ScanRecognizer.Failure.unreadableImage }
        return pages
    }
}

struct ScanCamera: UIViewControllerRepresentable {
    let captured: ([ScanPage]) -> Void
    let failed: () -> Void
    @Environment(\.dismiss) private var dismiss

    func makeCoordinator() -> Coordinator { Coordinator(parent: self) }
    func makeUIViewController(context: Context) -> VNDocumentCameraViewController {
        let camera = VNDocumentCameraViewController()
        camera.delegate = context.coordinator
        return camera
    }
    func updateUIViewController(_ camera: VNDocumentCameraViewController, context: Context) {}

    final class Coordinator: NSObject, VNDocumentCameraViewControllerDelegate {
        let parent: ScanCamera
        init(parent: ScanCamera) { self.parent = parent }
        func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) { parent.dismiss() }
        func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFailWithError error: any Error) {
            parent.dismiss()
            parent.failed()
        }
        func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFinishWith scan: VNDocumentCameraScan) {
            do {
                var pages: [ScanPage] = []
                for index in 0..<scan.pageCount {
                    // Do not accumulate UIImage originals; normalize each as
                    // it is handed over and release it before the next page.
                    let page = try autoreleasepool {
                        guard let bytes = scan.imageOfPage(at: index).jpegData(compressionQuality: 1) else {
                            throw ScanRecognizer.Failure.unreadableImage
                        }
                        return try ScanPage(data: bytes)
                    }
                    pages.append(page)
                }
                parent.dismiss()
                parent.captured(pages)
            } catch { parent.dismiss(); parent.failed() }
        }
    }
}
