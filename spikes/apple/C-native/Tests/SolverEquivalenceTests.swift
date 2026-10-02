// Plan 203 option C: a solver-equivalence probe only (no engine port).
// Each stage's LP text, exactly as the TypeScript engine handed it to HiGHS
// (step 1), is solved by native HiGHS 1.15.1 with the same options as
// solver.ts, and compared with the wasm solve of the same text: status,
// objective, and the full primal vector. Also times the solves and samples
// the process's peak memory footprint.
import CHiGHS
import Darwin
import Foundation
import XCTest

final class SolverEquivalenceTests: XCTestCase {
    static let spike = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    static let lpDir = spike.appendingPathComponent(".build-out/lp")

    struct Native {
        var status: Int
        var objective: Double
        var primal: [String: Double]
        var seconds: Double
    }

    func solve(_ lpPath: String, options: [String: Any], threads: Int?) -> Native {
        let h = Highs_create()!
        defer { Highs_destroy(h) }
        _ = Highs_setBoolOptionValue(h, "output_flag", 0)
        XCTAssertEqual(Highs_readModel(h, lpPath), 0, "read \(lpPath)")
        if let t = options["time_limit"] as? Double { _ = Highs_setDoubleOptionValue(h, "time_limit", t) }
        if let g = options["mip_rel_gap"] as? Double { _ = Highs_setDoubleOptionValue(h, "mip_rel_gap", g) }
        if let threads { _ = Highs_setIntOptionValue(h, "threads", HighsInt(threads)) }
        let t0 = Date()
        _ = Highs_run(h)
        let seconds = Date().timeIntervalSince(t0)
        let n = Int(Highs_getNumCol(h))
        var values = [Double](repeating: 0, count: n)
        _ = Highs_getSolution(h, &values, nil, nil, nil)
        var primal: [String: Double] = [:]
        var buf = [CChar](repeating: 0, count: 256)
        for c in 0..<n {
            _ = Highs_getColName(h, HighsInt(c), &buf)
            primal[String(decoding: buf.prefix { $0 != 0 }.map { UInt8(bitPattern: $0) }, as: UTF8.self)] = values[c]
        }
        return Native(status: Int(Highs_getModelStatus(h)), objective: Highs_getObjectiveValue(h), primal: primal, seconds: seconds)
    }

    static func footprint() -> UInt64 {
        var info = task_vm_info_data_t()
        var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
        let kr = withUnsafeMutablePointer(to: &info) { $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count) } }
        return kr == KERN_SUCCESS ? info.phys_footprint : 0
    }

    func testNativeHiGHSMatchesWasmPerStage() throws {
        let device = ProcessInfo.processInfo.environment["SIMULATOR_DEVICE_NAME"] ?? "unknown"
        let runs = Int(ProcessInfo.processInfo.environment["SPIKE_RUNS"] ?? "") ?? 5
        let threads = Int(ProcessInfo.processInfo.environment["SPIKE_THREADS"] ?? "")
        var version = Highs_version().map { String(cString: $0) } ?? "?"
        version += " (" + (Highs_githash().map { String(cString: $0) } ?? "?") + ")"

        // Peak footprint, sampled every 20 ms on a background queue.
        let lock = NSLock()
        var peak = Self.footprint()
        let baseline = peak
        let timer = DispatchSource.makeTimerSource(queue: .global())
        timer.schedule(deadline: .now(), repeating: .milliseconds(20))
        timer.setEventHandler { let f = Self.footprint(); lock.lock(); peak = max(peak, f); lock.unlock() }
        timer.resume()

        var report: [[String: Any]] = []
        var allEqual = true
        for name in ["none-cover", "none-strict", "none-soft", "1-cover", "1-strict", "1-soft"] {
            let lp = Self.lpDir.appendingPathComponent("lp-\(name).lp").path
            let wasmData = try Data(contentsOf: Self.lpDir.appendingPathComponent("wasm-\(name).json"))
            let wasm = try JSONSerialization.jsonObject(with: wasmData) as! [String: Any]
            let options = wasm["options"] as! [String: Any]
            let wasmPrimal = wasm["primal"] as! [String: Double]
            let wasmObjective = wasm["objective"] as! Double
            var times: [Double] = []
            var row: [String: Any] = ["stage": name, "wasmStatus": wasm["status"]!, "wasmObjective": wasmObjective, "wasmSeconds": wasm["seconds"]!]
            for run in 0..<runs {
                let n = solve(lp, options: options, threads: threads)
                times.append(n.seconds)
                let same = wasmPrimal.count == n.primal.count && wasmPrimal.allSatisfy { n.primal[$0.key] == $0.value }
                let maxDiff = wasmPrimal.map { abs((n.primal[$0.key] ?? .nan) - $0.value) }.max() ?? .nan
                let differing = wasmPrimal.filter { n.primal[$0.key] != $0.value }.count
                if run == 0 {
                    row["nativeStatus"] = n.status == 7 ? "Optimal" : "status \(n.status)"
                    row["nativeObjective"] = n.objective
                    row["objectiveExact"] = n.objective == wasmObjective
                    row["objectiveWithin1e-9"] = abs(n.objective - wasmObjective) <= 1e-9 * max(1, abs(wasmObjective))
                    row["primalColumns"] = n.primal.count
                    row["primalExactlyEqual"] = same
                    row["primalDiffering"] = differing
                    row["primalMaxAbsDiff"] = maxDiff
                }
                if !same || n.status != 7 { allEqual = false }
            }
            row["secondsRuns"] = times
            report.append(row)
        }
        timer.cancel()
        lock.lock(); let peakNow = peak; lock.unlock()
        let out: [String: Any] = ["device": device, "highs": version, "threadsOption": threads.map { $0 as Any } ?? "default",
                                  "baselineFootprintBytes": baseline, "peakFootprintBytes": peakNow, "stages": report]
        let dir = Self.spike.appendingPathComponent(".build-out/results/C")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let label = (ProcessInfo.processInfo.environment["SPIKE_LABEL"] ?? device).replacingOccurrences(of: " ", with: "_")
        try JSONSerialization.data(withJSONObject: out, options: [.prettyPrinted, .sortedKeys]).write(to: dir.appendingPathComponent("\(label).json"))
        XCTAssertTrue(allEqual, "native HiGHS differs from wasm on at least one stage; see results/C/\(label).json")
    }
}
