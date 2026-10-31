// The supplied seven-dot grid, matching design/brand/mark.svg.
// Decorative: VoiceOver reads the live-text wordmark beside it.
import SwiftUI

struct BrandMark: View {
    var size: CGFloat = 32

    var body: some View {
        Canvas { context, canvasSize in
            let scale = CGAffineTransform(
                scaleX: canvasSize.width / BrandMarkGeometry.canvasSize,
                y: canvasSize.height / BrandMarkGeometry.canvasSize
            )
            let tile = Path(roundedRect: BrandMarkGeometry.tile, cornerRadius: BrandMarkGeometry.cornerRadius)
            context.fill(tile.applying(scale), with: .color(Color("MarkTile")))
            for centre in BrandMarkGeometry.ring {
                context.fill(dot(at: centre).applying(scale), with: .color(Color("MarkRing")))
            }
            context.fill(dot(at: BrandMarkGeometry.centre).applying(scale), with: .color(Color("MarkCentre")))
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }

    private func dot(at centre: CGPoint) -> Path {
        let radius = BrandMarkGeometry.radius
        return Path(ellipseIn: CGRect(x: centre.x - radius, y: centre.y - radius, width: radius * 2, height: radius * 2))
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
