// Plan 203 option A: native SwiftUI screens; the unchanged TypeScript engine
// runs in a Web Worker inside a hidden WKWebView. Throwaway spike code.
import SwiftUI

@main
struct SpikeAApp: App {
    var body: some Scene {
        WindowGroup { ContentView() }
    }
}
