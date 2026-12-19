import Foundation
import Observation
import Supabase

/// Signs people in and decides where they go next.
/// - Office drivers: email/password (or Apple/Google with the same email), load the `users` row.
/// - Pilots and passengers: Sign in with Apple or Google, then onboarding the first time (portal `mobility` routes).
/// A login with several roles opens the last one used on this phone; the role switcher changes it.
@MainActor
@Observable
final class AuthService {
    enum Phase: Equatable {
        case loading
        case signedOut(message: String?)
        case driver(DBUser)
        /// Signed in with the emailed temporary password: must create their own before anything else.
        case mustChangePassword(DBUser)
        case notDriver
        case notFound
        case configError(String)
        case failed(String)
        /// First sign-in with Apple or Google: asks for mobile, city, emergency contact and roles.
        /// `fromOrganization`: started from the office driver app, so "Cancel" goes back there.
        case onboarding(MobilityMe, suggestedName: String?, email: String?, fromOrganization: Bool)
        /// Passenger or Pilot mode.
        case mobility(MobilityMe, AppMode)
        /// Every public role on this login is suspended, and it is not an office driver.
        case suspended(String?)

        static func == (lhs: Phase, rhs: Phase) -> Bool {
            switch (lhs, rhs) {
            case let (.onboarding(a, n1, e1, o1), .onboarding(b, n2, e2, o2)): return a == b && n1 == n2 && e1 == e2 && o1 == o2
            case let (.mobility(a, m1), .mobility(b, m2)): return a == b && m1 == m2
            case let (.suspended(a), .suspended(b)): return a == b
            case (.loading, .loading), (.notDriver, .notDriver), (.notFound, .notFound):
                return true
            case let (.signedOut(a), .signedOut(b)): return a == b
            case let (.driver(a), .driver(b)): return a == b
            case let (.mustChangePassword(a), .mustChangePassword(b)): return a == b
            case let (.configError(a), .configError(b)): return a == b
            case let (.failed(a), .failed(b)): return a == b
            default: return false
            }
        }
    }

    private(set) var phase: Phase = .loading
    /// The pilot/passenger side of this login; nil before it loads, in the demo, or when the server lacks it.
    private(set) var mobility: MobilityMe?
    /// Name Apple gives only on the very first Sign in with Apple; used to fill in onboarding.
    private var pendingName: String?
    /// Auth user ID that had no matching `users` row, when `phase` is `.notFound`.
    private(set) var missingDriverUserId: UUID?
    private var client: SupabaseClient?
    /// The password typed at sign-in, in memory only until the first-login password is saved, so the portal can
    /// check the new one differs. Never stored or logged.
    private var signInPassword: String?
    /// Documents and vehicle details the driver has already submitted, loaded after sign-in.
    var documents = DriverDocumentsSnapshot()
    var documentsLoaded = false
    /// True once the documents were actually read from the server. A failed read leaves this false, so the app
    /// never mistakes "couldn't load" for "nothing uploaded".
    var documentsKnown = false
    /// Whether the guided setup runs this session: only on a driver's first sign-in on this device (SetupGate).
    var setupThisSession = false
    /// Setup steps the driver postponed during the guided setup.
    var skippedSteps: Set<DriverRequirement> = []
    /// Documents backend: the portal API once a session client exists (see `ensureClient`), else "not connected".
    var documentsAPI: any DriverDocumentsAPI = UnconnectedDocumentsAPI()

    init() {}

    /// Called once at launch: reuse a saved session if there is one.
    func restore() async {
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-showSplash") {
            // Design check only: keep the splash on screen.
            return
        }
        if ProcessInfo.processInfo.arguments.contains("-showLogin") {
            phase = .signedOut(message: nil)
            return
        }
        if DemoMode.isActive {
            startDemo()
            return
        }
        // Test-only sign-in. Credentials come from the launch environment, never from the code:
        // SIMCTL_CHILD_UC_TEST_EMAIL=… SIMCTL_CHILD_UC_TEST_PASSWORD=… xcrun simctl launch <device> <bundle>
        let env = ProcessInfo.processInfo.environment
        if let email = env["UC_TEST_EMAIL"], let password = env["UC_TEST_PASSWORD"], !email.isEmpty {
            await signIn(email: email, password: password)
            return
        }
        #endif
        do {
            let client = try ensureClient()
            let session = try await client.auth.session
            await loadAccount(userId: session.user.id)
        } catch {
            phase = mapStartupError(error)
        }
    }

    func signIn(email: String, password: String) async {
        do {
            let client = try ensureClient()
            let trimmed = password.trimmingCharacters(in: .whitespaces)
            let session = try await client.auth.signIn(
                email: email.trimmingCharacters(in: .whitespaces).lowercased(),
                password: trimmed
            )
            signInPassword = trimmed
            await loadAccount(userId: session.user.id)
            if case .mustChangePassword = phase {} else { signInPassword = nil }
        } catch {
            signInPassword = nil
            #if DEBUG
            print("[sign-in] failed: \(error)")
            #endif
            phase = .signedOut(message: friendlyMessage(for: error))
        }
    }

    // MARK: Demo (sample data)

    /// "Explore the demo": the sample driver with in-memory backends. Nothing is sent to the server.
    func startDemo() {
        DemoMode.start()
        resetSessionState()
        documentsAPI = MockDocumentsAPI()
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-firstLogin") {
            phase = .mustChangePassword(MockData.user)
            return
        }
        #endif
        phase = .driver(MockData.user)
    }

    /// First sign-in: saves the driver's own password through the portal (which also clears the
    /// "must change password" flag), then continues into the app. The session stays valid.
    func createOwnPassword(_ newPassword: String) async throws {
        guard case .mustChangePassword(let user) = phase else { return }
        if DemoMode.isActive {
            try? await Task.sleep(for: .milliseconds(500))
            phase = .driver(user)
            return
        }
        let client = try ensureClient()
        guard let portal = PortalAPIClient.make(supabase: client) else {
            throw PortalAPIError(status: 0, code: "unconfigured", message: "Could not reach the app service.")
        }
        try await portal.post("me/password", body: OwnPasswordBody(newPassword: newPassword, currentPassword: signInPassword))
        signInPassword = nil
        // Refresh so the saved session's app_metadata no longer carries the flag.
        _ = try? await client.auth.refreshSession()
        phase = .driver(user)
    }

    private struct OwnPasswordBody: Encodable {
        let newPassword: String
        let currentPassword: String?
    }

    /// Leaves the demo for the sign-in screen. The sample state never carries over to a real account.
    private func exitDemo() {
        DemoMode.stop()
        resetSessionState()
        documentsAPI = client.flatMap { PortalAPIClient.make(supabase: $0) }.map { PortalDocumentsAPI(api: $0) }
            ?? UnconnectedDocumentsAPI()
        phase = .signedOut(message: nil)
    }

    private func resetSessionState() {
        documents = DriverDocumentsSnapshot()
        documentsLoaded = false
        skippedSteps = []
        documentsKnown = false
        setupThisSession = false
    }

    // MARK: Forgot password

    /// Step 1: asks the portal to email a code. The portal checks the email belongs to an active driver first,
    /// so an unknown address gets `no_account` instead of a silent "sent". Needs only the API key.
    func sendPasswordResetCode(email: String) async throws {
        let client = try ensureClient()
        guard let portal = PortalAPIClient.make(supabase: client) else {
            throw PortalAPIError(status: 503, code: "not_configured", message: "The portal is not configured.")
        }
        struct Body: Encodable { let email: String }
        try await portal.post(PasswordReset.endpoint, body: Body(email: PasswordReset.normalizeEmail(email)), requireAuth: false)
    }

    /// Step 2: checks the code from the email. Success signs in with a recovery session (not shown as signed in).
    func verifyPasswordResetCode(email: String, code: String) async throws {
        let client = try ensureClient()
        _ = try await client.auth.verifyOTP(
            email: PasswordReset.normalizeEmail(email),
            token: PasswordReset.cleanCode(code),
            type: .recovery
        )
    }

    /// Step 3: saves the new password, then signs out so the driver signs in again with it.
    func setNewPassword(_ password: String) async throws {
        let client = try ensureClient()
        _ = try await client.auth.update(user: UserAttributes(password: password))
        await endRecoverySession()
    }

    /// The driver left after the code was accepted but before saving: drop the recovery session.
    func abandonPasswordReset() async {
        await endRecoverySession()
    }

    private func endRecoverySession() async {
        try? await client?.auth.signOut()
        phase = .signedOut(message: nil)
    }

    // MARK: Sign in with Apple / Google

    /// Signs in with an Apple or Google ID token. An office driver's account opens the office app; any other account
    /// goes to pilot/passenger onboarding. Only when the server can't answer for those accounts is an account without
    /// a driver record signed back out, as before.
    func signIn(with provider: SocialSignIn.Provider, idToken: String, rawNonce: String, fullName: String? = nil) async {
        do {
            let client = try ensureClient()
            let session = try await client.auth.signInWithIdToken(credentials: OpenIDConnectCredentials(
                provider: provider == .apple ? .apple : .google,
                idToken: idToken,
                nonce: rawNonce
            ))
            pendingName = fullName
            await loadAccount(userId: session.user.id)
            if mobility == nil {
                switch phase {
                case .notFound, .notDriver:
                    await rejectUnlinked(provider)
                default:
                    break
                }
            }
        } catch {
            #if DEBUG
            print("[sign-in] \(provider.rawValue) failed: \(error)")
            #endif
            if let message = SocialSignIn.failureMessage(provider, error: error) {
                phase = .signedOut(message: message)
            }
        }
    }

    /// Shows a sign-in failure from the Apple or Google sheet itself. Closing the sheet shows nothing.
    func reportSocialSignInFailure(_ provider: SocialSignIn.Provider, error: Error) {
        guard let message = SocialSignIn.failureMessage(provider, error: error) else { return }
        phase = .signedOut(message: message)
    }

    private func rejectUnlinked(_ provider: SocialSignIn.Provider) async {
        try? await client?.auth.signOut()
        resetSessionState()
        missingDriverUserId = nil
        phase = .signedOut(message: SocialSignIn.notLinkedMessage(provider))
    }

    func signOut() async {
        if DemoMode.isActive {
            exitDemo()
            return
        }
        // Like Flutter's logoutUser: stop this device's pushes for the driver, while the session still allows the write.
        await PushCenter.shared.unregister()
        await PushCenter.shared.unregisterMobility()
        MobilityPinger.shared.stop()
        RideCodeStore.clear()
        do {
            try await client?.auth.signOut()
        } catch {
            // Signing out locally still matters even if the network call fails.
        }
        signInPassword = nil
        mobility = nil
        pendingName = nil
        ModeStore.clear()
        documents = DriverDocumentsSnapshot()
        documentsLoaded = false
        skippedSteps = []
        documentsKnown = false
        setupThisSession = false
        phase = .signedOut(message: nil)
    }

    // MARK: Pilot and passenger accounts

    /// Nil when the portal is not configured.
    func mobilityAPI() -> MobilityAPI? {
        (try? ensureClient()).flatMap { PortalAPIClient.make(supabase: $0) }.map(MobilityAPI.init(portal:))
    }

    /// Where a signed-in login goes: the office driver app, Passenger or Pilot mode, or onboarding. If the server
    /// can't answer for pilot/passenger accounts (an older portal, or it failed), the office flow runs exactly as
    /// before, so office drivers are never blocked by it.
    func loadAccount(userId: UUID) async {
        guard let api = mobilityAPI() else {
            mobility = nil
            await loadDriver(userId: userId)
            return
        }
        do {
            let me = try await api.me()
            mobility = me
            await route(me, userId: userId)
        } catch let error as PortalAPIError where error.isAuthFailure {
            mobility = nil
            phase = .signedOut(message: "Your session expired. Please sign in again.")
        } catch {
            #if DEBUG
            print("[mobility] lookup failed: \(error)")
            #endif
            mobility = nil
            await loadDriver(userId: userId)
        }
    }

    private func route(_ me: MobilityMe, userId: UUID) async {
        let mode = me.startMode(saved: ModeStore.load())
        if mode == .organization {
            await loadDriver(userId: userId)
        } else if let mode {
            phase = .mobility(me, mode)
        } else if me.onboardingRequired {
            let user = try? await client?.auth.user()
            let metaName: String? = ["full_name", "name"].lazy.compactMap { key -> String? in
                if case .string(let s) = user?.userMetadata[key], !s.isEmpty { return s }
                return nil
            }.first
            phase = .onboarding(me, suggestedName: pendingName ?? metaName, email: user?.email, fromOrganization: false)
        } else {
            phase = .suspended(me.suspendedReason)
        }
    }

    /// An office driver adding Passenger or Pilot for the first time: the account is created by onboarding.
    func startOnboarding(name: String?, email: String?) {
        guard let me = mobility, me.onboardingRequired else { return }
        phase = .onboarding(me, suggestedName: name, email: email, fromOrganization: true)
    }

    /// Sends the onboarding form; on success opens the first chosen role. Errors are thrown for the form to show.
    func completeOnboarding(_ draft: OnboardingDraft) async throws {
        guard let api = mobilityAPI() else { throw PortalAPIError(status: 0, code: "unconfigured", message: "Could not reach the app service.") }
        let me = try await api.onboard(draft)
        mobility = me
        pendingName = nil
        if let first = MobilityRole.allCases.first(where: draft.roles.contains)?.mode, me.modes.contains(first) {
            ModeStore.save(first)
        }
        guard let id = me.account.flatMap({ UUID(uuidString: $0.id) }) else { return }
        await route(me, userId: id)
    }

    /// Adds Passenger or Pilot to this login and switches to it.
    func addRole(_ role: MobilityRole) async throws {
        guard let api = mobilityAPI() else { return }
        let me = try await api.addRole(role)
        mobility = me
        if me.modes.contains(role.mode) {
            ModeStore.save(role.mode)
            phase = .mobility(me, role.mode)
        }
    }

    /// Saves profile changes and keeps the current mode.
    func updateProfile(_ changes: MobilityAPI.ProfileChanges) async throws {
        guard let api = mobilityAPI() else { return }
        await apply(try await api.updateProfile(changes))
    }

    /// Re-reads the account, e.g. on pull to refresh (a pilot may have been approved meanwhile).
    func refreshMobility() async throws {
        guard mobility != nil, let api = mobilityAPI() else { return }
        await apply(try await api.me())
    }

    /// Keeps the current mode if it is still allowed (a role can be suspended meanwhile), else re-routes.
    private func apply(_ me: MobilityMe) async {
        mobility = me
        guard case .mobility(_, let mode) = phase else { return }
        if me.modes.contains(mode) {
            phase = .mobility(me, mode)
        } else if let id = me.account.flatMap({ UUID(uuidString: $0.id) }) {
            ModeStore.clear()
            await route(me, userId: id)
        }
    }

    /// Role switcher. Office mode reloads the driver record; the others open straight away.
    func switchMode(_ mode: AppMode) async {
        guard let me = mobility, me.modes.contains(mode) else { return }
        ModeStore.save(mode)
        if mode == .organization {
            guard let userId = client?.auth.currentSession?.user.id else { return }
            resetSessionState()
            phase = .loading
            await loadDriver(userId: userId)
        } else {
            phase = .mobility(me, mode)
        }
    }

    /// Startup watchdog. If the session check is still running after `seconds`, stop the spinner and offer a retry
    /// instead of leaving the splash on screen forever (for example when the network never answers).
    func expireStartupIfStuck(after seconds: Double = 15) async {
        try? await Task.sleep(for: .seconds(seconds))
        if case .loading = phase {
            phase = .failed("We could not reach the server. Check your internet connection and try again.")
        }
    }

    /// Runs the startup check again after a failure.
    func retryStartup() async {
        phase = .loading
        await restore()
    }

    /// The authenticated Supabase client, for feature services to use.
    func requireClient() throws -> SupabaseClient {
        try ensureClient()
    }

    private func ensureClient() throws -> SupabaseClient {
        if let client { return client }
        let client = try SupabaseService.makeClient()
        self.client = client
        if let portal = PortalAPIClient.make(supabase: client) {
            documentsAPI = PortalDocumentsAPI(api: portal)
        }
        return client
    }

    func loadDriver(userId: UUID) async {
        do {
            let client = try ensureClient()
            // Postgres stores UUIDs in lowercase; Swift's uuidString is uppercase.
            let rows: [DBUser] = try await client
                .from("users")
                .select("*, drivers(*, vehicles(*)), org(*, funding_sources(*))")
                .eq("uuid", value: userId.uuidString.lowercased())
                .limit(1)
                .execute()
                .value

            #if DEBUG
            print("[driver-lookup] uuid=\(userId.uuidString.lowercased()) rows=\(rows.count) sessionInClient=\(client.auth.currentSession != nil) drivers=\(rows.first?.drivers?.count ?? -1) driverId=\(rows.first?.driverId.map(String.init) ?? "nil") orgId=\(rows.first?.orgId.map(String.init) ?? "nil")")
            #endif
            guard let user = rows.first else {
                // Shown on the error screen so an admin can match this auth ID to a `users.uuid` row.
                missingDriverUserId = userId
                phase = .notFound
                return
            }
            // A different driver may sign in on the same launch: never carry over their documents or skips.
            documents = DriverDocumentsSnapshot()
            documentsLoaded = false
            skippedSteps = []
            documentsKnown = false
            setupThisSession = false
            if user.isDriver, await mustChangePassword(client) {
                phase = .mustChangePassword(user)
            } else {
                phase = user.isDriver ? .driver(user) : .notDriver
            }
        } catch {
            #if DEBUG
            print("[driver-lookup] failed: \(error)")
            #endif
            phase = .failed(friendlyMessage(for: error))
        }
    }

    /// Reads the flag the portal sets on new driver accounts. Asks the server (not the cached session) so a
    /// password saved on another device is seen. A failed check lets the driver in rather than locking them out;
    /// the portal still holds the flag and asks again next launch.
    private func mustChangePassword(_ client: SupabaseClient) async -> Bool {
        guard let user = try? await client.auth.user() else { return false }
        if case .bool(true) = user.appMetadata["must_change_password"] { return true }
        return false
    }

    private func mapStartupError(_ error: Error) -> Phase {
        if let configError = error as? AppConfig.ConfigError {
            return .configError(configError.localizedDescription)
        }
        return .signedOut(message: nil)
    }

    private func friendlyMessage(for error: Error) -> String {
        if let configError = error as? AppConfig.ConfigError {
            return configError.localizedDescription
        }
        let text = error.localizedDescription.lowercased()
        if text.contains("invalid login credentials") {
            return "Incorrect email or password."
        }
        if text.contains("email not confirmed") {
            return "Please verify your email address, then sign in."
        }
        if text.contains("network") || text.contains("offline") || text.contains("internet") {
            return "No internet connection. Please try again."
        }
        return "Something went wrong. Please try again."
    }
}
