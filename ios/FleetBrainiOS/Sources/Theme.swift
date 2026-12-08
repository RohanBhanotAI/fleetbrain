import SwiftUI
import UIKit

/// FleetBrain Native iOS Design System
/// Mode: Operate (Swiss-precision clinical & courier route instrument)
/// Palette: Adaptive Light & Dark semantic surfaces + single signature Signal Teal brand tint.
enum FBTheme {
    /// Signature Signal Teal — crisp #0A7B73 in Light Mode, luminous #2DD4BF in Dark Mode
    static let brandTint = Color(
        uiColor: UIColor { traits in
            traits.userInterfaceStyle == .dark
                ? UIColor(red: 0.176, green: 0.831, blue: 0.749, alpha: 1.0) // #2DD4BF
                : UIColor(red: 0.039, green: 0.482, blue: 0.451, alpha: 1.0) // #0A7B73
        }
    )

    /// High-contrast text placed on top of `brandTint` filled controls
    static let onBrand = Color(
        uiColor: UIColor { traits in
            traits.userInterfaceStyle == .dark
                ? UIColor(red: 0.02, green: 0.14, blue: 0.13, alpha: 1.0)
                : UIColor.white
        }
    )

    static let caution = Color(
        uiColor: UIColor { traits in
            traits.userInterfaceStyle == .dark
                ? UIColor(red: 0.984, green: 0.749, blue: 0.141, alpha: 1.0)
                : UIColor(red: 0.78, green: 0.46, blue: 0.02, alpha: 1.0)
        }
    )

    static let critical = Color(
        uiColor: UIColor { traits in
            traits.userInterfaceStyle == .dark
                ? UIColor(red: 0.984, green: 0.443, blue: 0.522, alpha: 1.0)
                : UIColor(red: 0.80, green: 0.13, blue: 0.21, alpha: 1.0)
        }
    )

    static let cardRadius: CGFloat = 16
    static let controlRadius: CGFloat = 12
}
