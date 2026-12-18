import SwiftUI

struct ChangePasswordView: View {
    @Environment(AuthService.self) private var auth
    @Environment(\.dismiss) private var dismiss

    @State private var currentPassword = ""
    @State private var newPassword = ""
    @State private var confirmPassword = ""
    @State private var isSaving = false
    @State private var errorMessage: String?

    /// Same rule as the Flutter app: 6 to 18 characters.
    private var isLengthValid: Bool { (6...18).contains(newPassword.count) }
    private var matches: Bool { !confirmPassword.isEmpty && newPassword == confirmPassword }
    private var canSave: Bool {
        !currentPassword.isEmpty && isLengthValid && matches && !isSaving
    }

    var body: some View {
        Form {
            Section {
                SecureField("Current password", text: $currentPassword)
                    .textContentType(.password)
            } header: {
                Text("Current password")
            }

            Section {
                SecureField("New password", text: $newPassword)
                    .textContentType(.newPassword)
                SecureField("Retype new password", text: $confirmPassword)
                    .textContentType(.newPassword)
            } header: {
                Text("New password")
            } footer: {
                VStack(alignment: .leading, spacing: 4) {
                    Text("6 to 18 characters.")
                    if !newPassword.isEmpty && !isLengthValid {
                        Text("Password must be 6 to 18 characters.").foregroundStyle(Brand.danger)
                    }
                    if !confirmPassword.isEmpty && !matches {
                        Text("Passwords do not match.").foregroundStyle(Brand.danger)
                    }
                    if let errorMessage {
                        Text(errorMessage).foregroundStyle(Brand.danger)
                    }
                }
            }

            Section {
                Button {
                    Task { await save() }
                } label: {
                    HStack {
                        Spacer()
                        if isSaving { ProgressView() } else { Text("Update password").font(AppFont.semibold(16)) }
                        Spacer()
                    }
                }
                .disabled(!canSave)
            }
        }
        .scrollContentBackground(.hidden)
        .background(Brand.canvas.ignoresSafeArea())
        .navigationTitle("Change password")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func save() async {
        isSaving = true
        errorMessage = nil
        defer { isSaving = false }
        do {
            try await auth.changePassword(
                current: currentPassword.trimmingCharacters(in: .whitespaces),
                to: newPassword.trimmingCharacters(in: .whitespaces)
            )
            dismiss()
        } catch PasswordChangeError.wrongCurrentPassword {
            errorMessage = "Your current password is incorrect."
        } catch {
            errorMessage = "Could not update your password. Please try again."
        }
    }
}
