// The Evenrota mark (design/brand/mark.svg): a month grid with one cell lit,
// the Call someone covers tonight. Nine 6-unit cells with 2-unit gaps on a
// 32-unit tile; the lit centre cell at full contrast, the rest at 35%.
// Decorative: VoiceOver reads the wordmark beside it.
import SwiftUI

struct BrandMark: View {
    var size: CGFloat = 32

    var body: some View {
        Canvas { context, canvasSize in
            let unit = canvasSize.width / 32
            let tile = Path(roundedRect: CGRect(x: unit, y: unit, width: 30 * unit, height: 30 * unit), cornerRadius: 9 * unit)
            context.fill(tile, with: .color(Color("Accent")))
            for row in 0..<3 {
                for column in 0..<3 {
                    let cell = CGRect(x: (5 + 8 * CGFloat(column)) * unit, y: (5 + 8 * CGFloat(row)) * unit, width: 6 * unit, height: 6 * unit)
                    let lit = row == 1 && column == 1
                    context.fill(Path(roundedRect: cell, cornerRadius: 1.5 * unit), with: .color(Color("OnAccent").opacity(lit ? 1 : 0.35)))
                }
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

/// The mark and the live-text wordmark (never outlines: SF Rounded's licence).
struct Wordmark: View {
    @ScaledMetric(relativeTo: .title2) private var markSize: CGFloat = 28

    var body: some View {
        HStack(spacing: Tokens.Spacing.base * 2) {
            BrandMark(size: markSize)
            Text(.appName)
                .font(.system(Tokens.TextStyle.xl2, design: .rounded, weight: .semibold))
                .tracking(-0.3)
                .foregroundStyle(Color("Text"))
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }
}
