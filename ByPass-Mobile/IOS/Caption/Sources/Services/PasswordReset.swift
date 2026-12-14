import Foundation

/// Rules for Forgot password (email → code from the email → new password), shared by the screen and the tests.
/// Same rules as the portal and the Android app: a code goes only to an active driver account, and passwords
/// are 6 to 30 characters.
enum PasswordReset {
    static let minPassword = 6
    static let maxPassword = 30
    /// Supabase allows one code per address every 60 seconds.
    static let resendAfterSeconds = 60
    /// Portal endpoint, relative to `/api/v1`. Needs only the API key, no sign-in.
    static let endpoint = "drivers/password-reset"

    static func normalizeEmail(_ raw: String) -> String {
        raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    }

    static func isValidEmail(_ raw: String) -> Bool {
        normalizeEmail(raw).range(of: #"^[^@\s]+@[^@\s]+\.[^@\s]+$"#, options: .regularExpression) != nil
    }

    /// Digits only, so a pasted "123 456" works. At most 10 digits.
    static func cleanCode(_ raw: String) -> String {
        String(raw.filter { $0.isASCII && $0.isNumber }.prefix(10))
    }

    /// Supabase sends 6 digits by default; projects can use up to 10.
    static func isValidCode(_ raw: String) -> Bool {
        (6...10).contains(cleanCode(raw).count)
    }

    /// Why the new password can't be used yet, or nil when it can.
    static func passwordProblem(_ password: String, confirm: String) -> String? {
        if password.count < minPassword { return "Use at least \(minPassword) characters." }
        if password.count > maxPassword { return "Use \(maxPassword) characters or fewer." }
        if password != confirm { return "The passwords don't match." }
        return nil
    }

    /// What to tell the driver when the code could not be sent.
    static func sendErrorMessage(_ error: Error) -> String {
        guard let api = error as? PortalAPIError else {
            return "No internet connection. Please try again."
        }
        if api.code == "no_account" || api.status == 404 {
            return "There's no driver account for this email. Check the address, or ask your dispatcher."
        }
        if api.code == "rate_limited" || api.status == 429 {
            return "A code was sent a moment ago. Wait a minute, then try again."
        }
        if api.code == "invalid_payload" { return "Enter a valid email address." }
        return "We couldn't send the code right now. Please try again."
    }

    /// What to tell the driver when Supabase rejects the code.
    static func verifyErrorMessage(_ error: Error) -> String {
        if isNetworkError(error) { return "No internet connection. Please try again." }
        let text = describe(error)
        if text.contains("rate limit") || text.contains("security purposes") {
            return "Too many attempts. Wait a minute, then try again."
        }
        return "That code isn't right or has expired. Check the latest email, or send a new code."
    }

    /// What to tell the driver when the new password could not be saved.
    static func updateErrorMessage(_ error: Error) -> String {
        let text = describe(error)
        if text.contains("different from the old password") || text.contains("same_password") || text.contains("samepassword") {
            return "Choose a password that's different from your current one."
        }
        if text.contains("weak") { return "Choose a stronger password." }
        if isNetworkError(error) { return "No internet connection. Please try again." }
        return "We couldn't save the new password. Please try again."
    }

    /// The error's message and its debug description, lowercased, for matching server texts and codes.
    static func describe(_ error: Error) -> String {
        (error.localizedDescription + " " + String(describing: error)).lowercased()
    }

    /// No connection, as the system or the Supabase client reports it.
    static func isNetworkError(_ error: Error) -> Bool {
        if error is URLError { return true }
        let text = describe(error)
        return ["unable to resolve host", "failed to connect", "timeout", "timed out", "offline",
                "internet connection", "could not connect", "network connection"].contains { text.contains($0) }
    }
}
