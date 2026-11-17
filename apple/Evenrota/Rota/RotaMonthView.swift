import SwiftUI

struct RotaCellSelection: Identifiable, Equatable {
    let date: String
    let slotId: String
    var id: String { "\(date)|\(slotId)" }
}

struct RotaWeekOverview: View {
    let view: RotaViewData
    let today: String
    let select: (RotaCellSelection) -> Void
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @State private var week = 0
    @ScaledMetric(relativeTo: .caption) private var cellWidth: CGFloat = 52
    @ScaledMetric(relativeTo: .caption) private var slotWidth: CGFloat = 88
    @ScaledMetric(relativeTo: .caption) private var compactCellWidth: CGFloat = 44
    @ScaledMetric(relativeTo: .caption) private var compactSlotWidth: CGFloat = 70

    private var lastWeek: Int { max(0, (view.dates.count - 1) / 7) }
    private var dates: [RotaDate] {
        Array(view.dates.dropFirst(min(week, lastWeek) * 7).prefix(7))
    }

    var body: some View {
        if !view.dates.isEmpty {
            Group {
                if dynamicTypeSize.isAccessibilitySize {
                    VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) {
                        weekNavigation
                            .foregroundStyle(Color("HomeOnCanvas"))
                        RotaMonthView(view: view, select: select, visibleDates: dates)
                    }
                } else {
                    VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) {
                        weekNavigation
                            .padding(.horizontal, Tokens.Spacing.base * 4)
                        ViewThatFits(in: .horizontal) {
                            weekGrid(cellWidth: compactCellWidth, slotWidth: compactSlotWidth, spacing: Tokens.Spacing.base / 2)
                                .fixedSize(horizontal: true, vertical: false)
                                .padding(.horizontal, Tokens.Spacing.base * 2)
                            ScrollView(.horizontal) {
                                weekGrid(cellWidth: cellWidth, slotWidth: slotWidth, spacing: Tokens.Spacing.base)
                            }
                            .padding(.horizontal, Tokens.Spacing.base * 4)
                        }
                        legend
                            .padding(.horizontal, Tokens.Spacing.base * 4)
                    }
                    .padding(.vertical, Tokens.Spacing.base * 4)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .cardSurface()
                }
            }
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("rota.weekOverview")
            .onChange(of: view.month) { _, _ in week = 0 }
        }
    }

    private var weekNavigation: some View {
        let layout = dynamicTypeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: Tokens.Spacing.base))
            : AnyLayout(HStackLayout())
        return layout {
            Text("rotaWeekOverview")
                .font(.subheadline.weight(.semibold))
                .accessibilityAddTraits(.isHeader)
                .frame(maxWidth: .infinity, alignment: .leading)
            HStack {
                Button { week = max(0, week - 1) } label: {
                    Image(systemName: "chevron.backward").frame(minWidth: 44, minHeight: 44)
                }
                .disabled(week == 0)
                .accessibilityLabel(Text("rotaPreviousWeek"))
                .accessibilityIdentifier("rota.week.previous")
                Button { week = min(lastWeek, week + 1) } label: {
                    Image(systemName: "chevron.forward").frame(minWidth: 44, minHeight: 44)
                }
                .disabled(week >= lastWeek)
                .accessibilityLabel(Text("rotaNextWeek"))
                .accessibilityIdentifier("rota.week.next")
            }
        }
    }

    private func weekGrid(cellWidth: CGFloat, slotWidth: CGFloat, spacing: CGFloat) -> some View {
                    Grid(horizontalSpacing: spacing, verticalSpacing: Tokens.Spacing.base) {
                        GridRow {
                            Color.clear.frame(width: slotWidth, height: 1)
                                .accessibilityHidden(true)
                            ForEach(dates, id: \.date) { day in
                                VStack(spacing: Tokens.Spacing.base) {
                                    if let date = SetupClock.date(fromISO: day.date) {
                                        Text(date.formatted(.dateTime.weekday(.abbreviated)))
                                            .font(.caption2)
                                        Text(date.formatted(.dateTime.day()))
                                            .font(.subheadline.weight(.semibold))
                                    }
                                }
                                .frame(width: cellWidth, height: 44)
                                .foregroundStyle(Color(day.date == today ? "HomeOnHighlight" : "Text"))
                                .background(day.date == today ? Color("HomeHighlight") : .clear,
                                            in: RoundedRectangle(cornerRadius: Tokens.Radius.lg))
                                .accessibilityLabel(Text(verbatim: RotaWords.date(day.date)))
                                .accessibilityValue(day.date == today ? Text("rotaLegendToday") : Text(verbatim: ""))
                            }
                        }
                        ForEach(view.slots, id: \.id) { slot in
                            GridRow(alignment: .center) {
                                Text(verbatim: slot.name)
                                    .font(.caption.weight(.medium))
                                    .frame(width: slotWidth, alignment: .leading)
                                    .fixedSize(horizontal: false, vertical: true)
                                ForEach(dates, id: \.date) { day in
                                    if let cell = slot.cells.first(where: { $0.date == day.date }) {
                                        Button { select(RotaCellSelection(date: day.date, slotId: slot.id)) } label: {
                                            VStack(spacing: Tokens.Spacing.base) {
                                                if cell.holders.isEmpty {
                                                    Text(.dash)
                                                } else {
                                                    ForEach(cell.holders, id: \.doctorId) { holder in
                                                        HStack(spacing: 2) {
                                                            Text(verbatim: initials(holder.doctorName))
                                                            if holder.pinned {
                                                                Image(systemName: "pin.fill").font(.caption2)
                                                            }
                                                        }
                                                    }
                                                }
                                                if cell.missing > 0 {
                                                    Image(systemName: "exclamationmark.circle")
                                                }
                                            }
                                            .font(.caption.weight(.medium))
                                            .frame(width: cellWidth)
                                            .frame(minHeight: 44)
                                            .padding(.vertical, Tokens.Spacing.base)
                                            .foregroundStyle(Color(cell.holders.contains(where: \.pinned) ? "HomeOnHighlight" : "Text"))
                                            .background(cell.holders.contains(where: \.pinned) ? Color("HomeHighlight") : day.date == today ? Color("HomeHighlight").opacity(0.25) : Color("Surface2"),
                                                        in: RoundedRectangle(cornerRadius: Tokens.Radius.lg))
                                        }
                                        .buttonStyle(.plain)
                                        .disabled(cell.required == 0 && cell.assigned == 0)
                                        .accessibilityLabel(Text(verbatim: "\(RotaWords.date(day.date)), \(slot.name), \(cell.holders.map(\.doctorName).joined(separator: ", "))"))
                                        .accessibilityValue(cell.holders.contains(where: \.pinned)
                                            ? Text("\(Text(.rotaAssigned(cell.assigned, cell.required))), \(Text(.rotaPinned))")
                                            : Text(.rotaAssigned(cell.assigned, cell.required)))
                                        .accessibilityIdentifier("rota.overview.\(day.date).\(slot.id)")
                                    }
                                }
                            }
                        }
                    }
    }

    private var legend: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: Tokens.Spacing.base * 3) { legendItems }
            VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) { legendItems }
        }
        .font(.caption2)
        .foregroundStyle(Color("Text"))
        .accessibilityIdentifier("rota.overview.legend")
    }

    @ViewBuilder private var legendItems: some View {
        Label {
            if view.published { Text("rotaLegendAssigned") } else { Text(.rotaDraft) }
        } icon: { Image(systemName: "square.fill").symbolRenderingMode(.hierarchical) }
        Label("rotaPinned", systemImage: "pin.fill")
            .padding(Tokens.Spacing.base)
            .foregroundStyle(Color("HomeOnHighlight"))
            .background(Color("HomeHighlight"), in: RoundedRectangle(cornerRadius: Tokens.Radius.lg))
        Label("rotaLegendEmpty", systemImage: "minus.square")
        Label("rotaLegendToday", systemImage: "calendar")
            .padding(Tokens.Spacing.base)
            .background(Color("HomeHighlight").opacity(0.25), in: RoundedRectangle(cornerRadius: Tokens.Radius.lg))
    }

    private func initials(_ name: String) -> String {
        name.split(whereSeparator: \.isWhitespace).prefix(2).compactMap(\.first).map(String.init).joined()
    }
}

struct RotaMonthView: View {
    let view: RotaViewData
    let select: (RotaCellSelection) -> Void
    var visibleDates: [RotaDate]? = nil

    var body: some View {
        LazyVStack(alignment: .leading, spacing: Tokens.Spacing.base * 6) {
            ForEach(visibleDates ?? view.dates, id: \.date) { day in
                VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) {
                    Text(verbatim: RotaWords.date(day.date))
                        .font(.headline)
                        .foregroundStyle(Color("HomeOnCanvas"))
                        .accessibilityAddTraits(.isHeader)
                    ForEach(view.slots, id: \.id) { slot in
                        if let cell = slot.cells.first(where: { $0.date == day.date }) {
                            Button { select(RotaCellSelection(date: day.date, slotId: slot.id)) } label: {
                                RotaCellLabel(slot: slot, cell: cell)
                            }
                            .buttonStyle(.plain)
                            .disabled(cell.required == 0 && cell.assigned == 0)
                            .accessibilityElement(children: .contain)
                            .accessibilityIdentifier("\(visibleDates == nil ? "rota.slot" : "rota.overview").\(day.date).\(slot.id)")
                        }
                    }
                }
                .id(visibleDates == nil ? day.date : "overview.\(day.date)")
            }
            if visibleDates == nil && !view.breaks.isEmpty {
                SetupCard(identifier: "rota.breaks") {
                    SetupHeading(Text(.rotaValidation))
                    RotaBreakList(breaks: view.breaks)
                }
            }
        }
    }
}

private struct RotaCellLabel: View {
    let slot: RotaSlot
    let cell: RotaCell

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 2) {
            Text(verbatim: slot.name).font(.headline)
            if slot.missingSlot == true {
                Text(.rotaRemovedSlot).font(.footnote)
            } else {
                ForEach(Array((slot.identityParts ?? []).enumerated()), id: \.offset) { _, part in
                    Text(verbatim: part).font(.footnote)
                }
            }
            Text(.rotaAssigned(cell.assigned, cell.required)).font(.subheadline)
            if cell.required == 0 {
                Text(.rotaNotRunning).font(.footnote)
            } else if cell.missing > 0 {
                Text(.rotaMissingPlaces(cell.missing)).font(.subheadline.weight(.medium))
            }
            ForEach(cell.holders, id: \.doctorId) { holder in
                VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
                    Text(verbatim: holder.doctorName)
                        .font(.body)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("rota.call.\(holder.date).\(holder.slotId).\(holder.doctorId)")
                    if holder.pinned {
                        Label { Text(.rotaPinned) } icon: { Image(systemName: "pin.fill") }
                            .font(.footnote)
                    }
                }
            }
            if !cell.breaks.isEmpty {
                Text(.rotaRuleBreaks(cell.breaks.count)).font(.footnote)
            }
        }
        .foregroundStyle(Color("Text"))
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        .padding(Tokens.Spacing.base * 4)
        .cardSurface()
        .contentShape(Rectangle())
    }
}

struct RotaBreakList: View {
    let breaks: [RotaBreak]

    var body: some View {
        ForEach(Array(breaks.enumerated()), id: \.offset) { _, item in
            VStack(alignment: .leading, spacing: Tokens.Spacing.base) {
                Text(verbatim: RotaWords.strength(item.strength)).font(.subheadline.weight(.semibold))
                Text(verbatim: item.message).font(.body)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .foregroundStyle(Color("Text"))
        }
    }
}

enum RotaWords {
    static func date(_ iso: String) -> String {
        guard let date = SetupClock.date(fromISO: iso) else { return iso }
        return date.formatted(.dateTime.weekday(.wide).day().month(.wide))
    }

    static func generationStatus(_ status: String) -> String {
        switch status {
        case "optimal": String(localized: .rotaResultOptimal)
        case "time-limit": String(localized: .rotaResultTimeLimit)
        default: String(localized: .rotaResultOther(status))
        }
    }

    static func strength(_ strength: String) -> String {
        switch strength {
        case "hard": String(localized: .rotaHard)
        case "strict": String(localized: .rotaStrict)
        case "soft": String(localized: .rotaSoft)
        default: strength
        }
    }

    static func candidateStatus(_ status: String) -> String {
        switch status {
        case "free": String(localized: .rotaCandidateFree)
        case "would-break": String(localized: .rotaCandidateBreak)
        case "busy": String(localized: .rotaCandidateBusy)
        default: String(localized: .rotaCandidateBlocked)
        }
    }
}
