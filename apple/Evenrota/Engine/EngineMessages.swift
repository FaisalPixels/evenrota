// The Swift side of the core's message protocol (apple/core/protocol.ts).
// Requests and replies are Codable wrappers; the payloads inside them stay raw
// JSON text, so department data is never decoded into a Swift model
// (ADR 0002: a typical Codable model kept 15 of 145 key paths).
import Foundation

/// What the core can do. Raw values are the TypeScript `CoreKind` names.
nonisolated enum EngineKind: String, Codable, Sendable, CaseIterable {
    case warmup
    case generate
    case validateRota
    case whatWouldItTake
    case slotCandidates
    case checkDepartment
    case migrate
    case parseRotaGrid
    case canonicalResult
    case solveBudget

    // Plan 207 (apple/core/import.ts): the rota-import readers. They take
    // file bytes plus review input as JSON and return the web functions' own
    // results, through the same `{ value, idsUsed }` shape as the setup kinds.
    case readRotaBoxes
    case readRotaPdf
    case rotaFilesInit, reviewInit, reviewHelpers, buildPlan, applyRotaImport

    // Plan 206 (apple/core/setup.ts): the shared setup operations, one kind
    // each. They take the AppState and a department id and return the new
    // AppState, through SetupCore.
    case setDepartmentName, setWeekendDays, setSessionHours, sessionHoursInputProblem, setTrainingYearStartMonth, setUnitLabel
    case setLateFinishAfter, setBurdenWeight
    case addGrade, renameGrade, setGradeResident, removeGrade, reapplyPreset
    case addUnit, renameUnit, removeUnit, upsertDoctor, upsertResident, deleteDoctor
    case applyDoctorImport
    // Plan 206b (apple/core/setup.ts): steps 4-6, through the same shared
    // operations. They take the AppState and a department id and return the
    // new AppState, through SetupCore.
    case addTemplateSlots, moveSlot, upsertSlot, removeSlot
    case setAcademicDayEnabled, patchAcademicDay, setAcademicGradeReleased, addAcademicDoctor, removeAcademicDoctor
    case patchRule, setRuleGradeLimit, setTrainingLevelLimit, setClinicPostCallPart, resetRulesToPreset
    // Plan 222b (apple/core/setup.ts): the shared rule-pack operation and the
    // pack list/diff payloads. No pack logic lives in Swift.
    case applyRulePack
    case ensureFirstMonth, setFirstMonth, setOpeningCell, setOpeningTotal, setHolidayWorked
    case skipOpeningBalance, completeSetup
    // Plan 230 (apple/core/directory.ts): the shared hospital-directory
    // operations, one kind each. The payloads are flat like
    // `HospitalUpsertInput`; replies reuse the `{value, idsUsed}` shape,
    // through DirectoryCore.
    case directoryHospitalUpsert, directoryHospitalDelete
    case directoryEntryUpsert, directoryEntryRetire, directoryEntryReopen, directoryEntryDelete
    case directoryMarkChecked, directoryApplyImport, directorySearch
    // The state-level and read-only setup helpers, and table reading.
    case newDepartmentRecord, sampleDepartmentRecord, addDepartment, doctorFromForm
    case setupView, gradeUsers, presetFor, currentAttachment, dateRange
    case thisMonthRange, thisQuarterRange, inheritedSummary, readable
    case readTableFile, readPastedText, detectColumns, buildRows, importSummary
    case slotFromForm, cyclePreview, gradeSelection, templateSlots, callHoursEnd, createsPostCallDay
    case rulesCatalog, rulePacks, rulePackDiff, openingBalanceView
    // Plan 209 (apple/core/inputs.ts): the shared monthly-inputs operations.
    // Record operations (Leave, Day-off Requests, Preferences, Holidays,
    // deadlines and the cap), read-only helpers, the aggregate inputsView,
    // and the two Umm al-Qura kinds.
    case inputsView, previewLeaveBalances, canApprove, dayOffUnfillable
    case rotaView, rotaCandidates, rotaPreviewEdit, rotaCommitEdit, rotaRestoreSnapshot, rotaDiscardChanges
    case rotaPrepareGeneration, rotaCommitGeneration
    case rotaPrepareExplanation, rotaPreviewExplanation, rotaCommitExplanation
    case rotaPreviewPublish, rotaCommitPublish, rotaRevisionHistory
    case rotaExport
    case fairnessView
    case compareView
    case comparePrepare
    case compareReview
    case compareUseDraft
    case applyLeaveFrom, emptyLeaveDraft
    case upsertLeave, removeLeave, setLeaveEntitlement
    case addDayOffRequest, setRequestStatus, removeDayOffRequest
    case upsertPreference, removePreference
    case addHoliday, editHolidayAt, removeHolidayAt, addSaudiHolidays
    case setDeadline, setRequestCap, shiftMonth, rangeErrors
    case hijriParts, saudiHolidays

    /// The kinds that run the solver; each gets a fresh Web Worker.
    var solves: Bool { self == .generate || self == .whatWouldItTake }
}

/// One request to the core. `payload` is the input as JSON text.
nonisolated struct EngineRequest: Codable, Sendable {
    let id: Int
    let kind: EngineKind
    let payload: String
}

/// One reply from the core. On success `result` is the output as JSON text.
nonisolated struct EngineReply: Codable, Sendable {
    let id: Int
    let ok: Bool
    let result: String?
    let ms: Double?
    let code: String?
    let error: String?
}

/// A successful reply: the raw JSON the engine returned, and the time it took inside the worker.
nonisolated struct EngineOutput: Sendable {
    let json: Data
    let workerMilliseconds: Double
}

nonisolated enum EngineError: Error, Equatable, Sendable, CustomStringConvertible {
    /// cancel() stopped the request; its worker was terminated.
    case cancelled
    /// A newer request on the same lane replaced this one; its result was dropped.
    case superseded
    /// The engine itself threw (bad input, for example). The message is the engine's.
    case engine(String)
    /// The worker failed to load or crashed.
    case workerFailed(String)
    /// The web content process ended while the request was running. The engine
    /// has been restarted; the request can be tried again.
    case restarted
    /// A non-solve request (table reading, setup operations) took longer
    /// than `EngineHost.nonSolveTimeout`. Solve kinds are excluded.
    case timedOut
    /// The core's host page could not be loaded.
    case notReady(String)
    /// A reply that does not follow the protocol.
    case badReply(String)

    var description: String {
        switch self {
        case .cancelled: "The engine request was cancelled."
        case .superseded: "A newer engine request replaced this one."
        case .engine(let message): "The engine reported an error: \(message)"
        case .workerFailed(let message): "The engine worker failed: \(message)"
        case .restarted: "The engine stopped unexpectedly and was restarted. Try again."
        case .timedOut: "The engine request took too long. Try again."
        case .notReady(let message): "The engine could not start: \(message)"
        case .badReply(let message): "The engine sent a reply that could not be read: \(message)"
        }
    }
}

/// Builds JSON objects whose members are raw JSON (kept byte for byte) or strings.
nonisolated enum RawJSON {
    enum Member: Sendable {
        case raw(Data)
        case string(String)
    }

    static func object(_ members: [(String, Member)]) -> Data {
        var out = Data("{".utf8)
        for (index, (key, member)) in members.enumerated() {
            if index > 0 { out.append(Data(",".utf8)) }
            out.append(quoted(key))
            out.append(Data(":".utf8))
            switch member {
            case .raw(let data): out.append(data)
            case .string(let text): out.append(quoted(text))
            }
        }
        out.append(Data("}".utf8))
        return out
    }

    private static func quoted(_ text: String) -> Data {
        // A JSON string literal; JSONEncoder never fails on a String.
        (try? JSONEncoder().encode(text)) ?? Data("\"\"".utf8)
    }
}
