import SwiftUI

struct RootView: View {
    @Environment(AuthService.self) private var auth

    var body: some View {
        Group {
            switch auth.phase {
            case .loading:
                SplashView()
            case .signedOut(let message):
                LoginView(message: message)
            case .mustChangePassword(let user):
                CreatePasswordView(user: user)
            case .driver(let user):
                if !auth.documentsLoaded {
                    ProgressView("Loading your profile…")
                        .task(id: user.id) { await auth.refreshDocuments(for: user) }
                } else if let step = auth.nextSetupStep(for: user) {
                    // First-login setup, in order: signature, profile photo, licence, vehicle. Runs once per driver
                    // on this device; postponed items are then listed under Account, not asked on every launch.
                    SetupStepView(requirement: step, user: user)
                } else if let loader = try? auth.tripLoader(for: user) {
                    MainTabView(user: user, loader: loader, geocode: auth.geocoder(), statusService: try? auth.driverStatusService(for: user), openTripsBackend: try? auth.openTripsBackend(for: user), shiftBackend: try? auth.shiftBackend(for: user), supportBackend: try? auth.supportBackend(for: user))
                        // Sample and live sessions never share state: the sample driver's id can match a real one.
                        .id(DemoMode.sessionKey(userId: user.id))
                } else {
                    BlockedView(title: "Setup needed", message: "Could not reach the app service. Check the Supabase settings.", action: "Sign out")
                }
            case .notDriver:
                BlockedView(
                    title: "Only for drivers",
                    message: "This app is only for drivers. Please use the app for your role.",
                    action: "Switch Account"
                )
            case .notFound:
                BlockedView(
                    title: "We could not find your data",
                    message: "No driver record was found for this account. Contact your administrator."
                        + (auth.missingDriverUserId.map { "\n\nAccount ID: \($0.uuidString.lowercased())" } ?? ""),
                    action: "Switch Account"
                )
            case .onboarding(_, let name, let email, let fromOrganization):
                OnboardingView(suggestedName: name, email: email, fromOrganization: fromOrganization)
            case .mobility(let me, let mode):
                MobilityHomeView(me: me, mode: mode)
            case .suspended(let reason):
                BlockedView(
                    title: "Account on hold",
                    message: (reason.map { "\($0)\n\n" } ?? "") + "Your ByPass account can't be used right now. Contact support for help.",
                    action: "Switch Account"
                )
            case .configError(let message):
                BlockedView(title: "Setup needed", message: message, action: nil)
            case .failed(let message):
                BlockedView(title: "Something went wrong", message: message, action: "Retry") {
                    Task { await auth.retryStartup() }
                }
            }
        }
        .task {
            if auth.phase == .loading {
                await auth.restore()
            }
        }
        .task {
            await auth.expireStartupIfStuck()
        }
    }
}

/// Shown when the account cannot use the app. The action signs out (or retries startup).
struct BlockedView: View {
    @Environment(AuthService.self) private var auth
    let title: String
    let message: String
    let action: String?
    /// Runs when the action button is tapped. Without it, the button signs out.
    var onAction: (() -> Void)? = nil

    var body: some View {
        VStack(spacing: 16) {
            Text(title).font(.title3.bold()).multilineTextAlignment(.center)
            Text(message).multilineTextAlignment(.center).foregroundStyle(.secondary)
            if let action {
                Button(action) {
                    if let onAction {
                        onAction()
                    } else {
                        Task { await auth.signOut() }
                    }
                }
                .buttonStyle(.borderedProminent)
            }
        }
        .padding(24)
    }
}
