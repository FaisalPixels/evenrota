import Foundation
import XCTest
@testable import Evenrota

final class RotaCoreTests: XCTestCase {
    @MainActor func testExportRejectsMalformedFileReplies() async throws {
        func file(_ name: String = "rota.pdf", type: String = "application/pdf", base64: String = "JVBERi0=") -> RotaExportData {
            RotaExportData(name: name, contentType: type, base64: base64, draft: true, revisionLabel: nil)
        }
        XCTAssertEqual(try file().contents(format: .pdf), Data("%PDF-".utf8))
        for invalid in [file("../rota.pdf"), file("rota.xlsx"), file(type: "text/html"),
                        file(base64: "bad!"), file(base64: "")] {
            XCTAssertThrowsError(try invalid.contents(format: .pdf))
        }
    }

    @MainActor func testExportRendersAllFormatsAndLayoutsInWebKit() async throws {
        let fixture = try XCTUnwrap(JSONSerialization.jsonObject(with: Fixture.data("rota-generation-goldens.json")) as? [String: Any])
        let item = try XCTUnwrap((fixture["cases"] as? [[String: Any]])?.first)
        let state = Data(try XCTUnwrap(item["initialState"] as? String).utf8)
        let department = try XCTUnwrap(item["departmentId"] as? String)
        let month = try XCTUnwrap(item["month"] as? String)
        let core = RotaCore(engine: { await SharedEngine.get() })
        for codes in [false, true] {
            for format in RotaExportFormat.allCases {
                let file = try await core.export(state, departmentId: department, month: month, format: format,
                    codes: codes, includePhones: false, now: "2026-04-03T12:00:00.000Z")
                let bytes = try file.contents(format: format)
                XCTAssertTrue(file.draft)
                XCTAssertNil(file.revisionLabel)
                switch format {
                case .pdf: XCTAssertEqual(bytes.prefix(5), Data("%PDF-".utf8))
                case .xlsx: XCTAssertEqual(Array(bytes.prefix(2)), [0x50, 0x4B])
                case .html: XCTAssertTrue(String(decoding: bytes, as: UTF8.self).uppercased().contains("DRAFT"))
                }
            }
        }
    }

    @MainActor func testPublicationReviewAndHistoryDecodeEveryHolder() async throws {
        let preview = try JSONDecoder().decode(RotaPublishPreview.self, from: Data(#"""
        {"accepted":true,"token":"fresh","number":1,"first":false,"missingPlaces":2,
         "affectedCells":1,"hardCount":0,"strictCount":0,"breaks":[],
         "changes":[{"date":"2026-04-01","slotId":"day","kind":"cover","from":"a","to":"b",
                     "slotName":"Day","fromName":"Test Doctor A","toName":"Test Doctor B"}],
         "affectedDoctors":[{"id":"a","name":"Test Doctor A"},{"id":"b","name":"Test Doctor B"}]}
        """#.utf8))
        XCTAssertEqual(preview.missingPlaces, 2)
        XCTAssertEqual(preview.changes.first?.kind, "cover")
        XCTAssertEqual(preview.affectedDoctors.count, 2)
        let history = try JSONDecoder().decode(RotaRevisionHistory.self, from: Data(#"""
        {"departmentId":"dept-invented","month":"2026-04","revisions":[
          {"number":0,"publishedAt":"2026-04-01T00:00:00Z","changes":[],
           "holders":[
             {"date":"2026-04-01","slotId":"day","slotName":"Day","doctorId":"a","doctorName":"Test Doctor A","callBackHours":2},
             {"date":"2026-04-01","slotId":"day","slotName":"Day","doctorId":"b","doctorName":"Test Doctor B"}]}]}
        """#.utf8))
        XCTAssertEqual(history.revisions.first?.holders.count, 2)
        XCTAssertEqual(history.revisions.first?.holders.first?.callBackHours, 2)
    }

    @MainActor func testExplanationReviewDecodesReasonsAndWorsenedCoverage() async throws {
        let raw = Data(#"""
        {"accepted":true,"token":"fresh","addedBreaks":[],"changes":[],
         "message":"Moves a Call from another date.",
         "newlyEmpty":[{"date":"2026-04-15","slotId":"day","slotName":"Day",
                        "missing":2,"additionalMissing":1}]}
        """#.utf8)
        let preview = try JSONDecoder().decode(RotaExplanationPreview.self, from: raw)
        XCTAssertTrue(preview.accepted)
        XCTAssertEqual(preview.message, "Moves a Call from another date.")
        XCTAssertEqual(preview.newlyEmpty.count, 1)
        XCTAssertEqual(preview.newlyEmpty.first?.date, "2026-04-15")
        XCTAssertEqual(preview.newlyEmpty.first?.slotName, "Day")
        XCTAssertEqual(preview.newlyEmpty.first?.missing, 2)
        XCTAssertEqual(preview.newlyEmpty.first?.additionalMissing, 1)
    }

    @MainActor func testImpossibleExplanationDecodesItsReasonWithoutChanges() async throws {
        let raw = Data(#"""
        {"accepted":false,"token":"fresh","refusal":{"code":"impossible"},
         "message":"No eligible Doctor is available.","newlyEmpty":[],
         "addedBreaks":[],"changes":[]}
        """#.utf8)
        let preview = try JSONDecoder().decode(RotaExplanationPreview.self, from: raw)
        XCTAssertFalse(preview.accepted)
        XCTAssertEqual(preview.message, "No eligible Doctor is available.")
        XCTAssertTrue(preview.changes.isEmpty)
        XCTAssertTrue(preview.newlyEmpty.isEmpty)
    }

    @MainActor func testRotaKindsAreNonSolvingAndSnapshotRetainsItsBinding() throws {
        let kinds: [EngineKind] = [.rotaView, .rotaCandidates, .rotaPreviewEdit, .rotaCommitEdit, .rotaRestoreSnapshot, .rotaDiscardChanges,
                                   .rotaPrepareGeneration, .rotaCommitGeneration,
                                   .rotaPrepareExplanation, .rotaPreviewExplanation, .rotaCommitExplanation,
                                   .rotaPreviewPublish, .rotaCommitPublish, .rotaRevisionHistory, .rotaExport]
        XCTAssertTrue(kinds.allSatisfy { !$0.solves })

        let raw = Data(#"{"departmentId":"dept-invented","month":"2026-04","expectedToken":"fresh"}"#.utf8)
        let snapshot = RotaSnapshot(raw: raw)
        let departmentId = snapshot.departmentId
        let month = snapshot.month
        let expectedToken = snapshot.expectedToken
        let retainedRaw = snapshot.raw
        XCTAssertEqual(departmentId, "dept-invented")
        XCTAssertEqual(month, "2026-04")
        XCTAssertEqual(expectedToken, "fresh")
        XCTAssertEqual(retainedRaw, raw)
    }
}
