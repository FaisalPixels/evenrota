// The setup screens' building blocks (plan 206): cards, labelled fields,
// weekday chips, optional dates and date lists, in the design tokens' colours
// (plan 019) and Dynamic Type styles. Everything the Scheduler reads is in
// the String Catalog; leading and trailing only.
import SwiftUI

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
        .background(Color("Surface"), in: RoundedRectangle(cornerRadius: Tokens.Radius.xl))
        .overlay(RoundedRectangle(cornerRadius: Tokens.Radius.xl).strokeBorder(Color("Line")))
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

/// The web's secondary and danger buttons in token colours; `prominent` is the primary.
struct SetupButtonStyle: ButtonStyle {
    enum Kind { case primary, secondary, danger }
    var kind: Kind = .secondary
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(Tokens.TextStyle.base, weight: .semibold))
            .multilineTextAlignment(.center)
            .foregroundStyle(isEnabled ? foreground : Color("Muted"))
            .padding(.vertical, Tokens.Spacing.base * 2.5)
            .padding(.horizontal, Tokens.Spacing.base * 4)
            .frame(minHeight: 44)
            // Disabled: Muted on Surface2, which keeps 4.5:1 (plan 019), rather than a faded colour.
            .background(isEnabled ? background : Color("Surface2"), in: Capsule())
            .overlay(Capsule().strokeBorder(kind == .secondary || !isEnabled ? Color("Line") : Color.clear))
            .opacity(configuration.isPressed ? 0.75 : 1)
            .contentShape(Capsule())
    }

    private var foreground: Color {
        switch kind {
        case .primary: Color("OnAccent")
        case .secondary: Color("AccentStrong")
        case .danger: Color("OnHard")
        }
    }

    private var background: Color {
        switch kind {
        case .primary: Color("Accent")
        case .secondary: Color("Surface")
        case .danger: Color("Hard")
        }
    }
}

// MARK: Text fields

/// A labelled text field whose edits are committed as the Scheduler types
/// (the web's onChange), keeping its own text while the core applies them.
struct SetupTextField: View {
    let label: String
    let value: String
    var identifier: String?
    var keyboard: UIKeyboardType = .default
    var commit: (String) -> Void
    @State private var draft = ""
    @State private var seeded = false
    @FocusState private var focused: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
            SetupLabel(Text(verbatim: label))
                .accessibilityHidden(true)
            TextField(text: $draft, prompt: Text(verbatim: "")) { Text(verbatim: label) }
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
        .onChange(of: draft) { _, newValue in
            if seeded, newValue != value { commit(newValue) }
        }
    }
}

/// A labelled text field bound to local form state (the doctor form, the import).
struct SetupFormField: View {
    let label: String
    @Binding var text: String
    var identifier: String?
    var keyboard: UIKeyboardType = .default
    var hint: String?
    var error: String?
    var showsLabel = true
    @FocusState private var focused: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
            if showsLabel {
                SetupLabel(Text(verbatim: label))
                    .accessibilityHidden(true)
            }
            TextField(text: $text, prompt: Text(verbatim: "")) { Text(verbatim: label) }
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
}

// MARK: Pickers

/// A labelled menu picker over string values.
struct SetupPicker: View {
    let label: String
    @Binding var selection: String
    let options: [(value: String, label: String)]
    var identifier: String?

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
            SetupLabel(Text(verbatim: label))
                .accessibilityHidden(true)
            Picker(selection: $selection) {
                ForEach(options, id: \.value) { option in
                    Text(verbatim: option.label).tag(option.value)
                }
            } label: {
                Text(verbatim: label)
            }
            .pickerStyle(.menu)
            .frame(minHeight: 44)
            .modifier(OptionalIdentifier(identifier: identifier))
        }
    }
}

// MARK: Weekdays

/// A chip that is on or off: OnAccent on Accent when on, Text on Surface when off.
struct ChipToggleStyle: ToggleStyle {
    func makeBody(configuration: Configuration) -> some View {
        Button {
            configuration.isOn.toggle()
        } label: {
            HStack(spacing: Tokens.Spacing.base * 1.5) {
                Image(systemName: configuration.isOn ? "checkmark" : "circle")
                    .font(.system(Tokens.TextStyle.sm, weight: .semibold))
                    .accessibilityHidden(true)
                configuration.label
                    .font(.system(Tokens.TextStyle.base, weight: .medium))
            }
            .foregroundStyle(Color(configuration.isOn ? "OnAccent" : "Text"))
            .padding(.vertical, Tokens.Spacing.base * 2)
            .padding(.horizontal, Tokens.Spacing.base * 3)
            .frame(minHeight: 44)
            .background(Color(configuration.isOn ? "Accent" : "Surface"), in: Capsule())
            .overlay(Capsule().strokeBorder(Color(configuration.isOn ? "Accent" : "Line")))
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(configuration.isOn ? [.isSelected] : [])
    }
}

/// Seven weekday chips, Sunday first; the value is kept sorted, as the web's WeekdayPicker keeps it.
struct WeekdayChips: View {
    let label: String
    let selected: [Int]
    var identifier: String
    var onChange: ([Int]) -> Void
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 1.5) {
            SetupLabel(Text(verbatim: label))
            LazyVGrid(columns: [GridItem(.adaptive(minimum: dynamicTypeSize.isAccessibilitySize ? 240 : 130), spacing: Tokens.Spacing.base * 2, alignment: .leading)],
                      alignment: .leading, spacing: Tokens.Spacing.base * 2) {
                ForEach(0..<7, id: \.self) { day in
                    Toggle(isOn: Binding(
                        get: { selected.contains(day) },
                        set: { on in onChange(on ? (selected.filter { $0 != day } + [day]).sorted() : selected.filter { $0 != day }) }
                    )) {
                        Text(verbatim: SetupWords.weekday(day))
                    }
                    .toggleStyle(ChipToggleStyle())
                    .accessibilityLabel(Text(verbatim: "\(label): \(SetupWords.weekday(day))"))
                    .accessibilityIdentifier("\(identifier).\(day)")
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
                .accessibilityHidden(true)
            ViewThatFits(in: .horizontal) {
                HStack(spacing: Tokens.Spacing.base * 2) { controls }
                VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) { controls }
            }
        }
    }

    @ViewBuilder private var controls: some View {
        if iso.isEmpty {
            Text(.setupDoctorNotSet)
                .font(.system(Tokens.TextStyle.base))
                .foregroundStyle(Color("Muted"))
                .accessibilityLabel(Text(verbatim: "\(label): \(String(localized: .setupDoctorNotSet))"))
            Button {
                iso = SetupClock.isoDate(Date())
            } label: {
                Text(.setupDoctorSetDate)
            }
            .buttonStyle(SetupButtonStyle())
            .accessibilityLabel(Text(verbatim: "\(String(localized: .setupDoctorSetDate)): \(label)"))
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
            .accessibilityLabel(Text(verbatim: "\(String(localized: .setupDoctorClearDate)): \(label)"))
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

/// A disclosure section (the web's <details>).
struct SetupDisclosure<Content: View>: View {
    let title: String
    var identifier: String
    @ViewBuilder let content: () -> Content
    @State private var open = false

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) {
            Button {
                withAnimation { open.toggle() }
            } label: {
                HStack(spacing: Tokens.Spacing.base * 2) {
                    Image(systemName: "chevron.forward")
                        .rotationEffect(.degrees(open ? 90 : 0))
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
