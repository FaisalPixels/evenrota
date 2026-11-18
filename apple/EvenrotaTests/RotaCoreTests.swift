import Foundation
import XCTest
@testable import Evenrota

final class RotaCoreTests: XCTestCase {
    @MainActor func testCallBackOnlyEditsPublishAndRemainInRevisionHistory() async throws {
        var state = try Fixture.data("acceptance-state.json")
        let department = "acceptance-separate"
        let month = "2026-05"
        let core = RotaCore(engine: { await SharedEngine.get() })
        let originalHistory = try await core.history(state, departmentId: department, month: month, editing: false)
        XCTAssertEqual(originalHistory.revisions.count, 1)
        let originalCall = try XCTUnwrap(originalHistory.revisions.first?.holders.first {
            $0.date == "2026-05-01" && $0.slotId == "consultant" && $0.doctorId == "consultant-1"
        })
        XCTAssertEqual(originalCall.callBackHours, 1.5)

        for (index, raw) in ["0", "", "3"].enumerated() {
            let action = JSONInput.object([
                ("type", .string("set-call-back")),
                ("cell", .object([
                    ("date", .string("2026-05-01")), ("slotId", .string("consultant")),
                    ("doctorId", .string("consultant-1")),
                ])),
                ("raw", .string(raw)),
            ]).data
            let edit = try await core.preview(state, departmentId: department, month: month, editing: true, action: action)
            XCTAssertTrue(edit.accepted)
            let edited = try await core.commit(state, departmentId: department, month: month, editing: true,
                                               action: action, token: edit.token)
            XCTAssertTrue(edited.ok)
            state = try XCTUnwrap(edited.state)
            let view = try await core.view(state, departmentId: department, month: month, editing: true, today: "2026-05-15")
            XCTAssertTrue(view.dirty)
            XCTAssertTrue(view.actions.canPublish)
            let preview = try await core.previewPublish(state, departmentId: department, month: month, editing: true)
            XCTAssertTrue(preview.accepted)
            XCTAssertFalse(preview.first)
            XCTAssertTrue(preview.changes.isEmpty)
            let published = try await core.publish(state, departmentId: department, month: month, editing: true,
                                                  token: preview.token, now: "2026-05-0\(index + 2)T12:00:00.000Z", note: "")
            XCTAssertTrue(published.ok)
            state = try XCTUnwrap(published.state)
            let history = try await core.history(state, departmentId: department, month: month, editing: false)
            XCTAssertEqual(history.revisions.count, index + 2)
            let current = try XCTUnwrap(history.revisions.first?.holders.first {
                $0.date == originalCall.date && $0.slotId == originalCall.slotId && $0.doctorId == originalCall.doctorId
            })
            XCTAssertEqual(current.callBackHours, Double(raw))
            let original = try XCTUnwrap(history.revisions.last?.holders.first {
                $0.date == originalCall.date && $0.slotId == originalCall.slotId && $0.doctorId == originalCall.doctorId
            })
            XCTAssertEqual(original.callBackHours, originalCall.callBackHours)
            let unchanged = try await core.previewPublish(state, departmentId: department, month: month, editing: true)
            XCTAssertFalse(unchanged.accepted)
            XCTAssertEqual(unchanged.refusal?.code, "unchanged")
        }
    }

    /// PR #22 native follow-up: a stored all-seven weekendDays department
    /// decodes a view carrying the shared core's refusal — edit/publish
    /// actions off — while the stored Rota still exports and the document
    /// still backs up. Invented data only.
    @MainActor func testAnAllSevenWeekendMarksTheViewInvalidButStillExportsAndBacksUp() async throws {
        let state = try Fixture.allWeekendState()
        let department = "acceptance-separate"
        let month = "2026-04"
        let core = RotaCore(engine: { await SharedEngine.get() })

        let view = try await core.view(state, departmentId: department, month: month, editing: false, today: "2026-04-15")
        XCTAssertEqual(view.validationError, "Weekend days must leave at least one non-weekend day.")
        XCTAssertFalse(view.actions.canEdit)
        XCTAssertFalse(view.actions.canMakeChanges)
        XCTAssertFalse(view.actions.canPublish)
        XCTAssertFalse(view.actions.canUndo)

        let pdf = try await core.export(state, departmentId: department, month: month, format: .pdf,
                                        codes: false, includePhones: false, now: "2026-04-15T12:00:00.000Z")
        XCTAssertFalse(try pdf.contents(format: .pdf).isEmpty)

        let folder = try StoreFolder.make()
        _ = try await DocumentStore(directory: folder).save(state, expectedVersion: 0)
        let engine = await SharedEngine.get()
        let window = DocumentSession(store: DocumentStore(directory: folder), engine: { engine })
        await window.load()
        try assertSameJSON(XCTUnwrap(window.state), state, "the document still backs up unchanged")
        let backup = try window.makeBackup(at: Date(timeIntervalSince1970: 1_777_000_000))
        XCTAssertFalse(backup.contents.isEmpty)
    }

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
        XCTAssertNil(preview.followingMonth)
        let followingMonth = try JSONDecoder().decode(RotaPublishPreview.self, from: Data(#"""
        {"accepted":true,"token":"fresh","number":0,"first":true,"missingPlaces":0,
         "affectedCells":0,"hardCount":1,"strictCount":0,"breaks":[],
         "followingMonth":{"month":"2026-05","breaks":[
           {"ruleId":"weeklyHours","strength":"hard","cost":0,"message":"Invented weekly-hours break",
            "dates":["2026-05-01"],"slotIds":["night"]}
         ]},
         "changes":[],"affectedDoctors":[]}
        """#.utf8))
        XCTAssertEqual(followingMonth.followingMonth?.month, "2026-05")
        XCTAssertEqual(followingMonth.followingMonth?.breaks.first?.message, "Invented weekly-hours break")
        let history = try JSONDecoder().decode(RotaRevisionHistory.self, from: Data(#"""
        {"departmentId":"dept-invented","month":"2026-04","revisions":[
          {"number":0,"publishedAt":"2026-04-01T00:00:00Z","changes":[],
           "callBackHoursChanges":[
             {"date":"2026-04-01","slotId":"day","doctorId":"a","doctorName":"Test Doctor A","slotName":"Day","after":0},
             {"date":"2026-04-01","slotId":"day","doctorId":"b","doctorName":"Test Doctor B","slotName":"Day","before":0},
             {"date":"2026-04-02","slotId":"night","doctorId":"c","doctorName":"Test Doctor C","slotName":"Night","before":3.5,"after":4}
           ],
           "holders":[
             {"date":"2026-04-01","slotId":"day","slotName":"Day","doctorId":"a","doctorName":"Test Doctor A","callBackHours":2},
             {"date":"2026-04-01","slotId":"day","slotName":"Day","doctorId":"b","doctorName":"Test Doctor B"}]}]}
        """#.utf8))
        XCTAssertEqual(history.revisions.first?.holders.count, 2)
        XCTAssertEqual(history.revisions.first?.holders.first?.callBackHours, 2)
        let callbackChanges = try XCTUnwrap(history.revisions.first?.callBackHoursChanges)
        XCTAssertEqual(callbackChanges.count, 3)
        XCTAssertNil(callbackChanges[0].before)
        XCTAssertEqual(callbackChanges[0].after, 0)
        XCTAssertEqual(callbackChanges[1].before, 0)
        XCTAssertNil(callbackChanges[1].after)
        XCTAssertEqual(callbackChanges[2].before, 3.5)
        XCTAssertEqual(callbackChanges[2].after, 4)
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
