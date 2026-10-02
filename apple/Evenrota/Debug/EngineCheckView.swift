#if DEBUG
// The debug-only engine check (plan 204): warms the engine up, generates the
// tiny invented Department, and shows the status and times. With
// `-EvenrotaEngineCheck autorun` it runs at once and writes
// Documents/engine-check.json (status, times, scheme log) for
// apple/scripts/no-network.sh.
import SwiftUI

struct EngineCheckView: View {
    let autorun: Bool

    private enum Phase { case notRun, running, passed, failed }

    @State private var host: EngineHost?
    @State private var phase: Phase = .notRun
    @State private var warmupMs: Double?
    @State private var generateMs: Double?
    @State private var calls: Int?
    @State private var resultStatus: String?
    @State private var errorText: String?
    @State private var deniedCount: Int?

    var body: some View {
        List {
            Section {
                Text(.engineCheckIntro)
                    .foregroundStyle(Color("Muted"))
                Button {
                    Task { await run() }
                } label: {
                    Text(.engineCheckRun)
                }
                .disabled(phase == .running)
                .accessibilityIdentifier("engineCheck.run")
            }
            Section {
                LabeledContent {
                    statusText.accessibilityIdentifier("engineCheck.status")
                } label: {
                    Text(.engineCheckStatus)
                }
                if let warmupMs { LabeledContent { duration(warmupMs) } label: { Text(.engineCheckWarmup) } }
                if let generateMs { LabeledContent { duration(generateMs) } label: { Text(.engineCheckGenerate) } }
                if let calls { LabeledContent { Text(calls, format: .number) } label: { Text(.engineCheckCalls) } }
                if let resultStatus { LabeledContent { Text(verbatim: resultStatus) } label: { Text(.engineCheckResult) } }
                if let deniedCount { LabeledContent { Text(deniedCount, format: .number) } label: { Text(.engineCheckDenied) } }
                if let errorText { Text(verbatim: errorText).foregroundStyle(Color("Hard")) }
            }
        }
        .scrollContentBackground(.hidden)
        .background(Color("Canvas"))
        .navigationTitle(Text(.engineCheck))
        .task {
            if autorun && phase == .notRun { await run() }
        }
    }

    @ViewBuilder
    private var statusText: some View {
        switch phase {
        case .notRun: Text(.engineCheckNotRun)
        case .running: Text(.engineCheckRunning)
        case .passed: Text(.engineCheckPassed)
        case .failed: Text(.engineCheckFailed)
        }
    }

    private func duration(_ ms: Double) -> Text {
        Text(Duration.milliseconds(Int64(ms.rounded())), format: .units(allowed: [.seconds, .milliseconds], width: .abbreviated))
    }

    private func run() async {
        phase = .running
        errorText = nil
        var report: [String: Any] = ["autorun": autorun]
        do {
            let engine: EngineHost
            if let host {
                engine = host
            } else {
                engine = await EngineHost.make()
                host = engine
            }
            var started = Date()
            try await engine.warmup()
            warmupMs = Date().timeIntervalSince(started) * 1000
            started = Date()
            let output = try await engine.generate(EngineCheckSample.generateInput)
            generateMs = Date().timeIntervalSince(started) * 1000
            let result = try JSONSerialization.jsonObject(with: output.json) as? [String: Any]
            calls = (result?["calls"] as? [Any])?.count
            resultStatus = result?["status"] as? String
            phase = resultStatus == "optimal" ? .passed : .failed
            report["status"] = resultStatus ?? "?"
            report["calls"] = calls ?? 0
            report["warmupMs"] = warmupMs
            report["generateMs"] = generateMs
            report["workerMs"] = output.workerMilliseconds
        } catch {
            phase = .failed
            errorText = String(describing: error)
            report["error"] = errorText
        }
        if let host {
            let log = await host.schemeLog()
            deniedCount = log.filter { [.navigationDenied, .policyViolation, .notFound].contains($0.kind) }.count
            report["schemeLog"] = log.map { ["kind": $0.kind.rawValue, "url": $0.url, "detail": $0.detail] }
            report["denied"] = log.filter { [.navigationDenied, .policyViolation, .notFound].contains($0.kind) }.map { ["kind": $0.kind.rawValue, "url": $0.url] }
        }
        report["phase"] = phase == .passed ? "passed" : "failed"
        if autorun { Self.write(report) }
    }

    private static func write(_ report: [String: Any]) {
        guard let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first,
              let data = try? JSONSerialization.data(withJSONObject: report, options: [.prettyPrinted, .sortedKeys]) else { return }
        try? data.write(to: documents.appendingPathComponent("engine-check.json"), options: .atomic)
    }
}
#endif
