import Foundation
import XCTest
@testable import Evenrota

final class GenerationCoordinatorTests: XCTestCase {
    @MainActor
    // Use async XCTest for the isolated-deinit workaround in swiftlang/swift#87316.
    func testSolveLeaseRequiresTheExactOwnerToRelease() async {
        let lease = SolveLease()
        let first = lease.acquire(sessionID: UUID(), document: "/one", purpose: .generation)
        XCTAssertNotNil(first)
        XCTAssertNil(lease.acquire(sessionID: UUID(), document: "/two", purpose: .engineCheck))
        XCTAssertFalse(lease.release(SolveLease.Token(owner: .init(jobID: UUID(), sessionID: UUID(),
                                                                  document: "/one", purpose: .generation,
                                                                  departmentId: nil, month: nil))))
        XCTAssertTrue(lease.holds(first!))
        XCTAssertTrue(lease.release(first!))
        let second = lease.acquire(sessionID: UUID(), document: "/two", purpose: .engineCheck)
        XCTAssertNotNil(second)
        XCTAssertFalse(lease.release(first!), "a late first job cannot unlock its replacement")
        XCTAssertTrue(lease.holds(second!))
    }

    @MainActor
    func testConcurrentFirstEngineCallersShareOneCreatedHost() async throws {
        let gate = TestGate()
        var creations = 0
        let provider = EngineProvider {
            creations += 1
            await gate.enter()
            await gate.waitForRelease()
            return await SharedEngine.get()
        }
        let first = Task { await provider.get() }
        await gate.waitForEnter()
        var secondStarted = false
        let second = Task {
            secondStarted = true
            return await provider.get()
        }
        try await waitUntil("second provider caller enters get") { secondStarted }
        await gate.release()
        let firstHost = await first.value
        let secondHost = await second.value
        XCTAssertTrue(firstHost === secondHost)
        XCTAssertEqual(creations, 1)
    }

    @MainActor
    func testOneSolveRetriesCommitOnBackupTimestampAndKeepsOneUndoLifecycle() async throws {
        let fixture = try generationFixture()
        let commitGate = TestGate()
        var commitCalls = 0
        var solveCalls = 0
        var preparedCalls = 0
        var finishedCalls = 0
        var finishedSnapshot: RotaSnapshot?
        let services = testServices(fixture,
            solve: { _, _ in
                solveCalls += 1
                return fixture.output
            },
            commit: { state, _, _, _, _, _, _, _ in
                commitCalls += 1
                if commitCalls == 1 {
                    await commitGate.enter()
                    await commitGate.waitForRelease()
                }
                return RotaResult(ok: true, state: state, snapshot: RotaSnapshot(raw: fixture.state), refusal: nil)
            })
        let (session, coordinator) = try await makeSession(fixture.state, services: services)
        coordinator.onPrepared = { _, _ in preparedCalls += 1 }
        coordinator.onFinished = { _, snapshot in
            finishedCalls += 1
            finishedSnapshot = snapshot
        }
        XCTAssertTrue(coordinator.start(fixture.request))
        try await waitUntil("generation commit") {
            guard let phase = coordinator.job?.phase else { return false }
            if case .committing = phase { return true }
            return false
        }
        await commitGate.waitForEnter()
        session.markBackup(at: "2026-10-02T10:04:00.000Z")
        await commitGate.release()
        await coordinator.settle()

        XCTAssertEqual(solveCalls, 1)
        XCTAssertEqual(commitCalls, 2, "the commit retried on the newer backup timestamp")
        XCTAssertEqual(preparedCalls, 1)
        XCTAssertEqual(finishedCalls, 1)
        XCTAssertNotNil(finishedSnapshot)
        XCTAssertEqual(session.lastBackupAt, "2026-10-02T10:04:00.000Z")
        XCTAssertEqual(coordinator.lastOutcome, .applied)
    }

    @MainActor
    func testGenerationWithoutProNeverStarts() async throws {
        let fixture = try generationFixture()
        var prepareCalls = 0
        let lease = SolveLease()
        let services = testServices(fixture, prepare: { state, _, _, _, generation in
            prepareCalls += 1
            return .ready(RotaPreparedGeneration(input: fixture.input, preparation: generation, budgetMilliseconds: 1,
                                                 snapshot: RotaSnapshot(raw: state)))
        })
        let (session, coordinator) = try await makeSession(fixture.state, lease: lease, services: services,
                                                           pro: await TestPro.absent())
        let before = session.state

        XCTAssertFalse(coordinator.start(fixture.request))
        await coordinator.settle()

        XCTAssertEqual(coordinator.lastOutcome, .refused(ProAccess.refusal))
        XCTAssertNil(coordinator.job)
        XCTAssertFalse(lease.isBusy, "a refused Generate never takes the solver")
        XCTAssertEqual(prepareCalls, 0)
        XCTAssertEqual(session.state, before)
        XCTAssertFalse(session.pendingSave)
    }

    @MainActor
    func testProEndingDuringTheSolveWritesNothing() async throws {
        let fixture = try generationFixture()
        let clock = TestClock()
        let deadline = clock.now.addingTimeInterval(60)
        let solveGate = TestGate()
        var commitCalls = 0
        var finishedSnapshot: RotaSnapshot?
        var finishedCalls = 0
        let services = testServices(fixture,
            solve: { _, _ in
                await solveGate.enter()
                await solveGate.waitForRelease()
                return fixture.output
            },
            commit: { state, _, _, _, _, _, _, _ in
                commitCalls += 1
                return RotaResult(ok: true, state: try JSONText.settingMember(
                    "lastBackupAt", to: JSONText.quoted("2026-04-03T12:00:00.000Z"), in: state),
                    snapshot: RotaSnapshot(raw: fixture.state), refusal: nil)
            })
        let (session, coordinator) = try await makeSession(
            fixture.state, lease: SolveLease(), services: services,
            pro: await TestPro.expiring(at: deadline, clock: clock))
        coordinator.onFinished = { _, snapshot in
            finishedCalls += 1
            finishedSnapshot = snapshot
        }
        let before = session.state

        XCTAssertTrue(coordinator.start(fixture.request), "Pro is active when Generate starts")
        await solveGate.waitForEnter()
        clock.now = deadline
        await solveGate.release()
        await coordinator.settle()

        XCTAssertEqual(coordinator.lastOutcome, .refused(ProAccess.refusal))
        XCTAssertEqual(commitCalls, 0, "the engine's commit is never asked once Pro has ended")
        XCTAssertEqual(session.state, before)
        XCTAssertFalse(session.pendingSave)
        XCTAssertEqual(finishedCalls, 1)
        XCTAssertNil(finishedSnapshot, "nothing was applied, so no Undo entry is kept")
    }

    @MainActor
    func testProEndingDuringTheCommitWritesNothing() async throws {
        let fixture = try generationFixture()
        let clock = TestClock()
        let deadline = clock.now.addingTimeInterval(60)
        let commitGate = TestGate()
        let services = testServices(fixture, commit: { state, _, _, _, _, _, _, _ in
            await commitGate.enter()
            await commitGate.waitForRelease()
            return RotaResult(ok: true, state: try JSONText.settingMember(
                "lastBackupAt", to: JSONText.quoted("2026-04-03T12:00:00.000Z"), in: state),
                snapshot: RotaSnapshot(raw: fixture.state), refusal: nil)
        })
        let (session, coordinator) = try await makeSession(
            fixture.state, lease: SolveLease(), services: services,
            pro: await TestPro.expiring(at: deadline, clock: clock))
        let before = session.state

        XCTAssertTrue(coordinator.start(fixture.request))
        await commitGate.waitForEnter()
        clock.now = deadline
        await commitGate.release()
        await coordinator.settle()

        XCTAssertEqual(coordinator.lastOutcome, .refused(ProAccess.refusal))
        XCTAssertEqual(session.state, before, "a commit that finished after Pro ended is dropped")
        XCTAssertFalse(session.pendingSave)
    }

    @MainActor
    func testCancellationHoldsLeaseThroughCleanupAndDropsLateOutput() async throws {
        let fixture = try generationFixture()
        let solveGate = TestGate()
        let cleanupGate = TestGate()
        let lease = SolveLease()
        var commitCalls = 0
        let services = testServices(fixture,
            solve: { _, _ in
                await solveGate.enter()
                await solveGate.waitForRelease()
                return fixture.output
            },
            commit: { state, _, _, _, _, _, _, _ in
                commitCalls += 1
                return RotaResult(ok: true, state: state, snapshot: RotaSnapshot(raw: fixture.state), refusal: nil)
            },
            cleanUp: {
                await cleanupGate.enter()
                await cleanupGate.waitForRelease()
            })
        let (session, coordinator) = try await makeSession(fixture.state, lease: lease, services: services)
        let before = try XCTUnwrap(session.state)
        XCTAssertTrue(coordinator.start(fixture.request))
        await solveGate.waitForEnter()
        coordinator.cancel()
        await cleanupGate.waitForEnter()
        XCTAssertTrue(coordinator.isBusy)
        XCTAssertNotNil(lease.owner)
        await cleanupGate.release()
        await solveGate.release()
        await coordinator.settle()
        XCTAssertEqual(session.state, before)
        XCTAssertEqual(commitCalls, 0, "a cancelled solver result never reaches the core commit")
        XCTAssertEqual(coordinator.lastOutcome, .cancelled)
        XCTAssertFalse(coordinator.isBusy)
        XCTAssertTrue(coordinator.start(fixture.request), "the next job acquires after cleanup")
        await coordinator.settle()
        XCTAssertEqual(coordinator.lastOutcome, .applied)
    }

    @MainActor
    func testCancellationDuringCommitCannotApplyTheGeneratedState() async throws {
        let fixture = try generationFixture()
        let commitGate = TestGate()
        var commitCalls = 0
        let services = testServices(fixture,
            commit: { state, _, _, _, _, _, _, _ in
                commitCalls += 1
                await commitGate.enter()
                await commitGate.waitForRelease()
                return RotaResult(ok: true, state: state + Data(" ".utf8),
                                  snapshot: RotaSnapshot(raw: fixture.state), refusal: nil)
            })
        let (session, coordinator) = try await makeSession(fixture.state, services: services)
        let before = try XCTUnwrap(session.state)
        XCTAssertTrue(coordinator.start(fixture.request))
        await commitGate.waitForEnter()
        coordinator.cancel()
        await commitGate.release()
        await coordinator.settle()
        XCTAssertEqual(session.state, before)
        XCTAssertEqual(commitCalls, 1)
        XCTAssertEqual(coordinator.lastOutcome, .cancelled)
    }

    @MainActor
    func testDeinitializingSessionCancelsGenerationAndHoldsLeaseThroughCleanup() async throws {
        let fixture = try generationFixture()
        let solveGate = TestGate()
        let cleanupGate = TestGate()
        let lease = SolveLease()
        var commitCalls = 0
        var cleanupCalls = 0
        let services = testServices(fixture,
            solve: { _, _ in
                await solveGate.enter()
                await solveGate.waitForRelease()
                return fixture.output
            },
            commit: { state, _, _, _, _, _, _, _ in
                commitCalls += 1
                return RotaResult(ok: true, state: state + Data(" ".utf8),
                                  snapshot: RotaSnapshot(raw: fixture.state), refusal: nil)
            },
            cleanUp: {
                cleanupCalls += 1
                await cleanupGate.enter()
                await cleanupGate.waitForRelease()
            })
        var ownerPair: (DocumentSession, GenerationCoordinator)? =
            try await makeSession(fixture.state, lease: lease, services: services)
        let coordinator = try XCTUnwrap(ownerPair?.1)
        let weakSession = WeakSession(try XCTUnwrap(ownerPair?.0))
        let fileURL = try XCTUnwrap(ownerPair?.0.store.fileURL)
        let before = try Data(contentsOf: fileURL)
        XCTAssertTrue(coordinator.start(fixture.request))
        await solveGate.waitForEnter()
        ownerPair = nil
        try await waitUntil("document session deinitializes") { weakSession.value == nil }
        await cleanupGate.waitForEnter()
        XCTAssertTrue(coordinator.isBusy)
        XCTAssertNotNil(lease.owner, "the lease remains held while engine cleanup is gated")
        await cleanupGate.release()
        await solveGate.release()
        await coordinator.settle()
        XCTAssertEqual(commitCalls, 0, "late output from an ownerless job is never committed")
        XCTAssertEqual(cleanupCalls, 1)
        XCTAssertEqual(try Data(contentsOf: fileURL), before, "the document receives no write")
        XCTAssertNil(lease.owner)
        XCTAssertEqual(coordinator.lastOutcome, .cancelled)
    }

    @MainActor
    func testCancellationFromPreparedCallbackNeverStartsSolve() async throws {
        let fixture = try generationFixture()
        var solveCalls = 0
        var finishedCalls = 0
        let services = testServices(fixture,
            solve: { _, _ in
                solveCalls += 1
                return fixture.output
            })
        let (session, coordinator) = try await makeSession(fixture.state, services: services)
        let before = try XCTUnwrap(session.state)
        coordinator.onPrepared = { _, _ in coordinator.cancel() }
        coordinator.onFinished = { _, snapshot in
            XCTAssertNil(snapshot)
            finishedCalls += 1
        }
        XCTAssertTrue(coordinator.start(fixture.request))
        await coordinator.settle()
        XCTAssertEqual(solveCalls, 0)
        XCTAssertEqual(finishedCalls, 1)
        XCTAssertEqual(session.state, before)
        XCTAssertEqual(coordinator.lastOutcome, .cancelled)
    }

    @MainActor
    func testRestoreOfTheSameJSONInvalidatesPendingGenerationWithoutAWrite() async throws {
        let fixture = try generationFixture()
        let solveGate = TestGate()
        let services = testServices(fixture,
            solve: { _, _ in
                await solveGate.enter()
                await solveGate.waitForRelease()
                return fixture.output
            })
        let (session, coordinator) = try await makeSession(fixture.state, services: services)
        let before = try XCTUnwrap(session.state)
        let initialEpoch = session.loadEpoch
        XCTAssertTrue(coordinator.start(fixture.request))
        await solveGate.waitForEnter()
        let restore = Task { await session.replaceState(fixture.state) }
        try await waitUntil("restore invalidates generation epoch") { session.loadEpoch > initialEpoch }
        await solveGate.release()
        await restore.value
        await coordinator.settle()
        XCTAssertEqual(session.state, before)
        XCTAssertEqual(coordinator.lastOutcome, .cancelled)
    }

    @MainActor
    func testRefusalAndTimeoutDoNotWriteAndRetryTheExactRequest() async throws {
        let fixture = try generationFixture()
        var preparedRequests: [Data] = []
        var refused = true
        var timedOut = true
        var commits = 0
        let services = testServices(fixture,
            prepare: { state, departmentId, month, editing, generation in
                preparedRequests.append(generation)
                if refused {
                    refused = false
                    return .refused(RotaRefusal(code: "read-only", message: nil))
                }
                return .ready(RotaPreparedGeneration(input: fixture.input, preparation: fixture.generation,
                                                     budgetMilliseconds: 1, snapshot: RotaSnapshot(raw: state)))
            },
            solve: { _, _ in
                if timedOut {
                    timedOut = false
                    throw EngineError.timedOut
                }
                return fixture.output
            },
            commit: { state, _, _, _, _, _, _, _ in
                commits += 1
                return RotaResult(ok: true, state: state, snapshot: RotaSnapshot(raw: fixture.state), refusal: nil)
            })
        let (session, coordinator) = try await makeSession(fixture.state, services: services)
        let before = try XCTUnwrap(session.state)
        XCTAssertTrue(coordinator.start(fixture.request))
        await coordinator.settle()
        XCTAssertEqual(session.state, before)
        XCTAssertTrue(coordinator.retry())
        await coordinator.settle()
        XCTAssertTrue(coordinator.retry())
        await coordinator.settle()
        XCTAssertEqual(preparedRequests, [fixture.generation, fixture.generation, fixture.generation])
        XCTAssertEqual(commits, 1)
        XCTAssertEqual(session.state, before)
    }

    @MainActor
    func testRecoveryWaitingForCleanupCannotOverwriteANewerReloadOrRestore() async throws {
        for newerRestore in [false, true] {
            let fixture = try generationFixture()
            let engine = await SharedEngine.get()
            let initialState = try await engine.migrate(fixture.state).json
            let solveGate = TestGate()
            let cleanupGate = TestGate()
            let services = testServices(fixture,
                solve: { _, _ in
                    await solveGate.enter()
                    await solveGate.waitForRelease()
                    return fixture.output
                },
                cleanUp: {
                    await cleanupGate.enter()
                    await cleanupGate.waitForRelease()
                })
            let (session, coordinator) = try await makeSession(initialState, lease: SolveLease(), services: services)
            let oldReplacement = try JSONText.settingMember(
                "lastBackupAt", to: JSONText.quoted("2026-04-01T01:00:00.000Z"), in: initialState)
            let expected = newerRestore
                ? try JSONText.settingMember("lastBackupAt", to: JSONText.quoted("2026-04-02T01:00:00.000Z"), in: initialState)
                : initialState
            XCTAssertTrue(coordinator.start(fixture.request))
            await solveGate.waitForEnter()
            let oldRestore = Task { await session.replaceState(oldReplacement) }
            await cleanupGate.waitForEnter()
            let epoch = session.loadEpoch
            let newer = Task {
                if newerRestore {
                    await session.replaceState(expected)
                } else {
                    await session.load()
                }
            }
            try await waitUntil("newer recovery invalidates the waiting restore") { session.loadEpoch > epoch }
            await cleanupGate.release()
            await solveGate.release()
            await oldRestore.value
            await newer.value
            let expectedObject = try XCTUnwrap(JSONSerialization.jsonObject(with: expected) as? NSDictionary)
            XCTAssertEqual(try JSONSerialization.jsonObject(with: XCTUnwrap(session.state)) as? NSDictionary,
                           expectedObject, "the older restore cannot resume over a newer recovery")
            XCTAssertFalse(session.pendingSave)
            XCTAssertFalse(session.conflict)
            let saved = try await session.store.load(using: await SharedEngine.get())
            XCTAssertEqual(try JSONSerialization.jsonObject(with: XCTUnwrap(saved.state)) as? NSDictionary,
                           expectedObject, "the older restore must not overwrite storage either")
        }
    }

    @MainActor
    private func makeSession(_ state: Data, lease: SolveLease = .shared, services: GenerationCoordinator.Services,
                             pro: ProAccess? = nil) async throws
        -> (DocumentSession, GenerationCoordinator) {
        let folder = try StoreFolder.make()
        let pro = if let pro { pro } else { await TestPro.entitled() }
        let session = DocumentSession(store: DocumentStore(directory: folder),
                                      engine: { await SharedEngine.get() },
                                      generationFactory: { session in
                                          GenerationCoordinator(session: session, lease: lease, services: services)
                                      },
                                      pro: pro)
        await session.replaceState(state)
        return (session, session.generation)
    }

    @MainActor
    private func testServices(
        _ fixture: GenerationFixture,
        prepare: (@MainActor (Data, String, String, Bool, Data) async throws -> RotaPreparationResult)? = nil,
        solve: (@MainActor (Data, Duration) async throws -> Data)? = nil,
        commit: (@MainActor (Data, String, String, Bool, Data, Data, String, Bool) async throws -> RotaResult)? = nil,
        cleanUp: (@MainActor () async -> Void)? = nil
    ) -> GenerationCoordinator.Services {
        let actualPrepare = prepare ?? { state, _, _, _, generation in
            .ready(RotaPreparedGeneration(input: fixture.input, preparation: generation, budgetMilliseconds: 1,
                                          snapshot: RotaSnapshot(raw: state)))
        }
        let actualSolve = solve ?? { _, _ in fixture.output }
        let actualCommit = commit ?? { state, _, _, _, _, _, _, _ in
            RotaResult(ok: true, state: state, snapshot: RotaSnapshot(raw: fixture.state), refusal: nil)
        }
        let actualCleanup = cleanUp ?? {}
        return GenerationCoordinator.Services(prepare: actualPrepare, solve: actualSolve, commit: actualCommit,
                                              cleanUp: actualCleanup, now: { Date() })
    }

    private struct GenerationFixture {
        let state: Data
        let generation: Data
        let input: Data
        let output: Data
        let request: GenerationCoordinator.Request
    }

    @MainActor
    private func generationFixture() throws -> GenerationFixture {
        let object = try XCTUnwrap(JSONSerialization.jsonObject(with: Fixture.data("rota-generation-goldens.json")) as? [String: Any])
        let item = try XCTUnwrap((object["cases"] as? [[String: Any]])?.first)
        let state = Data(try XCTUnwrap(item["initialState"] as? String).utf8)
        let generation = try JSONSerialization.data(withJSONObject: XCTUnwrap(item["generation"]))
        let input = try JSONSerialization.data(withJSONObject: XCTUnwrap(item["input"]))
        let output = try JSONSerialization.data(withJSONObject: XCTUnwrap(item["result"]))
        return GenerationFixture(
            state: state,
            generation: generation,
            input: input,
            output: output,
            request: .init(departmentId: try XCTUnwrap(item["departmentId"] as? String),
                           month: try XCTUnwrap(item["month"] as? String), editing: true, generation: generation))
    }
}

@MainActor
private final class WeakSession {
    weak var value: DocumentSession?

    init(_ value: DocumentSession) {
        self.value = value
    }
}
