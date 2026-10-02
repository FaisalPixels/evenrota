// Plan 203 option B: a WKWebView shell around the whole, unchanged web app,
// served from evenrota-app://, plus native modules. Throwaway spike code.
import SwiftUI

@main
struct SpikeBApp: App {
    var body: some Scene {
        WindowGroup { ShellView().ignoresSafeArea(edges: .bottom) }
    }
}

struct ShellView: View {
    @State private var shell = WebShell()
    var body: some View {
        WebShellView(webView: shell.webView)
            .task {
                await shell.start()
                if let mode = UserDefaults.standard.string(forKey: "autorun") {
                    await AutoRunB(shell: shell, mode: mode).run()
                }
            }
    }
}

struct WebShellView: UIViewRepresentable {
    let webView: WKWebView
    func makeUIView(context: Context) -> WKWebView { webView }
    func updateUIView(_ uiView: WKWebView, context: Context) {}
}

import WebKit
