// Plan 203 spike: in-process measurements (memory footprint, process start time).
import Darwin
import Foundation

enum Metrics {
    /// The process's physical footprint in bytes: the number `footprint` and Xcode's memory gauge report.
    static func physFootprint() -> UInt64 {
        var info = task_vm_info_data_t()
        var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
        let kr = withUnsafeMutablePointer(to: &info) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
                task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count)
            }
        }
        return kr == KERN_SUCCESS ? info.phys_footprint : 0
    }

    /// When the kernel started this process.
    static func processStart() -> Date {
        var kinfo = kinfo_proc()
        var size = MemoryLayout<kinfo_proc>.stride
        var mib: [Int32] = [CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()]
        sysctl(&mib, u_int(mib.count), &kinfo, &size, nil, 0)
        let tv = kinfo.kp_proc.p_un.__p_starttime
        return Date(timeIntervalSince1970: Double(tv.tv_sec) + Double(tv.tv_usec) / 1_000_000)
    }

    static func ms(since date: Date) -> Double { Date().timeIntervalSince(date) * 1000 }
}

/// Samples this process's footprint every 50 ms and keeps the peak.
final class PeakSampler {
    private(set) var peak: UInt64 = 0
    private var timer: Timer?

    func start() {
        peak = Metrics.physFootprint()
        timer = Timer.scheduledTimer(withTimeInterval: 0.05, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self else { return }
                self.peak = max(self.peak, Metrics.physFootprint())
            }
        }
    }

    func stop() -> UInt64 {
        timer?.invalidate()
        timer = nil
        peak = max(peak, Metrics.physFootprint())
        return peak
    }
}
