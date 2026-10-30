// The supplied seven-dot grid, matching design/brand/mark.svg.
// Decorative: VoiceOver reads the live-text wordmark beside it.
import SwiftUI

struct BrandMark: View {
    var size: CGFloat = 32

    var body: some View {
        Canvas { context, canvasSize in
            let scale = CGAffineTransform(scaleX: canvasSize.width / 32, y: canvasSize.height / 32)
            let tile = Path(roundedRect: CGRect(x: 1, y: 1, width: 30, height: 30), cornerRadius: 9)
            context.fill(tile.applying(scale), with: .color(Color("MarkTile")))
            for centre in MarkGeometry.ring {
                context.fill(MarkGeometry.dot(at: centre).applying(scale), with: .color(Color("MarkRing")))
            }
            context.fill(MarkGeometry.dot(at: CGPoint(x: 16, y: 16)).applying(scale), with: .color(Color("MarkCentre")))
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

nonisolated private enum MarkGeometry {
    static let radius: CGFloat = 2.85
    static let ring: [CGPoint] = [
        CGPoint(x: 9.5, y: 9.5), CGPoint(x: 16, y: 9.5),
        CGPoint(x: 9.5, y: 16), CGPoint(x: 22.5, y: 16),
        CGPoint(x: 16, y: 22.5), CGPoint(x: 22.5, y: 22.5),
    ]

    static func dot(at centre: CGPoint) -> Path {
        Path(ellipseIn: CGRect(x: centre.x - radius, y: centre.y - radius, width: radius * 2, height: radius * 2))
    }
}

struct Wordmark: View {
    var foreground: Color = Color("Text")
    @ScaledMetric(relativeTo: .title2) private var markSize: CGFloat = 28

    var body: some View {
        HStack(spacing: Tokens.Spacing.base * 2) {
            BrandMark(size: markSize)
            Text(.appName)
                .font(.system(Tokens.TextStyle.xl2, design: .rounded, weight: .semibold))
                .tracking(-0.3)
                .foregroundStyle(foreground)
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }
}
