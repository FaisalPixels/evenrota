// Every load the engine's web view attempted: what the scheme handler served,
// what the policy denied, and what the page reported (resources and
// Content-Security-Policy violations). Gate l reads it: only evenrota-core://
// may appear as allowed.
import Foundation

nonisolated struct SchemeLogEntry: Sendable, Codable, Equatable {
    enum Kind: String, Sendable, Codable {
        case served, notFound, navigationAllowed, navigationDenied, policyViolation, pageResource, pageMessage
    }

    let kind: Kind
    let url: String
    let detail: String
    let at: Date
}

@MainActor
final class SchemeLog {
    private(set) var entries: [SchemeLogEntry] = []

    func add(_ kind: SchemeLogEntry.Kind, _ url: String, _ detail: String = "") {
        entries.append(SchemeLogEntry(kind: kind, url: url, detail: detail, at: Date()))
        if entries.count > 2_000 { entries.removeFirst(entries.count - 2_000) }
    }

    /// Entries that were blocked or that name a scheme other than the core's.
    var denied: [SchemeLogEntry] {
        entries.filter { $0.kind == .navigationDenied || $0.kind == .policyViolation || $0.kind == .notFound }
    }
}
