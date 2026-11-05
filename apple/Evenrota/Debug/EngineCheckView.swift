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

    @Environment(DocumentSession.self) private var session
    @Environment(\.scenePhase) private var scenePhase
    @State private var lease = SolveLease.shared
    @State private var host: EngineHost?
    @State private var token: SolveLease.Token?
    @State private var runTask: Task<Void, Never>?
    @State private var cleanupTask: Task<Void, Never>?
    @State private var cancellationRequested = false
    @State private var phase: Phase = .notRun
    @State private var warmupMs: Double?
    @State private var generateMs: Double?
    @State private var calls: Int?
    @State private var errorText: String?

    var body: some View {
        List {
            Section {
                Button {
                    beginRun()
                } label: {
                    Text(.engineCheckRun)
                }
                .disabled(phase == .running || lease.isBusy)
                .accessibilityIdentifier("engineCheck.run")
            } footer: {
                Text(.engineCheckIntro)
                    .foregroundStyle(Color("Muted"))
            }
            .listRowBackground(Color("Surface"))
            if lease.isBusy && phase != .running {
                Text(.engineCheckBusy).foregroundStyle(Color("Muted"))
                    .accessibilityIdentifier("engineCheck.busy")
                    .listRowBackground(Color("Surface"))
            }
            Section {
                LabeledContent {
                    statusText.foregroundStyle(Color("Muted")).accessibilityIdentifier("engineCheck.status")
                } label: {
                    Text(.engineCheckStatus)
                }
                if let warmupMs { LabeledContent { duration(warmupMs).foregroundStyle(Color("Muted")).accessibilityIdentifier("engineCheck.warmup") } label: { Text(.engineCheckWarmup) } }
                if let generateMs { LabeledContent { duration(generateMs).foregroundStyle(Color("Muted")).accessibilityIdentifier("engineCheck.generate") } label: { Text(.engineCheckGenerate) } }
                if let calls { LabeledContent { Text(calls, format: .number).foregroundStyle(Color("Muted")).accessibilityIdentifier("engineCheck.calls") } label: { Text(.engineCheckCalls) } }
                if let errorText { Text(verbatim: errorText).foregroundStyle(Color("Hard")) }
            }
            .listRowBackground(Color("Surface"))
        }
        // Let the final result scroll above the floating tab bar's glass
        // ramp, including at accessibility sizes. Native List's resting
        // bottom margin alone leaves the last value in that wash.
        .safeAreaPadding(.bottom, 40)
        .scrollContentBackground(.hidden)
        .background(Color("Canvas"))
        .navigationTitle(Text(.engineCheck))
        .task {
            if autorun && phase == .notRun { beginRun() }
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background {
                let run = cancelRun()
                Task { await run?.value }
            }
        }
        .onDisappear {
            let run = cancelRun()
            Task { await run?.value }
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

    private func beginRun() {
        guard phase != .running else { return }
        guard let taken = lease.acquire(sessionID: session.id,
                                        document: session.store.fileURL.path(percentEncoded: false),
                                        purpose: .engineCheck) else {
            return
        }
        token = taken
        cancellationRequested = false
        cleanupTask = nil
        phase = .running
        errorText = nil
        runTask = Task { await run(taken) }
    }

    private func run(_ token: SolveLease.Token) async {
        var report: [String: Any] = ["autorun": autorun]
        var succeeded = false
        do {
            let engine: EngineHost
            if let host {
                engine = host
            } else {
                // The app's one engine (plan 205), the same the document store uses.
                engine = await AppEngine.get()
                host = engine
            }
            try check(token)
            var started = Date()
            try await engine.warmup()
            try check(token)
            warmupMs = Date().timeIntervalSince(started) * 1000
            started = Date()
            let budget = try await engine.solveBudget(EngineCheckSample.generateInput)
            try check(token)
            let output = try await engine.generate(EngineCheckSample.generateInput, timeout: budget)
            try check(token)
            generateMs = Date().timeIntervalSince(started) * 1000
            let result = try JSONSerialization.jsonObject(with: output.json) as? [String: Any]
            calls = (result?["calls"] as? [Any])?.count
            let status = result?["status"] as? String ?? "?"
            phase = status == "optimal" ? .passed : .failed
            if phase == .failed { errorText = status }
            report["status"] = status
            report["calls"] = calls ?? 0
            report["warmupMs"] = warmupMs
            report["generateMs"] = generateMs
            report["workerMs"] = output.workerMilliseconds
            succeeded = true
        } catch {
            if cancellationRequested || error is CancellationError {
                phase = .notRun
            } else {
                phase = .failed
                errorText = String(describing: error)
                report["error"] = errorText
            }
        }
        if !succeeded {
            if cleanupTask == nil, let host {
                cleanupTask = Task { await host.cancelSolves() }
            }
        }
        if let host {
            let log = await host.schemeLog()
            report["schemeLog"] = log.map { ["kind": $0.kind.rawValue, "url": $0.url, "detail": $0.detail] }
            report["denied"] = log.filter { [.navigationDenied, .policyViolation, .notFound].contains($0.kind) }.map { ["kind": $0.kind.rawValue, "url": $0.url] }
        }
        await cleanupTask?.value
        report["phase"] = phase == .passed ? "passed" : "failed"
        if autorun && !cancellationRequested { Self.write(report) }
        lease.release(token)
        if self.token == token { self.token = nil }
        runTask = nil
        cleanupTask = nil
        cancellationRequested = false
    }

    private func check(_ token: SolveLease.Token) throws {
        if cancellationRequested || Task.isCancelled || !lease.holds(token) { throw CancellationError() }
    }

    private func cancelRun() -> Task<Void, Never>? {
        guard let runTask else { return nil }
        cancellationRequested = true
        runTask.cancel()
        if cleanupTask == nil, let host {
            cleanupTask = Task { await host.cancelSolves() }
        }
        return runTask
    }

    private static func write(_ report: [String: Any]) {
        guard let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first,
              let data = try? JSONSerialization.data(withJSONObject: report, options: [.prettyPrinted, .sortedKeys]) else { return }
        try? data.write(to: documents.appendingPathComponent("engine-check.json"), options: .atomic)
    }
}
#endif
