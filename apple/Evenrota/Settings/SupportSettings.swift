// Settings → Privacy and support: renders configured HTTPS Privacy Policy and
// Support links (empty by default so no placeholder URL is ever shipped, per
// apple/PRIVACY.md) plus the approved public support email (DECISIONS §93).
import SwiftUI

nonisolated struct SupportLinks: Equatable, Sendable {
    static let privacyPolicyKey = "EvenrotaPrivacyPolicyURL"
    static let supportKey = "EvenrotaSupportURL"
    static let supportEmailAddress = "Faisal1420h@outlook.com"
    static let supportEmailURL = URL(string: "mailto:\(supportEmailAddress)")

    let privacyPolicyURL: URL?
    let supportURL: URL?

    init(infoDictionary: [String: Any]?) {
        privacyPolicyURL = Self.httpsURL(from: infoDictionary?[Self.privacyPolicyKey] as? String)
        supportURL = Self.httpsURL(from: infoDictionary?[Self.supportKey] as? String)
    }

    static var current: SupportLinks {
        SupportLinks(infoDictionary: Bundle.main.infoDictionary)
    }

    static func httpsURL(from raw: String?) -> URL? {
        guard let trimmed = raw?.trimmingCharacters(in: .whitespacesAndNewlines),
              !trimmed.isEmpty,
              !trimmed.contains(where: \.isWhitespace) else {
            return nil
        }
        let candidate: String
        if trimmed.contains("://") {
            candidate = trimmed
        } else if trimmed.contains(":") {
            return nil
        } else {
            candidate = "https://\(trimmed)"
        }
        guard let components = URLComponents(string: candidate),
              components.scheme?.lowercased() == "https",
              let host = components.host,
              !host.isEmpty,
              host.contains(".") else {
            return nil
        }
        return components.url
    }
}

struct SupportSettings: View {
    let links: SupportLinks

    init(links: SupportLinks = .current) {
        self.links = links
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Tokens.Spacing.base * 3) {
            Text(.supportHeading)
                .font(.system(Tokens.TextStyle.lg, weight: .semibold))
                .foregroundStyle(Color("Text"))
                .accessibilityAddTraits(.isHeader)
            if let privacyURL = links.privacyPolicyURL {
                Link(destination: privacyURL) {
                    Label {
                        Text(.supportPrivacyPolicy)
                            .font(.system(Tokens.TextStyle.base, weight: .medium))
                    } icon: {
                        Image(systemName: "hand.raised")
                    }
                    .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                }
                .accessibilityIdentifier("settings.privacyPolicy")
            }
            if let supportURL = links.supportURL {
                Link(destination: supportURL) {
                    Label {
                        Text(.supportWebsite)
                            .font(.system(Tokens.TextStyle.base, weight: .medium))
                    } icon: {
                        Image(systemName: "questionmark.circle")
                    }
                    .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                }
                .accessibilityIdentifier("settings.supportWebsite")
            }
            if let mailURL = SupportLinks.supportEmailURL {
                Link(destination: mailURL) {
                    Label {
                        Text(.supportContactEmail)
                            .font(.system(Tokens.TextStyle.base, weight: .medium))
                    } icon: {
                        Image(systemName: "envelope")
                    }
                    .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                }
                .accessibilityIdentifier("settings.supportEmail")
            }
            Text(.supportPrivacyNote)
                .font(.system(Tokens.TextStyle.sm))
                .foregroundStyle(Color("Muted"))
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}
