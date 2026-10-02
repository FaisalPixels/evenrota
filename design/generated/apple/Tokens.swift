// generated from design/tokens.json; do not edit

import SwiftUI

/// The shared design tokens. Sizes are points (1 rem = 16 pt); text follows Dynamic Type.
enum Tokens {
  enum Radius {
    static let xs: CGFloat = 2
    static let sm: CGFloat = 4
    static let md: CGFloat = 6
    static let lg: CGFloat = 8
    static let xl: CGFloat = 12
    static let xl2: CGFloat = 16
    static let xl3: CGFloat = 24
    static let xl4: CGFloat = 32
  }

  enum Spacing {
    /// The base unit; layouts use multiples of it.
    static let base: CGFloat = 4
  }

  /// The web type scale (`--text-xs` to `--text-4xl`) as Dynamic Type text styles.
  enum TextStyle {
    static let xs: Font.TextStyle = .caption2
    static let sm: Font.TextStyle = .footnote
    static let base: Font.TextStyle = .body
    static let lg: Font.TextStyle = .headline
    static let xl: Font.TextStyle = .title3
    static let xl2: Font.TextStyle = .title2
    static let xl3: Font.TextStyle = .title
    static let xl4: Font.TextStyle = .largeTitle
  }

  /// Per-doctor and per-department colours as OKLCH lightness and chroma; the hue
  /// (0–359) comes from the doctor's or department's id.
  enum Identity {
    /// Text on it: #ffffff.
    static let badge: (lightness: Double, chroma: Double) = (0.53, 0.11)
    /// Text on it: #ffffff.
    static let avatar: (lightness: Double, chroma: Double) = (0.53, 0.13)
    /// Decorative: carries no text.
    static let chip: (lightness: Double, chroma: Double) = (0.64, 0.13)
    /// Decorative: carries no text.
    static let dot: (lightness: Double, chroma: Double) = (0.62, 0.13)
  }
}
