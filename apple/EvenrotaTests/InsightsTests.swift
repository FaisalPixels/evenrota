import Foundation
import XCTest
@testable import Evenrota

final class InsightsTests: XCTestCase {
    @MainActor
    func testWeekendPresentationUsesEngineUnitsRatherThanCallCounts() {
        for (unit, title, explanation) in [
            ("episodes", "fairnessOverviewWeekendEpisodes", "fairnessWeekendEpisodes"),
            ("days", "fairnessOverviewWeekendDays", "fairnessWeekendDays"),
            ("hours", "fairnessOverviewWeekendHours", "fairnessWeekendHours")
        ] {
            XCTAssertEqual(FairnessWeekendUnit(rawValue: unit)?.titleKey, title)
            XCTAssertEqual(FairnessWeekendUnit(rawValue: unit)?.explanationKey, explanation)
        }
        XCTAssertNil(FairnessWeekendUnit(rawValue: "calls"))
    }

    @MainActor
    func testDistributionOverviewUsesSelectedScopeAndPreservesMissingValues() throws {
        let json = #"""
        {
          "departmentId":"test", "departmentName":"Example General Hospital: General Surgery (invented)",
          "month":"2026-04", "carryOver":true, "draft":true, "weekendUnit":"episodes", "grades":[],
          "months":["2026-03","2026-04"],
          "rows":[
            {"doctorId":"a","doctorName":"Doctor A","gradeId":"junior","availableDays":30,
             "measures":[{"id":"total","value":2.5},{"id":"weekend","value":2},{"id":"holiday","value":1},{"id":"night","value":1}],"slots":[],"balanceGaps":[]},
            {"doctorId":"b","doctorName":"Doctor B","gradeId":"senior","availableDays":30,
             "measures":[{"id":"total","value":3.5},{"id":"weekend","value":0},{"id":"holiday","value":0}],"slots":[],"balanceGaps":[]},
            {"doctorId":"c","doctorName":"Doctor C","gradeId":"senior","availableDays":30,
             "measures":[{"id":"total","value":4},{"id":"weekend","value":1},{"id":"holiday","value":0},{"id":"night","value":0}],"slots":[],"balanceGaps":[]}
          ],
          "year":[
            {"doctorId":"a","doctorName":"Doctor A","gradeId":"junior","months":[],"ytd":{"total":8,"weekend":3,"holiday":2,"night":2}},
            {"doctorId":"b","doctorName":"Doctor B","gradeId":"senior","months":[],"ytd":{"total":12,"weekend":4,"holiday":0}},
            {"doctorId":"c","doctorName":"Doctor C","gradeId":"senior","months":[],"ytd":null}
          ]
        }
        """#
        let data = try JSONDecoder().decode(FairnessData.self, from: Data(json.utf8))
        let month = data.distributions(trainingYear: false, grade: "")
        XCTAssertEqual(month.map(\.id), ["total", "weekend", "holiday", "night"])
        XCTAssertEqual(month.map(\.total), [10, 3, 1, nil])
        XCTAssertEqual(month.last?.entries.map(\.value), [1, nil, 0])
        let junior = data.distributions(trainingYear: false, grade: "junior")
        XCTAssertEqual(junior.map(\.total), [2.5, 2, 1, 1])
        XCTAssertEqual(junior.first?.entries.map(\.id), ["a"])
        XCTAssertEqual(data.distributions(trainingYear: true, grade: "junior").map(\.total), [8, 3, 2, 2])
        let year = data.distributions(trainingYear: true, grade: "")
        XCTAssertEqual(year.first?.entries.map(\.value), [8, 12, nil])
        XCTAssertTrue(year.allSatisfy { $0.total == nil })
        XCTAssertTrue(data.distributions(trainingYear: false, grade: "unknown").isEmpty)
    }

    @MainActor
    func testReadOnlyViewsAndGenerationRequireExplicitProposalConfirmation() async throws {
        let session = try await readySession()
        let before = try XCTUnwrap(session.state)
        var writes = 0
        var services = services()
        services.useDraft = { state, _, _, _, _ in
            writes += 1
            return try JSONText.settingMember("lastBackupAt", to: JSONText.quoted("2026-04-03T12:00:00.000Z"), in: state)
        }
        let fairness = InsightsModel(mode: .fairness, month: "2026-04", services: services, lease: SolveLease())
        fairness.attach(session)
        await fairness.refresh()
        XCTAssertNotNil(fairness.fairness)
        XCTAssertEqual(session.state, before)
        let model = InsightsModel(mode: .compare, month: "2026-04", services: services, lease: SolveLease())
        model.attach(session)
        await model.refresh()
        model.generate()
        await model.settle()
        XCTAssertNotNil(model.proposal)
        XCTAssertEqual(session.state, before)
        await model.useDraft(confirmedId: UUID())
        XCTAssertEqual(writes, 0)
        await model.useDraft(confirmedId: try XCTUnwrap(model.proposalId))
        XCTAssertEqual(writes, 1)
        XCTAssertTrue(model.applied)
        XCTAssertNotEqual(session.state, before)
        await session.flush()
        let saved = try XCTUnwrap(session.state)
        await session.load()
        try assertSameJSON(try XCTUnwrap(session.state), saved)
    }

    @MainActor
    func testCompareWithoutProKeepsViewsButNeverGeneratesOrApplies() async throws {
        let clock = TestClock()
        let deadline = clock.now.addingTimeInterval(60)
        let session = try await readySession(pro: await TestPro.expiring(at: deadline, clock: clock))
        let before = try XCTUnwrap(session.state)
        var writes = 0
        var services = services()
        services.useDraft = { state, _, _, _, _ in
            writes += 1
            return try JSONText.settingMember("lastBackupAt", to: JSONText.quoted("2026-04-03T12:00:00.000Z"), in: state)
        }
        let lease = SolveLease()
        let model = InsightsModel(mode: .compare, month: "2026-04", services: services, lease: lease)
        model.attach(session)
        await model.refresh()
        model.generate()
        await model.settle()
        let proposalId = try XCTUnwrap(model.proposalId, "Pro is active, so the proposal is generated")

        clock.now = deadline
        await model.useDraft(confirmedId: proposalId)
        XCTAssertEqual(writes, 0, "a proposal generated under Pro is not applied after Pro ends")
        XCTAssertFalse(model.applied)
        XCTAssertEqual(session.state, before)

        model.generate()
        await model.settle()
        XCTAssertFalse(lease.isBusy)
        XCTAssertFalse(model.isSolving, "Compare generation never starts without Pro")

        let fairness = InsightsModel(mode: .fairness, month: "2026-04", services: services, lease: SolveLease())
        fairness.attach(session)
        await fairness.refresh()
        XCTAssertNotNil(fairness.fairness, "Fairness stays readable without Pro")
        await model.refresh()
        XCTAssertNotNil(model.comparison, "Compare stays readable without Pro")
        XCTAssertEqual(session.state, before)
    }

    @MainActor
    func testLateFairnessCannotSurviveReloadMonthDismissalOrEdit() async throws {
        for change in ["reload", "month", "close", "edit"] {
            let session = try await readySession()
            let gate = TestGate()
            var services = services()
            services.fairness = { _, _, _ in
                await gate.enter()
                await gate.waitForRelease()
                return Self.fairness()
            }
            let model = InsightsModel(mode: .fairness, month: "2026-04", services: services, lease: SolveLease())
            model.attach(session)
            let pending = Task { await model.refresh() }
            await gate.waitForEnter()
            switch change {
            case "reload": await session.load()
            case "month": model.adopt("2026-05")
            case "close": model.close()
            default: session.update { try! JSONText.settingMember("lastBackupAt", to: JSONText.quoted("edited"), in: $0) }
            }
            await gate.release()
            await pending.value
            XCTAssertNil(model.fairness, change)
            XCTAssertFalse(model.failed, change)
            await session.flush()
        }
    }

    @MainActor
    func testCancellationKeepsLeaseUntilCleanupAndRejectsLateProposal() async throws {
        let session = try await readySession()
        let before = session.state
        let solve = TestGate()
        let cleanup = TestGate()
        let lease = SolveLease()
        var calls = 0
        var services = services()
        services.solve = { _, _ in
            calls += 1
            await solve.enter()
            await solve.waitForRelease()
            return Data("{}".utf8)
        }
        services.cleanUp = {
            await cleanup.enter()
            await cleanup.waitForRelease()
        }
        let model = InsightsModel(mode: .compare, month: "2026-04", services: services, lease: lease)
        model.attach(session)
        await model.refresh()
        model.generate()
        await solve.waitForEnter()
        model.generate()
        XCTAssertEqual(calls, 1)
        model.cancel()
        await cleanup.waitForEnter()
        await solve.release()
        XCTAssertTrue(lease.isBusy)
        XCTAssertFalse(model.canGenerate)
        await cleanup.release()
        await model.settle()
        XCTAssertFalse(lease.isBusy)
        XCTAssertNil(model.proposal)
        XCTAssertEqual(session.state, before)
    }

    @MainActor
    func testLateReviewIsDiscardedAfterDocumentChanges() async throws {
        let session = try await readySession()
        let gate = TestGate()
        var services = services()
        services.review = { _, _, _, _, _ in
            await gate.enter()
            await gate.waitForRelease()
            return Self.review()
        }
        let model = InsightsModel(mode: .compare, month: "2026-04", services: services, lease: SolveLease())
        model.attach(session)
        await model.refresh()
        model.generate()
        await gate.waitForEnter()
        session.update { try! JSONText.settingMember("lastBackupAt", to: JSONText.quoted("newer"), in: $0) }
        await gate.release()
        await model.settle()
        XCTAssertNil(model.proposal)
        XCTAssertFalse(model.canApply)
        await session.flush()
    }

    @MainActor
    func testLateApplyCannotOverwriteReloadOrDismissal() async throws {
        for reload in [false, true] {
            let session = try await readySession()
            let before = try XCTUnwrap(session.state)
            let gate = TestGate()
            var services = services()
            services.useDraft = { state, _, _, _, _ in
                await gate.enter()
                await gate.waitForRelease()
                return try JSONText.settingMember("lastBackupAt", to: JSONText.quoted("must-not-apply"), in: state)
            }
            let model = InsightsModel(mode: .compare, month: "2026-04", services: services, lease: SolveLease())
            model.attach(session)
            await model.refresh()
            model.generate()
            await model.settle()
            let id = try XCTUnwrap(model.proposalId)
            let pending = Task { await model.useDraft(confirmedId: id) }
            await gate.waitForEnter()
            if reload { await session.load() } else { model.close() }
            await gate.release()
            await pending.value
            XCTAssertFalse(model.applied)
            try assertSameJSON(try XCTUnwrap(session.state), before)
        }
    }

    @MainActor
    func testNewProposalInvalidatesPreviousConfirmationAndSharedLeaseBlocksGeneration() async throws {
        let session = try await readySession()
        let lease = SolveLease()
        let model = InsightsModel(mode: .compare, month: "2026-04", services: services(), lease: lease)
        model.attach(session)
        await model.refresh()
        let other = try XCTUnwrap(lease.acquire(sessionID: session.id, document: "test", purpose: .generation,
                                                departmentId: "test", month: "2026-04"))
        XCTAssertFalse(model.canGenerate)
        model.generate()
        XCTAssertFalse(model.isSolving)
        lease.release(other)
        model.generate()
        await model.settle()
        let old = try XCTUnwrap(model.proposalId)
        model.generate()
        await model.settle()
        XCTAssertNotEqual(old, model.proposalId)
        await model.useDraft(confirmedId: old)
        XCTAssertFalse(model.applied)
        XCTAssertTrue(model.canApply)
    }

    @MainActor
    func testSharedCoreFairnessAndCompareDecodeWithoutWriting() async throws {
        let session = try await readySession()
        let state = try XCTUnwrap(session.state)
        let department = try XCTUnwrap(DepartmentSnapshot.active(in: state)?.id)
        let core = InsightsCore(engine: session.engine)
        let fairness = try await core.fairness(state, department: department, month: "2026-04")
        XCTAssertEqual(fairness.month, "2026-04")
        XCTAssertEqual(fairness.departmentId, department)
        let comparison = try await core.compare(state, department: department, month: "2026-04")
        XCTAssertEqual(comparison.departmentId, department)
        XCTAssertFalse(comparison.eligible)
        XCTAssertNil(comparison.metrics)
        XCTAssertEqual(session.state, state)
    }

    @MainActor
    func testPublishedCompareCorePreparesReviewsAndAppliesOnlyDraft() async throws {
        let root = try XCTUnwrap(JSONSerialization.jsonObject(with: Fixture.data("rota-generation-goldens.json")) as? [String: Any])
        let item = try XCTUnwrap((root["cases"] as? [[String: Any]])?.first)
        var state = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(try XCTUnwrap(item["initialState"] as? String).utf8)) as? [String: Any])
        var departments = try XCTUnwrap(state["departments"] as? [[String: Any]])
        var months = try XCTUnwrap(departments[0]["months"] as? [String: [String: Any]])
        let department = try XCTUnwrap(item["departmentId"] as? String)
        let month = try XCTUnwrap(item["month"] as? String)
        var record = try XCTUnwrap(months[month])
        let calls = try XCTUnwrap(record["draft"])
        let revisions: [[String: Any]] = [
            ["number": 0, "publishedAt": "2026-04-01T00:00:00.000Z", "calls": calls, "changes": []]
        ]
        record["revisions"] = revisions
        months[month] = record
        departments[0]["months"] = months
        state["departments"] = departments
        let bytes = try JSONSerialization.data(withJSONObject: state, options: [.sortedKeys])
        let core = InsightsCore(engine: { await SharedEngine.get() })
        let real = try await core.compare(bytes, department: department, month: month)
        XCTAssertTrue(real.eligible)
        XCTAssertNotNil(real.metrics)
        let prepared = try await core.prepare(bytes, department: department, month: month)
        let input = try XCTUnwrap(JSONSerialization.jsonObject(with: prepared.input) as? [String: Any])
        XCTAssertEqual((input["pinned"] as? [Any])?.count, 0)
        let result = try JSONSerialization.data(withJSONObject: XCTUnwrap(item["result"]))
        let review = try await core.review(bytes, department: department, month: month, token: prepared.token, result: result)
        XCTAssertFalse(review.changes.isEmpty)
        XCTAssertEqual(review.metrics.empty, 0)
        let next = try await core.useDraft(bytes, department: department, month: month, token: prepared.token, result: result)
        let nextState = try XCTUnwrap(JSONSerialization.jsonObject(with: next) as? [String: Any])
        let nextDepartments = try XCTUnwrap(nextState["departments"] as? [[String: Any]])
        let nextMonths = try XCTUnwrap(nextDepartments[0]["months"] as? [String: [String: Any]])
        let nextRecord = try XCTUnwrap(nextMonths[month])
        try assertSameJSON(JSONSerialization.data(withJSONObject: XCTUnwrap(nextRecord["revisions"])),
                           JSONSerialization.data(withJSONObject: revisions))
        XCTAssertEqual((nextRecord["pinned"] as? [Any])?.count, 0)
        let nextDraft = try XCTUnwrap(nextRecord["draft"] as? [[String: Any]])
        XCTAssertEqual(nextDraft.first { $0["doctorId"] as? String == "dr-a" && $0["date"] as? String == "2026-04-01" }?["callBackHours"] as? Int, 3)
        do {
            _ = try await core.useDraft(next, department: department, month: month, token: prepared.token, result: result)
            XCTFail("A consumed comparison must be rejected after the Draft changes.")
        } catch {}
    }

    @MainActor private func readySession(pro: ProAccess? = nil) async throws -> DocumentSession {
        let folder = try StoreFolder.make()
        let engine = await SharedEngine.get()
        let pro = if let pro { pro } else { await TestPro.entitled() }
        let session = DocumentSession(store: DocumentStore(directory: folder), engine: { engine }, pro: pro)
        await session.load()
        let root = try XCTUnwrap(JSONSerialization.jsonObject(with: Fixture.data("rota-generation-goldens.json")) as? [String: Any])
        let cases = try XCTUnwrap(root["cases"] as? [[String: Any]])
        let state = Data(try XCTUnwrap(cases[0]["initialState"] as? String).utf8)
        session.update { _ in state }
        await session.flush()
        await session.load()
        return session
    }

    @MainActor private func services() -> InsightsModel.Services {
        InsightsModel.Services(
            fairness: { _, _, _ in Self.fairness() },
            compare: { _, _, _ in
                CompareData(departmentId: "test", departmentName: "Invented Department", month: "2026-04",
                            eligible: true, token: "token", imported: false, revisionLabel: "Revision 0",
                            grades: [], metrics: Self.metrics())
            },
            prepare: { _, _, _ in ComparePreparation(token: "token", input: Data("{}".utf8), budgetMilliseconds: 1000) },
            solve: { _, _ in Data("{}".utf8) },
            review: { _, _, _, _, _ in Self.review() },
            useDraft: { state, _, _, _, _ in state },
            cleanUp: {}
        )
    }

    @MainActor private static func metrics() -> CompareMetrics {
        CompareMetrics(empty: 0, strictCost: 0, breaksByRule: [:], callsRange: [:], weekendsRange: [:],
                       nightsRange: [:], lateFinishRange: [:], homeRange: [:], backupRange: [:],
                       burdenRanges: [:], balanceGap: [:], shortestGapDays: nil)
    }

    @MainActor private static func review() -> CompareReview {
        CompareReview(token: "token", status: "optimal", metrics: metrics(), changes: [])
    }

    @MainActor private static func fairness() -> FairnessData {
        FairnessData(departmentId: "test", departmentName: "Invented Department", month: "2026-04",
                     carryOver: true, draft: true, revisionLabel: nil, weekendUnit: "episodes",
                     grades: [], rows: [], months: ["2026-04"], year: [])
    }
}
