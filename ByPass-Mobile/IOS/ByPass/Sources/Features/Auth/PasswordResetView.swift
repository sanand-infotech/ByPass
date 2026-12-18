import SwiftUI

/// Forgot password: email → code from the email → new password → done.
/// The portal sends the code only to an active driver account (`POST /api/v1/drivers/password-reset`); the code
/// is checked with Supabase (`verifyOTP`, type recovery), and after saving the new password the app signs out so the
/// driver signs in again with it. Rules and messages: `PasswordReset`.
struct PasswordResetView: View {
    @Environment(AuthService.self) private var auth
    @Environment(\.dismiss) private var dismiss

    enum Step: Equatable { case email, code, password, done }

    @State private var step: Step = .email
    @State private var email: String
    @State private var code = ""
    @State private var password = ""
    @State private var confirm = ""
    @State private var isBusy = false
    @State private var errorMessage: String?
    @State private var resendAvailableAt = Date()
    @State private var now = Date()

    init(email: String = "") {
        _email = State(initialValue: email)
    }

    var body: some View {
        Form {
            switch step {
            case .email: emailStep
            case .code: codeStep
            case .password: passwordStep
            case .done: doneStep
            }
        }
        .scrollContentBackground(.hidden)
        .background(Brand.canvas.ignoresSafeArea())
        .navigationTitle("Reset password")
        .navigationBarTitleDisplayMode(.inline)
        .navigationBarBackButtonHidden(step == .password)
        .toolbar {
            if step == .password {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") {
                        Task {
                            await auth.abandonPasswordReset()
                            dismiss()
                        }
                    }
                }
            }
        }
        .onDisappear {
            // Left after the code was accepted but before saving: drop the recovery session.
            if step == .password { Task { await auth.abandonPasswordReset() } }
        }
        .task(id: step) {
            while step == .code && !Task.isCancelled {
                now = Date()
                try? await Task.sleep(for: .seconds(1))
            }
        }
        .animation(Motion.snappy, value: step)
    }

    // MARK: Steps

    @ViewBuilder
    private var emailStep: some View {
        Section {
            TextField("Email", text: $email)
                .textContentType(.emailAddress)
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .accessibilityIdentifier("reset-email")
        } header: {
            Text("Your email")
        } footer: {
            VStack(alignment: .leading, spacing: 4) {
                Text("We'll email you a code to reset your password. Use the email your office registered.")
                errorText
            }
        }
        Section {
            actionButton("Send code", enabled: PasswordReset.isValidEmail(email)) { await sendCode() }
        }
    }

    @ViewBuilder
    private var codeStep: some View {
        Section {
            TextField("Code", text: Binding(get: { code }, set: { code = PasswordReset.cleanCode($0) }))
                .textContentType(.oneTimeCode)
                .keyboardType(.numberPad)
                .font(AppFont.semibold(20))
                .monospacedDigit()
                .accessibilityIdentifier("reset-code")
        } header: {
            Text("Code from the email")
        } footer: {
            VStack(alignment: .leading, spacing: 4) {
                Text("We sent a code to \(PasswordReset.normalizeEmail(email)). It can take a minute to arrive; check spam too.")
                errorText
            }
        }
        Section {
            actionButton("Continue", enabled: PasswordReset.isValidCode(code)) { await verifyCode() }
        }
        Section {
            let wait = max(0, Int(resendAvailableAt.timeIntervalSince(now).rounded(.up)))
            Button(wait > 0 ? "Send a new code in \(wait)s" : "Send a new code") {
                Task { await sendCode() }
            }
            .disabled(wait > 0 || isBusy)
            Button("Use a different email") {
                code = ""
                errorMessage = nil
                step = .email
            }
            .disabled(isBusy)
        }
    }

    @ViewBuilder
    private var passwordStep: some View {
        Section {
            SecureField("New password", text: $password)
                .textContentType(.newPassword)
                .accessibilityIdentifier("reset-password")
            SecureField("Retype new password", text: $confirm)
                .textContentType(.newPassword)
                .accessibilityIdentifier("reset-confirm")
        } header: {
            Text("New password")
        } footer: {
            VStack(alignment: .leading, spacing: 4) {
                Text("\(PasswordReset.minPassword) to \(PasswordReset.maxPassword) characters.")
                if !password.isEmpty, !confirm.isEmpty, let problem = PasswordReset.passwordProblem(password, confirm: confirm) {
                    Text(problem).foregroundStyle(Brand.danger)
                }
                errorText
            }
        }
        Section {
            actionButton("Save new password", enabled: PasswordReset.passwordProblem(password, confirm: confirm) == nil) {
                await savePassword()
            }
        }
    }

    @ViewBuilder
    private var doneStep: some View {
        Section {
            VStack(spacing: Spacing.m) {
                Image(systemName: "checkmark.circle.fill")
                    .font(.system(size: 56))
                    .foregroundStyle(Brand.success)
                Text("Password changed")
                    .font(AppFont.bold(20))
                    .foregroundStyle(Brand.ink)
                Text("Sign in with your new password.")
                    .font(AppFont.regular(14))
                    .foregroundStyle(Brand.muted)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, Spacing.m)
        }
        .listRowBackground(Color.clear)
        Section {
            Button {
                dismiss()
            } label: {
                HStack { Spacer(); Text("Go to sign in").font(AppFont.semibold(16)); Spacer() }
            }
        }
    }

    @ViewBuilder
    private var errorText: some View {
        if let errorMessage {
            Text(errorMessage).foregroundStyle(Brand.danger)
        }
    }

    private func actionButton(_ title: String, enabled: Bool, action: @escaping () async -> Void) -> some View {
        Button {
            Task { await action() }
        } label: {
            HStack {
                Spacer()
                if isBusy { ProgressView() } else { Text(title).font(AppFont.semibold(16)) }
                Spacer()
            }
        }
        .disabled(!enabled || isBusy)
    }

    // MARK: Actions

    private func sendCode() async {
        isBusy = true
        errorMessage = nil
        defer { isBusy = false }
        do {
            try await auth.sendPasswordResetCode(email: email)
            resendAvailableAt = Date().addingTimeInterval(TimeInterval(PasswordReset.resendAfterSeconds))
            now = Date()
            code = ""
            step = .code
        } catch {
            errorMessage = PasswordReset.sendErrorMessage(error)
        }
    }

    private func verifyCode() async {
        isBusy = true
        errorMessage = nil
        defer { isBusy = false }
        do {
            try await auth.verifyPasswordResetCode(email: email, code: code)
            step = .password
        } catch {
            errorMessage = PasswordReset.verifyErrorMessage(error)
        }
    }

    private func savePassword() async {
        guard PasswordReset.passwordProblem(password, confirm: confirm) == nil else { return }
        isBusy = true
        errorMessage = nil
        defer { isBusy = false }
        do {
            try await auth.setNewPassword(password)
            password = ""
            confirm = ""
            step = .done
        } catch {
            errorMessage = PasswordReset.updateErrorMessage(error)
        }
    }
}
