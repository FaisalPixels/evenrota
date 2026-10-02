// Option A's minimal screen: Generate July, Cancel, Round-trip backup, timings.
import SwiftUI

struct ContentView: View {
    @State private var core = CoreEngine()
    @State private var lines: [String] = []
    @State private var busy = false
    @State private var job: Task<Void, Never>?

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Button("Generate July") { generate() }.disabled(busy || !core.isReady)
                    Button("Cancel", role: .destructive) { Task { await core.cancel() } }.disabled(!busy)
                    Button("Round-trip backup") { roundTrip() }.disabled(busy || !core.isReady)
                }
                Section("Timings") {
                    ForEach(Array(lines.enumerated()), id: \.offset) { Text($0.element).font(.footnote.monospaced()) }
                }
            }
            .navigationTitle("Spike A")
            .background(HiddenWebView(webView: core.webView).frame(width: 1, height: 1).opacity(0.01))
        }
        .task {
            let t0 = Date()
            await core.start()
            _ = try? await core.call("warmup", "null")
            lines.append(String(format: "engine ready in %.0f ms (since launch %.0f ms)", Metrics.ms(since: t0), Metrics.ms(since: Metrics.processStart())))
            if let mode = UserDefaults.standard.string(forKey: "autorun") {
                await AutoRun(core: core, mode: mode, readyAt: Date()).run()
            }
        }
    }

    private func generate() {
        busy = true
        job = Task {
            defer { busy = false }
            let input = try! String(contentsOf: Bundle.main.resourceURL!.appendingPathComponent("shared/fixture-july.json"), encoding: .utf8)
            let t0 = Date()
            do {
                let r = try await core.call("generate", input)
                let calls = (r["result"] as? [String: Any])?["calls"] ?? "?"
                lines.append(String(format: "generate: %.0f ms wall, %.0f ms in worker, %@ Calls", Metrics.ms(since: t0), r["solveMs"] as? Double ?? 0, "\(calls)"))
            } catch {
                lines.append("generate failed: \(error)")
            }
        }
    }

    private func roundTrip() {
        busy = true
        Task {
            defer { busy = false }
            do {
                let s = try await BackupRoundTrip.run(core: core)
                lines.append("backup round trip saved: \(s["outBytes"] ?? 0) bytes")
            } catch {
                lines.append("backup round trip failed: \(error)")
            }
        }
    }
}
