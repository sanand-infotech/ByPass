import Foundation

/// Rules for the password a driver creates on first sign-in. Must match the portal's
/// src/lib/auth/password-policy.ts, which enforces them again on the server.
enum FirstPassword {
    static let minLength = 8
    static let maxBytes = 72

    struct Rule: Equatable {
        let label: String
        let met: Bool
    }

    /// The checklist shown under the field, ticked as the driver types.
    static func rules(_ password: String) -> [Rule] {
        [
            Rule(label: "At least \(minLength) characters",
                 met: password.count >= minLength && password.utf8.count <= maxBytes),
            Rule(label: "A letter and a number",
                 met: password.contains { $0.isASCII && $0.isLetter } && password.contains { $0.isNumber }),
            Rule(label: "No space at the start or end",
                 met: !password.isEmpty && password.trimmingCharacters(in: .whitespacesAndNewlines) == password),
        ]
    }

    /// Why the password can't be saved yet, or nil when it can.
    static func problem(_ password: String, confirm: String, temporary: String? = nil) -> String? {
        if password.isEmpty { return "Enter a new password." }
        if let unmet = rules(password).first(where: { !$0.met }) { return "Password needs: \(unmet.label.lowercased())." }
        if let temporary, password == temporary { return "Choose a password different from your temporary one." }
        if password != confirm { return "The passwords don't match." }
        return nil
    }

    /// What to show when the portal refuses the save.
    static func saveErrorMessage(_ error: Error) -> String {
        guard let api = error as? PortalAPIError else { return "No internet connection. Please try again." }
        switch api.code {
        case "weak_password", "wrong_password", "current_password_required": return api.message
        default: return "We couldn't save your password. Please try again."
        }
    }
}
