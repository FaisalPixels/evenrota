// The doctor import's review edits (the web's ImportDoctorsDialog patchRow
// calls, plan 005): what one change in a review row does to that row. Rows
// are the review's own state, not department data; Confirm hands them to
// the core's applyDoctorImport.
import Foundation

nonisolated enum ImportRowEdit {
    /// The "Add" tick.
    static func include(_ row: ImportRow, _ on: Bool) -> ImportRow {
        var next = row
        next.include = on
        return next
    }

    /// Choosing a Grade sets high confidence and clears "No Grade recognised";
    /// choosing none adds it back.
    static func grade(_ row: ImportRow, _ gradeId: String?, noGradeProblem: String) -> ImportRow {
        var next = row
        let chosen = (gradeId ?? "").isEmpty ? nil : gradeId
        next.gradeId = chosen
        next.gradeConfidence = chosen == nil ? nil : "high"
        if chosen != nil {
            next.problems = row.problems.filter { $0 != noGradeProblem }
        } else {
            var problems: [String] = []
            for problem in row.problems + [noGradeProblem] where !problems.contains(problem) { problems.append(problem) }
            next.problems = problems
        }
        return next
    }

    static func level(_ row: ImportRow, _ level: Int?) -> ImportRow {
        var next = row
        next.trainingLevel = level
        return next
    }

    /// The phone as typed, trimmed; blank is none.
    static func phone(_ row: ImportRow, _ text: String) -> ImportRow {
        var next = row
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        next.phone = trimmed.isEmpty ? nil : trimmed
        return next
    }

    /// The Unit picker: an existing Unit's id, the row's own new Unit name, or "" for none.
    static func unit(_ row: ImportRow, _ value: String, units: [DepartmentSnapshot.Unit]) -> ImportRow {
        var next = row
        if let existing = units.first(where: { $0.id == value }) {
            next.unitId = existing.id
            next.unitName = existing.name
        } else {
            next.unitId = nil
            next.unitName = value.isEmpty ? nil : value
        }
        return next
    }

    /// The "Check" badge: an included row with no Grade, or a guessed one.
    static func needsCheck(_ row: ImportRow) -> Bool {
        row.include && (row.gradeId == nil || row.gradeConfidence == "low")
    }
}
