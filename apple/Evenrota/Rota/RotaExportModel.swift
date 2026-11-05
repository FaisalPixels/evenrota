import Foundation
import Observation

@MainActor
struct RotaExportRoute: Identifiable {
    let id = UUID()
    let state: Data
    let epoch: Int
    let departmentId: String
    let departmentName: String
    let month: String
    private let session: DocumentSession

    init?(session: DocumentSession, month: String) {
        guard session.status == .ready, !session.conflict, let state = session.state,
              let department = DepartmentSnapshot.active(in: state) else { return nil }
        self.session = session
        self.state = state
        epoch = session.loadEpoch
        departmentId = department.id
        departmentName = department.name
        self.month = month
    }

    func matches(_ session: DocumentSession, month: String) -> Bool {
        self.session === session && session.status == .ready && !session.conflict &&
            epoch == session.loadEpoch && state == session.state && self.month == month &&
            departmentId == session.state.flatMap { DepartmentSnapshot.active(in: $0)?.id }
    }
}

@MainActor
@Observable
final class RotaExportModel {
    typealias Render = @MainActor (Data, String, String, RotaExportFormat, Bool, Bool, String) async throws -> RotaExportData
    let route: RotaExportRoute
    private(set) var isPreparing = false
    private(set) var file: RotaExportData?
    private(set) var bytes: Data?
    private(set) var format: RotaExportFormat?
    private(set) var failed = false
    private var generation = 0
    private var closed = false
    @ObservationIgnored private let render: Render?

    init(route: RotaExportRoute, render: Render? = nil) {
        self.route = route
        self.render = render
    }

    func isCurrent(_ session: DocumentSession, month: String) -> Bool {
        !closed && route.matches(session, month: month)
    }

    func prepare(_ session: DocumentSession, month: @escaping @MainActor () -> String,
                 format: RotaExportFormat, codes: Bool, includePhones: Bool) async {
        guard !isPreparing, file == nil, isCurrent(session, month: month()) else { return }
        generation += 1
        let attempt = generation
        isPreparing = true
        failed = false
        let core = RotaCore(engine: session.engine)
        do {
            let render = render ?? { state, department, month, format, codes, phones, now in
                try await core.export(state, departmentId: department, month: month, format: format,
                                      codes: codes, includePhones: phones, now: now)
            }
            let result = try await render(route.state, route.departmentId, route.month, format, codes,
                                          includePhones && format == .html && !codes,
                                          ISO8601DateFormatter().string(from: Date()))
            guard attempt == generation else { return }
            isPreparing = false
            guard !Task.isCancelled, isCurrent(session, month: month()) else { return }
            bytes = try result.contents(format: format)
            self.format = format
            file = result
        } catch {
            guard attempt == generation else { return }
            isPreparing = false
            if !Task.isCancelled, isCurrent(session, month: month()) { failed = true }
        }
    }

    func reset() {
        generation += 1
        isPreparing = false
        file = nil
        bytes = nil
        format = nil
        failed = false
    }

    func close() {
        closed = true
        reset()
    }
}
