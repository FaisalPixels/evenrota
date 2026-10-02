// Option B's shell: the built web app from evenrota-app:// (index.html for
// history routes), every other scheme denied and recorded, downloads captured
// through WKDownloadDelegate and handed to the share sheet, and a stub
// VisionKit bridge.
import SwiftUI
import VisionKit
import WebKit

@Observable
final class WebShell: NSObject, WKNavigationDelegate, WKDownloadDelegate, WKUIDelegate, WKScriptMessageHandler {
    static let scheme = "evenrota-app"
    let webView: WKWebView
    private let policy = SchemeOnlyPolicy(scheme: WebShell.scheme)
    private var loaded: CheckedContinuation<Void, Never>?
    private var downloadPaths: [ObjectIdentifier: URL] = [:]
    private(set) var downloads: [[String: Any]] = []
    var presentShareSheet = true
    private let scanBridge = ScanBridge()
    private(set) var sharePresented = 0

    override init() {
        let config = WKWebViewConfiguration()
        let res = Bundle.main.resourceURL!
        let handler = BundleSchemeHandler(
            scheme: Self.scheme,
            roots: [("/__spike/", res.appendingPathComponent("spike")), ("/__inputs/", res.appendingPathComponent("inputs")), ("/", res.appendingPathComponent("web-root"))],
            fallback: "index.html")
        config.setURLSchemeHandler(handler, forURLScheme: Self.scheme)
        config.websiteDataStore = .default()
        if let probe = Bundle.main.url(forResource: "spike-probe", withExtension: "js"), let src = try? String(contentsOf: probe, encoding: .utf8) {
            config.userContentController.addUserScript(WKUserScript(source: src, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        webView = WKWebView(frame: .zero, configuration: config)
        super.init()
        config.userContentController.add(self, name: "spike")
        config.userContentController.addScriptMessageHandler(scanBridge, contentWorld: .page, name: "scan")
        scanBridge.webView = webView
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.isInspectable = true
    }

    func start() async {
        if let rules = await SchemeOnlyPolicy.ruleList(allowing: Self.scheme) {
            webView.configuration.userContentController.add(rules)
        }
        await load("\(Self.scheme)://app/")
    }

    func load(_ url: String) async {
        await withCheckedContinuation { (c: CheckedContinuation<Void, Never>) in
            loaded = c
            webView.load(URLRequest(url: URL(string: url)!))
        }
    }

    func js(_ body: String, _ args: [String: Any] = [:]) async throws -> Any? {
        try await webView.callAsyncJavaScript(body, arguments: args, contentWorld: .page)
    }

    // MARK: navigation policy and downloads

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        let url = action.request.url
        if action.shouldPerformDownload {
            SpikeLog.shared.add("nav-download", ["url": url?.absoluteString ?? ""])
            return .download
        }
        // pdfmake's iPad path (desktop-class user agent) navigates to a data: URL
        // instead of clicking <a download>; the shell turns it into a download.
        if url?.scheme == "data", action.targetFrame?.isMainFrame ?? true {
            SpikeLog.shared.add("nav-data-download", ["prefix": String(url!.absoluteString.prefix(40))])
            return .download
        }
        let ok = policy.allows(url)
        SpikeLog.shared.add(ok ? "nav-allowed" : "nav-denied", ["url": String((url?.absoluteString ?? "").prefix(200))])
        return ok ? .allow : .cancel
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse) async -> WKNavigationResponsePolicy {
        response.canShowMIMEType ? .allow : .download
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        loaded?.resume()
        loaded = nil
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String) async -> URL? {
        let dir = SpikeLog.documents.appendingPathComponent("Downloads", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let url = dir.appendingPathComponent(suggestedFilename)
        try? FileManager.default.removeItem(at: url)
        downloadPaths[ObjectIdentifier(download)] = url
        return url
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let saved = downloadPaths[ObjectIdentifier(download)] else { return }
        let data = (try? Data(contentsOf: saved)) ?? Data()
        var url = saved
        let magic = String(decoding: data.prefix(5), as: UTF8.self)
        if url.pathExtension.isEmpty, magic == "%PDF-" {
            // A data: download carries no file name; the web app's name is lost.
            let named = url.appendingPathExtension("pdf")
            try? FileManager.default.removeItem(at: named)
            try? FileManager.default.moveItem(at: url, to: named)
            url = named
        }
        let entry: [String: Any] = ["name": url.lastPathComponent, "bytes": data.count, "magic": magic.unicodeScalars.map { $0.isASCII && $0.value >= 32 ? String($0) : "." }.joined()]
        downloads.append(entry)
        SpikeLog.shared.add("download-finished", entry)
        if presentShareSheet { share(url) }
    }

    func download(_ download: WKDownload, didFailWithError error: any Error, resumeData: Data?) {
        SpikeLog.shared.add("download-failed", ["error": "\(error)"])
    }

    /// Hands a downloaded file to the system share sheet (Files, AirDrop, Mail…).
    func share(_ url: URL) {
        let window = webView.window ?? UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
        guard let root = window?.rootViewController else {
            SpikeLog.shared.add("share-no-root", ["file": url.lastPathComponent])
            return
        }
        let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = webView
        sheet.popoverPresentationController?.sourceRect = CGRect(x: webView.bounds.midX, y: webView.bounds.midY, width: 1, height: 1)
        var top = root
        while let p = top.presentedViewController { top = p }
        SpikeLog.shared.add("share-presenting", ["from": String(describing: type(of: top)), "busy": top.isBeingPresented || top.isBeingDismissed])
        top.present(sheet, animated: true) { [weak self] in
            self?.sharePresented += 1
            SpikeLog.shared.add("share-sheet-presented", ["file": url.lastPathComponent])
        }
    }

    func dismissPresented() async {
        guard let root = webView.window?.rootViewController, root.presentedViewController != nil else { return }
        await withCheckedContinuation { (c: CheckedContinuation<Void, Never>) in root.dismiss(animated: false) { c.resume() } }
    }

    // MARK: windows the page tries to open

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        SpikeLog.shared.add("window-open-denied", ["url": action.request.url?.absoluteString ?? ""])
        return nil
    }

    // MARK: page messages

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        SpikeLog.shared.add("page-\(type)", body)
    }
}

/// The scan-import bridge, stubbed: it only calls VisionKit's document camera
/// (when the device has one) and answers with a fixed page count.
final class ScanBridge: NSObject, WKScriptMessageHandlerWithReply {
    weak var webView: WKWebView?

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
        let supported = VNDocumentCameraViewController.isSupported
        if supported, let root = webView?.window?.rootViewController {
            let camera = VNDocumentCameraViewController()
            root.present(camera, animated: true)
            camera.dismiss(animated: true)
        }
        SpikeLog.shared.add("scan-bridge", ["cameraSupported": supported])
        return (["cameraSupported": supported, "pages": 3, "stub": true], nil)
    }
}
