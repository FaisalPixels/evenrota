// Option A's bridge: a hidden WKWebView serving the core bundle from
// evenrota-core://, with every other scheme denied and recorded.
import SwiftUI
import WebKit

struct CoreError: Error, CustomStringConvertible {
    let description: String
}

@Observable
final class CoreEngine: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
    static let scheme = "evenrota-core"
    let webView: WKWebView
    private let policy = SchemeOnlyPolicy(scheme: CoreEngine.scheme)
    private var hostReady: CheckedContinuation<Void, Never>?
    private(set) var isReady = false
    private(set) var secureContext: Bool?

    override init() {
        let config = WKWebViewConfiguration()
        let core = Bundle.main.resourceURL!.appendingPathComponent("core")
        config.setURLSchemeHandler(BundleSchemeHandler(scheme: Self.scheme, roots: [("/", core)]), forURLScheme: Self.scheme)
        config.websiteDataStore = .nonPersistent()
        webView = WKWebView(frame: CGRect(x: 0, y: 0, width: 1, height: 1), configuration: config)
        super.init()
        config.userContentController.add(self, name: "spike")
        webView.navigationDelegate = self
        webView.isInspectable = true
    }

    /// Loads the hidden host page and waits until its script has run.
    func start() async {
        if let rules = await SchemeOnlyPolicy.ruleList(allowing: Self.scheme) {
            webView.configuration.userContentController.add(rules)
        }
        await withCheckedContinuation { (c: CheckedContinuation<Void, Never>) in
            hostReady = c
            webView.load(URLRequest(url: URL(string: "\(Self.scheme)://core/host.html")!))
        }
        isReady = true
    }

    /// Sends one request to the engine worker. `input` is JSON text.
    func call(_ kind: String, _ input: String) async throws -> [String: Any] {
        let value = try await webView.callAsyncJavaScript(
            "return await window.core.call(kind, input);",
            arguments: ["kind": kind, "input": input],
            contentWorld: .page)
        guard let dict = value as? [String: Any] else { throw CoreError(description: "unexpected reply \(String(describing: value))") }
        return dict
    }

    func cancel() async {
        _ = try? await webView.callAsyncJavaScript("return window.core.cancel();", contentWorld: .page)
    }

    func js(_ body: String) async throws -> Any? {
        try await webView.callAsyncJavaScript(body, contentWorld: .page)
    }

    // MARK: navigation policy

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        let ok = policy.allows(action.request.url)
        SpikeLog.shared.add(ok ? "nav-allowed" : "nav-denied", ["url": action.request.url?.absoluteString ?? ""])
        return ok ? .allow : .cancel
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        if type == "hostReady" {
            secureContext = body["secure"] as? Bool
            SpikeLog.shared.add("host-ready", body)
            hostReady?.resume()
            hostReady = nil
        } else {
            SpikeLog.shared.add("page-\(type)", body)
        }
    }
}

/// Keeps the engine's web view in the window (1×1 point, invisible) so WebKit never treats it as a background page.
struct HiddenWebView: UIViewRepresentable {
    let webView: WKWebView
    func makeUIView(context: Context) -> WKWebView { webView }
    func updateUIView(_ uiView: WKWebView, context: Context) {}
}
