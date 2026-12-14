import SwiftUI

/// Launch splash shown while the session is restored. The logo follows the theme:
/// dark wording on light backgrounds, white wording on dark backgrounds (`SplashLogo` asset).
struct SplashView: View {
    var body: some View {
        VStack(spacing: Spacing.l) {
            Image("SplashLogo")
                .resizable()
                .scaledToFit()
                .frame(width: 260)
            ProgressView()
                .padding(.top, Spacing.l)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color("LaunchBackground").ignoresSafeArea())
    }
}
