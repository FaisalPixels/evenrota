// Plan 204 worst-seed parity test, plus the opt-in real-iPhone owner gate.
// The historical parity method skips time-limit results. The owner-gate
// method fails them and attaches stage times, solver heap and host footprint.
import CryptoKit
import Darwin
import UIKit
import XCTest
@testable import Evenrota

final class WorstSeedTests: XCTestCase {
    /// DECISIONS §§38/47: deliberately separate from the historical parity test.
    /// No skip on time-limit. No runtime cost in the normal simulator suite.
    @MainActor func testRealIphoneMeasurement() async throws {
        guard ProcessInfo.processInfo.environment["EVENROTA_IPHONE_MEASURE"] == "1" else {
            throw XCTSkip("opt-in: apple/scripts/test.sh --real-device (or --measure for a queued simulator smoke)")
        }
        // Ten seeds take minutes: an auto-locking phone would suspend the app
        // and its solve worker mid-run. Keep it awake, and restore it after.
        let wasIdleTimerDisabled = UIApplication.shared.isIdleTimerDisabled
        UIApplication.shared.isIdleTimerDisabled = true
        defer { UIApplication.shared.isIdleTimerDisabled = wasIdleTimerDisabled }
        let seeds = Array(1...10) // plan 204, including historical worst seed 9
        let expectedStages = ["cover", "strict", "soft"]
        var rows: [[String: Any]] = []
        var failures: [String] = []
        var metadata: [String: Any] = [
            "schemaVersion": 2, "measuredAt": ISO8601DateFormatter().string(from: Date()),
            "month": "2026-07", "seeds": seeds, "stageTimeLimitSeconds": 20,
            "device": UIDevice.current.model, "modelIdentifier": hardwareModel(),
            "osVersion": UIDevice.current.systemVersion,
            "revision": ProcessInfo.processInfo.environment["EVENROTA_MEASURE_REVISION"] ?? "unknown",
            "stageTiming": "solver wall clock from StageReport.seconds, excludes LP serialization and worker transport",
            "memoryScope": "host app footprint: lifetime peak; solverMemory: wasm linear memory (solver heap) in WebContent",
            "memoryLimitation": "Wasm linear memory is capacity, not resident/live bytes or total WebContent footprint. Host app footprint excludes WebContent. Use optional Instruments capture for app plus WebContent physical memory.",
        ]
        #if targetEnvironment(simulator)
        metadata["destination"] = "simulator"
        #else
        metadata["destination"] = "physical-device"
        #endif
        // Defer keeps partial evidence even on warmup/bridge/JSON errors.
        defer {
            metadata["rows"] = rows
            metadata["failures"] = failures
            metadata["passed"] = failures.isEmpty && rows.count == seeds.count
            metadata["hostAppFootprint"] = processMemory()
            let solverPeaks = rows.compactMap { ($0["solverMemory"] as? [String: Any])?["maxSeenBytes"] as? Double }
            metadata["wasmLinearMemoryMaxSeenBytes"] = (solverPeaks.max() as Any?) ?? NSNull()
            let lines = rows.map { row in
                let stages = (row["stages"] as? [[String: Any]] ?? []).map {
                    "\($0["stage"] ?? "?") \($0["status"] ?? "?") \($0["wallMs"] ?? "unavailable") ms"
                }.joined(separator: "; ")
                let peakBytes = (row["hostAppFootprint"] as? [String: Any])?["peakBytes"] as? NSNumber
                let peak = peakBytes.map { String(format: "%.1f MiB", $0.doubleValue / 1_048_576) } ?? "unavailable"
                let solver = row["solverMemory"] as? [String: Any] ?? [:]
                let wasmStages = (solver["stages"] as? [[String: Any]] ?? []).map {
                    "\($0["stage"] ?? "?") \(memoryMiB($0["beforeBytes"])) to \(memoryMiB($0["afterBytes"]))"
                }.joined(separator: "; ")
                let jsHeap = solver["jsHeapMaxSeenBytes"] as? NSNumber
                let jsText = jsHeap.map { "JS heap max sampled \(memoryMiB($0)) (not a true peak)" } ?? "JS heap unavailable in this worker"
                return "seed \(row["seed"] ?? "?"): \(stages); generate \(row["wallMs"] ?? "?") ms; wasm linear memory (solver heap): \(wasmStages), max \(memoryMiB(solver["maxSeenBytes"])); \(jsText); host app footprint lifetime peak \(peak)"
            }
            let summary = (["Evenrota DMC July: \(metadata["passed"] as? Bool == true ? "PASS" : "FAIL")",
                            "\(hardwareModel()), iOS \(UIDevice.current.systemVersion)",
                            "Stage times: solver wall clock. Default 20 s limit unchanged.",
                            "Wasm linear memory (solver heap), max across seeds: \(memoryMiB(metadata["wasmLinearMemoryMaxSeenBytes"]))",
                            metadata["memoryScope"] as? String ?? ""] + lines + failures).joined(separator: "\n") + "\n"
            do {
                let data = try JSONSerialization.data(withJSONObject: metadata, options: [.prettyPrinted, .sortedKeys])
                let json = XCTAttachment(data: data, uniformTypeIdentifier: "public.json")
                json.name = "real-iphone.json"
                json.lifetime = .keepAlways
                add(json)
                let human = XCTAttachment(string: summary)
                human.name = "real-iphone-summary.txt"
                human.lifetime = .keepAlways
                add(human)
                print(summary)
            } catch { XCTFail("Could not attach measurement results: \(error)") }
        }
        do {
            let fixture = try Fixture.data("fixture-july.json")
            metadata["fixtureSha256"] = sha256(fixture)
            let core = try XCTUnwrap(Bundle.main.url(forResource: "core", withExtension: "js", subdirectory: "core"))
            metadata["coreSha256"] = sha256(try Data(contentsOf: core))
            let host = await SharedEngine.get()
            let warmupStarted = ProcessInfo.processInfo.systemUptime
            try await host.warmup()
            metadata["warmupWallMs"] = (ProcessInfo.processInfo.systemUptime - warmupStarted) * 1000
            for seed in seeds {
                var measurementInput = try XCTUnwrap(JSONSerialization.jsonObject(with: try Fixture.july(seed: seed)) as? [String: Any])
                measurementInput["measureSolverMemory"] = true
                let input = try JSONSerialization.data(withJSONObject: measurementInput)
                let started = ProcessInfo.processInfo.systemUptime
                var row: [String: Any] = ["seed": seed, "thermalStateBefore": ProcessInfo.processInfo.thermalState.rawValue]
                do {
                    let output = try await host.generate(input)
                    row["wallMs"] = (ProcessInfo.processInfo.systemUptime - started) * 1000
                    row["workerMs"] = output.workerMilliseconds
                    let result = try jsonObject(output)
                    let reports = try XCTUnwrap(result["stages"] as? [[String: Any]])
                    row["status"] = result["status"] ?? "failed"
                    row["stages"] = expectedStages.map { name -> [String: Any] in
                        let stage = reports.first { $0["stage"] as? String == name }
                        let raw = stage?["status"] as? String ?? "missing"
                        let status = ["optimal", "time-limit"].contains(raw) ? raw : "failed"
                        if status != "optimal" {
                            let message = "seed \(seed), stage \(name): \(status) (engine: \(raw)); expected optimal"
                            failures.append(message)
                            XCTFail(message)
                        }
                        let seconds = stage?["seconds"] as? Double
                        if seconds == nil || seconds!.isFinite == false || seconds! < 0 {
                            let message = "seed \(seed), stage \(name): missing/invalid wall time"
                            failures.append(message)
                            XCTFail(message)
                        }
                        return ["stage": name, "status": status, "engineStatus": raw,
                                "wallMs": (seconds.map { $0 * 1000 } as Any?) ?? NSNull()]
                    }
                    if result["status"] as? String != "optimal" {
                        let message = "seed \(seed): generate status \(result["status"] ?? "missing"); expected optimal"
                        failures.append(message)
                        XCTFail(message)
                    }
                    let solverMemory = try XCTUnwrap(result["solverMemory"] as? [String: Any], "seed \(seed): wasm linear memory missing")
                    row["solverMemory"] = solverMemory
                    let samples = solverMemory["stages"] as? [[String: Any]] ?? []
                    for name in expectedStages {
                        let sample = samples.first { $0["stage"] as? String == name }
                        let before = sample?["beforeBytes"] as? Double ?? 0
                        let after = sample?["afterBytes"] as? Double ?? 0
                        let peak = sample?["peakBytes"] as? Double ?? 0
                        if before <= 0 || after < before || peak != max(before, after) {
                            let message = "seed \(seed), stage \(name): wasm linear memory sample missing/invalid"
                            failures.append(message)
                            XCTFail(message)
                        }
                    }
                    let peak = solverMemory["maxSeenBytes"] as? Double ?? 0
                    if peak <= 0 || peak != samples.compactMap({ $0["peakBytes"] as? Double }).max() {
                        let message = "seed \(seed): wasm linear memory maximum missing/invalid"
                        failures.append(message)
                        XCTFail(message)
                    }
                    row["strictCost"] = result["strictCost"] ?? NSNull()
                    row["softCost"] = result["softCost"] ?? NSNull()
                    row["calls"] = (result["calls"] as? [Any])?.count ?? 0
                    row["callsSha256"] = sha256(Data(try await host.canonicalResult(output.json).utf8))
                } catch {
                    let message = "seed \(seed), stages cover/strict/soft: generate or bridge failed: \(error)"
                    failures.append(message)
                    row["status"] = "failed"
                    row["error"] = message
                    row["wallMs"] = (ProcessInfo.processInfo.systemUptime - started) * 1000
                    row["stages"] = expectedStages.map { ["stage": $0, "status": "failed", "engineStatus": "unavailable", "wallMs": NSNull()] as [String: Any] }
                    XCTFail(message)
                }
                let memory = processMemory()
                row["hostAppFootprint"] = memory
                if memory["metric"] as? String == "unavailable" {
                    let message = "seed \(seed): host app footprint peak unavailable"
                    failures.append(message)
                    XCTFail(message)
                }
                row["thermalStateAfter"] = ProcessInfo.processInfo.thermalState.rawValue
                rows.append(row)
                // A non-optimal result is a STOP, never retry around the gate.
                if !failures.isEmpty { break }
            }
        } catch {
            failures.append("measurement setup/warmup failed: \(error)")
            XCTFail(failures.last!)
        }
    }

    @MainActor func testSeeds1To10() async throws {
        let host = await SharedEngine.get()
        try await host.warmup()
        var rows: [[String: Any]] = []
        var notReproducible: [String] = []
        for seed in 1...10 {
            let started = Date()
            let output = try await host.generate(try Fixture.july(seed: seed))
            let wallMs = Date().timeIntervalSince(started) * 1000
            let result = try jsonObject(output)
            let stages = try XCTUnwrap(result["stages"] as? [[String: Any]])
            XCTAssertNotEqual(result["status"] as? String, "failed", "seed \(seed) failed")
            let canonical = try await host.canonicalResult(output.json)
            let hash = SHA256.hash(data: Data(canonical.utf8)).map { String(format: "%02x", $0) }.joined()
            let allOptimal = stages.allSatisfy { $0["status"] as? String == "optimal" }
            if !allOptimal { notReproducible.append("seed \(seed)") }
            rows.append([
                "seed": seed,
                "wallMs": wallMs.rounded(),
                "workerMs": output.workerMilliseconds.rounded(),
                "status": result["status"] ?? "?",
                "stages": stages.map { ["stage": $0["stage"] ?? "?", "status": $0["status"] ?? "?", "seconds": $0["seconds"] ?? 0] },
                "strictCost": result["strictCost"] ?? -1,
                "softCost": result["softCost"] ?? -1,
                "callsSha256": hash,
            ])
        }
        TestResults.record("worst-seed", ["rows": rows, "notReproducible": notReproducible])
        if !notReproducible.isEmpty {
            throw XCTSkip("not reproducible on this device (a stage hit the time limit): \(notReproducible.joined(separator: ", "))")
        }
    }
}

private func sha256(_ data: Data) -> String {
    SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
}

private func hardwareModel() -> String {
    var system = utsname()
    uname(&system)
    return withUnsafeBytes(of: &system.machine) { bytes in
        String(decoding: bytes.prefix { $0 != 0 }, as: UTF8.self)
    }
}

/// Kernel high-water ledger, not an end-of-solve sample pretending to be peak.
/// A hosted XCTest runs in the app process; WKWebView workers run elsewhere.
private func processMemory() -> [String: Any] {
    var info = task_vm_info_data_t()
    let capacity = MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<integer_t>.size
    var count = mach_msg_type_number_t(capacity)
    let status = withUnsafeMutablePointer(to: &info) { pointer in
        pointer.withMemoryRebound(to: integer_t.self, capacity: capacity) {
            task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count)
        }
    }
    // The SDK's TASK_VM_INFO_REV*_COUNT C expression macros are not imported
    // into Swift. Check the returned byte count against the field's actual end.
    let peakEnd = MemoryLayout<task_vm_info_data_t>.offset(of: \.ledger_phys_footprint_peak)! + MemoryLayout<Int64>.size
    if status == KERN_SUCCESS && Int(count) * MemoryLayout<integer_t>.size >= peakEnd && info.ledger_phys_footprint_peak > 0 {
        return ["metric": "task_info.ledger_phys_footprint_peak", "peakBytes": info.ledger_phys_footprint_peak,
                "currentPhysFootprintBytes": info.phys_footprint, "scope": "host process since launch"]
    }
    var usage = rusage()
    if getrusage(RUSAGE_SELF, &usage) == 0 && usage.ru_maxrss > 0 {
        return ["metric": "getrusage.ru_maxrss", "peakBytes": usage.ru_maxrss,
                "scope": "host process since launch", "taskInfoStatus": status]
    }
    return ["metric": "unavailable", "peakBytes": NSNull(), "taskInfoStatus": status]
}

private func memoryMiB(_ value: Any?) -> String {
    guard let bytes = value as? NSNumber else { return "unavailable" }
    return String(format: "%.1f MiB", bytes.doubleValue / 1_048_576)
}
