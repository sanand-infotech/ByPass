import SwiftUI

/// Mandatory on the first sign-in of an account the office created: the driver signed in with the emailed
/// temporary password and must choose their own before reaching the app. The only way out is signing out.
struct CreatePasswordView: View {
    @Environment(AuthService.self) private var auth
    let user: DBUser

    @State private var password = ""
    @State private var confirm = ""
    @State private var show = false
    @State private var isBusy = false
    @State private var errorMessage: String?

    private var firstName: String? {
        user.name?.split(separator: " ").first.map(String.init)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Spacing.l) {
                Image(systemName: "lock.fill")
                    .font(.system(size: 36))
                    .foregroundStyle(Brand.yellow)
                Text("Create your password")
                    .font(.title.bold())
                Text("Welcome\(firstName.map { ", \($0)" } ?? "")! You signed in with a temporary password. Choose your own to continue — you'll use it from now on.")
                    .foregroundStyle(.secondary)

                field("New password", text: $password, id: "create-password-new")

                VStack(alignment: .leading, spacing: Spacing.xs) {
                    ForEach(FirstPassword.rules(password), id: \.label) { rule in
                        Label {
                            Text(rule.label).foregroundStyle(rule.met ? .primary : .secondary)
                        } icon: {
                            Image(systemName: rule.met ? "checkmark.circle.fill" : "circle")
                                .foregroundStyle(rule.met ? Brand.success : .secondary)
                        }
                        .font(.subheadline)
                    }
                }

                field("Confirm new password", text: $confirm, id: "create-password-confirm")
                if !confirm.isEmpty, confirm != password {
                    Text("The passwords don't match.").font(.footnote).foregroundStyle(Brand.danger)
                }
                if let errorMessage {
                    Text(errorMessage).font(.footnote).foregroundStyle(Brand.danger)
                        .accessibilityIdentifier("create-password-error")
                }

                Button {
                    Task { await save() }
                } label: {
                    Group {
                        if isBusy { ProgressView() } else { Text("Save and continue").bold() }
                    }
                    .frame(maxWidth: .infinity, minHeight: 44)
                }
                .buttonStyle(.borderedProminent)
                .tint(Brand.yellow)
                .foregroundStyle(.black)
                .disabled(isBusy || FirstPassword.problem(password, confirm: confirm) != nil)
                .accessibilityIdentifier("create-password-save")

                Button("Sign out") { Task { await auth.signOut() } }
                    .frame(maxWidth: .infinity)
                    .disabled(isBusy)
                    .accessibilityIdentifier("create-password-signout")
            }
            .padding(Spacing.xl)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Brand.canvas.ignoresSafeArea())
        .accessibilityIdentifier("create-password")
    }

    @ViewBuilder
    private func field(_ title: String, text: Binding<String>, id: String) -> some View {
        HStack {
            Group {
                if show { TextField(title, text: text) } else { SecureField(title, text: text) }
            }
            .textContentType(.newPassword)
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .accessibilityIdentifier(id)
            Button {
                show.toggle()
            } label: {
                Image(systemName: show ? "eye.slash" : "eye").foregroundStyle(.secondary)
            }
            .accessibilityLabel(show ? "Hide password" : "Show password")
        }
        .padding(Spacing.m)
        .background(RoundedRectangle(cornerRadius: 12).fill(Brand.surface))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(Brand.border))
        .onChange(of: text.wrappedValue) { errorMessage = nil }
    }

    private func save() async {
        if let problem = FirstPassword.problem(password, confirm: confirm) {
            errorMessage = problem
            return
        }
        isBusy = true
        defer { isBusy = false }
        do {
            try await auth.createOwnPassword(password)
        } catch {
            errorMessage = FirstPassword.saveErrorMessage(error)
        }
    }
}
