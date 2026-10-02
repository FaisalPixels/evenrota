// Option A's measurement harness, driven by launch arguments:
//   xcrun simctl launch <device> app.evenrota.spike.a -autorun measure -runLabel 3
//   xcrun simctl launch <device> app.evenrota.spike.a -autorun full
// Writes results-<label>.json (and the canonical outputs) into Documents, then exits.
import Foundation

struct AutoRun {
    let core: CoreEngine
    let mode: String
    let readyAt: Date

    func resource(_ name: String) -> String {
        try! String(contentsOf: Bundle.main.resourceURL!.appendingPathComponent("shared/\(name)"), encoding: .utf8)
    }

    func timedGenerate(_ input: String) async throws -> (wallMs: Double, solveMs: Double, canonical: String) {
        let t0 = Date()
        let r = try await core.call("generate", input)
        return (Metrics.ms(since: t0), r["solveMs"] as? Double ?? -1, r["canonical"] as? String ?? "")
    }

    func run() async {
        let label = UserDefaults.standard.string(forKey: "runLabel") ?? mode
        var out: [String: Any] = ["option": "A", "mode": mode, "label": label]
        let start = Metrics.processStart()
        out["startupToReadyMs"] = readyAt.timeIntervalSince(start) * 1000
        out["secureContext"] = core.secureContext ?? NSNull()
        let sampler = PeakSampler()
        sampler.start()
        SpikeLog.writeText("solving", to: "phase-\(label).txt")
        do {
            let july = resource("fixture-july.json")
            let cold = try await timedGenerate(july)
            out["coldWallMs"] = cold.wallMs
            out["coldSolveMs"] = cold.solveMs
            SpikeLog.writeText(cold.canonical, to: "A-none.json")
            var warm: [[String: Double]] = []
            let warmRuns = mode == "measure" ? 1 : 0
            for _ in 0..<warmRuns {
                let w = try await timedGenerate(july)
                warm.append(["wallMs": w.wallMs, "solveMs": w.solveMs])
                if w.canonical != cold.canonical { out["warmDiffers"] = true }
            }
            out["warm"] = warm
            if mode == "full" {
                var seeded = try JSONSerialization.jsonObject(with: Data(july.utf8)) as! [String: Any]
                seeded["options"] = ["seed": 1]
                let seededText = String(decoding: try JSONSerialization.data(withJSONObject: seeded), as: UTF8.self)
                let s1 = try await timedGenerate(seededText)
                SpikeLog.writeText(s1.canonical, to: "A-1.json")
                out["seed1WallMs"] = s1.wallMs

                // Gate b: Arabic input, through Swift → JS → worker → JS → Swift.
                let arabic = resource("fixture-july-arabic.json")
                let echo = try await core.call("echo", arabic)
                let echoed = try await core.js("return JSON.stringify(\(arabic.trimmingCharacters(in: .whitespacesAndNewlines)), null, 1) + '\\n';") as? String
                out["arabicEchoByteEqual"] = (echoed == arabic)
                out["arabicEchoName"] = ((echo["result"] as? [String: Any]).flatMap { ($0["department"] as? [String: Any])?["doctors"] as? [[String: Any]] }?.last?["name"] as? String) ?? ""
                let ar = try await timedGenerate(arabic)
                SpikeLog.writeText(ar.canonical, to: "A-arabic-none.json")

                out["backup"] = try await BackupRoundTrip.run(core: core)

                let grid = [["Date", "Consultant", "Senior"], ["1/7/2026", "Test Alpha", "Test Beta"], ["2/7/2026", "Test Gamma", "Test Delta"]]
                let gridText = String(decoding: try JSONSerialization.data(withJSONObject: grid), as: UTF8.self)
                do {
                    let parsed = try await core.call("parseRotaGrid", gridText)
                    out["parseRotaGrid"] = ["ok": true, "keys": ((parsed["result"] as? [String: Any])?.keys.sorted()) ?? []]
                } catch {
                    out["parseRotaGrid"] = ["ok": false, "error": "\(error)"]
                }

                // Cancel: start the slower seeded solve, cancel it, then solve again on the fresh worker.
                let pending = Task { () throws -> Bool in _ = try await core.call("generate", seededText); return true }
                try await Task.sleep(for: .milliseconds(500))
                let tc = Date()
                await core.cancel()
                do { _ = try await pending.value; out["cancel"] = "not cancelled" } catch { out["cancel"] = "\(error)" }
                out["cancelToRejectMs"] = Metrics.ms(since: tc)
                let after = try await timedGenerate(july)
                out["afterCancelSameCalls"] = (after.canonical == cold.canonical)
                out["afterCancelWallMs"] = after.wallMs

                out["probeBlocked"] = (try? await core.js("return await window.core.probeBlocked();")) as? String ?? "?"
                out["pageResources"] = (try? await core.js("return window.core.resources();")) ?? []
            }
        } catch {
            out["error"] = "\(error)"
        }
        out["peakAppFootprintBytes"] = sampler.stop()
        out["log"] = SpikeLog.shared.events
        SpikeLog.write(out, to: "results-\(label).json")
        SpikeLog.writeText("done", to: "phase-\(label).txt")
        try? await Task.sleep(for: .milliseconds(300))
        exit(0)
    }
}
