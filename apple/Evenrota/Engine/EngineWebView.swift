// The hidden WKWebView that runs the core (ADR 0002, option A). It belongs to
// the main actor, as WebKit requires; EngineHost drives it.
//   - evenrota-core:// is served from the app bundle by CoreSchemeHandler.
//   - Scheme-only policy: navigations to any other scheme are denied, and a
//     content rule list blocks every other subresource but blob: (in-memory
//     bytes, which File reads need; plan 206). Both are logged.
//   - If the web content process ends, the view is rebuilt and requests that
//     were running fail with EngineError.restarted.
import UIKit
import WebKit

@MainActor
final class EngineWebView: NSObject {
    /// Where the web view lives. WebKit may treat a view outside any window as
    /// background work; plan 204's throttling probe compares these.
    enum Placement: Sendable, Equatable {
        /// Never added to a window.
        case detached
        /// A 1×1-point subview of the key window at this alpha (never `isHidden`).
        case keyWindow(alpha: CGFloat)
    }

    let placement: Placement
    let log = SchemeLog()
    private(set) var webView: WKWebView!
    /// Bumped each time the web view is rebuilt after its process ended.
    private(set) var generation = 0
    private(set) var restarts = 0
    private var ready = false
    private var readyWaiters: [CheckedContinuation<Void, any Error>] = []
    private var readyTimeout: Task<Void, Never>?
    private var pending: [Int: CheckedContinuation<String, any Error>] = [:]
    private var ruleList: WKContentRuleList?
    private let coreFolder: URL

    init(placement: Placement, coreFolder: URL = Bundle.main.bundleURL.appendingPathComponent("core")) {
        self.placement = placement
        self.coreFolder = coreFolder
        super.init()
        webView = makeWebView()
    }

    // MARK: Lifecycle

    private func makeWebView() -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.setURLSchemeHandler(CoreSchemeHandler(folder: coreFolder, log: log), forURLScheme: CoreSchemeHandler.scheme)
        config.userContentController.add(MessageProxy(owner: self), name: "evenrota")
        if let ruleList { config.userContentController.add(ruleList) }
        let view = WKWebView(frame: CGRect(x: 0, y: 0, width: 1, height: 1), configuration: config)
        view.navigationDelegate = self
        view.isUserInteractionEnabled = false
        view.isAccessibilityElement = false
        view.accessibilityElementsHidden = true
        #if DEBUG
        view.isInspectable = true
        #endif
        return view
    }

    /// Loads the host page (first use, or after a restart).
    private func load() {
        ready = false
        attachIfNeeded()
        webView.load(URLRequest(url: URL(string: "\(CoreSchemeHandler.scheme)://core/host.html")!))
        readyTimeout?.cancel()
        let generation = generation
        readyTimeout = Task { [weak self] in
            try? await Task.sleep(for: .seconds(30))
            guard let self, !Task.isCancelled, self.generation == generation, !self.ready else { return }
            self.failReadyWaiters(EngineError.notReady("the host page did not start within 30 s"))
        }
    }

    private var started = false

    /// Waits until the host page's script is running, loading it first if needed.
    func ensureReady() async throws {
        if ready { return }
        if !started {
            started = true
            ruleList = await Self.compileRuleList(log: log)
            if let ruleList { webView.configuration.userContentController.add(ruleList) }
            load()
        }
        if ready { return }
        try await withCheckedThrowingContinuation { readyWaiters.append($0) }
    }

    private func failReadyWaiters(_ error: any Error) {
        let waiters = readyWaiters
        readyWaiters.removeAll()
        started = false // the next request tries again
        for waiter in waiters { waiter.resume(throwing: error) }
    }

    /// Blocks every load except evenrota-core: and blob:. Compiled once per launch.
    ///
    /// blob: (plan 206): WebKit reads a Blob's or a File's bytes through an
    /// internal blob: load, so a rule list that blocks blob: makes every
    /// `file.arrayBuffer()` and `file.text()` fail ("The I/O read operation
    /// failed"), and the doctor import's file reading with it. A blob: URL
    /// names bytes already in this page's memory; it never reaches a network.
    /// Navigations stay limited to evenrota-core: (decidePolicyFor below).
    private static func compileRuleList(log: SchemeLog) async -> WKContentRuleList? {
        let rules = """
        [{"trigger":{"url-filter":".*"},"action":{"type":"block"}},
         {"trigger":{"url-filter":"^\(CoreSchemeHandler.scheme):"},"action":{"type":"ignore-previous-rules"}},
         {"trigger":{"url-filter":"^blob:"},"action":{"type":"ignore-previous-rules"}}]
        """
        do {
            return try await WKContentRuleListStore.default().compileContentRuleList(
                forIdentifier: "evenrota-core-only", encodedContentRuleList: rules)
        } catch {
            log.add(.pageMessage, "", "content rule list failed to compile: \(error)")
            return nil
        }
    }

    /// Keeps the view where `placement` says. Called before every request,
    /// because the key window may not exist yet when the engine is created.
    func attachIfNeeded() {
        guard case .keyWindow(let alpha) = placement else { return }
        webView.alpha = alpha
        guard webView.window == nil, let window = Self.keyWindow() else { return }
        webView.frame = CGRect(x: 0, y: 0, width: 1, height: 1)
        window.addSubview(webView)
        window.sendSubviewToBack(webView)
    }

    private static func keyWindow() -> UIWindow? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.lazy.compactMap(\.keyWindow).first ?? scenes.lazy.flatMap(\.windows).first
    }

    // MARK: Calls

    /// Sends one request (CoreRequest as JSON text) and returns the reply text.
    /// If the caller's task is cancelled first (a non-solve request's timeout,
    /// or a cancelled solve), the stranded continuation is resumed at once:
    /// cancellation never resumes a checked continuation, so without this the
    /// cancelled call would wait on it forever (finding F3).
    func call(_ requestText: String, id: Int) async throws -> String {
        try await ensureReady()
        attachIfNeeded()
        let view: WKWebView = webView
        let generation = generation
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
                pending[id] = continuation
                Task { @MainActor [weak self] in
                    do {
                        let value = try await view.callAsyncJavaScript(
                            "return await window.core.call(request);",
                            arguments: ["request": requestText], in: nil, contentWorld: .page)
                        guard let self, let continuation = self.pending.removeValue(forKey: id) else { return }
                        if let text = value as? String {
                            continuation.resume(returning: text)
                        } else {
                            continuation.resume(throwing: EngineError.badReply("expected text, got \(String(describing: value))"))
                        }
                    } catch {
                        guard let self, let continuation = self.pending.removeValue(forKey: id) else { return }
                        continuation.resume(throwing: self.generation != generation ? EngineError.restarted : EngineError.badReply(String(describing: error)))
                    }
                }
            }
        } onCancel: {
            Task { @MainActor [weak self] in
                guard let self, let continuation = self.pending.removeValue(forKey: id) else { return }
                continuation.resume(throwing: EngineError.cancelled)
            }
        }
    }

    /// Cancels requests in the page: the given ids, or every solve when nil.
    func cancel(ids: [Int]?) async {
        guard ready else { return }
        _ = try? await webView.callAsyncJavaScript(
            "return window.core.cancel(ids);", arguments: ["ids": ids.map { $0 as Any } ?? NSNull()], in: nil, contentWorld: .page)
    }

    /// Runs JavaScript in the host page. Tests and the debug engine check only.
    func evaluate(_ body: String) async throws -> String? {
        try await ensureReady()
        let value = try await webView.callAsyncJavaScript(body, arguments: [:], in: nil, contentWorld: .page)
        return value.map { String(describing: $0) }
    }

    // MARK: Recovery

    fileprivate func contentProcessTerminated() {
        log.add(.pageMessage, "", "web content process terminated; restarting")
        restarts += 1
        generation += 1
        let failed = pending
        pending.removeAll()
        for continuation in failed.values { continuation.resume(throwing: EngineError.restarted) }
        webView.navigationDelegate = nil
        webView.removeFromSuperview()
        webView = makeWebView()
        load()
    }

    fileprivate func received(_ body: [String: Any]) {
        let type = body["type"] as? String ?? ""
        switch type {
        case "ready":
            ready = true
            readyTimeout?.cancel()
            let waiters = readyWaiters
            readyWaiters.removeAll()
            for waiter in waiters { waiter.resume() }
        case "csp":
            log.add(.policyViolation, body["uri"] as? String ?? "", "\(body["directive"] as? String ?? "") (\(body["from"] as? String ?? ""))")
        case "resource":
            log.add(.pageResource, body["uri"] as? String ?? "")
        default:
            log.add(.pageMessage, "", body["message"] as? String ?? type)
        }
    }
}

extension EngineWebView: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction) async -> WKNavigationActionPolicy {
        let url = navigationAction.request.url
        let allowed = url?.scheme?.lowercased() == CoreSchemeHandler.scheme
        log.add(allowed ? .navigationAllowed : .navigationDenied, url?.absoluteString ?? "")
        return allowed ? .allow : .cancel
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error) {
        guard webView === self.webView, !ready else { return }
        failReadyWaiters(EngineError.notReady(error.localizedDescription))
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) {
        guard webView === self.webView, !ready else { return }
        failReadyWaiters(EngineError.notReady(error.localizedDescription))
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        guard webView === self.webView else { return }
        contentProcessTerminated()
    }
}

/// Breaks the retain cycle between WKUserContentController and its handler.
private final class MessageProxy: NSObject, WKScriptMessageHandler {
    weak var owner: EngineWebView?
    init(owner: EngineWebView) { self.owner = owner }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any] else { return }
        owner?.received(body)
    }
}
