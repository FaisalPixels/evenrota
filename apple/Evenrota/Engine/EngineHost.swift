// EngineHost: the only way the Apple app reaches the scheduling engine
// (plan 204; ADR 0002, option A). It mirrors the web's getEngine() client.
//
//   - Every request carries an id and travels as a Codable wrapper around raw
//     JSON (`Data` in, `Data` out). Department data is never decoded here.
//   - Solves run in a fresh Web Worker each (hygiene); cancelSolves() and
//     Swift task cancellation terminate the worker and fail the request.
//   - Lanes: a newer request on the same lane makes the older one stale, and
//     a stale result is dropped (EngineError.superseded) when it arrives.
//   - If WebKit's content process ends, the web view is rebuilt; requests
//     that were running fail with EngineError.restarted, and the next works.
import Foundation

actor EngineHost {
    /// A stream of requests where only the newest result matters, for example
    /// "generate this month" while the Scheduler keeps editing.
    enum Lane: Hashable, Sendable {
        case solve
        case named(String)
    }

    /// Where the web view is kept. Plan 204's throttling probe (10 seeded solves per
    /// placement on the iPhone SE, iOS 26 and 27) gave the key window at alpha 0 the
    /// lowest median on both and no outlier after the first solve; see plans/reports/204.md.
    static let defaultPlacement: EngineWebView.Placement = .keyWindow(alpha: 0)

    private let web: EngineWebView
    /// How long a non-solve request waits for the core (plan 206 finding F3).
    /// Tests shorten it; the app never changes it.
    nonisolated(unsafe) static var nonSolveTimeout: Duration = .seconds(30)
    private var nextId = 1
    private var current: [Lane: Int] = [:]
    /// Results that arrived for a request that was no longer current.
    private(set) var droppedResults = 0

    private init(web: EngineWebView) {
        self.web = web
    }

    /// Creates the engine. The core loads on the first request (or `warmup()`).
    static func make(placement: EngineWebView.Placement = defaultPlacement) async -> EngineHost {
        let web = await EngineWebView(placement: placement)
        return EngineHost(web: web)
    }

    // MARK: The engine's API (inputs and outputs are the engine's JSON)

    /// Loads the solver's WebAssembly into the next solve's worker.
    func warmup() async throws {
        _ = try await request(.warmup, json: Data("null".utf8))
    }

    /// `input` is a GenerateInput; the result is a GenerateResult.
    func generate(_ input: Data, lane: Lane? = nil, timeout: Duration? = nil) async throws -> EngineOutput {
        try await request(.generate, json: input, lane: lane, timeout: timeout)
    }

    /// `input` is a ValidateInput; the result is a ValidationResult.
    func validateRota(_ input: Data, lane: Lane? = nil) async throws -> EngineOutput {
        try await request(.validateRota, json: input, lane: lane)
    }

    /// The cost of filling one empty Slot. `input` is a GenerateInput, `current` a Call array.
    func whatWouldItTake(_ input: Data, current: Data, date: String, slotId: String, lane: Lane? = nil, timeout: Duration? = nil) async throws -> EngineOutput {
        let payload = RawJSON.object([("input", .raw(input)), ("current", .raw(current)), ("date", .string(date)), ("slotId", .string(slotId))])
        return try await request(.whatWouldItTake, json: payload, lane: lane, timeout: timeout)
    }

    /// Who could take one Slot. `input` is a ValidateInput.
    func slotCandidates(_ input: Data, date: String, slotId: String, lane: Lane? = nil) async throws -> EngineOutput {
        let payload = RawJSON.object([("input", .raw(input)), ("date", .string(date)), ("slotId", .string(slotId))])
        return try await request(.slotCandidates, json: payload, lane: lane)
    }

    /// Set-up mistakes in plain words. `department` is a Department.
    func checkDepartment(_ department: Data) async throws -> EngineOutput {
        try await request(.checkDepartment, json: department)
    }

    /// The web's backup migrate(): `state` is an AppState document of any schema version.
    func migrate(_ state: Data) async throws -> EngineOutput {
        try await request(.migrate, json: state)
    }

    /// The web's rota-import parser. `grid` is an array of rows of cell text.
    func parseRotaGrid(_ grid: Data) async throws -> EngineOutput {
        try await request(.parseRotaGrid, json: RawJSON.object([("grid", .raw(grid))]))
    }

    /// The comparison form of a GenerateResult (Calls sorted, costs, stage statuses), as text.
    func canonicalResult(_ result: Data) async throws -> String {
        let output = try await request(.canonicalResult, json: result)
        guard let text = try? JSONDecoder().decode(String.self, from: output.json) else {
            throw EngineError.badReply("canonicalResult did not return text")
        }
        return text
    }

    /// The web's watchdog policy, evaluated in the shared TypeScript core.
    func solveBudget(_ input: Data) async throws -> Duration {
        let output = try await request(.solveBudget, json: input)
        let milliseconds = try JSONDecoder().decode(Double.self, from: output.json)
        guard milliseconds.isFinite, milliseconds > 0 else {
            throw EngineError.badReply("Invalid solve budget")
        }
        return .milliseconds(milliseconds)
    }

    /// Stops every running solve: their workers are terminated and their requests fail with `.cancelled`.
    func cancelSolves() async {
        await web.cancel(ids: nil)
    }

    // MARK: Requests

    /// Sends one request. Every typed method above goes through here.
    /// Non-solve requests (table reading, setup operations) fail with
    /// `.timedOut` after `nonSolveTimeout`, so a wedged core cannot leave a
    /// screen working forever; solves run as long as they take.
    func request(_ kind: EngineKind, json payload: Data, lane: Lane? = nil, timeout: Duration? = nil) async throws -> EngineOutput {
        let id = nextId
        nextId += 1
        if let lane { current[lane] = id }
        let request = EngineRequest(id: id, kind: kind, payload: String(decoding: payload, as: UTF8.self))
        let requestText = String(decoding: try JSONEncoder().encode(request), as: UTF8.self)
        let replyText: String
        if let budget = timeout ?? (kind.solves ? nil : Self.nonSolveTimeout) {
            replyText = try await withTimeout(budget) { try await self.send(requestText, id: id) } onTimeout: {
                await self.web.cancel(ids: [id])
            }
        } else {
            replyText = try await send(requestText, id: id)
        }
        let reply: EngineReply
        do {
            reply = try JSONDecoder().decode(EngineReply.self, from: Data(replyText.utf8))
        } catch {
            throw EngineError.badReply(String(describing: error))
        }
        guard reply.id == id else { throw EngineError.badReply("reply \(reply.id) for request \(id)") }
        if reply.code == "cancelled" { throw EngineError.cancelled }
        // A late result: a newer request on this lane has been sent since.
        if let lane, current[lane] != id {
            droppedResults += 1
            throw EngineError.superseded
        }
        if let lane, current[lane] == id { current[lane] = nil }
        guard reply.ok, let result = reply.result else {
            switch reply.code {
            case "engine": throw EngineError.engine(reply.error ?? "")
            case "worker": throw EngineError.workerFailed(reply.error ?? "")
            default: throw EngineError.badReply(reply.error ?? "no result")
            }
        }
        return EngineOutput(json: Data(result.utf8), workerMilliseconds: reply.ms ?? 0)
    }

    /// One call to the page, failing with `.cancelled` when the Swift task is
    /// cancelled first.
    private func send(_ requestText: String, id: Int) async throws -> String {
        let web = self.web
        return try await withTaskCancellationHandler {
            try await web.call(requestText, id: id)
        } onCancel: {
            Task { await web.cancel(ids: [id]) }
        }
    }

    // MARK: Diagnostics

    /// The scheme log: what was served, denied and reported.
    func schemeLog() -> [SchemeLogEntry] {
        web.log.entries
    }

    /// How many times the web view was rebuilt after its process ended.
    func restarts() async -> Int {
        await web.restarts
    }

    /// Races `operation` against `timeout`: the operation's value, or
    /// `EngineError.timedOut` after `onTimeout` runs (which stops the request
    /// in the page, so the stranded worker cannot answer late).
    private func withTimeout(_ timeout: Duration, operation: @Sendable @escaping () async throws -> String, onTimeout: @Sendable @escaping () async -> Void) async throws -> String {
        try await withThrowingTaskGroup(of: String.self) { group in
            group.addTask { try await operation() }
            group.addTask {
                try await Task.sleep(for: timeout)
                await onTimeout()
                throw EngineError.timedOut
            }
            guard let first = try await group.next() else { throw EngineError.timedOut }
            group.cancelAll()
            return first
        }
    }

    #if DEBUG
    /// Runs JavaScript in the host page. Tests and the debug engine check only.
    func evaluateInHostPage(_ body: String) async throws -> String? {
        try await web.evaluate(body)
    }

    /// The web view, for tests that end its content process.
    func webViewForTesting() -> EngineWebView { web }
    #endif
}
