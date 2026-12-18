import AuthenticationServices
import SwiftUI

struct LoginView: View {
    @Environment(AuthService.self) private var auth
    @Environment(\.openURL) private var openURL
    @Environment(\.webAuthenticationSession) private var webAuthenticationSession
    let message: String?

    @State private var email = ""
    @State private var password = ""
    @State private var isSigningIn = false
    /// Raw nonce of the Sign in with Apple request in progress; Apple gets its hash.
    @State private var appleNonce = ""

    private let appleEnabled = AppConfig.appleSignInEnabled
    /// Google only together with Apple (App Store guideline 4.8).
    private let googleClientID = AppConfig.googleSignInEnabled ? AppConfig.googleIOSClientID : nil

    @FocusState private var focused: Field?
    private enum Field { case email, password }
    @State private var showPassword = false
    @Environment(\.colorScheme) private var colorScheme

    private var canSubmit: Bool { !isSigningIn && !email.isEmpty && !password.isEmpty }

    /// Brand header, greeting, Apple / Google (the way in for passengers and pilots; first sign-in opens onboarding),
    /// the office drivers' email form ("Forgot password?" beside the password label, inline error, Sign in), the demo
    /// entry and a footer. Android has the same layout with Google only.
    var body: some View {
        NavigationStack {
            ZStack(alignment: .top) {
                Brand.canvas.ignoresSafeArea()
                LinearGradient(
                    colors: [Brand.yellow.opacity(colorScheme == .dark ? 0.18 : 0.28), .clear],
                    startPoint: .top, endPoint: .bottom
                )
                .frame(height: 340)
                .ignoresSafeArea(edges: .top)

                ScrollView {
                    VStack(alignment: .leading, spacing: 0) {
                        brandHeader
                        greeting
                        if appleEnabled { socialSection.padding(.top, Spacing.xl) }
                        formCard.padding(.top, appleEnabled ? Spacing.l : Spacing.xl)
                        if AppConfig.demoEnabled { demoCard.padding(.top, Spacing.xl) }
                        footer.padding(.top, 32)
                    }
                    .padding(.horizontal, Spacing.xl)
                    .padding(.bottom, Spacing.l)
                }
                .scrollDismissesKeyboard(.interactively)
            }
            .toolbar(.hidden, for: .navigationBar)
        }
    }

    // MARK: Header

    private var brandHeader: some View {
        HStack(spacing: Spacing.m) {
            Image("AppMark")
                .resizable()
                .scaledToFill()
                .frame(width: 52, height: 52)
                .background(Color.white)
                .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                .shadow(color: Brand.yellow.opacity(0.35), radius: 10, y: 4)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text("ByPass").font(AppFont.semibold(16)).foregroundStyle(Brand.ink)
                Text("by Sanand").font(AppFont.regular(13)).foregroundStyle(Brand.muted)
            }
        }
        .padding(.top, 32)
        .accessibilityElement(children: .combine)
    }

    private var greeting: some View {
        VStack(alignment: .leading, spacing: Spacing.xs) {
            Text("Welcome to ByPass")
                .font(AppFont.bold(30))
                .foregroundStyle(Brand.ink)
                .accessibilityAddTraits(.isHeader)
            Text(appleEnabled
                 ? "Ride, drive or send a parcel. Continue with Apple or Google to sign up or sign in."
                 : "Sign in with the account your office set up to start your shift.")
                .font(AppFont.regular(15))
                .foregroundStyle(Brand.muted)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.top, 36)
    }

    // MARK: Form

    private var formCard: some View {
        VStack(alignment: .leading, spacing: Spacing.s) {
            fieldLabel("Email")
            inputField(icon: "envelope", isFocused: focused == .email) {
                TextField("name@company.com", text: $email)
                    .textContentType(.emailAddress)
                    .keyboardType(.emailAddress)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .submitLabel(.next)
                    .focused($focused, equals: .email)
                    .onSubmit { focused = .password }
                    .accessibilityLabel("Email")
            }

            HStack {
                fieldLabel("Password")
                Spacer()
                NavigationLink {
                    PasswordResetView(email: email)
                } label: {
                    Text("Forgot password?")
                        .font(AppFont.medium(13))
                        .foregroundStyle(colorScheme == .dark ? Brand.yellow : Brand.info)
                }
                .accessibilityIdentifier("forgot-password")
            }
            .padding(.top, Spacing.s)

            inputField(icon: "lock", isFocused: focused == .password) {
                Group {
                    if showPassword {
                        TextField("Your password", text: $password)
                    } else {
                        SecureField("Your password", text: $password)
                    }
                }
                .textContentType(.password)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(.go)
                .focused($focused, equals: .password)
                .onSubmit { if canSubmit { Task { await signIn() } } }
                .accessibilityLabel("Password")

                Button {
                    showPassword.toggle()
                } label: {
                    Image(systemName: showPassword ? "eye.slash" : "eye")
                        .foregroundStyle(Brand.muted)
                        .frame(width: 32, height: 32)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(showPassword ? "Hide password" : "Show password")
            }

            if let message {
                HStack(alignment: .top, spacing: Spacing.s) {
                    Image(systemName: "exclamationmark.circle")
                    Text(message).fixedSize(horizontal: false, vertical: true)
                }
                .font(AppFont.regular(13))
                .foregroundStyle(Brand.danger)
                .padding(Spacing.m)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Brand.danger.opacity(0.10), in: RoundedRectangle(cornerRadius: Radius.control, style: .continuous))
                .padding(.top, Spacing.s)
                .accessibilityElement(children: .combine)
            }

            Button {
                focused = nil
                Task { await signIn() }
            } label: {
                if isSigningIn { ProgressView().tint(Brand.onYellow) } else { Text("Sign in") }
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(!canSubmit)
            .opacity(canSubmit || isSigningIn ? 1 : 0.5)
            .padding(.top, Spacing.m)
            .accessibilityIdentifier("sign-in")
        }
        .padding(Spacing.l + Spacing.xs)
        .background(Brand.surface, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).stroke(Brand.border, lineWidth: 1))
    }

    private func fieldLabel(_ text: String) -> some View {
        Text(text).font(AppFont.medium(13)).foregroundStyle(Brand.slate)
    }

    /// Filled field: canvas fill, no border until focused, then a brand border.
    private func inputField<Content: View>(icon: String, isFocused: Bool, @ViewBuilder content: () -> Content) -> some View {
        HStack(spacing: Spacing.m) {
            Image(systemName: icon)
                .foregroundStyle(Brand.muted)
                .frame(width: 20)
                .accessibilityHidden(true)
            content()
        }
        .font(AppFont.regular(15))
        .foregroundStyle(Brand.ink)
        .padding(.horizontal, Spacing.m + Spacing.xs)
        .frame(minHeight: 52)
        .background(Brand.canvas, in: RoundedRectangle(cornerRadius: Radius.control, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: Radius.control, style: .continuous)
                .stroke(isFocused ? Brand.yellow : .clear, lineWidth: 1.5)
        )
        .animation(.easeOut(duration: 0.15), value: isFocused)
    }

    // MARK: Apple / Google

    private var socialSection: some View {
        VStack(spacing: Spacing.m) {
            SignInWithAppleButton(.continue) { request in
                appleNonce = SocialSignIn.newNonce()
                request.requestedScopes = [.email, .fullName]
                request.nonce = SocialSignIn.hash(appleNonce)
            } onCompletion: { result in
                handleApple(result)
            }
            .signInWithAppleButtonStyle(colorScheme == .dark ? .white : .black)
            .frame(height: 52)
            .clipShape(RoundedRectangle(cornerRadius: Radius.control, style: .continuous))
            .disabled(isSigningIn)
            .accessibilityIdentifier("sign-in-apple")

            if let googleClientID {
                Button {
                    Task { await signInWithGoogle(clientID: googleClientID) }
                } label: {
                    HStack(spacing: Spacing.s) {
                        Image("GoogleG").resizable().frame(width: 20, height: 20).accessibilityHidden(true)
                        Text("Continue with Google").font(AppFont.semibold(16))
                    }
                    .foregroundStyle(Brand.ink)
                    .frame(maxWidth: .infinity, minHeight: 52)
                    .background(Brand.surface, in: RoundedRectangle(cornerRadius: Radius.control, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: Radius.control, style: .continuous).stroke(Brand.border, lineWidth: 1))
                }
                .buttonStyle(.plain)
                .disabled(isSigningIn)
                .accessibilityIdentifier("sign-in-google")
            }

            HStack(spacing: Spacing.m) {
                Rectangle().fill(Brand.border).frame(height: 1)
                Text("office drivers").font(AppFont.regular(13)).foregroundStyle(Brand.muted).fixedSize()
                Rectangle().fill(Brand.border).frame(height: 1)
            }
            .padding(.top, Spacing.m)
        }
    }

    // MARK: Demo

    private var demoCard: some View {
        Button {
            auth.startDemo()
        } label: {
            HStack(spacing: Spacing.m) {
                Image(systemName: "play.fill")
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(Brand.ink)
                    .frame(width: 40, height: 40)
                    .background(Brand.yellow.opacity(0.18), in: Circle())
                VStack(alignment: .leading, spacing: 2) {
                    Text("Explore the demo").font(AppFont.semibold(15)).foregroundStyle(Brand.ink)
                    Text("Sample driver and trips. Nothing is sent.").font(AppFont.regular(13)).foregroundStyle(Brand.muted)
                }
                Spacer()
                Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold)).foregroundStyle(Brand.muted)
            }
            .padding(Spacing.l)
            .background(Brand.surface, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(Brand.border, lineWidth: 1))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(isSigningIn)
        .accessibilityIdentifier("start-demo")
    }

    private func handleApple(_ result: Result<ASAuthorization, Error>) {
        switch result {
        case .success(let authorization):
            guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
                  let tokenData = credential.identityToken,
                  let idToken = String(data: tokenData, encoding: .utf8) else {
                auth.reportSocialSignInFailure(.apple, error: GoogleOAuth.CallbackError.invalid)
                return
            }
            let nonce = appleNonce
            // Apple sends the name only on the very first sign-in; it pre-fills onboarding.
            let fullName = credential.fullName.flatMap { PersonNameComponentsFormatter().string(from: $0) }
                .flatMap { $0.trimmingCharacters(in: .whitespaces).isEmpty ? nil : $0 }
            Task {
                isSigningIn = true
                defer { isSigningIn = false }
                await auth.signIn(with: .apple, idToken: idToken, rawNonce: nonce, fullName: fullName)
            }
        case .failure(let error):
            auth.reportSocialSignInFailure(.apple, error: error)
        }
    }

    private func signInWithGoogle(clientID: String) async {
        let google = GoogleOAuth(clientID: clientID)
        let nonce = SocialSignIn.newNonce()
        let request = google.authorizationRequest(hashedNonce: SocialSignIn.hash(nonce))
        isSigningIn = true
        defer { isSigningIn = false }
        do {
            let callback = try await webAuthenticationSession.authenticate(
                using: request.url,
                callbackURLScheme: google.callbackScheme,
                preferredBrowserSession: .ephemeral
            )
            let code = try GoogleOAuth.code(from: callback, expectedState: request.state)
            let idToken = try await google.idToken(code: code, codeVerifier: request.codeVerifier)
            await auth.signIn(with: .google, idToken: idToken, rawNonce: nonce)
        } catch {
            auth.reportSocialSignInFailure(.google, error: error)
        }
    }

    // MARK: Footer

    private var footer: some View {
        VStack(spacing: Spacing.s) {
            Text("Office drivers: your office creates your account and sends you the sign-in email.")
                .font(AppFont.regular(13))
                .foregroundStyle(Brand.muted)
                .multilineTextAlignment(.center)
            HStack(spacing: Spacing.s) {
                linkButton("Privacy", AppConfig.privacyPolicyURL)
                Text("·").foregroundStyle(Brand.muted)
                linkButton("Terms", AppConfig.termsURL)
                Text("·").foregroundStyle(Brand.muted)
                linkButton("Help", AppConfig.helpURL)
            }
            .font(AppFont.regular(13))
            .accessibilityIdentifier("legal-links")
        }
        .frame(maxWidth: .infinity)
    }

    private func linkButton(_ title: String, _ url: URL?) -> some View {
        Button(title) { if let url { openURL(url) } }
            .disabled(url == nil)
            .buttonStyle(.borderless)
            .foregroundStyle(Brand.muted)
    }

    private func signIn() async {
        isSigningIn = true
        defer { isSigningIn = false }
        await auth.signIn(email: email.trimmingCharacters(in: .whitespaces), password: password)
    }
}
