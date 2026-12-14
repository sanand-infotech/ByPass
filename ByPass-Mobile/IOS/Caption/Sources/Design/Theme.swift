import SwiftUI
import UIKit

extension Color {
    /// Hex initializer for the brand palette (0xRRGGBB).
    init(hex: UInt32, opacity: Double = 1) {
        self.init(
            .sRGB,
            red: Double((hex >> 16) & 0xFF) / 255,
            green: Double((hex >> 8) & 0xFF) / 255,
            blue: Double(hex & 0xFF) / 255,
            opacity: opacity
        )
    }

    /// A colour that follows light or dark mode.
    static func adaptive(light: UInt32, dark: UInt32) -> Color {
        Color(UIColor { trait in
            let hex = trait.userInterfaceStyle == .dark ? dark : light
            return UIColor(
                red: CGFloat((hex >> 16) & 0xFF) / 255,
                green: CGFloat((hex >> 8) & 0xFF) / 255,
                blue: CGFloat(hex & 0xFF) / 255,
                alpha: 1
            )
        })
    }
}

/// Brand palette. Colours adapt to light and dark mode; `onYellow` stays dark on the accent.
enum Brand {
    static let yellow = Color(hex: 0xFBBF24)
    static let onYellow = Color(hex: 0x141E32)
    static let ink = Color.adaptive(light: 0x141E32, dark: 0xF2F2F7)
    static let slate = Color.adaptive(light: 0x334155, dark: 0xCBD5E1)
    static let canvas = Color.adaptive(light: 0xF4F5F8, dark: 0x000000)
    static let surface = Color.adaptive(light: 0xFFFFFF, dark: 0x1C1C1E)
    static let border = Color.adaptive(light: 0xEDF0F4, dark: 0x2C2C2E)
    static let muted = Color.adaptive(light: 0x64748B, dark: 0x94A3B8)
    static let success = Color(hex: 0x16CB6A)
    static let danger = Color(hex: 0xF05252)
    static let info = Color(hex: 0x2347E8)
    static let warning = Color(hex: 0xFFB020)
}

/// Appearance choice saved in Settings: follow the system, or force light or dark.
enum AppearanceMode: String, CaseIterable, Identifiable {
    case system, light, dark

    var id: String { rawValue }

    var title: String {
        switch self {
        case .system: "System"
        case .light: "Light"
        case .dark: "Dark"
        }
    }

    var colorScheme: ColorScheme? {
        switch self {
        case .system: nil
        case .light: .light
        case .dark: .dark
        }
    }
}

enum Spacing {
    static let xs: CGFloat = 4
    static let s: CGFloat = 8
    static let m: CGFloat = 12
    static let l: CGFloat = 16
    static let xl: CGFloat = 24
}

enum Radius {
    static let card: CGFloat = 16
    static let control: CGFloat = 12
}

/// Poppins, bundled in Sources/Resources/Fonts. Falls back to the system font if a face is missing.
enum AppFont {
    static func regular(_ size: CGFloat) -> Font { .custom("Poppins-Regular", size: size) }
    static func medium(_ size: CGFloat) -> Font { .custom("Poppins-Medium", size: size) }
    static func semibold(_ size: CGFloat) -> Font { .custom("Poppins-SemiBold", size: size) }
    static func bold(_ size: CGFloat) -> Font { .custom("Poppins-Bold", size: size) }
}
