import Foundation
import UniformTypeIdentifiers
import XCTest
@testable import Evenrota

final class RotaModelTests: XCTestCase {
    private enum TestError: Error { case oldView, currentView, shift }

    @MainActor
    func testExportDocumentSupportsEveryRequestedContentType() throws {
        for format in RotaExportFormat.allCases {
            let requested = try XCTUnwrap(UTType(mimeType: format.contentType))
            XCTAssertTrue(RotaExportDocument.writableContentTypes.contains(requested),
                          "The exporter must support the exact \(format.rawValue) type, not only its parent.")
            XCTAssertEqual(requested.preferredFilenameExtension, format.rawValue)
        }
    }

    @MainActor
    func testExportIsReadOnlyAndKeepsPreparedBytesWithoutRenderingAgain() async throws {
        let (session, _) = try await readySession()
        let before = session.state
        let route = try XCTUnwrap(RotaExportRoute(session: session, month: "2026-04"))
        var calls = 0
        let model = RotaExportModel(route: route) { state, department, month, format, codes, phones, _ in
            calls += 1
            XCTAssertEqual(state, before)
            XCTAssertEqual(department, route.departmentId)
            XCTAssertEqual(month, route.month)
            XCTAssertEqual(format, .pdf)
            XCTAssertFalse(codes)
            XCTAssertFalse(phones, "Phone opt-in cannot reach PDF rendering.")
            return Self.exportFile()
        }
        await model.prepare(session, month: { "2026-04" }, format: .pdf, codes: false, includePhones: true)
        let bytes = try XCTUnwrap(model.bytes)
        XCTAssertEqual(bytes, Data("%PDF-".utf8))
        await model.prepare(session, month: { "2026-04" }, format: .pdf, codes: false, includePhones: true)
        XCTAssertEqual(calls, 1, "Repeated save attempts use the prepared file, not another render.")
        XCTAssertEqual(model.bytes, bytes)
        XCTAssertEqual(session.state, before)
        XCTAssertFalse(session.pendingSave)
        let document = RotaExportDocument(contents: bytes, fileName: "rota.pdf")
        XCTAssertEqual(document.contents, bytes)
    }

    @MainActor
    func testLateExportCannotSurviveStateReloadMonthOrDismissalChanges() async throws {
        for change in ["state", "reload", "month", "dismiss"] {
            let (session, _) = try await readySession()
            let route = try XCTUnwrap(RotaExportRoute(session: session, month: "2026-04"))
            let gate = TestGate()
            var month = "2026-04"
            var calls = 0
            let model = RotaExportModel(route: route) { _, _, _, _, _, _, _ in
                calls += 1
                await gate.enter()
                await gate.waitForRelease()
                return Self.exportFile()
            }
            let pending = Task {
                await model.prepare(session, month: { month }, format: .pdf, codes: false, includePhones: false)
            }
            await gate.waitForEnter()
            await model.prepare(session, month: { month }, format: .pdf, codes: false, includePhones: false)
            XCTAssertEqual(calls, 1, "Rapid taps cannot start duplicate renders.")
            switch change {
            case "state":
                session.update { try! JSONText.settingMember("lastBackupAt", to: JSONText.quoted("changed"), in: $0) }
            case "reload":
                await session.load()
            case "month":
                month = "2026-05"
            default:
                model.close()
            }
            await gate.release()
            await pending.value
            XCTAssertNil(model.file, change)
            XCTAssertNil(model.bytes, change)
            XCTAssertFalse(model.isPreparing, change)
            XCTAssertFalse(model.failed, change)
            XCTAssertFalse(model.isCurrent(session, month: month), change)
            await session.flush()
        }
    }

    @MainActor
    func testFailedExportCanRetryWithoutMutatingTheDocument() async throws {
        let (session, _) = try await readySession()
        let before = session.state
        let route = try XCTUnwrap(RotaExportRoute(session: session, month: "2026-04"))
        var calls = 0
        let model = RotaExportModel(route: route) { _, _, _, _, _, _, _ in
            calls += 1
            if calls == 1 { throw TestError.currentView }
            return Self.exportFile()
        }
        await model.prepare(session, month: { "2026-04" }, format: .pdf, codes: false, includePhones: false)
        XCTAssertTrue(model.failed)
        XCTAssertFalse(model.isPreparing)
        XCTAssertNil(model.file)
        await model.prepare(session, month: { "2026-04" }, format: .pdf, codes: false, includePhones: false)
        XCTAssertFalse(model.failed)
        XCTAssertNotNil(model.file)
        XCTAssertEqual(calls, 2)
        XCTAssertEqual(session.state, before)
    }

    @MainActor private static func exportFile() -> RotaExportData {
        RotaExportData(name: "rota.pdf", contentType: "application/pdf", base64: "JVBERi0=",
                       draft: true, revisionLabel: nil)
    }

    @MainActor
    func testPublicationRequiresReviewAndReturnsExactPublishedBackup() async throws {
        var commits = 0
        let core = RotaCore(engine: { await SharedEngine.get() })
        let publication = RotaModel.PublicationServices(
            preview: { state, department, month, editing in
                try await core.previewPublish(state, departmentId: department, month: month, editing: editing)
            },
            commit: { state, department, month, editing, token, now, note in
                commits += 1
                return try await core.publish(state, departmentId: department, month: month, editing: editing,
                                              token: token, now: now, note: note)
            },
            history: { state, department, month, editing in
                try await core.history(state, departmentId: department, month: month, editing: editing)
            }
        )
        let (session, _) = try await readySession()
        let model = RotaModel(month: "2026-04", services: services(
            view: { state, department, month, editing, today in
                try await core.view(state, departmentId: department, month: month, editing: editing, today: today)
            }, publication: publication))
        model.attach(session)
        await model.refresh()
        let before = session.state
        let unreviewed = await model.publish(note: "")
        XCTAssertNil(unreviewed)
        XCTAssertEqual(commits, 0)
        await model.reviewPublication()
        XCTAssertEqual(session.state, before)
        XCTAssertTrue(model.canApplyPublication)

        let result = await model.publish(note: "Reviewed invented fixture")
        let backup = try XCTUnwrap(result)
        XCTAssertEqual(commits, 1)
        XCTAssertNotEqual(session.state, before)
        let envelope = try XCTUnwrap(JSONSerialization.jsonObject(with: backup.contents) as? NSDictionary)
        let saved = try JSONSerialization.jsonObject(with: XCTUnwrap(session.state)) as? NSDictionary
        XCTAssertEqual(envelope["state"] as? NSDictionary, saved)
        let duplicate = await model.publish(note: "")
        XCTAssertNil(duplicate)
        XCTAssertEqual(commits, 1)
        await model.reviewPublication(history: true)
        XCTAssertEqual(model.revisionHistory?.revisions.count, 1)
        XCTAssertEqual(model.revisionHistory?.revisions.first?.note, "Reviewed invented fixture")

        session.update { try! JSONText.settingMember("lastBackupAt", to: JSONText.quoted("later"), in: $0) }
        XCTAssertNotEqual(envelope["state"] as? NSDictionary,
                          try JSONSerialization.jsonObject(with: XCTUnwrap(session.state)) as? NSDictionary)
        XCTAssertNil(backup.contents.range(of: Data("later".utf8)))
    }

    @MainActor
    func testPublicationWithoutProReviewsButNeverPublishes() async throws {
        var commits = 0
        let core = RotaCore(engine: { await SharedEngine.get() })
        let publication = RotaModel.PublicationServices(
            preview: { state, department, month, editing in
                try await core.previewPublish(state, departmentId: department, month: month, editing: editing)
            },
            commit: { state, department, month, editing, token, now, note in
                commits += 1
                return try await core.publish(state, departmentId: department, month: month, editing: editing,
                                              token: token, now: now, note: note)
            },
            history: { state, department, month, editing in
                try await core.history(state, departmentId: department, month: month, editing: editing)
            }
        )
        let clock = TestClock()
        let deadline = clock.now.addingTimeInterval(60)
        let (session, _) = try await readySession(pro: await TestPro.expiring(at: deadline, clock: clock))
        let model = RotaModel(month: "2026-04", services: services(
            view: { state, department, month, editing, today in
                try await core.view(state, departmentId: department, month: month, editing: editing, today: today)
            }, publication: publication))
        model.attach(session)
        await model.refresh()
        let before = session.state
        await model.reviewPublication()
        XCTAssertTrue(model.canApplyPublication)

        clock.now = deadline
        let refused = await model.publish(note: "Reviewed invented fixture")

        XCTAssertNil(refused)
        XCTAssertEqual(commits, 0, "publishing is refused before the engine is asked")
        XCTAssertEqual(session.state, before)
        XCTAssertNotNil(model.error)
        XCTAssertNotNil(model.view, "the Rota stays on screen")
        XCTAssertFalse(model.startGeneration(mode: "full", seed: 1), "Generate needs Pro as well")
    }

    @MainActor
    func testPublicationCannotApplyAfterDocumentChangesDuringCommit() async throws {
        let gate = TestGate()
        let core = RotaCore(engine: { await SharedEngine.get() })
        let publication = RotaModel.PublicationServices(
            preview: { state, department, month, editing in
                try await core.previewPublish(state, departmentId: department, month: month, editing: editing)
            },
            commit: { state, department, month, editing, token, now, note in
                await gate.enter()
                await gate.waitForRelease()
                return try await core.publish(state, departmentId: department, month: month, editing: editing,
                                              token: token, now: now, note: note)
            },
            history: { _, department, month, _ in
                RotaRevisionHistory(departmentId: department, month: month, revisions: [])
            }
        )
        let (session, _) = try await readySession()
        let model = RotaModel(month: "2026-04", services: services(
            view: { state, department, month, editing, today in
                try await core.view(state, departmentId: department, month: month, editing: editing, today: today)
            }, publication: publication))
        model.attach(session)
        await model.refresh()
        await model.reviewPublication()
        XCTAssertTrue(model.canApplyPublication)
        let task = Task { @MainActor in await model.publish(note: "") }
        await gate.waitForEnter()
        session.update { try! JSONText.settingMember("lastBackupAt", to: JSONText.quoted("newer"), in: $0) }
        let newer = session.state
        await gate.release()
        let result = await task.value
        XCTAssertNil(result)
        XCTAssertEqual(session.state, newer)
        XCTAssertNil(model.error)
    }

    @MainActor
    func testLateViewSuccessAfterMonthChangeCannotReplaceCurrentView() async throws {
        let gate = TestGate()
        let services = services(view: { _, _, month, editing, _ in
            if month == "2026-04" {
                await gate.enter()
                await gate.waitForRelease()
            }
            return Self.view(month: month, editing: editing)
        })
        let (session, _) = try await readySession()
        let model = RotaModel(month: "2026-04", services: services)
        model.attach(session)

        let old = Task { @MainActor in await model.refresh() }
        await gate.waitForEnter()
        model.adopt(month: "2026-05")
        await model.refresh()
        XCTAssertEqual(model.view?.month, "2026-05")
        await gate.release()
        await old.value
        XCTAssertEqual(model.view?.month, "2026-05")
    }

    @MainActor
    func testLateViewErrorAfterMonthChangeCannotReplaceCurrentError() async throws {
        let gate = TestGate()
        let services = services(view: { _, _, month, _, _ in
            if month == "2026-04" {
                await gate.enter()
                await gate.waitForRelease()
                throw TestError.oldView
            }
            throw TestError.currentView
        })
        let (session, _) = try await readySession()
        let model = RotaModel(month: "2026-04", services: services)
        model.attach(session)

        let old = Task { @MainActor in await model.refresh() }
        await gate.waitForEnter()
        model.adopt(month: "2026-05")
        await model.refresh()
        let currentError = model.error
        XCTAssertNotNil(currentError)
        await gate.release()
        await old.value
        XCTAssertEqual(model.error, currentError)
    }

    @MainActor
    func testInvalidAndSameMonthNavigationKeepTheCurrentPresentation() async throws {
        let services = services()
        let (session, _) = try await readySession()
        let model = RotaModel(month: "2026-04", services: services)
        model.attach(session)
        await model.refresh()
        let original = try XCTUnwrap(model.view)

        model.adopt(month: "2026-02-30")
        XCTAssertEqual(model.month, "2026-04")
        XCTAssertEqual(model.view, original)
        model.adopt(month: "not-a-month")
        XCTAssertEqual(model.month, "2026-04")
        XCTAssertEqual(model.view, original)
        model.adopt(month: "+026-04")
        XCTAssertEqual(model.month, "2026-04")
        XCTAssertEqual(model.view, original)
        model.adopt(month: "2026-+4")
        XCTAssertEqual(model.month, "2026-04")
        XCTAssertEqual(model.view, original)
        model.adopt(month: "2026-04")
        XCTAssertEqual(model.month, "2026-04")
        XCTAssertEqual(model.view, original)
    }

    @MainActor
    func testLateMonthShiftIsDroppedAfterNavigation() async throws {
        let gate = TestGate()
        let services = services(shiftMonth: { _, _ in
            await gate.enter()
            await gate.waitForRelease()
            return "2026-05"
        })
        let (session, _) = try await readySession()
        let model = RotaModel(month: "2026-04", services: services)
        model.attach(session)

        let shift = Task { @MainActor in await model.shiftMonth(1) }
        await gate.waitForEnter()
        model.adopt(month: "2026-06")
        await gate.release()
        await shift.value
        XCTAssertEqual(model.month, "2026-06")
        XCTAssertFalse(model.isShifting)
    }

    @MainActor
    func testStalePreviewAfterNavigationDoesNotWrite() async throws {
        var commitCalls = 0
        let gate = TestGate()
        let services = services(preview: { state, _, _, _, _ in
            await gate.enter()
            await gate.waitForRelease()
            return Self.preview()
        }, commit: { state, _, _, _, _, _ in
            commitCalls += 1
            return Self.committed(state)
        })
        let (session, _) = try await readySession()
        let model = RotaModel(month: "2026-04", services: services)
        model.attach(session)
        await model.refresh()
        let preview = Task { @MainActor in await model.prepareEdit(action: Self.action) }
        await gate.waitForEnter()
        model.adopt(month: "2026-05")
        await gate.release()
        await preview.value
        XCTAssertNil(model.preview)
        let applied = await model.applyPreview()
        XCTAssertFalse(applied)
        XCTAssertEqual(commitCalls, 0)
        XCTAssertEqual(model.error, String(localized: .setupNotSaved))
    }

    @MainActor
    func testClearingProposalDuringCommitPreventsWrite() async throws {
        let gate = TestGate()
        var commitCalls = 0
        let services = services(commit: { state, _, _, _, _, _ in
            commitCalls += 1
            await gate.enter()
            await gate.waitForRelease()
            return Self.committed(state)
        })
        let (session, _) = try await readySession()
        let model = RotaModel(month: "2026-04", services: services)
        model.attach(session)
        await model.refresh()
        await model.prepareEdit(action: Self.action)
        let before = try XCTUnwrap(session.state)

        let applying = Task { @MainActor in await model.applyPreview() }
        await gate.waitForEnter()
        model.clearProposal()
        await gate.release()

        let applied = await applying.value
        XCTAssertFalse(applied)
        XCTAssertEqual(commitCalls, 1)
        XCTAssertEqual(session.state, before)
    }

    @MainActor
    func testStateChangeBetweenPreviewAndApplyDoesNotWrite() async throws {
        var commitCalls = 0
        let services = services(commit: { state, _, _, _, _, _ in
            commitCalls += 1
            return Self.committed(state)
        })
        let (session, _) = try await readySession()
        let model = RotaModel(month: "2026-04", services: services)
        model.attach(session)
        await model.refresh()
        await model.prepareEdit(action: Self.action)
        session.markBackup(at: "2026-10-02T10:04:00.000Z")
        let before = try XCTUnwrap(session.state)
        let applied = await model.applyPreview()
        XCTAssertFalse(applied)
        XCTAssertEqual(commitCalls, 0)
        XCTAssertEqual(session.state, before)
    }

    @MainActor
    func testLoadEpochChangeBetweenPreviewAndApplyDoesNotWrite() async throws {
        var commitCalls = 0
        let services = services(commit: { state, _, _, _, _, _ in
            commitCalls += 1
            return Self.committed(state)
        })
        let (session, _) = try await readySession()
        let model = RotaModel(month: "2026-04", services: services)
        model.attach(session)
        await model.refresh()
        await model.prepareEdit(action: Self.action)
        let epoch = session.loadEpoch
        let state = try Self.fixtureState()
        await session.replaceState(state)
        XCTAssertGreaterThan(session.loadEpoch, epoch)
        let applied = await model.applyPreview()
        XCTAssertFalse(applied)
        XCTAssertEqual(commitCalls, 0)
    }

    @MainActor
    func testAcceptedPreviewCommitPersistsThroughDocumentSession() async throws {
        let services = services(commit: { state, _, _, _, _, _ in
            Self.committed(state)
        })
        let (session, _) = try await readySession()
        let model = RotaModel(month: "2026-04", services: services)
        model.attach(session)
        await model.refresh()
        await model.loadCandidates(action: Self.action)
        XCTAssertNotNil(model.candidates)
        await model.prepareEdit(action: Self.action)
        let applied = await model.applyPreview()
        XCTAssertTrue(applied)
        await session.flush()

        XCTAssertNil(model.candidates)
        XCTAssertNil(model.preview)
        XCTAssertEqual(model.view?.month, "2026-04")
        XCTAssertTrue(model.canEdit)
        let stored = try Data(contentsOf: session.store.fileURL)
        XCTAssertEqual(try member("lastBackupAt", of: stored) as? String, "2026-10-02T10:04:00.000Z")
        let engine = await SharedEngine.get()
        let reopened = DocumentSession(store: DocumentStore(directory: session.store.directory), engine: { engine })
        await reopened.load()
        XCTAssertEqual(reopened.status, .ready)
        XCTAssertEqual(reopened.lastBackupAt, "2026-10-02T10:04:00.000Z")
    }

    @MainActor
    func testAcceptedEditsCanBeUndoneTwiceWithExactRestoration() async throws {
        var commitNumber = 0
        var restoreStates: [Data] = []
        var restoreNumber = 0
        var currentToken = "initial-token"
        let services = services(
            view: { _, _, month, editing, _ in
                Self.view(month: month, editing: editing, token: currentToken)
            },
            commit: { state, _, _, _, _, _ in
                commitNumber += 1
                let next = try JSONText.settingMember("lastBackupAt",
                    to: JSONText.quoted("history-\(commitNumber)"), in: state)
                currentToken = "commit-token-\(commitNumber)"
                let snapshot = Self.historySnapshot(expectedToken: currentToken,
                                                     marker: "commit-\(commitNumber)")
                restoreStates.append(state)
                return RotaResult(ok: true, state: next, snapshot: snapshot, refusal: nil)
            },
            restore: { _, _, _, _, snapshot in
                let previous = try XCTUnwrap(restoreStates.popLast())
                restoreNumber += 1
                currentToken = restoreNumber == 1 ? "rebased-after-first-undo" : "initial-token"
                let inverse = Self.historySnapshot(expectedToken: currentToken, marker: "inverse")
                return RotaResult(ok: true, state: previous, snapshot: inverse, refusal: nil)
            }
        )
        let (session, _) = try await readySession()
        let model = RotaModel(month: "2026-04", services: services)
        model.attach(session)
        await model.refresh()
        let initial = try XCTUnwrap(session.state)

        await model.prepareEdit(action: Self.action)
        let firstApplied = await model.applyPreview()
        XCTAssertTrue(firstApplied)
        let afterFirst = try XCTUnwrap(session.state)
        await model.prepareEdit(action: Self.action)
        let secondApplied = await model.applyPreview()
        XCTAssertTrue(secondApplied)
        let afterSecond = try XCTUnwrap(session.state)
        XCTAssertNotEqual(afterFirst, initial)
        XCTAssertNotEqual(afterSecond, afterFirst)
        XCTAssertTrue(model.canUndo)

        let firstUndo = await model.undo()
        XCTAssertTrue(firstUndo)
        XCTAssertEqual(session.state, afterFirst)
        XCTAssertTrue(model.canUndo)
        let secondUndo = await model.undo()
        XCTAssertTrue(secondUndo)
        XCTAssertEqual(session.state, initial)
        XCTAssertFalse(model.canUndo)
    }

    @MainActor
    func testUndoSnapshotRebindingPreservesOpaqueEditorPayload() async throws {
        let raw = Data("""
        { "departmentId" : "dept-invented", "month" : "2026-04", "expectedToken" : "before",
          "editor" : { "draft" : [ { "opaque" : "  keep bytes  " } ], "pinned" : [1], "kinds" : {} } }
        """.utf8)
        let snapshot = RotaSnapshot(raw: raw)
        let rebound = try XCTUnwrap(snapshot.rebindingExpectedToken("after"))
        let expected = try JSONText.settingMember("expectedToken", to: JSONText.quoted("after"), in: raw)

        XCTAssertEqual(rebound.raw, expected)
        XCTAssertEqual(rebound.expectedToken, "after")
        XCTAssertTrue(String(decoding: rebound.raw, as: UTF8.self).contains("\"opaque\" : \"  keep bytes  \""))
    }

    @MainActor
    func testRefusedUndoDoesNotWriteOrConsumeHistory() async throws {
        var commitCalls = 0
        var restoreCalls = 0
        let services = services(
            view: { state, _, month, editing, _ in
                Self.view(month: month, editing: editing, token: Self.historyToken(state))
            },
            commit: { state, _, _, _, _, _ in
                commitCalls += 1
                let next = try JSONText.settingMember("lastBackupAt",
                    to: JSONText.quoted("history"), in: state)
                return RotaResult(ok: true, state: next,
                                  snapshot: Self.historySnapshot(expectedToken: Self.historyToken(next), marker: "commit"),
                                  refusal: nil)
            },
            restore: { state, _, _, _, _ in
                restoreCalls += 1
                return RotaResult(ok: false, state: nil, snapshot: nil,
                                  refusal: RotaRefusal(code: "stale", message: nil))
            }
        )
        let (session, _) = try await readySession()
        let model = RotaModel(month: "2026-04", services: services)
        model.attach(session)
        await model.refresh()
        await model.prepareEdit(action: Self.action)
        let applied = await model.applyPreview()
        XCTAssertTrue(applied)
        let before = try XCTUnwrap(session.state)

        let undone = await model.undo()
        XCTAssertFalse(undone)
        XCTAssertEqual(commitCalls, 1)
        XCTAssertEqual(restoreCalls, 1)
        XCTAssertEqual(session.state, before)
        XCTAssertTrue(model.canUndo)
    }

    @MainActor
    func testSuccessfulDiscardClearsUndoHistory() async throws {
        let services = services(
            view: { state, _, month, editing, _ in
                Self.view(month: month, editing: editing, canDiscardChanges: true,
                          token: Self.historyToken(state))
            },
            commit: { state, _, _, _, _, _ in
                let next = try JSONText.settingMember("lastBackupAt",
                    to: JSONText.quoted("history"), in: state)
                return RotaResult(ok: true, state: next,
                                  snapshot: Self.historySnapshot(expectedToken: Self.historyToken(next), marker: "commit"),
                                  refusal: nil)
            },
            discard: { state, _, _, _ in
                let next = try JSONText.settingMember("lastBackupAt",
                    to: JSONText.quoted("discarded"), in: state)
                return RotaResult(ok: true, state: next, snapshot: nil, refusal: nil)
            }
        )
        let (session, _) = try await readySession()
        let model = RotaModel(month: "2026-04", services: services)
        model.attach(session)
        await model.refresh()
        await model.prepareEdit(action: Self.action)
        let applied = await model.applyPreview()
        XCTAssertTrue(applied)
        XCTAssertTrue(model.canUndo)

        let discarded = await model.discardChanges()
        XCTAssertTrue(discarded)
        XCTAssertFalse(model.canUndo)
        XCTAssertEqual(Self.historyToken(try XCTUnwrap(session.state)), "token-discarded")
    }

    @MainActor
    func testStaleUndoCannotWriteOrConsumeHistory() async throws {
        let gate = TestGate()
        var restoreCalls = 0
        let services = services(
            view: { state, _, month, editing, _ in
                Self.view(month: month, editing: editing, token: Self.historyToken(state))
            },
            commit: { state, _, _, _, _, _ in
                let next = try JSONText.settingMember("lastBackupAt",
                    to: JSONText.quoted("history"), in: state)
                return RotaResult(ok: true, state: next,
                                  snapshot: Self.historySnapshot(expectedToken: Self.historyToken(next), marker: "commit"),
                                  refusal: nil)
            },
            restore: { _, _, _, _, _ in
                restoreCalls += 1
                await gate.enter()
                await gate.waitForRelease()
                return RotaResult(ok: true, state: Data("not-used".utf8),
                                  snapshot: Self.historySnapshot(expectedToken: "unused", marker: "inverse"),
                                  refusal: nil)
            }
        )
        let (session, _) = try await readySession()
        let model = RotaModel(month: "2026-04", services: services)
        model.attach(session)
        await model.refresh()
        await model.prepareEdit(action: Self.action)
        let applied = await model.applyPreview()
        XCTAssertTrue(applied)
        let before = try XCTUnwrap(session.state)

        let undo = Task { @MainActor in await model.undo() }
        await gate.waitForEnter()
        let external = try JSONText.settingMember("lastBackupAt",
            to: JSONText.quoted("external"), in: before)
        session.update { _ in external }
        await gate.release()
        let undone = await undo.value
        XCTAssertFalse(undone)
        XCTAssertEqual(restoreCalls, 1)
        XCTAssertEqual(session.state, external)
        XCTAssertFalse(model.canUndo)
        await model.refresh()
        session.update { _ in before }
        await model.refresh()
        XCTAssertTrue(model.canUndo)
    }

    @MainActor
    func testUndoHistoryClearsOnLeaveReloadMonthAndRevisionChanges() async throws {
        var commitNumber = 0
        let services = services(
            view: { state, _, month, editing, _ in
                Self.view(month: month, editing: editing, token: Self.historyToken(state))
            },
            commit: { state, _, _, _, _, _ in
                commitNumber += 1
                let next = try JSONText.settingMember("lastBackupAt",
                    to: JSONText.quoted("history-\(commitNumber)"), in: state)
                return RotaResult(ok: true, state: next,
                                  snapshot: Self.historySnapshot(expectedToken: Self.historyToken(next), marker: "commit-\(commitNumber)"),
                                  refusal: nil)
            },
            restore: { state, _, _, _, _ in
                RotaResult(ok: true, state: state,
                           snapshot: Self.historySnapshot(expectedToken: Self.historyToken(state), marker: "inverse"),
                           refusal: nil)
            }
        )
        let (session, _) = try await readySession()
        let model = RotaModel(month: "2026-04", services: services)
        model.attach(session)
        await model.refresh()
        await model.prepareEdit(action: Self.action)
        let firstApplied = await model.applyPreview()
        XCTAssertTrue(firstApplied)
        XCTAssertTrue(model.canUndo)

        model.endPresentation()
        XCTAssertFalse(model.canUndo)
        model.adopt(month: "2026-05")
        await model.refresh()
        XCTAssertFalse(model.canUndo)

        model.adopt(month: "2026-04")
        await model.refresh()
        await model.makeChanges()
        await model.prepareEdit(action: Self.action)
        let secondApplied = await model.applyPreview()
        XCTAssertTrue(secondApplied)
        XCTAssertTrue(model.canUndo)
        let reloaded = try XCTUnwrap(session.state)
        await session.replaceState(reloaded)
        await model.refresh()
        XCTAssertFalse(model.canUndo)

        await model.makeChanges()
        await model.prepareEdit(action: Self.action)
        let thirdApplied = await model.applyPreview()
        XCTAssertTrue(thirdApplied)
        XCTAssertTrue(model.canUndo)
        let revised = try Self.stateWithOneRevision(try XCTUnwrap(session.state))
        session.update { _ in revised }
        await model.refresh()
        XCTAssertFalse(model.canUndo)
    }

    @MainActor
    func testCancelledGenerationDoesNotAddUndoButSuccessfulSameRouteDoes() async throws {
        let gate = TestGate()
        var solveCount = 0
        var restoreStates: [Data: Data] = [:]
        var beforeGeneration: Data?
        let generationSnapshot = Self.historySnapshot(expectedToken: "token-prior", marker: "generation")
        let generationServices = GenerationCoordinator.Services(
            prepare: { _, _, _, _, _ in
                RotaPreparationResult.ready(RotaPreparedGeneration(
                    input: Data("input".utf8), preparation: Data("prep".utf8),
                    budgetMilliseconds: 1, snapshot: generationSnapshot
                ))
            },
            solve: { _, _ in
                solveCount += 1
                if solveCount == 1 {
                    await gate.enter()
                    await gate.waitForRelease()
                }
                return Data("output".utf8)
            },
            commit: { state, _, _, _, _, _, _, _ in
                beforeGeneration = state
                let next = try JSONText.settingMember("generatedAt",
                    to: JSONText.quoted("generation"), in: state)
                return RotaResult(ok: true, state: next, snapshot: generationSnapshot, refusal: nil)
            },
            cleanUp: {},
            now: { Date(timeIntervalSince1970: 0) }
        )
        let (session, _) = try await readySession(generationServices: generationServices)
        let model = RotaModel(month: "2026-04", services: services(
            view: { state, _, month, editing, _ in
                Self.view(month: month, editing: editing, token: Self.historyToken(state))
            },
            commit: { state, _, _, _, _, _ in
                let next = try JSONText.settingMember("lastBackupAt", to: JSONText.quoted("prior"), in: state)
                let snapshot = Self.historySnapshot(expectedToken: Self.historyToken(next), marker: "prior")
                restoreStates[snapshot.raw] = state
                return RotaResult(ok: true, state: next, snapshot: snapshot, refusal: nil)
            },
            restore: { _, _, _, _, snapshot in
                let previous: Data
                if snapshot.raw == generationSnapshot.raw {
                    previous = try XCTUnwrap(beforeGeneration)
                } else {
                    previous = try XCTUnwrap(restoreStates[snapshot.raw])
                }
                let inverse = Self.historySnapshot(expectedToken: Self.historyToken(previous), marker: "inverse")
                return RotaResult(ok: true, state: previous, snapshot: inverse, refusal: nil)
            }
        ))
        model.attach(session)
        await model.refresh()

        let initial = try XCTUnwrap(session.state)
        await model.prepareEdit(action: Self.action)
        let priorApplied = await model.applyPreview()
        XCTAssertTrue(priorApplied)
        let cancelledState = try XCTUnwrap(session.state)
        XCTAssertTrue(model.canUndo)

        XCTAssertTrue(model.startGeneration(mode: "full", seed: 1))
        await gate.waitForEnter()
        session.cancelGeneration()
        await gate.release()
        await session.settleGeneration()
        XCTAssertTrue(model.canUndo)
        XCTAssertEqual(session.state, cancelledState)
        let cancelledUndo = await model.undo()
        XCTAssertTrue(cancelledUndo)
        XCTAssertEqual(session.state, initial)
        XCTAssertFalse(model.canUndo)

        await model.prepareEdit(action: Self.action)
        let secondPriorApplied = await model.applyPreview()
        XCTAssertTrue(secondPriorApplied)
        let beforeGenerationState = try XCTUnwrap(session.state)
        XCTAssertTrue(model.canUndo)

        XCTAssertTrue(model.startGeneration(mode: "full", seed: 2))
        await session.settleGeneration()
        await model.refresh()
        XCTAssertTrue(model.canUndo)
        let generationUndo = await model.undo()
        XCTAssertTrue(generationUndo)
        XCTAssertEqual(session.state, beforeGenerationState)
        XCTAssertTrue(model.canUndo)
        let priorUndo = await model.undo()
        XCTAssertTrue(priorUndo)
        XCTAssertFalse(model.canUndo)
    }

    @MainActor
    func testAcceptedExplanationRequiresApplyAndCanBeUndoneExactly() async throws {
        var solveCalls = 0
        var commitCalls = 0
        var originalState: Data?
        let explanation = RotaModel.ExplanationServices(
            prepare: { _, _, _, _, target in
                XCTAssertEqual(target, Self.explanationTarget)
                return RotaPreparedExplanation(input: Data("prepared".utf8), token: "explanation-token",
                                               budgetMilliseconds: 1)
            },
            solve: { input, _ in
                solveCalls += 1
                XCTAssertEqual(input, Data("prepared".utf8))
                return Data("answer".utf8)
            },
            review: { _, _, _, _, target, token, output in
                XCTAssertEqual(target, Self.explanationTarget)
                XCTAssertEqual(token, "explanation-token")
                XCTAssertEqual(output, Data("answer".utf8))
                return RotaExplanationPreview(accepted: true, token: token, refusal: nil,
                                              addedBreaks: [], changes: [])
            },
            cleanUp: {}
        )
        let services = services(
            view: { state, _, month, editing, _ in
                Self.view(month: month, editing: editing, token: Self.historyToken(state))
            },
            preview: { _, _, _, _, action in
                XCTAssertTrue(String(decoding: action, as: UTF8.self).contains("apply-explanation"))
                return Self.preview()
            },
            commit: { state, _, _, _, action, token in
                commitCalls += 1
                XCTAssertTrue(String(decoding: action, as: UTF8.self).contains("apply-explanation"))
                XCTAssertEqual(token, "proposal-token")
                let next = try JSONText.settingMember("lastBackupAt",
                    to: JSONText.quoted("explained"), in: state)
                let snapshot = Self.historySnapshot(expectedToken: Self.historyToken(next), marker: "explanation")
                return RotaResult(ok: true, state: next, snapshot: snapshot, refusal: nil)
            },
            restore: { _, _, _, _, _ in
                let original = try XCTUnwrap(originalState)
                let inverse = Self.historySnapshot(expectedToken: Self.historyToken(original), marker: "inverse")
                return RotaResult(ok: true, state: original, snapshot: inverse, refusal: nil)
            },
            explanation: explanation
        )
        let (session, _) = try await readySession()
        originalState = try XCTUnwrap(session.state)
        let model = RotaModel(month: "2026-04", services: services)
        model.attach(session)
        await model.refresh()

        await model.explain(target: Self.explanationTarget)
        XCTAssertEqual(session.state, originalState)
        XCTAssertEqual(solveCalls, 1)
        XCTAssertEqual(commitCalls, 0)
        XCTAssertTrue(model.explanationPreview?.accepted == true)
        XCTAssertNotNil(model.preview)
        XCTAssertFalse(model.canUndo)

        let applied = await model.applyPreview()
        XCTAssertTrue(applied)
        XCTAssertEqual(solveCalls, 1)
        XCTAssertEqual(commitCalls, 1)
        XCTAssertNotEqual(session.state, originalState)
        XCTAssertTrue(model.canUndo)

        let undone = await model.undo()
        XCTAssertTrue(undone)
        XCTAssertEqual(session.state, originalState)
        XCTAssertFalse(model.canUndo)
    }

    @MainActor
    func testClearingProposalWhileExplanationSolvesDropsLateResult() async throws {
        let gate = TestGate()
        var reviewCalls = 0
        var cleanupCalls = 0
        var commitCalls = 0
        let explanation = RotaModel.ExplanationServices(
            prepare: { _, _, _, _, _ in
                RotaPreparedExplanation(input: Data("prepared".utf8), token: "explanation-token",
                                        budgetMilliseconds: 1)
            },
            solve: { _, _ in
                await gate.enter()
                await gate.waitForRelease()
                return Data("late-answer".utf8)
            },
            review: { _, _, _, _, _, token, _ in
                reviewCalls += 1
                return RotaExplanationPreview(accepted: true, token: token, refusal: nil,
                                              addedBreaks: [], changes: [])
            },
            cleanUp: { cleanupCalls += 1 }
        )
        let services = services(commit: { state, _, _, _, _, _ in
            commitCalls += 1
            return Self.committed(state)
        }, explanation: explanation)
        let (session, _) = try await readySession()
        let original = try XCTUnwrap(session.state)
        let model = RotaModel(month: "2026-04", services: services)
        model.attach(session)
        await model.refresh()

        let explaining = Task { @MainActor in await model.explain(target: Self.explanationTarget) }
        await gate.waitForEnter()
        model.clearProposal()
        await gate.release()
        await explaining.value

        XCTAssertEqual(session.state, original)
        XCTAssertEqual(reviewCalls, 0)
        XCTAssertEqual(cleanupCalls, 1)
        XCTAssertEqual(commitCalls, 0)
        XCTAssertNil(model.explanationPreview)
        XCTAssertNil(model.preview)
        XCTAssertFalse(model.canUndo)
        let applied = await model.applyPreview()
        XCTAssertFalse(applied)
        XCTAssertEqual(session.state, original)
    }

    @MainActor
    func testCancelledExplanationHoldsSolveLeaseUntilCleanupCompletes() async throws {
        let solveGate = TestGate()
        let cleanupGate = TestGate()
        var cleanupCalls = 0
        var commitCalls = 0
        let explanation = RotaModel.ExplanationServices(
            prepare: { _, _, _, _, _ in
                RotaPreparedExplanation(input: Data("prepared".utf8), token: "explanation-token",
                                        budgetMilliseconds: 1)
            },
            solve: { _, _ in
                await solveGate.enter()
                await solveGate.waitForRelease()
                return Data("cancelled-answer".utf8)
            },
            review: { _, _, _, _, _, token, _ in
                RotaExplanationPreview(accepted: true, token: token, refusal: nil,
                                      addedBreaks: [], changes: [])
            },
            cleanUp: {
                cleanupCalls += 1
                await cleanupGate.enter()
                await cleanupGate.waitForRelease()
            }
        )
        let services = services(commit: { state, _, _, _, _, _ in
            commitCalls += 1
            return Self.committed(state)
        }, explanation: explanation)
        let (session, _) = try await readySession()
        let original = try XCTUnwrap(session.state)
        let model = RotaModel(month: "2026-04", services: services)
        model.attach(session)
        await model.refresh()
        XCTAssertFalse(SolveLease.shared.isBusy)

        let explaining = Task { @MainActor in await model.explain(target: Self.explanationTarget) }
        await solveGate.waitForEnter()
        explaining.cancel()
        await solveGate.release()
        await cleanupGate.waitForEnter()

        XCTAssertTrue(SolveLease.shared.isBusy)
        XCTAssertEqual(SolveLease.shared.owner?.sessionID, session.id)
        XCTAssertEqual(session.state, original)
        XCTAssertNil(model.explanationPreview)
        XCTAssertNil(model.preview)
        XCTAssertFalse(model.canUndo)

        await cleanupGate.release()
        await explaining.value
        XCTAssertFalse(SolveLease.shared.isBusy)
        XCTAssertFalse(model.isExplaining)
        XCTAssertEqual(cleanupCalls, 1)
        XCTAssertEqual(commitCalls, 0)
        XCTAssertEqual(session.state, original)
        XCTAssertFalse(model.canUndo)
    }

    @MainActor
    func testMakeChangesThenMonthNavigationReturnsToReadOnlyPublishedView() async throws {
        let services = services(view: { _, _, month, editing, _ in
            Self.view(month: month, editing: editing, published: true, canEdit: editing)
        })
        let (session, _) = try await readySession()
        let model = RotaModel(month: "2026-04", services: services)
        model.attach(session)
        await model.refresh()
        XCTAssertFalse(model.editing)
        XCTAssertFalse(model.canEdit)

        await model.makeChanges()
        XCTAssertTrue(model.editing)
        XCTAssertTrue(model.view?.editing == true)
        XCTAssertTrue(model.canEdit)

        model.adopt(month: "2026-05")
        await model.refresh()
        XCTAssertFalse(model.editing)
        XCTAssertFalse(model.view?.editing == true)
        XCTAssertFalse(model.view?.actions.canEdit == true)
        XCTAssertFalse(model.canEdit)
    }

    @MainActor
    private func readySession(
        generationServices: GenerationCoordinator.Services? = nil,
        pro: ProAccess? = nil
    ) async throws -> (DocumentSession, URL) {
        let folder = try StoreFolder.make()
        let engine = await SharedEngine.get()
        let pro = if let pro { pro } else { await TestPro.entitled() }
        let session = DocumentSession(
            store: DocumentStore(directory: folder),
            engine: { engine },
            generationFactory: { session in
                GenerationCoordinator(session: session, services: generationServices)
            },
            pro: pro
        )
        await session.load()
        let state = try Self.fixtureState()
        session.update { _ in state }
        await session.flush()
        return (session, folder)
    }

    @MainActor
    private func services(view: RotaModel.ViewService? = nil,
                          candidates: RotaModel.CandidatesService? = nil,
                          preview: RotaModel.PreviewService? = nil,
                          commit: RotaModel.CommitService? = nil,
                          restore: RotaModel.RestoreService? = nil,
                          discard: RotaModel.DiscardService? = nil,
                          shiftMonth: RotaModel.ShiftMonthService? = nil,
                          explanation: RotaModel.ExplanationServices? = nil,
                          publication: RotaModel.PublicationServices? = nil) -> RotaModel.Services {
        RotaModel.Services(
            view: view ?? { _, _, month, editing, _ in Self.view(month: month, editing: editing) },
            candidates: candidates ?? { _, _, _, _, _ in
                RotaCandidatesData(ok: true, token: "candidate", coverMode: false, groups: [], candidates: [], fairness: [], refusal: nil)
            },
            preview: preview ?? { _, _, _, _, _ in Self.preview() },
            commit: commit ?? { state, _, _, _, _, _ in Self.committed(state) },
            shiftMonth: shiftMonth ?? { month, delta in
                let year = Int(month.prefix(4)) ?? 2026
                let number = Int(month.suffix(2)) ?? 4
                let next = number + delta
                return String(format: "%04d-%02d", year + (next - 1) / 12, (next - 1) % 12 + 1)
            },
            restore: restore,
            discard: discard,
            explanation: explanation,
            publication: publication
        )
    }

    private static let explanationTarget = JSONInput.object([
        ("date", .string("2026-04-01")),
        ("slotId", .string("day")),
        ("doctorId", .string("dr-a"))
    ]).data

    private static let action = JSONInput.object([
        ("type", .string("add")),
        ("cell", .object([
            ("date", .string("2026-04-01")),
            ("slotId", .string("day"))
        ])),
        ("doctorId", .string("dr-a"))
    ]).data

    private static func view(month: String, editing: Bool, published: Bool = false,
                             canEdit: Bool = true, canMakeChanges: Bool = true,
                             canDiscardChanges: Bool = false,
                             token: String? = nil) -> RotaViewData {
        RotaViewData(
            departmentId: "dept-invented", month: month, dates: [], slots: [],
            validation: RotaValidation(breaks: [], empty: [], fairness: [], strictCost: 0, softCost: 0),
            validationError: nil,
            breaks: [], capacity: RotaCapacity(required: 0, assigned: 0, missingPlaces: 0, affectedCells: 0),
            published: published, dirty: false, neverGenerated: false, editing: editing,
            openingBalance: RotaOpeningBalance(firstMonth: nil, state: "none", resolved: true, appliesToMonth: false),
            dueDate: nil,
            actions: RotaActions(canEdit: canEdit, canMakeChanges: canMakeChanges, canDiscardChanges: canDiscardChanges,
                                 canPublish: false, canUndo: false),
            token: token ?? "view-\(month)"
        )
    }

    private static func preview() -> RotaPreviewData {
        RotaPreviewData(accepted: true, token: "proposal-token", refusal: nil, before: nil, after: nil,
                        addedBreaks: [], strictBreaks: [], softBreaks: [])
    }

    private static func committed(_ state: Data) -> RotaResult {
        let next = try? JSONText.settingMember("lastBackupAt", to: JSONText.quoted("2026-10-02T10:04:00.000Z"), in: state)
        return RotaResult(ok: true, state: next, snapshot: nil, refusal: nil)
    }

    private static func historyToken(_ state: Data) -> String {
        let marker = (try? member("lastBackupAt", of: state)) as? String ?? "none"
        return "token-\(marker)"
    }

    @MainActor
    private static func historySnapshot(expectedToken: String, marker: String) -> RotaSnapshot {
        let raw = """
        {"departmentId":"dept-invented","month":"2026-04","expectedToken":"\(expectedToken)","editor":{"draft":[],"pinned":[],"kinds":{}},"marker":"\(marker)"}
        """
        return RotaSnapshot(raw: Data(raw.utf8))
    }

    private static func stateWithOneRevision(_ state: Data) throws -> Data {
        guard var root = try JSONSerialization.jsonObject(with: state) as? [String: Any],
              var departments = root["departments"] as? [[String: Any]],
              let index = departments.firstIndex(where: {
                  (($0["department"] as? [String: Any])?["id"] as? String) == "dept-invented"
              }),
              var months = departments[index]["months"] as? [String: Any],
              var record = months["2026-04"] as? [String: Any] else {
            throw CocoaError(.fileReadCorruptFile)
        }
        var revisions = record["revisions"] as? [[String: Any]] ?? []
        revisions.append(["number": (revisions.last?["number"] as? Int ?? revisions.count) + 1])
        record["revisions"] = revisions
        months["2026-04"] = record
        departments[index]["months"] = months
        root["departments"] = departments
        return try JSONSerialization.data(withJSONObject: root, options: [.sortedKeys])
    }

    private static func fixtureState() throws -> Data {
        let root = try XCTUnwrap(JSONSerialization.jsonObject(with: Fixture.data("rota-generation-goldens.json")) as? [String: Any])
        let cases = try XCTUnwrap(root["cases"] as? [[String: Any]])
        return Data(try XCTUnwrap(cases[0]["initialState"] as? String).utf8)
    }
}
