// The engine, created once however many callers ask for it at the same
// moment. A nil check followed by `await EngineHost.make()` lets two first
// callers each build a web view; the cached task is installed *before* it is
// awaited, so the second caller waits on the first one's host.
import Foundation

@MainActor
final class EngineProvider {
    private let make: @MainActor () async -> EngineHost
    private var host: Task<EngineHost, Never>?

    init(make: @escaping @MainActor () async -> EngineHost = { await EngineHost.make() }) {
        self.make = make
    }

    /// The one engine. Every concurrent first caller awaits the same task.
    func get() async -> EngineHost {
        if let host { return await host.value }
        let made = Task { @MainActor [make] in await make() }
        host = made
        return await made.value
    }
}
