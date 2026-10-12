// The rota import UI walk (plan 207 step 6): a two-month import from an
// invented .xlsx and the invented PDF end to end — merge one suggested
// person, map one Units spelling, replace an existing month, Confirm — plus
// a read cancelled mid-flight that changes nothing. Invented files only,
// written into the simulator's Files storage and picked through the system
// picker; no binary is committed.
import XCTest

final class RotaImportUITests: XCTestCase {
    /// April: three Slot columns, a close spelling to merge, and a Units
    /// table with one spelling to map.
    static let aprilRows: [[String]] = [
        ["Date", "Day", "Consultant", "Senior", "Jonior ward"],
        ["1-Apr-26", "Wed", "Dahban", "Hatal", "Fawwaz"],
        ["2-Apr-26", "Thu", "Dahban", "Hatal", "Zumar"],
        ["3-Apr-26", "Fri", "Dahban", "Hatal", "Fawaz"],
        ["4-Apr-26", "Sat", "Dahban", "Hatal", "Fawwaz"],
        [],
        ["Units distribution"],
        ["Units", "Consultant", "Junior"],
        ["Unit 1", "Dahban", "Fawwaz"],
        ["", "", "Talal"],
    ]

    @MainActor private func writeFiles() throws -> URL {
        let storage = try LocalFiles.folder()
        try LocalFiles.clean(storage)
        try MinimalXLSX.workbook(rows: Self.aprilRows).write(to: storage.appending(path: "april.xlsx"))
        try RotaImportPDF.june.write(to: storage.appending(path: "june.pdf"))
        return storage
    }

    @MainActor private func openImport(_ app: XCUIApplication) {
        openSettings(app)
        tapVisible(app.buttons["settings.importRota"], in: app)
        XCTAssertTrue(app.buttons["import.file"].waitForExistence(timeout: 10))
    }

    @MainActor private func pickThroughFilesStage(_ app: XCUIApplication, _ name: String) throws {
        tapVisible(app.buttons["import.file"], in: app)
        try pick(name, in: app)
        XCTAssertTrue(app.staticTexts["import.file.\(name)"].waitForExistence(timeout: 30), "\(name) is read")
    }

    @MainActor private func chooseGrade(_ app: XCUIApplication, picker: String) throws {
        try chooseMenuOption(pickerId: picker, option: "Consultant", in: app)
    }

    /// Slots → doctors → units → summary with the scripted review answers.
    /// `months` selects which summary lines must read "already in the department".
    @MainActor private func review(june: Bool, months: [String], in app: XCUIApplication) throws {
        // Slots: the Consultant column takes the sample department's Consultant Grade.
        try chooseGrade(app, picker: "import.slot.Consultant.grade")
        tapVisible(app.buttons["import.continue"], in: app)
        // Doctors: merge the suggested person, grade the consultant.
        XCTAssertTrue(app.buttons["import.merge.junior:fawaz"].waitForExistence(timeout: 15), "the merge is suggested")
        tapVisible(app.buttons["import.merge.junior:fawaz"], in: app)
        XCTAssertTrue(app.staticTexts["import.merge.junior:fawaz.done"].waitForExistence(timeout: 10))
        try chooseGrade(app, picker: "import.person.consultant:dahban.grade")
        tapVisible(app.buttons["import.continue"], in: app)
        // Units: map the unmatched spelling.
        try chooseMenuOption(pickerId: "import.unmatched.junior:talal", option: "Fawwaz", in: app)
        tapVisible(app.buttons["import.continue"], in: app)
        // Summary: the first month is suggested; stored months read kept.
        let firstMonth = app.textFields["import.firstMonth"]
        XCTAssertTrue(firstMonth.waitForExistence(timeout: 10))
        XCTAssertEqual(firstMonth.value as? String, june ? "2026-07" : "2026-05")
        for month in months {
            XCTAssertTrue(app.staticTexts["import.month.\(month)"].waitForExistence(timeout: 5))
        }
    }

    @MainActor func testRotaImportTwoMonthWalk() throws {
        let storage = try writeFiles()
        let app = XCUIApplication()
        app.launchArguments += ["-EvenrotaResetStore", "YES"]
        app.launch()
        openSetup(app)
        tapVisible(app.buttons["newDepartment.sample"], in: app)
        XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))

        // First import: April alone, reviewed and confirmed.
        openImport(app)
        try pickThroughFilesStage(app, "april.xlsx")
        tapVisible(app.buttons["import.continue"], in: app)
        try review(june: false, months: ["2026-04"], in: app)
        tapVisible(app.buttons["import.confirm"], in: app)
        XCTAssertTrue(app.staticTexts["import.doneText"].waitForExistence(timeout: 30), "April is applied")
        tapVisible(app.buttons["import.close"], in: app)

        // Second import: April again plus June. April exists, so it reads
        // kept until its replace tick; June is new. Confirm replaces April.
        openImport(app)
        try pickThroughFilesStage(app, "april.xlsx")
        try pickThroughFilesStage(app, "june.pdf")
        tapVisible(app.buttons["import.continue"], in: app)
        try review(june: true, months: ["2026-04", "2026-06"], in: app)
        tapVisible(app.switches["import.replace.2026-04"], in: app)
        tapVisible(app.buttons["import.confirm"], in: app)
        XCTAssertTrue(app.staticTexts["import.doneText"].waitForExistence(timeout: 30), "April is replaced and June added")
        tapVisible(app.buttons["import.close"], in: app)
        try LocalFiles.clean(storage)
    }

    /// A read cancelled mid-flight: the sheet closes, reopening shows no
    /// files, and nothing lands in the review.
    @MainActor func testDismissDuringReadLeavesNoTrace() throws {
        let storage = try writeFiles()
        let app = XCUIApplication()
        app.launchArguments += ["-EvenrotaResetStore", "YES"]
        app.launch()
        openSetup(app)
        tapVisible(app.buttons["newDepartment.sample"], in: app)
        XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))

        openImport(app)
        tapVisible(app.buttons["import.file"], in: app)
        try pick("june.pdf", in: app)
        // No waiting: cancel at once, mid-read.
        tapVisible(app.buttons["import.cancel"], in: app)
        XCTAssertFalse(app.buttons["import.file"].waitForExistence(timeout: 5), "the sheet is dismissed")

        openImport(app)
        XCTAssertFalse(app.staticTexts["import.file.june.pdf"].exists, "the late read lands nowhere")
        XCTAssertFalse(app.buttons["import.continue"].isEnabled, "nothing to review")
        tapVisible(app.buttons["import.cancel"], in: app)
        try LocalFiles.clean(storage)
    }

    /// Clear the sheet's navigation bar before opening a Menu. XCTest can
    /// call a partially covered Menu hittable while its tap lands on the bar.
    @MainActor private func tapMenuPicker(_ picker: XCUIElement, id: String, in app: XCUIApplication) throws {
        let scroll = app.scrollViews.containing(.button, identifier: id).firstMatch
        XCTAssertTrue(scroll.waitForExistence(timeout: 5), "the \(id) review scroll view")
        func visibleRegion() -> CGRect {
            var region = scroll.frame.intersection(app.windows.firstMatch.frame)
            for bar in app.navigationBars.allElementsBoundByIndex where bar.frame.intersects(region) {
                let top = max(region.minY, bar.frame.maxY)
                region = CGRect(x: region.minX, y: top, width: region.width, height: max(0, region.maxY - top))
            }
            return region.insetBy(dx: 0, dy: 44)
        }
        for attempt in 0..<12 {
            let region = visibleRegion()
            let frame = picker.frame
            print("208-picker-placement attempt=\(attempt) picker=\(frame) visible=\(region)")
            if picker.isHittable && region.contains(frame) { break }
            // Start in the scroll gutter, clear of text fields and Menus.
            // The previous center drag could be consumed by those controls.
            // Measure each correction and release without a momentum fling;
            // neither endpoint approaches the sheet's dismissal/navigation area.
            let delta = max(-120, min(120, region.midY - frame.midY))
            let origin = app.coordinate(withNormalizedOffset: .zero)
            let x = region.maxX - 8
            let start = origin.withOffset(CGVector(dx: x, dy: region.midY - delta / 2))
            let end = origin.withOffset(CGVector(dx: x, dy: region.midY + delta / 2))
            start.press(forDuration: 0.05, thenDragTo: end, withVelocity: 100, thenHoldForDuration: 0.2)
        }
        let clear = picker.isHittable && visibleRegion().contains(picker.frame)
        XCTAssertTrue(clear, "the \(id) picker is fully clear of the navigation bar")
        guard clear else { throw NSError(domain: "RotaImportUITests", code: 1) }
        picker.tap()
    }

    /// A Menu picker driven by option label, as the setup tests drive them.
    @MainActor func chooseMenuOption(pickerId: String, option label: String, in app: XCUIApplication) throws {
        let picker = app.buttons[pickerId]
        XCTAssertTrue(picker.waitForExistence(timeout: 5), "the \(pickerId) picker")
        var option = app.buttons[label].firstMatch
        for _ in 0..<2 {
            try tapMenuPicker(picker, id: pickerId, in: app)
            if option.waitForExistence(timeout: 5) { break }
            option = app.buttons[label].firstMatch
        }
        XCTAssertTrue(option.exists, "the \(label) option")
        option.tap()
        let selected = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label CONTAINS %@", label), object: picker)
        XCTAssertEqual(XCTWaiter.wait(for: [selected], timeout: 5), .completed, "the \(pickerId) selection is \(label)")
    }
}
