import SwiftUI

struct RotaCellSelection: Identifiable, Equatable {
    let date: String
    let slotId: String
    var id: String { "\(date)|\(slotId)" }
}

struct RotaMonthView: View {
    let view: RotaViewData
    let select: (RotaCellSelection) -> Void

    var body: some View {
        LazyVStack(alignment: .leading, spacing: Tokens.Spacing.base * 6) {
            ForEach(view.dates, id: \.date) { day in
                VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) {
                    Text(verbatim: RotaWords.date(day.date))
                        .font(.headline)
                        .foregroundStyle(Color("Text"))
                        .accessibilityAddTraits(.isHeader)
                    ForEach(view.slots, id: \.id) { slot in
                        if let cell = slot.cells.first(where: { $0.date == day.date }) {
                            Button { select(RotaCellSelection(date: day.date, slotId: slot.id)) } label: {
                                RotaCellLabel(slot: slot, cell: cell)
                            }
                            .buttonStyle(.plain)
                            .disabled(cell.required == 0 && cell.assigned == 0)
                            .accessibilityElement(children: .contain)
                            .accessibilityIdentifier("rota.slot.\(day.date).\(slot.id)")
                        }
                    }
                }
                .id(day.date)
            }
            if !view.breaks.isEmpty {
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
        .background(Color("Surface"), in: RoundedRectangle(cornerRadius: Tokens.Radius.xl))
        .overlay(RoundedRectangle(cornerRadius: Tokens.Radius.xl).strokeBorder(Color("Line")))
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
