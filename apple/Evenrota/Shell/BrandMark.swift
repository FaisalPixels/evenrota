// The Evenrota mark (design/brand/mark.svg): the owner's symmetric loop,
// six white pieces around a mint centre on the teal tile (DECISIONS §54),
// the same geometry as the app icon and the web's Logo. Colours are the
// three mark tokens (MarkTile, MarkRing, MarkCentre), light and dark.
// Decorative: VoiceOver reads the wordmark beside it.
import SwiftUI

struct BrandMark: View {
    var size: CGFloat = 32

    var body: some View {
        Canvas { context, canvasSize in
            let scale = CGAffineTransform(scaleX: canvasSize.width / 32, y: canvasSize.height / 32)
            context.fill(MarkGeometry.tile.applying(scale), with: .color(Color("MarkTile")))
            for piece in MarkGeometry.ring {
                context.fill(piece.applying(scale), with: .color(Color("MarkRing")))
            }
            context.fill(MarkGeometry.centre.applying(scale), with: .color(Color("MarkCentre")))
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

/// The mark on its 32-unit canvas, from design/brand/mark.svg's own path data.
nonisolated private enum MarkGeometry {
    static let tile = Path(roundedRect: CGRect(x: 1, y: 1, width: 30, height: 30), cornerRadius: 9, style: .circular)
    static let centre = Path(roundedRect: CGRect(x: 12.198, y: 12.198, width: 7.604, height: 7.604), cornerRadius: 1.327, style: .circular)

    /// The four corners, then the two side bars, as mark.svg draws them.
    static let ring: [Path] = [
        "M5.627 10.986A5.359 5.359 0 0 1 10.986 5.627L15.03 5.627A0.612 0.612 0 0 1 15.643 6.239L15.643 8.663A0.612 0.612 0 0 1 15.03 9.276L11.266 9.276A1.99 1.99 0 0 0 9.276 11.266L9.276 11.228A0.612 0.612 0 0 1 8.663 11.841L6.239 11.841A0.612 0.612 0 0 1 5.627 11.228Z",
        "M26.373 10.986A5.359 5.359 0 0 0 21.014 5.627L16.97 5.627A0.612 0.612 0 0 0 16.357 6.239L16.357 8.663A0.612 0.612 0 0 0 16.97 9.276L20.734 9.276A1.99 1.99 0 0 1 22.724 11.266L22.724 11.228A0.612 0.612 0 0 0 23.337 11.841L25.761 11.841A0.612 0.612 0 0 0 26.373 11.228Z",
        "M5.627 21.014A5.359 5.359 0 0 0 10.986 26.373L15.03 26.373A0.612 0.612 0 0 0 15.643 25.761L15.643 23.337A0.612 0.612 0 0 0 15.03 22.724L11.266 22.724A1.99 1.99 0 0 1 9.276 20.734L9.276 20.772A0.612 0.612 0 0 0 8.663 20.159L6.239 20.159A0.612 0.612 0 0 0 5.627 20.772Z",
        "M26.373 21.014A5.359 5.359 0 0 1 21.014 26.373L16.97 26.373A0.612 0.612 0 0 1 16.357 25.761L16.357 23.337A0.612 0.612 0 0 1 16.97 22.724L20.734 22.724A1.99 1.99 0 0 0 22.724 20.734L22.724 20.772A0.612 0.612 0 0 1 23.337 20.159L25.761 20.159A0.612 0.612 0 0 1 26.373 20.772Z",
        "M5.627 13.167A0.612 0.612 0 0 1 6.239 12.555L8.663 12.555A0.612 0.612 0 0 1 9.276 13.167L9.276 18.833A0.612 0.612 0 0 1 8.663 19.445L6.239 19.445A0.612 0.612 0 0 1 5.627 18.833Z",
        "M22.724 13.167A0.612 0.612 0 0 1 23.337 12.555L25.761 12.555A0.612 0.612 0 0 1 26.373 13.167L26.373 18.833A0.612 0.612 0 0 1 25.761 19.445L23.337 19.445A0.612 0.612 0 0 1 22.724 18.833Z",
    ].map(path)

    /// SVG path data with absolute M, L, Z and circular arcs (A) under half a
    /// turn, which is all mark.svg uses. Each arc is drawn from its tangent
    /// point, the meeting of the tangents at its two ends.
    private static func path(_ data: String) -> Path {
        var path = Path()
        var command: Character?
        var numbers: [CGFloat] = []
        var token = ""

        func endToken() {
            if let value = Double(token) { numbers.append(CGFloat(value)) }
            token = ""
        }
        func addArc(to end: CGPoint, radius: CGFloat, largeArc: Bool, sweep: Bool) {
            guard let start = path.currentPoint else { return }
            // The centre, by the SVG specification's endpoint conversion (F.6.5) for a circle.
            let mid = CGPoint(x: (start.x + end.x) / 2, y: (start.y + end.y) / 2)
            let hx = (start.x - end.x) / 2, hy = (start.y - end.y) / 2
            let half = hx * hx + hy * hy
            guard half > 0 else { return }
            let k = (largeArc != sweep ? 1 : -1) * (max(0, radius * radius / half - 1)).squareRoot()
            let centre = CGPoint(x: mid.x + k * hy, y: mid.y - k * hx)
            let mx = mid.x - centre.x, my = mid.y - centre.y
            let toMid = mx * mx + my * my
            guard toMid > 0 else {
                path.addLine(to: end)
                return
            }
            let tangent = CGPoint(x: centre.x + mx * radius * radius / toMid, y: centre.y + my * radius * radius / toMid)
            path.addArc(tangent1End: tangent, tangent2End: end, radius: radius)
        }

        func endCommand() {
            endToken()
            switch command {
            case "M" where numbers.count == 2:
                path.move(to: CGPoint(x: numbers[0], y: numbers[1]))
            case "L" where numbers.count == 2:
                path.addLine(to: CGPoint(x: numbers[0], y: numbers[1]))
            case "A" where numbers.count == 7:
                addArc(to: CGPoint(x: numbers[5], y: numbers[6]), radius: numbers[0],
                       largeArc: numbers[3] != 0, sweep: numbers[4] != 0)
            case "Z":
                path.closeSubpath()
            default:
                break
            }
            numbers = []
        }

        for character in data {
            if character.isLetter {
                endCommand()
                command = character
            } else if character == " " || character == "," {
                endToken()
            } else {
                token.append(character)
            }
        }
        endCommand()
        return path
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
