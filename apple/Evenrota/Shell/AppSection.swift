// The product's sections, in the web app's navigation order.
import SwiftUI

enum AppSection: String, CaseIterable, Identifiable, Hashable {
    case home, setup, monthlyInputs, rota, fairness, compare, extensions, settings

    var id: String { rawValue }

    var title: LocalizedStringResource {
        switch self {
        case .home: .sectionHome
        case .setup: .sectionSetup
        case .monthlyInputs: .sectionMonthlyInputs
        case .rota: .sectionRota
        case .fairness: .sectionFairness
        case .compare: .sectionCompare
        case .extensions: .sectionExtensions
        case .settings: .sectionSettings
        }
    }

    var summary: LocalizedStringResource {
        switch self {
        case .home: .summaryHome
        case .setup: .summarySetup
        case .monthlyInputs: .summaryMonthlyInputs
        case .rota: .summaryRota
        case .fairness: .summaryFairness
        case .compare: .summaryCompare
        case .extensions: .summaryExtensions
        case .settings: .summarySettings
        }
    }

    /// SF Symbols; none of them points in a direction, so none needs mirroring.
    var symbol: String {
        switch self {
        case .home: "house"
        case .setup: "person.2"
        case .monthlyInputs: "calendar.badge.plus"
        case .rota: "calendar"
        case .fairness: "chart.bar"
        case .compare: "rectangle.on.rectangle"
        case .extensions: "phone"
        case .settings: "gearshape"
        }
    }
}
