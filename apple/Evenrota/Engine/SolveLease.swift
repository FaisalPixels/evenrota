// The one solve the app runs at a time (the web's single running generate,
// apps/web/src/features/rota/generationJobs.ts): a global lock held by one
// job, so a Generate, a What Would It Take and the debug engine check can
// never solve at the same time.
//
// The lock lives outside EngineHost: the host's lanes decide which result is
// still wanted, this decides who may ask at all. `acquire` never waits: a
// screen that cannot have it says so instead of queueing, and the owner is
// published so the UI can disable its own Run.
import Foundation
import Observation

@MainActor
@Observable
final class SolveLease {
    /// What the holder is solving for.
    enum Purpose: String, Sendable {
        case generation
        case explanation
        case comparison
        case engineCheck
    }

    /// Who holds the lease. Immutable: a job's identity never changes, so a
    /// stale job can be told apart from the one running now.
    struct Owner: Equatable, Sendable, Identifiable {
        /// This job, once.
        let jobID: UUID
        /// The window (DocumentSession) the job belongs to.
        let sessionID: UUID
        /// The document the job works on (its store file).
        let document: String
        let purpose: Purpose
        /// The department and month, when the purpose has one.
        let departmentId: String?
        let month: String?

        var id: UUID { jobID }
    }

    /// Proof of ownership. Only the exact token that took the lease frees it.
    struct Token: Equatable, Sendable {
        let owner: Owner
    }

    /// The app's one lease.
    static let shared = SolveLease()

    private(set) var owner: Owner?

    /// True while any job holds the lease, for Run buttons.
    var isBusy: Bool { owner != nil }

    /// Takes the lease when nothing holds it, without waiting. Returns nil
    /// while another job holds it.
    func acquire(jobID: UUID = UUID(), sessionID: UUID, document: String, purpose: Purpose,
                 departmentId: String? = nil, month: String? = nil) -> Token? {
        guard owner == nil else { return nil }
        let taken = Owner(jobID: jobID, sessionID: sessionID, document: document, purpose: purpose,
                          departmentId: departmentId, month: month)
        owner = taken
        return Token(owner: taken)
    }

    /// True while this exact token still holds the lease.
    func holds(_ token: Token) -> Bool { owner == token.owner }

    /// Frees the lease, only for the token that took it: a cancelled job's
    /// late clean-up can never unlock a newer owner. Returns whether it did.
    @discardableResult
    func release(_ token: Token) -> Bool {
        guard owner == token.owner else { return false }
        owner = nil
        return true
    }
}
