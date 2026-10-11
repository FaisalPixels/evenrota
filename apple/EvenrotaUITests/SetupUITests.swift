// Plan 206 step 4 (UI): the setup steps 1–3 and the doctor import, on
// iPhone and iPad. Invented data only:
//   - create a department (the sample) and walk steps 1–3, audited in light
//     and in dark mode at the largest accessibility text size;
//   - add a doctor through the form;
//   - import doctors from pasted text and from a hand-built invented .xlsx
//     (a stored-zip workbook written into the simulator's Files storage);
//   - right-to-left mirroring of the step navigation;
//   - iPad landscape geometry for the setup card.
import XCTest

final class SetupUITests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    override func tearDown() {
        MainActor.assumeIsolated {
            XCUIDevice.shared.orientation = .portrait
            XCUIDevice.shared.appearance = .light
        }
    }

    // MARK: Walking steps 1–3

    @MainActor func testCreateDepartmentAndWalkSteps123() throws {
        let app = XCUIApplication()
        app.launchArguments += ["-EvenrotaResetStore", "YES"]
        app.launch()
        openSetup(app)
        XCTAssertTrue(app.buttons["newDepartment.sample"].waitForExistence(timeout: 10))
        settle(app)
        attachScreen(app, "setup-empty")
        try auditScreen(app)

        // Creating with an empty name explains instead of disabling.
        tapVisible(app.buttons["newDepartment.create"], in: app)
        XCTAssertTrue(app.staticTexts["Name is required"].waitForExistence(timeout: 5), "the required-name error")

        tapVisible(app.buttons["newDepartment.sample"], in: app)
        XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15), "the sample department opens setup")
        settle(app)
        attachScreen(app, "setup-root")

        // Rename through the department name field: the header updates only
        // once the core has applied the edit and autosaved it. The short name
        // also keeps the field's value inside the audit's single-line width.
        goToStep(app, "department")
        let nameField = app.textFields["setup.department.name"]
        tapVisible(nameField, in: app)
        nameField.tap(withNumberOfTaps: 3, numberOfTouches: 1)
        nameField.typeText("Test Dept")
        XCTAssertEqual(nameField.value as? String, "Test Dept", "the field takes the new name")
        app.navigationBars.buttons.firstMatch.tap()
        XCTAssertTrue(waitForLabel(app.staticTexts["setup.departmentName"].firstMatch, "Test Dept"), "the renamed department autosaves")

        for step in ["department", "people", "residents"] {
            goToStep(app, step)
            settle(app)
            attachScreen(app, "setup-\(step)")
            try auditScreen(app)
        }

        // Left to right, Back sits leading of Next.
        goToStep(app, "people")
        let back = app.buttons["setup.back"].firstMatch
        let next = app.buttons["setup.next"].firstMatch
        XCTAssertTrue(back.waitForExistence(timeout: 5))
        XCTAssertLessThan(back.frame.midX, next.frame.midX)

        // Dark mode at the largest accessibility text size: every step again.
        app.terminate()
        XCUIDevice.shared.appearance = .dark
        let again = XCUIApplication()
        again.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL", "-EvenrotaAppearance", "dark"]
        again.launch()
        openSetup(again)
        XCTAssertTrue(again.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
        for step in ["department", "people", "residents"] {
            goToStep(again, step)
            settle(again)
            attachScreen(again, "setup-\(step)-dark-AX5")
            try auditScreen(again)
        }
        XCUIDevice.shared.appearance = .light
    }

    // MARK: The doctor form

    @MainActor func testAddDoctorThroughTheForm() throws {
        let app = XCUIApplication()
        app.launchArguments += ["-EvenrotaResetStore", "YES"]
        app.launch()
        openSetup(app)
        tapVisible(app.buttons["newDepartment.sample"], in: app)
        XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
        goToStep(app, "people")

        tapVisible(app.buttons["setup.doctor.add"], in: app)
        XCTAssertTrue(app.otherElements["doctor.form"].waitForExistence(timeout: 10), "the doctor form opens")
        pause(app)
        attachScreen(app, "setup-doctor-form")
        try auditScreen(app)

        focusAndType(app.textFields["doctor.name"], "Test Doctor H", in: app)
        // The phone pad has no Return key and a tap while it is up races
        // focus, so put the keyboard down first (the proven tap-to-type path).
        if app.keyboards.buttons["Return"].exists { app.keyboards.buttons["Return"].tap() }
        focusAndType(app.textFields["doctor.phone"], "0500000008", in: app)
        try chooseMenuOption(pickerId: "doctor.grade", option: "Consultant", in: app)
        pause(app)
        tapVisible(app.buttons["doctor.save"], in: app)
        XCTAssertTrue(app.staticTexts["Test Doctor H"].waitForExistence(timeout: 20), "the saved doctor is listed")
        settle(app)
        attachScreen(app, "setup-doctor-saved")
        try auditScreen(app)

        // Dark mode at the largest accessibility text size: the form again.
        app.terminate()
        XCUIDevice.shared.appearance = .dark
        let dark = XCUIApplication()
        dark.launchArguments += ["-EvenrotaResetStore", "YES", "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL", "-EvenrotaAppearance", "dark"]
        dark.launch()
        openSetup(dark)
        tapVisible(dark.buttons["newDepartment.sample"], in: dark)
        XCTAssertTrue(dark.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
        goToStep(dark, "people")
        tapVisible(dark.buttons["setup.doctor.add"], in: dark)
        XCTAssertTrue(dark.otherElements["doctor.form"].waitForExistence(timeout: 10))
        pause(dark)
        attachScreen(dark, "setup-doctor-form-dark-AX5")
        try auditScreen(dark)
        XCUIDevice.shared.appearance = .light
    }

    // MARK: Import from pasted text

    @MainActor func testImportDoctorsFromPaste() throws {
        let app = XCUIApplication()
        app.launchArguments += ["-EvenrotaResetStore", "YES"]
        app.launch()
        openSetup(app)
        tapVisible(app.buttons["newDepartment.sample"], in: app)
        XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
        goToStep(app, "people")

        tapVisible(app.buttons["setup.importDoctors"], in: app)
        let paste = app.textViews["import.paste"]
        XCTAssertTrue(paste.waitForExistence(timeout: 10))
        focusAndType(paste, "Name,Grade,Phone\nTest Doctor J,Consultant,0500000010\nTest Doctor K,Consultant,0500000011\n", in: app)
        tapVisible(app.buttons["import.continue"], in: app)
        XCTAssertTrue(app.otherElements["import.columns"].waitForExistence(timeout: 15), "the columns stage")
        pause(app)
        attachScreen(app, "setup-import-columns")
        try auditScreen(app)

        tapVisible(app.buttons["import.continue"], in: app)
        XCTAssertTrue(app.staticTexts["import.summary"].waitForExistence(timeout: 15), "the review summary")
        pause(app)
        attachScreen(app, "setup-import-review")
        try auditScreen(app)

        tapVisible(app.buttons["import.confirm"], in: app)
        XCTAssertTrue(app.staticTexts["import.doneText"].waitForExistence(timeout: 20), "the import confirms")
        attachScreen(app, "setup-import-done")
        tapVisible(app.buttons["import.close"], in: app)
        XCTAssertTrue(app.staticTexts["Test Doctor J"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.staticTexts["Test Doctor K"].waitForExistence(timeout: 10))

        // Dark mode at the largest accessibility text size: source, columns
        // and review again.
        app.terminate()
        XCUIDevice.shared.appearance = .dark
        let dark = XCUIApplication()
        dark.launchArguments += ["-EvenrotaResetStore", "YES", "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL", "-EvenrotaAppearance", "dark"]
        dark.launch()
        openSetup(dark)
        tapVisible(dark.buttons["newDepartment.sample"], in: dark)
        XCTAssertTrue(dark.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
        goToStep(dark, "people")
        tapVisible(dark.buttons["setup.importDoctors"], in: dark)
        let darkPaste = dark.textViews["import.paste"]
        XCTAssertTrue(darkPaste.waitForExistence(timeout: 10))
        focusAndType(darkPaste, "Name,Grade,Phone\nTest Doctor J,Consultant,0500000010\n", in: dark)
        tapVisible(dark.buttons["import.continue"], in: dark)
        XCTAssertTrue(dark.otherElements["import.columns"].waitForExistence(timeout: 15))
        pause(dark)
        assertColumnPickersClear(dark)
        attachScreen(dark, "setup-import-columns-dark-AX5")
        try auditScreen(dark)
        tapVisible(dark.buttons["import.continue"], in: dark)
        XCTAssertTrue(dark.staticTexts["import.summary"].waitForExistence(timeout: 15))
        pause(dark)
        attachScreen(dark, "setup-import-review-dark-AX5")
        try auditScreen(dark)
        XCUIDevice.shared.appearance = .light
    }

    // MARK: Import from an invented .xlsx

    @MainActor func testImportDoctorsFromXlsx() throws {
        let storage = try LocalFiles.folder()
        try LocalFiles.clean(storage)
        let name = "evenrota-uitest-doctors.xlsx"
        try MinimalXLSX.doctors.write(to: storage.appending(path: name))

        let app = XCUIApplication()
        app.launchArguments += ["-EvenrotaResetStore", "YES"]
        app.launch()
        openSetup(app)
        tapVisible(app.buttons["newDepartment.sample"], in: app)
        XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
        goToStep(app, "people")

        tapVisible(app.buttons["setup.importDoctors"], in: app)
        XCTAssertTrue(app.buttons["import.file"].waitForExistence(timeout: 10))
        tapVisible(app.buttons["import.file"], in: app)
        try pick(name, in: app)
        XCTAssertTrue(app.staticTexts["import.fileLoaded"].waitForExistence(timeout: 20), "the workbook is read")
        XCTAssertFalse(app.otherElements["import.sheet"].exists, "one sheet needs no sheet picker")
        pause(app)
        attachScreen(app, "setup-import-xlsx-source")

        tapVisible(app.buttons["import.continue"], in: app)
        XCTAssertTrue(app.otherElements["import.columns"].waitForExistence(timeout: 15))
        tapVisible(app.buttons["import.continue"], in: app)
        XCTAssertTrue(app.staticTexts["import.summary"].waitForExistence(timeout: 15))
        pause(app)
        attachScreen(app, "setup-import-xlsx-review")
        try auditScreen(app)

        tapVisible(app.buttons["import.confirm"], in: app)
        XCTAssertTrue(app.staticTexts["import.doneText"].waitForExistence(timeout: 20))
        tapVisible(app.buttons["import.close"], in: app)
        XCTAssertTrue(app.staticTexts["Test Doctor L"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.staticTexts["Test Doctor M"].waitForExistence(timeout: 10))
        try LocalFiles.clean(storage)
    }

    // MARK: Right to left

    @MainActor func testStepNavigationMirrorsInRightToLeft() throws {
        let app = XCUIApplication()
        app.launchArguments += ["-EvenrotaResetStore", "YES", "-AppleTextDirection", "YES",
                                "-NSForceRightToLeftWritingDirection", "YES", "-EvenrotaForceRTL", "YES"]
        app.launch()
        openSetup(app)
        tapVisible(app.buttons["newDepartment.sample"], in: app)
        XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
        goToStep(app, "people")
        let back = app.buttons["setup.back"].firstMatch
        let next = app.buttons["setup.next"].firstMatch
        XCTAssertTrue(back.waitForExistence(timeout: 5))
        // Mirrored: Back sits trailing (right) of Next.
        XCTAssertGreaterThan(back.frame.midX, next.frame.midX)
        settle(app)
        attachScreen(app, "setup-rtl")
        try auditScreen(app)
    }

    // MARK: iPad landscape

    @MainActor func testSetupFitsTheWindowInLandscapeOnIPad() throws {
        guard UIDevice.current.userInterfaceIdiom == .pad else {
            throw XCTSkip("the setup landscape geometry is checked on iPad")
        }
        for orientation in [UIDeviceOrientation.landscapeLeft, .landscapeRight] {
            XCUIDevice.shared.orientation = orientation
            let app = XCUIApplication()
            app.launchArguments += ["-EvenrotaResetStore", "YES"]
            app.launch()
            let window = app.windows.firstMatch
            XCTAssertTrue(window.waitForExistence(timeout: 10))
            let wide = NSPredicate { object, _ in
                guard let element = object as? XCUIElement else { return false }
                return element.frame.width > element.frame.height
            }
            expectation(for: wide, evaluatedWith: window)
            waitForExpectations(timeout: 10)
            openSetup(app)
            tapVisible(app.buttons["newDepartment.sample"], in: app)
            XCTAssertTrue(app.staticTexts["setup.departmentName"].waitForExistence(timeout: 15))
            for step in ["department", "people", "residents"] {
                goToStep(app, step)
                let card = app.descendants(matching: .any)["section.card"].firstMatch
                XCTAssertTrue(card.waitForExistence(timeout: 5), "\(step): the step card exists")
                XCTAssertFalse(card.frame.isEmpty, "\(step): the card has a size")
                XCTAssertTrue(window.frame.contains(card.frame), "\(step): card \(card.frame) lies inside window \(window.frame)")
                attachScreen(app, "setup-landscape-\(step)")
            }
            app.terminate()
        }
    }

    // MARK: Menu pickers

    /// The import column pickers keep each label clear of its value: at the
    /// largest text size "— not read —" wraps onto several lines, and no
    /// value line may touch the label above it (plan 206 round 3).
    @MainActor func assertColumnPickersClear(_ app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        let labels = ["name": "Name", "grade": "Grade", "level": "Training Level", "phone": "Phone", "unit": "Unit"]
        var problems: [String] = []
        for id in ["name", "grade", "level", "phone", "unit"] {
            let picker = app.buttons["import.column.\(id)"]
            guard picker.waitForExistence(timeout: 10) else {
                problems.append("\(id): the picker is missing")
                continue
            }
            let expected = labels[id]!
            let valueTexts = picker.descendants(matching: .staticText).allElementsBoundByIndex.filter { $0.label != expected }
            let labelCandidates = app.staticTexts.matching(NSPredicate(format: "label == %@", expected)).allElementsBoundByIndex
            print("PICKER-GEOMETRY \(id): button \(picker.frame); value "
                + valueTexts.map { "\($0.label.debugDescription) \($0.frame)" }.joined(separator: " | ")
                + "; label " + labelCandidates.map { "\($0.frame)" }.joined(separator: " | "))
            // The label rendered for this row: the match nearest above (or
            // overlapping) the picker's button.
            let labelElement = labelCandidates
                .filter { $0.frame.maxY <= picker.frame.minY + 8 }
                .max { $0.frame.maxY < $1.frame.maxY } ?? labelCandidates.first
            guard let label = labelElement, let value = valueTexts.first else {
                problems.append("\(id): label or value element missing")
                continue
            }
            if label.frame.intersects(value.frame) {
                problems.append("\(id): label \(label.frame) meets value \(value.frame)")
            }
        }
        XCTAssertTrue(problems.isEmpty,
                      "every column label stays clear of its value: " + problems.joined(separator: "; "),
                      file: file, line: line)
    }

    /// Taps a menu picker and chooses the option with this label.
    @MainActor func chooseMenuOption(pickerId: String, option label: String, in app: XCUIApplication) throws {
        let picker = app.buttons[pickerId]
        XCTAssertTrue(picker.waitForExistence(timeout: 5), "the \(pickerId) picker")
        picker.tap()
        let option = app.buttons[label].firstMatch
        if !option.waitForExistence(timeout: 5) {
            print("MENU-TREE \(app.debugDescription)")
        }
        XCTAssertTrue(option.exists, "the \(label) option")
        option.tap()
    }
}

/// A minimal single-sheet workbook (stored zip entries, inline strings) with
/// invented doctors, written into the simulator's Files storage so the import
/// picks it through the system's file picker. No binary is committed.
enum MinimalXLSX {
    static let doctors: Data = workbook(rows: [
        ["Name", "Grade", "Phone"],
        ["Test Doctor L", "Consultant", "0500000012"],
        ["Test Doctor M", "Consultant", "0500000013"],
    ])

    static func workbook(rows: [[String]]) -> Data {
        let sheet = sheetXML(rows: rows)
        let files: [(String, Data)] = [
            ("[Content_Types].xml", Data(contentTypes.utf8)),
            ("_rels/.rels", Data(rootRels.utf8)),
            ("xl/workbook.xml", Data(workbookXML.utf8)),
            ("xl/_rels/workbook.xml.rels", Data(workbookRels.utf8)),
            ("xl/worksheets/sheet1.xml", Data(sheet.utf8)),
        ]
        var out = Data()
        var central = Data()
        for (name, bytes) in files {
            let offset = out.count
            out.append(localHeader(name: name, bytes: bytes))
            out.append(bytes)
            central.append(centralHeader(name: name, bytes: bytes, offset: offset))
        }
        let centralStart = out.count
        out.append(central)
        out.append(endOfCentral(count: files.count, centralStart: centralStart, centralSize: central.count))
        return out
    }

    private static func sheetXML(rows: [[String]]) -> String {
        var xml = #"<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>"#
        for (r, row) in rows.enumerated() {
            xml += #"<row r="\#(r + 1)">"#
            for (c, cell) in row.enumerated() {
                let ref = "\(column(c))\(r + 1)"
                xml += #"<c r="\#(ref)" t="inlineStr"><is><t>\#(escaped(cell))</t></is></c>"#
            }
            xml += "</row>"
        }
        return xml + "</sheetData></worksheet>"
    }

    private static func column(_ index: Int) -> String {
        var name = ""
        var i = index
        repeat {
            name = String(UnicodeScalar(65 + i % 26)!) + name
            i = i / 26 - 1
        } while i >= 0
        return name
    }

    private static func escaped(_ text: String) -> String {
        text.replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;")
    }

    private static let contentTypes = #"""
        <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
        <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>
        """#

    private static let rootRels = #"""
        <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
        <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>
        """#

    private static let workbookXML = #"""
        <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
        <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Doctors" sheetId="1" r:id="rId1"/></sheets></workbook>
        """#

    private static let workbookRels = #"""
        <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
        <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>
        """#

    // MARK: Stored zip entries (no compression)

    private static func localHeader(name: String, bytes: Data) -> Data {
        var header = Data()
        header.appendUInt32(0x04034B50)
        header.appendUInt16(20)
        header.appendUInt16(0)
        header.appendUInt16(0) // stored
        header.appendUInt16(0)
        header.appendUInt16(0)
        header.appendUInt32(crc32(bytes))
        header.appendUInt32(UInt32(bytes.count))
        header.appendUInt32(UInt32(bytes.count))
        let nameBytes = Data(name.utf8)
        header.appendUInt16(UInt16(nameBytes.count))
        header.appendUInt16(0)
        header.append(nameBytes)
        return header
    }

    private static func centralHeader(name: String, bytes: Data, offset: Int) -> Data {
        var header = Data()
        header.appendUInt32(0x02014B50)
        header.appendUInt16(20)
        header.appendUInt16(20)
        header.appendUInt16(0)
        header.appendUInt16(0) // stored
        header.appendUInt16(0)
        header.appendUInt16(0)
        header.appendUInt32(crc32(bytes))
        header.appendUInt32(UInt32(bytes.count))
        header.appendUInt32(UInt32(bytes.count))
        let nameBytes = Data(name.utf8)
        header.appendUInt16(UInt16(nameBytes.count))
        header.appendUInt16(0)
        header.appendUInt16(0)
        header.appendUInt16(0)
        header.appendUInt16(0)
        header.appendUInt32(0)
        header.appendUInt32(UInt32(offset))
        header.append(nameBytes)
        return header
    }

    private static func endOfCentral(count: Int, centralStart: Int, centralSize: Int) -> Data {
        var end = Data()
        end.appendUInt32(0x06054B50)
        end.appendUInt16(0)
        end.appendUInt16(0)
        end.appendUInt16(UInt16(count))
        end.appendUInt16(UInt16(count))
        end.appendUInt32(UInt32(centralSize))
        end.appendUInt32(UInt32(centralStart))
        end.appendUInt16(0)
        return end
    }

    private static func crc32(_ data: Data) -> UInt32 {
        var table = [UInt32](repeating: 0, count: 256)
        for i in 0..<256 {
            var c = UInt32(i)
            for _ in 0..<8 { c = c & 1 == 1 ? 0xEDB88320 ^ (c >> 1) : c >> 1 }
            table[i] = c
        }
        var crc: UInt32 = 0xFFFF_FFFF
        for byte in data { crc = table[Int((crc ^ UInt32(byte)) & 0xFF)] ^ (crc >> 8) }
        return crc ^ 0xFFFF_FFFF
    }
}

private extension Data {
    mutating func appendUInt16(_ value: UInt16) {
        append(UInt8(value & 0xFF))
        append(UInt8((value >> 8) & 0xFF))
    }

    mutating func appendUInt32(_ value: UInt32) {
        append(UInt8(value & 0xFF))
        append(UInt8((value >> 8) & 0xFF))
        append(UInt8((value >> 16) & 0xFF))
        append(UInt8((value >> 24) & 0xFF))
    }
}

extension XCTestCase {
    /// Scrolls until the element is on screen and clear of the floating tab bar, then taps it.
    @MainActor func tapVisible(_ element: XCUIElement, in app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(element.waitForExistence(timeout: 10), "\(element) exists", file: file, line: line)
        for _ in 0..<12 {
            let bar = app.tabBars.firstMatch
            let covered = bar.exists && bar.frame.intersects(element.frame)
            if element.isHittable && !covered { break }
            let window = app.windows.firstMatch.frame
            if element.frame.minY < window.midY / 2 { app.swipeDown() } else { app.swipeUp() }
        }
        element.tap()
    }

    @MainActor func usesTabBar(_ app: XCUIApplication) -> Bool {
        app.tabBars.firstMatch.waitForExistence(timeout: 3)
    }

    /// Taps a field and types once the first character lands, which proves
    /// focus moved there. Typing the instant after a tap races focus when the
    /// keyboard is already up (including across keyboard layouts).
    @MainActor func focusAndType(_ element: XCUIElement, _ text: String, in app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        tapVisible(element, in: app, file: file, line: line)
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5), "the keyboard opens", file: file, line: line)
        let first = String(text.prefix(1))
        element.typeText(first)
        var landed = false
        for _ in 0..<25 {
            if (element.value as? String) == first { landed = true; break }
            Thread.sleep(forTimeInterval: 0.2)
        }
        XCTAssertTrue(landed, "focus moves to \(element)", file: file, line: line)
        element.typeText(String(text.dropFirst()))
    }

    @MainActor func openSetup(_ app: XCUIApplication) {
        if usesTabBar(app) {
            app.tabBars.buttons["Setup"].tap()
        } else {
            app.collectionViews.firstMatch.buttons["Setup"].firstMatch.tap()
        }
        XCTAssertTrue(app.staticTexts["screen.setup"].waitForExistence(timeout: 10), "Setup is on screen")
    }

    /// iPhone: pushes the step from the stepper. iPad: selects it in the step list.
    @MainActor func goToStep(_ app: XCUIApplication, _ id: String) {
        if usesTabBar(app), app.navigationBars.buttons.firstMatch.exists, !app.buttons["setup.step.\(id)"].exists {
            app.navigationBars.buttons.firstMatch.tap()
        }
        let button = app.buttons["setup.step.\(id)"]
        for _ in 0..<4 where !button.isHittable { app.swipeDown() }
        XCTAssertTrue(button.waitForExistence(timeout: 5), "the step \(id) in the stepper")
        button.tap()
        XCTAssertTrue(app.staticTexts["setup.stepTitle"].waitForExistence(timeout: 5))
    }
}
