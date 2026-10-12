// Serves the core bundle (Evenrota.app/core/) under evenrota-core://core/.
// Nothing is ever fetched from a network.
import Foundation
import WebKit

final class CoreSchemeHandler: NSObject, WKURLSchemeHandler {
    static let scheme = "evenrota-core"
    /// The only files the core needs: the host page, the bundled worker,
    /// the solver, and (plan 207) the pdf.js nested worker plus the four BSD
    /// FoxitSans faces it substitutes for the LiberationSans file names.
    static let files: Set<String> = [
        "host.html", "core.js", "highs.wasm", "pdf.worker.min.mjs",
        "pdf-fonts/FoxitSans.pfb", "pdf-fonts/FoxitSansBold.pfb",
        "pdf-fonts/FoxitSansBoldItalic.pfb", "pdf-fonts/FoxitSansItalic.pfb",
    ]
    /// The worker script's policy: its own scheme only, and WebAssembly compilation.
    static let workerPolicy = "default-src 'none'; script-src evenrota-core: 'wasm-unsafe-eval'; connect-src evenrota-core:"

    private let folder: URL
    private let log: SchemeLog

    init(folder: URL, log: SchemeLog) {
        self.folder = folder
        self.log = log
    }

    static func mimeType(for name: String) -> String {
        switch (name as NSString).pathExtension.lowercased() {
        case "html": "text/html"
        case "js", "mjs": "text/javascript"
        case "wasm": "application/wasm"
        default: "application/octet-stream"
        }
    }

    func webView(_ webView: WKWebView, start task: any WKURLSchemeTask) {
        guard let url = task.request.url else {
            task.didFailWithError(URLError(.badURL))
            return
        }
        let name = url.host == "core" ? String(url.path.dropFirst()) : ""
        guard Self.files.contains(name), let data = try? Data(contentsOf: folder.appendingPathComponent(name)) else {
            log.add(.notFound, url.absoluteString)
            let response = HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "text/plain"])!
            task.didReceive(response)
            task.didReceive(Data())
            task.didFinish()
            return
        }
        log.add(.served, url.absoluteString, "\(data.count) bytes")
        var headers = [
            "Content-Type": Self.mimeType(for: name),
            "Content-Length": String(data.count),
            "Cache-Control": "no-store",
        ]
        if name == "core.js" { headers["Content-Security-Policy"] = Self.workerPolicy }
        let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: any WKURLSchemeTask) {
        // Every response is delivered synchronously in start, so there is nothing to stop.
    }
}
