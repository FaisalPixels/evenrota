import SwiftUI

extension View {
    /// Chrome stays blue in both appearances; content surfaces follow the device theme.
    func brandScreen() -> some View {
        foregroundStyle(Color("HomeOnCanvas"))
            .background(Color("HomeCanvas"))
            .brandNavigation()
    }

    func brandNavigation() -> some View {
        tint(Color("HomeHighlight"))
            .toolbarBackground(Color("HomeCanvas"), for: .navigationBar)
            .toolbarBackground(.visible, for: .navigationBar)
            .toolbarColorScheme(.dark, for: .navigationBar)
    }

    func formScreen() -> some View {
        foregroundStyle(Color("Text"))
            .background(Color("Canvas"))
            .brandNavigation()
    }

    func brandTabBar() -> some View {
        toolbarBackground(Color("HomeCanvas"), for: .tabBar)
            .toolbarBackground(.visible, for: .tabBar)
            .toolbarColorScheme(.dark, for: .tabBar)
    }

    func cardSurface() -> some View {
        foregroundStyle(Color("Text"))
            .tint(Color("AccentStrong"))
            .background(Color("Surface"), in: RoundedRectangle(cornerRadius: Tokens.Radius.xl3, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: Tokens.Radius.xl3, style: .continuous).strokeBorder(Color("Line")))
    }
}
