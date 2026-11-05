import Foundation

/// Opaque editor history returned by the shared TypeScript bridge.
struct RotaSnapshot: Equatable, Sendable {
    let raw: Data

    init(raw: Data) {
        self.raw = raw
    }

    var json: JSONInput { .raw(raw) }

    var departmentId: String? {
        try? JSONDecoder().decode(Fields.self, from: raw).departmentId
    }

    var month: String? {
        try? JSONDecoder().decode(Fields.self, from: raw).month
    }

    var expectedToken: String? {
        try? JSONDecoder().decode(Fields.self, from: raw).expectedToken
    }

    func rebindingExpectedToken(_ token: String) -> RotaSnapshot? {
        try? RotaSnapshot(raw: JSONText.settingMember("expectedToken", to: JSONText.quoted(token), in: raw))
    }

    private struct Fields: Decodable {
        let departmentId: String
        let month: String
        let expectedToken: String
    }
}
