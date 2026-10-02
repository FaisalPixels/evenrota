// Every load the engine's web view attempted: what the scheme handler served,
// what the policy denied, and what the page reported (resources and
// Content-Security-Policy violations). Gate l reads it: only evenrota-core://
// may appear as allowed.
import Foundation
import Synchronization

nonisolated struct SchemeLogEntry: Sendable, Codable, Equatable {
    enum Kind: String, Sendable, Codable {
        case served, notFound, navigationAllowed, navigationDenied, policyViolation, pageResource, pageMessage
    }

    let kind: Kind
    let url: String
    let detail: String
    let at: Date
}

/// Not main-actor isolated on purpose: WebKit releases it from inside the web
/// view's teardown, and on the iOS 26.0 runtime the main-actor deinit hop
/// (swift_task_deinitOnExecutor) crashed there (plan 204's throttling probe).
nonisolated final class SchemeLog: Sendable {
    private let state = Mutex<[SchemeLogEntry]>([])

    func add(_ kind: SchemeLogEntry.Kind, _ url: String, _ detail: String = "") {
        let entry = SchemeLogEntry(kind: kind, url: url, detail: detail, at: Date())
        state.withLock { entries in
            entries.append(entry)
            if entries.count > 2_000 { entries.removeFirst(entries.count - 2_000) }
        }
    }

    var entries: [SchemeLogEntry] { state.withLock { $0 } }

    /// Entries that were blocked or not found.
    var denied: [SchemeLogEntry] {
        entries.filter { $0.kind == .navigationDenied || $0.kind == .policyViolation || $0.kind == .notFound }
    }
}
