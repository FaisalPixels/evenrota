// Plan 203 spike: serves a folder of the app bundle under a custom scheme
// (evenrota-core:// for option A, evenrota-app:// for option B), with correct
// MIME types, and logs every request. Nothing is fetched from a network.
import Foundation
import UniformTypeIdentifiers
import WebKit

final class BundleSchemeHandler: NSObject, WKURLSchemeHandler {
    let scheme: String
    /// Folders searched in order: (URL path prefix, bundle folder).
    let roots: [(prefix: String, folder: URL)]
    /// Paths with no file extension fall back to this file (history routing).
    let fallback: String?
    private(set) var served = 0

    init(scheme: String, roots: [(prefix: String, folder: URL)], fallback: String? = nil) {
        self.scheme = scheme
        self.roots = roots
        self.fallback = fallback
    }

    static func mime(for ext: String) -> String {
        switch ext.lowercased() {
        case "html": return "text/html"
        case "js", "mjs": return "text/javascript"
        case "css": return "text/css"
        case "json": return "application/json"
        case "wasm": return "application/wasm"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        case "woff2": return "font/woff2"
        case "ico": return "image/x-icon"
        default: return UTType(filenameExtension: ext)?.preferredMIMEType ?? "application/octet-stream"
        }
    }

    func webView(_ webView: WKWebView, start task: any WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        var path = url.path.isEmpty ? "/" : url.path
        if path.hasSuffix("/") { path += "index.html" }
        var file: URL?
        for root in roots where path.hasPrefix(root.prefix) {
            let rel = String(path.dropFirst(root.prefix.count))
            let candidate = root.folder.appendingPathComponent(rel)
            if FileManager.default.fileExists(atPath: candidate.path) { file = candidate; break }
        }
        if file == nil, let fallback, (path as NSString).pathExtension.isEmpty {
            file = roots.last.map { $0.folder.appendingPathComponent(fallback) }
        }
        served += 1
        guard let file, let data = try? Data(contentsOf: file) else {
            SpikeLog.shared.add("scheme-404", ["url": url.absoluteString])
            let response = HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "text/plain"])!
            task.didReceive(response)
            task.didReceive(Data())
            task.didFinish()
            return
        }
        SpikeLog.shared.add("scheme-served", ["url": url.absoluteString, "bytes": data.count])
        let headers = [
            "Content-Type": Self.mime(for: file.pathExtension),
            "Content-Length": String(data.count),
            "Cache-Control": "no-store",
        ]
        let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: any WKURLSchemeTask) {}
}

/// Allows navigations only to the spike's own scheme (and blob: for downloads); records every attempt.
final class SchemeOnlyPolicy: NSObject {
    let scheme: String
    init(scheme: String) { self.scheme = scheme }

    func allows(_ url: URL?) -> Bool {
        guard let s = url?.scheme?.lowercased() else { return false }
        return s == scheme || s == "blob" || s == "about"
    }

    /// A content rule list that blocks every load except the spike's scheme, blob: and data:.
    static func ruleList(allowing scheme: String) async -> WKContentRuleList? {
        let rules = """
        [{"trigger":{"url-filter":".*"},"action":{"type":"block"}},
         {"trigger":{"url-filter":"^\(scheme):"},"action":{"type":"ignore-previous-rules"}},
         {"trigger":{"url-filter":"^blob:"},"action":{"type":"ignore-previous-rules"}},
         {"trigger":{"url-filter":"^data:"},"action":{"type":"ignore-previous-rules"}}]
        """
        do {
            return try await WKContentRuleListStore.default().compileContentRuleList(forIdentifier: "spike-\(scheme)-only", encodedContentRuleList: rules)
        } catch {
            SpikeLog.shared.add("rule-list-error", ["error": String(describing: error)])
            return nil
        }
    }
}
