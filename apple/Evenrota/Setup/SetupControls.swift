// The setup screens' building blocks (plan 206): cards, labelled fields,
// weekday chips, optional dates and date lists, in the design tokens' colours
// (plan 019) and Dynamic Type styles. Everything the Scheduler reads is in
// the String Catalog; leading and trailing only.
import SwiftUI
import UIKit

// MARK: Words the engine and the web keep in code

enum SetupWords {
    /// The engine's WEEKDAY_NAMES, 0 = Sunday.
    static func weekday(_ day: Int) -> String {
        switch day {
        case 0: String(localized: .weekdaySunday)
        case 1: String(localized: .weekdayMonday)
        case 2: String(localized: .weekdayTuesday)
        case 3: String(localized: .weekdayWednesday)
        case 4: String(localized: .weekdayThursday)
        case 5: String(localized: .weekdayFriday)
        case 6: String(localized: .weekdaySaturday)
        default: String(day)
        }
    }

    /// "Sun"…: the first three letters, as the web's weekdayShortLabel.
    static func weekdayShort(_ day: Int) -> String { String(weekday(day).prefix(3)) }

    static func month(_ month: Int) -> String {
        let names: [LocalizedStringResource] = [
            .monthJanuary, .monthFebruary, .monthMarch, .monthApril, .monthMay, .monthJune,
            .monthJuly, .monthAugust, .monthSeptember, .monthOctober, .monthNovember, .monthDecember,
        ]
        return (1...12).contains(month) ? String(localized: names[month - 1]) : String(month)
    }

    static func preset(_ presetId: String) -> String {
        switch presetId {
        case "saudi-scfhs": String(localized: .presetSaudiScfhs)
        case "emergency-3x8h": String(localized: .presetEmergency)
        case "medicine-2x12h": String(localized: .presetMedicine)
        case "generic": String(localized: .presetGeneric)
        default: presetId
        }
    }

    static func part(_ part: String) -> String {
        part == "am" ? String(localized: .setupDoctorClinicAm) : String(localized: .setupDoctorClinicPm)
    }

    /// "Mon PM": a clinic's weekday and part.
    static func clinic(weekday: Int, part: String) -> String { "\(weekdayShort(weekday)) \(self.part(part))" }

    static let dash = String(localized: .dash)

    /// A date as the Scheduler's device shows dates.
    static func date(_ iso: String) -> String {
        guard let date = SetupClock.date(fromISO: iso) else { return iso }
        return date.formatted(date: .abbreviated, time: .omitted)
    }
}

// MARK: Cards and text

struct SetupCard<Content: View>: View {
    var identifier: String?
    @ViewBuilder let content: () -> Content

    init(identifier: String? = nil, @ViewBuilder content: @escaping () -> Content) {
        self.identifier = identifier
        self.content = content
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) {
            content()
        }
        .padding(Tokens.Spacing.base * 4)
        .frame(maxWidth: .infinity, alignment: .leading)
        .cardSurface()
        .accessibilityElement(children: .contain)
        .modifier(OptionalIdentifier(identifier: identifier))
    }
}

struct OptionalIdentifier: ViewModifier {
    let identifier: String?
    func body(content: Content) -> some View {
        if let identifier { content.accessibilityIdentifier(identifier) } else { content }
    }
}

struct SetupHeading: View {
    let text: Text
    init(_ text: Text) { self.text = text }
    init(_ resource: LocalizedStringResource) { text = Text(resource) }

    var body: some View {
        text
            .font(.system(Tokens.TextStyle.lg, weight: .semibold))
            .foregroundStyle(Color("Text"))
            .accessibilityAddTraits(.isHeader)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct SetupHint: View {
    let text: Text
    init(_ text: Text) { self.text = text }
    init(_ resource: LocalizedStringResource) { text = Text(resource) }

    var body: some View {
        text
            .font(.system(Tokens.TextStyle.sm))
            .foregroundStyle(Color("Muted"))
            .frame(maxWidth: .infinity, alignment: .leading)
            .fixedSize(horizontal: false, vertical: true)
    }
}

struct SetupLabel: View {
    let text: Text
    init(_ text: Text) { self.text = text }
    init(_ resource: LocalizedStringResource) { text = Text(resource) }

    var body: some View {
        text
            .font(.system(Tokens.TextStyle.sm, weight: .medium))
            .foregroundStyle(Color("Text"))
            .frame(maxWidth: .infinity, alignment: .leading)
            .fixedSize(horizontal: false, vertical: true)
    }
}

/// A field's error, in the Hard colour (the web's text-hard).
struct SetupError: View {
    let text: Text
    var body: some View {
        text
            .font(.system(Tokens.TextStyle.sm, weight: .medium))
            .foregroundStyle(Color("Hard"))
            .frame(maxWidth: .infinity, alignment: .leading)
            .fixedSize(horizontal: false, vertical: true)
    }
}

// MARK: Buttons

/// Apricot primary actions; neutral secondary actions; semantic destructive actions.
struct SetupButtonStyle: ButtonStyle {
    enum Kind { case primary, secondary, danger }
    var kind: Kind = .secondary
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        let shape = RoundedRectangle(cornerRadius: Tokens.Radius.xl3, style: .continuous)
        return configuration.label
            .font(.system(Tokens.TextStyle.base, weight: .semibold))
            .multilineTextAlignment(.center)
            .foregroundStyle(isEnabled ? foreground : Color("Muted"))
            .padding(.vertical, Tokens.Spacing.base * 2.5)
            .padding(.horizontal, Tokens.Spacing.base * 4)
            .frame(minHeight: 44)
            // Disabled: Muted on Surface2, which keeps 4.5:1 (plan 019), rather than a faded colour.
            .background(isEnabled ? background : Color("Surface2"), in: shape)
            .overlay(shape.strokeBorder(kind == .secondary || !isEnabled ? Color("Line") : Color.clear))
            .opacity(configuration.isPressed ? 0.75 : 1)
            .contentShape(shape)
    }

    private var foreground: Color {
        switch kind {
        case .primary: Color("HomeOnHighlight")
        case .secondary: Color("AccentStrong")
        case .danger: Color("OnHard")
        }
    }

    private var background: Color {
        switch kind {
        case .primary: Color("HomeHighlight")
        case .secondary: Color("Surface")
        case .danger: Color("Hard")
        }
    }
}

// MARK: Text fields

/// A labelled text field whose edits are committed as the Scheduler types
/// (the web's onChange), keeping its own text while the core applies them.
/// The visible label carries the full words; the field's own title is short so
/// the audit never projects it past clipping on a narrow screen.
struct SetupTextField: View {
    let label: String
    let value: String
    var identifier: String?
    var keyboard: UIKeyboardType = .default
    var shortTitle: String?
    var commit: (String) -> Void
    @State private var draft = ""
    @State private var seeded = false
    @FocusState private var focused: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
            SetupLabel(Text(verbatim: label))
            TextField(shortTitle ?? label, text: $draft,
                      prompt: Text(verbatim: shortTitle ?? label).foregroundStyle(Color("Muted")))
                .accessibilityLabel(Text(verbatim: label))
                .keyboardType(keyboard)
                .autocorrectionDisabled()
                .focused($focused)
                .font(.system(Tokens.TextStyle.base))
                .foregroundStyle(Color("Text"))
                .padding(.horizontal, Tokens.Spacing.base * 3)
                .padding(.vertical, Tokens.Spacing.base * 2.5)
                .frame(minHeight: 44)
                .background(Color("Canvas"), in: RoundedRectangle(cornerRadius: Tokens.Radius.lg))
                .overlay(RoundedRectangle(cornerRadius: Tokens.Radius.lg).strokeBorder(Color(focused ? "Accent" : "Line")))
                .modifier(OptionalIdentifier(identifier: identifier))
        }
        .onAppear {
            if !seeded {
                draft = value
                seeded = true
            }
        }
        .onChange(of: value) { _, newValue in
            if !focused { draft = newValue }
        }
        .onChange(of: focused) { _, isFocused in
            if !isFocused { draft = value }
        }
        .onChange(of: draft) { _, newValue in
            if seeded, newValue != value { commit(newValue) }
        }
    }
}

/// A labelled text field bound to local form state (the doctor form, the import).
/// The visible label carries the full words; the field's own title is short so
/// the audit never projects it past clipping on a narrow screen.
struct SetupFormField: View {
    let label: String
    @Binding var text: String
    var identifier: String?
    var keyboard: UIKeyboardType = .default
    var shortTitle: String?
    var hint: String?
    var error: String?
    var showsLabel = true
    /// A VoiceOver label for the field itself. It goes on the TextField, never
    /// on the container: a container label swallows the field's error text
    /// out of the accessibility tree (plan 206b).
    var accessibilityLabel: String?
    @FocusState private var focused: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
            if showsLabel {
                SetupLabel(Text(verbatim: label))
            }
            TextField(shortTitle ?? label, text: $text,
                      prompt: Text(verbatim: shortTitle ?? label).foregroundStyle(Color("Muted")))
                .accessibilityLabel(Text(verbatim: accessibilityLabel ?? shortTitle ?? label))
                .keyboardType(keyboard)
                .autocorrectionDisabled()
                .focused($focused)
                .font(.system(Tokens.TextStyle.base))
                .foregroundStyle(Color("Text"))
                .padding(.horizontal, Tokens.Spacing.base * 3)
                .padding(.vertical, Tokens.Spacing.base * 2.5)
                .frame(minHeight: 44)
                .background(Color("Canvas"), in: RoundedRectangle(cornerRadius: Tokens.Radius.lg))
                .overlay(RoundedRectangle(cornerRadius: Tokens.Radius.lg).strokeBorder(Color(error != nil ? "Hard" : focused ? "Accent" : "Line")))
                .modifier(OptionalIdentifier(identifier: identifier))
            if let error { SetupError(text: Text(verbatim: error)) }
            if let hint { SetupHint(Text(verbatim: hint)) }
        }
    }
}

/// One Done button for the whole screen's keyboard: decimal and number pads
/// have no Return key, and this puts any pad down. Attached once per screen
/// (never per field: the keyboard toolbar is shared, and every field adding
/// its own spread the buttons off the window).
struct KeyboardDoneBar: ViewModifier {
    func body(content: Content) -> some View {
        content.toolbar {
            ToolbarItemGroup(placement: .keyboard) {
                Spacer()
                Button {
                    UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
                } label: {
                    Text(.setupKeyboardDone)
                }
                .tint(Color("AccentStrong"))
                .accessibilityIdentifier("setup.keyboard.done")
            }
        }
    }
}

/// Keeps the digits of a number typed in either Arabic digit family, as 0–9
/// (a web number input accepts digits only).
enum NumberText {
    static func digits(_ text: String) -> String {
        String(text.unicodeScalars.compactMap { scalar -> Character? in
            switch scalar.value {
            case 0x30...0x39: Character(scalar)
            case 0x660...0x669: Character(String(scalar.value - 0x660))
            case 0x6F0...0x6F9: Character(String(scalar.value - 0x6F0))
            default: nil
            }
        })
    }

    /// Normalise both Arabic digit families without deleting invalid input.
    /// Rule validation must see the sign and punctuation: "-1" must never
    /// become the valid positive value "1" before its minimum is checked.
    static func number(_ text: String) -> String {
        String(text.unicodeScalars.map { scalar -> Character in
            switch scalar.value {
            case 0x660...0x669: Character(String(scalar.value - 0x660))
            case 0x6F0...0x6F9: Character(String(scalar.value - 0x6F0))
            default: Character(scalar)
            }
        })
    }

    /// digits, plus one decimal point: Call Hours, rule numbers and totals
    /// are numbers, not digit strings (the web's type=number keeps "7.5").
    static func decimal(_ text: String) -> String {
        var out = ""
        var dot = false
        for scalar in text.unicodeScalars {
            switch scalar.value {
            case 0x30...0x39: out.append(Character(scalar))
            case 0x660...0x669: out.append(Character(String(scalar.value - 0x660)))
            case 0x6F0...0x6F9: out.append(Character(String(scalar.value - 0x6F0)))
            case 0x2E where !dot:
                out.append(".")
                dot = true
            default: break
            }
        }
        return out
    }
}

// MARK: Pickers

/// A labelled menu picker over string values: the label above, the value on
/// its own full-width line below it. A Menu with an owned label, not a
/// menu-style Picker: the Picker's button keeps a single-line height while a
/// long value ("— not read —") wraps, so at the largest text sizes the value
/// draws over the label. The Menu's own text wraps inside the layout, so the
/// label and the value can never meet (plan 206 round 3). Same options,
/// VoiceOver label ("label, value") and identifier as before.
struct SetupPicker: View {
    let label: String
    @Binding var selection: String
    let options: [(value: String, label: String)]
    var identifier: String?
    /// UIKit-exact wrapping frames for the import review's long caption,
    /// whose SwiftUI frame is mis-sampled by the iOS 27 contrast audit.
    var usesUIKitLabel = false

    private var selectedLabel: String {
        options.first { $0.value == selection }?.label ?? selection
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
            if usesUIKitLabel {
                PickerValueText(text: label, textStyle: .footnote, colorName: "Text", weight: .medium)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityHidden(true)
            } else {
                SetupLabel(Text(verbatim: label))
                    .accessibilityHidden(true)
            }
            Menu {
                ForEach(options, id: \.value) { option in
                    Button {
                        selection = option.value
                    } label: {
                        if option.value == selection {
                            Label {
                                Text(verbatim: option.label)
                            } icon: {
                                Image(systemName: "checkmark")
                            }
                        } else {
                            Text(verbatim: option.label)
                        }
                    }
                }
            } label: {
                HStack(spacing: Tokens.Spacing.base * 2) {
                    PickerValueText(text: selectedLabel)
                        .accessibilityHidden(true)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(minWidth: 44, maxWidth: .infinity, alignment: .leading)
                    Image(systemName: "chevron.up.chevron.down")
                        .font(.system(Tokens.TextStyle.base, weight: .semibold))
                        .accessibilityHidden(true)
                }
                .foregroundStyle(Color("AccentStrong"))
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .frame(minHeight: 44)
            .accessibilityLabel(Text(verbatim: "\(label), \(selectedLabel)"))
            .modifier(OptionalIdentifier(identifier: identifier))
        }
    }
}

/// A picker's value as a UIKit label: it wraps to its full height (a long
/// value never draws over the picker's own label) with UIKit-exact frames,
/// which the accessibility audit samples correctly. Hidden from VoiceOver
/// like SetupLabel: the Menu announces "label, value" (plan 206 round 3).
private struct PickerValueText: UIViewRepresentable {
    var text: String
    var textStyle: UIFont.TextStyle = .body
    var colorName = "AccentStrong"
    var weight: UIFont.Weight?

    func makeUIView(context: Context) -> UILabel {
        let label = UILabel()
        label.numberOfLines = 0
        label.lineBreakMode = .byWordWrapping
        label.textAlignment = .natural
        label.backgroundColor = .clear
        let font = UIFont.preferredFont(forTextStyle: textStyle)
        label.font = weight.map {
            UIFont(descriptor: font.fontDescriptor.addingAttributes([
                .traits: [UIFontDescriptor.TraitKey.weight: $0]
            ]), size: 0)
        } ?? font
        label.adjustsFontForContentSizeCategory = true
        label.textColor = UIColor(named: colorName)
        return label
    }

    func updateUIView(_ view: UILabel, context: Context) {
        view.text = text
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: UILabel, context: Context) -> CGSize? {
        // A wrapping label must accept the proposed width before measuring
        // its wrapping height. Its unconstrained intrinsic width would
        // otherwise widen the enclosing card beyond the phone's viewport —
        // and report a single-line frame the accessibility audit reads as
        // "may be clipped at larger Dynamic Type sizes" (plan 230c).
        guard let width = proposal.width else { return nil }
        let height = uiView.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude)).height
        return CGSize(width: width, height: height)
    }
}

// MARK: Weekdays

/// A checkbox Toggle: the label wraps instead of clipping at the largest
/// text sizes, and the switch keeps the accent tint.
struct SetupToggle<Label: View>: View {
    @Binding var on: Bool
    var identifier: String
    @ViewBuilder let label: () -> Label

    var body: some View {
        Toggle(isOn: $on) {
            label()
                .font(.system(Tokens.TextStyle.base))
                .foregroundStyle(Color("Text"))
                .fixedSize(horizontal: false, vertical: true)
                // Long override labels may need more than two lines on SE
                // at AX5. Let the row grow to the label's full height.
                .lineLimit(nil)
                .minimumScaleFactor(0.85)
        }
        .tint(Color("Accent"))
        .accessibilityIdentifier(identifier)
    }
}

/// A chip that is on or off: OnAccent on Accent when on, Text on Surface when
/// off. A button with an isSelected trait (a Toggle with a custom button style
/// trips the accessibility audit's Dynamic Type check on its label).
struct WeekdayChip: View {
    let weekday: Int
    let on: Bool
    var identifier: String
    var toggle: () -> Void

    var body: some View {
        Button(action: toggle) {
            Label {
                Text(verbatim: SetupWords.weekday(weekday))
                    .font(.system(Tokens.TextStyle.base, weight: .medium))
            } icon: {
                Image(systemName: on ? "checkmark" : "circle")
                    .font(.system(Tokens.TextStyle.sm, weight: .semibold))
                    .accessibilityHidden(true)
            }
            .foregroundStyle(Color(on ? "OnAccent" : "Text"))
            .padding(.vertical, Tokens.Spacing.base * 2)
            .padding(.horizontal, Tokens.Spacing.base * 3)
            .frame(minHeight: 44)
            .background(Color(on ? "Accent" : "Surface"), in: Capsule())
            .overlay(Capsule().strokeBorder(Color(on ? "Accent" : "Line")))
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? [.isSelected] : [])
        .accessibilityIdentifier(identifier)
    }
}

/// Seven weekday chips, Sunday first; the value is kept sorted, as the web's WeekdayPicker keeps it.
/// Two fixed columns on wide screens, one everywhere else: every chip keeps
/// room for its word at the largest text size (an adaptive grid squeezes
/// single words past clipping, which the accessibility audit fails).
struct WeekdayChips: View {
    let label: String
    let selected: [Int]
    var identifier: String
    var onChange: ([Int]) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 1.5) {
            SetupLabel(Text(verbatim: label))
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
                ForEach(0..<7, id: \.self) { day in
                    WeekdayChip(weekday: day, on: selected.contains(day), identifier: "\(identifier).\(day)") {
                        let on = !selected.contains(day)
                        onChange(on ? (selected.filter { $0 != day } + [day]).sorted() : selected.filter { $0 != day })
                    }
                }
            }
        }
        .accessibilityElement(children: .contain)
    }
}

// MARK: Dates

/// An optional date (Active from/to): "Not set" with Set, or a date with Clear.
struct OptionalDateRow: View {
    let label: String
    @Binding var iso: String
    var identifier: String

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
            SetupLabel(Text(verbatim: label))
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) { controls }
        }
    }

    @ViewBuilder private var controls: some View {
        if iso.isEmpty {
            Text(.setupDoctorNotSet)
                .font(.system(Tokens.TextStyle.base))
                .foregroundStyle(Color("Muted"))
            Button {
                iso = SetupClock.isoDate(Date())
            } label: {
                Text(.setupDoctorSetDate)
            }
            .buttonStyle(SetupButtonStyle())
            .accessibilityIdentifier("\(identifier).set")
        } else {
            DatePicker(selection: Binding(
                get: { SetupClock.date(fromISO: iso) ?? Date() },
                set: { iso = SetupClock.isoDate($0) }
            ), displayedComponents: .date) { Text(verbatim: label) }
                .labelsHidden()
                .accessibilityLabel(Text(verbatim: label))
                .accessibilityIdentifier(identifier)
            Button {
                iso = ""
            } label: {
                Text(.setupDoctorClearDate)
            }
            .buttonStyle(SetupButtonStyle())
            .accessibilityIdentifier("\(identifier).clear")
        }
    }
}

/// A required date (an Attachment's From and To).
struct RequiredDateRow: View {
    let label: String
    @Binding var iso: String
    var identifier: String

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: Tokens.Spacing.base * 2) { content }
            VStack(alignment: .leading, spacing: Tokens.Spacing.base) { content }
        }
    }

    @ViewBuilder private var content: some View {
        SetupLabel(Text(verbatim: label))
            .fixedSize()
            .accessibilityHidden(true)
        DatePicker(selection: Binding(
            get: { SetupClock.date(fromISO: iso) ?? Date() },
            set: { iso = SetupClock.isoDate($0) }
        ), displayedComponents: .date) { Text(verbatim: label) }
            .labelsHidden()
            .accessibilityLabel(Text(verbatim: label))
            .accessibilityIdentifier(identifier)
    }
}

/// A sorted list of dates, each removable, with a date picker and Add (the web's DateListInput).
struct DateListEditor: View {
    let label: String
    @Binding var dates: [String]
    var identifier: String
    @State private var draft = Date()

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 1.5) {
            SetupLabel(Text(verbatim: label))
            ForEach(dates, id: \.self) { date in
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: Tokens.Spacing.base * 2) { row(date) }
                    VStack(alignment: .leading, spacing: Tokens.Spacing.base) { row(date) }
                }
            }
            ViewThatFits(in: .horizontal) {
                HStack(spacing: Tokens.Spacing.base * 2) { adder }
                VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) { adder }
            }
        }
        .accessibilityElement(children: .contain)
    }

    @ViewBuilder private func row(_ date: String) -> some View {
        Text(verbatim: SetupWords.date(date))
            .font(.system(Tokens.TextStyle.base))
            .foregroundStyle(Color("Text"))
        Button {
            dates.removeAll { $0 == date }
        } label: {
            Text(.dateListRemove)
        }
        .buttonStyle(SetupButtonStyle())
        .accessibilityLabel(Text(.dateListRemoveLabel(SetupWords.date(date))))
    }

    @ViewBuilder private var adder: some View {
        DatePicker(selection: $draft, displayedComponents: .date) { Text(verbatim: label) }
            .labelsHidden()
            .accessibilityLabel(Text(verbatim: label))
            .accessibilityIdentifier("\(identifier).draft")
        Button {
            // Sorted and without repeats, as the web's DateListInput keeps them.
            dates = Array(Set(dates + [SetupClock.isoDate(draft)])).sorted()
        } label: {
            Text(.dateListAdd)
        }
        .buttonStyle(SetupButtonStyle())
        .accessibilityLabel(Text(verbatim: "\(String(localized: .dateListAdd)): \(label)"))
        .accessibilityIdentifier("\(identifier).add")
    }
}

/// Numbers as the web writes them: whole numbers without a decimal point
/// (JSONEncoder writes Double 24 as "24", matching `${24}`), others shortest.
nonisolated enum SetupNumber {
    static func text(_ value: Double) -> String {
        if let integer = Int(exactly: value) { return String(integer) }
        return String(value)
    }

    static func json(_ value: Double) -> JSONInput {
        if let integer = Int(exactly: value) { return .int(integer) }
        return .raw(Data(String(value).utf8))
    }
}

/// A Call Hours group's reading ("07:00–07:00 next day (24 h)") and whether
/// it creates a Post-call Day, from the core's own arithmetic (callHours.ts).
enum SlotHoursText {
    /// The web's describeHours for one group, or nil when the core errors.
    @MainActor static func reading(start: String, hours: Double, core: SetupCore) async -> String? {
        guard let end = try? await core.callHoursEnd(start: start, hours: hours) else { return nil }
        let length = SetupNumber.text(hours)
        if end.nextDay { return String(localized: .setupSlotHoursReadingNextDay(start, end.time, length)) }
        return String(localized: .setupSlotHoursReading(start, end.time, length))
    }

    @MainActor static func createsPostCallDay(start: String, hours: Double, core: SetupCore) async -> Bool? {
        try? await core.createsPostCallDay(start: start, hours: hours)
    }
}

/// "HH:MM" times for the Call Hours and Academic Day time pickers.
enum SetupTime {
    /// Today at the given "HH:MM", for a time picker's selection.
    static func date(_ hhmm: String) -> Date {
        let parts = hhmm.split(separator: ":").compactMap { Int($0) }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone.current
        let today = calendar.dateComponents([.year, .month, .day], from: Date())
        return calendar.date(from: DateComponents(year: today.year, month: today.month, day: today.day,
                                                 hour: parts.count > 0 ? parts[0] : 0,
                                                 minute: parts.count > 1 ? parts[1] : 0)) ?? Date()
    }

    /// A time picker's selection as "HH:MM".
    static func hhmm(_ date: Date) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone.current
        let parts = calendar.dateComponents([.hour, .minute], from: date)
        return String(format: "%02d:%02d", parts.hour ?? 0, parts.minute ?? 0)
    }

    /// The weekday of an ISO date, 0 = Sunday, as the engine's Weekday.
    static func weekdayOf(_ iso: String) -> Int? {
        guard let date = SetupClock.date(fromISO: iso) else { return nil }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone.current
        return (calendar.component(.weekday, from: date) + 6) % 7
    }
}

/// A disclosure section (the web's <details>).
struct SetupDisclosure<Content: View>: View {
    let title: String
    var identifier: String
    @ViewBuilder let content: () -> Content
    @State private var open = false
    @Environment(\.layoutDirection) private var layoutDirection

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) {
            Button {
                withAnimation { open.toggle() }
            } label: {
                HStack(spacing: Tokens.Spacing.base * 2) {
                    // chevron.forward mirrors right to left but a rotation does
                    // not: turn it the other way there, so open points down.
                    Image(systemName: "chevron.forward")
                        .rotationEffect(.degrees(open ? (layoutDirection == .rightToLeft ? -90 : 90) : 0))
                        .accessibilityHidden(true)
                    Text(verbatim: title)
                        .font(.system(Tokens.TextStyle.base, weight: .medium))
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .foregroundStyle(Color("Text"))
                .frame(minHeight: 44)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityAddTraits(open ? [.isSelected] : [])
            .accessibilityIdentifier(identifier)
            if open { content() }
        }
        .padding(Tokens.Spacing.base * 3)
        .overlay(RoundedRectangle(cornerRadius: Tokens.Radius.lg).strokeBorder(Color("Line")))
    }
}
