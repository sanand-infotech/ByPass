import Foundation

/// Reads Supabase settings injected from Config/Secrets.xcconfig into Info.plist.
enum AppConfig {
    enum ConfigError: LocalizedError {
        case missing(String)

        var errorDescription: String? {
            switch self {
            case .missing(let key):
                return "Missing \(key). Copy Config/Secrets.example.xcconfig to Config/Secrets.xcconfig and fill it in."
            }
        }
    }

    static func supabaseURL() throws -> URL {
        let raw = try value(for: "SUPABASE_URL")
        guard let url = URL(string: raw) else { throw ConfigError.missing("SUPABASE_URL") }
        return url
    }

    static func supabaseAnonKey() throws -> String {
        try value(for: "SUPABASE_ANON_KEY")
    }

    static func backendAPIURL() throws -> URL? {
        let raw = (Bundle.main.object(forInfoDictionaryKey: "BACKEND_API_URL") as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        guard !raw.isEmpty, !raw.hasPrefix("$("), !raw.contains("YOUR") else { return nil }
        guard let url = URL(string: raw), url.scheme == "https", url.host != nil else {
            throw ConfigError.missing("BACKEND_API_URL (must be an HTTPS URL)")
        }
        return url
    }

    /// Portal REST API (`ByPass-Portal`, `/api/v1`). Nil when PORTAL_BASE_URL or PORTAL_API_KEY is not set;
    /// the documents screens then report "not connected".
    static func portal() -> (baseURL: URL, apiKey: String)? {
        guard let rawBase = try? value(for: "PORTAL_BASE_URL"),
              let apiKey = try? value(for: "PORTAL_API_KEY"),
              let base = URL(string: rawBase.trimmingCharacters(in: CharacterSet(charactersIn: "/"))),
              base.scheme == "https" || isLocalDebugURL(base), base.host != nil
        else { return nil }
        let rawPrefix = (Bundle.main.object(forInfoDictionaryKey: "PORTAL_API_PREFIX") as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let prefix = (rawPrefix.isEmpty || rawPrefix.hasPrefix("$(")) ? "/api/v1" : rawPrefix
        let path = prefix.split(separator: "/").joined(separator: "/")
        return (base.appendingPathComponent(path), apiKey)
    }

    static func notificationEndpoint() throws -> (url: URL, usesVercelBackend: Bool) {
        if let backendURL = try backendAPIURL() {
            return (backendURL.appendingPathComponent("api/v1/notifications"), true)
        }
        let supabaseURL = try supabaseURL()
        return (supabaseURL.appendingPathComponent("functions/v1/trips_notifications"), false)
    }

    /// Debug builds may use the local portal (http://localhost) for testing against the local Supabase stack.
    private static func isLocalDebugURL(_ url: URL) -> Bool {
        #if DEBUG
        return url.scheme == "http" && ["localhost", "127.0.0.1"].contains(url.host ?? "")
        #else
        return false
        #endif
    }

    // MARK: Links and store-review switches

    /// Privacy policy, shown on the sign-in screen and in Account. `PRIVACY_POLICY_URL`, else the portal's /privacy.
    static var privacyPolicyURL: URL? { url(for: "PRIVACY_POLICY_URL") ?? portalPage("privacy") }

    /// Terms of service. `TERMS_URL`, else the portal's /terms.
    static var termsURL: URL? { url(for: "TERMS_URL") ?? portalPage("terms") }

    /// Help website. `HELP_URL`, else the portal's home page.
    static var helpURL: URL? { url(for: "HELP_URL") ?? portalPage(nil) }

    /// A page on the ByPass portal (PORTAL_BASE_URL), used when a link is not set. Nil when the portal is not set.
    private static func portalPage(_ path: String?) -> URL? {
        guard let raw = optionalValue(for: "PORTAL_BASE_URL"), let base = URL(string: raw), base.scheme != nil else { return nil }
        guard let path else { return base }
        return base.appendingPathComponent(path)
    }

    /// Support email address, or nil when not set (`SUPPORT_EMAIL`). Then the app offers no "Email support".
    static var supportEmail: String? {
        guard let raw = optionalValue(for: "SUPPORT_EMAIL"), raw.contains("@") else { return nil }
        return raw
    }

    /// `mailto:` link for the support address, with a subject.
    static func supportMailURL(subject: String) -> URL? {
        guard let email = supportEmail else { return nil }
        var components = URLComponents()
        components.scheme = "mailto"
        components.path = email
        components.queryItems = [URLQueryItem(name: "subject", value: subject)]
        return components.url
    }

    /// "Explore the demo (sample data)" on the sign-in screen. On unless `DEMO_ENABLED` is NO.
    static var demoEnabled: Bool { flag(for: "DEMO_ENABLED") ?? true }

    /// Sign in with Apple. Off unless `APPLE_SIGN_IN_ENABLED` is YES (needs the Apple provider in Supabase and the
    /// Sign in with Apple capability on the app id).
    static var appleSignInEnabled: Bool { flag(for: "APPLE_SIGN_IN_ENABLED") ?? false }

    /// Google OAuth client id of type iOS (`GOOGLE_IOS_CLIENT_ID`), or nil. Google sign-in is only offered together
    /// with Sign in with Apple (App Store guideline 4.8).
    static var googleIOSClientID: String? {
        guard let raw = optionalValue(for: "GOOGLE_IOS_CLIENT_ID"), raw.hasSuffix(".apps.googleusercontent.com") else { return nil }
        return raw
    }

    static var googleSignInEnabled: Bool { appleSignInEnabled && googleIOSClientID != nil }

    private static func optionalValue(for key: String) -> String? {
        let raw = (Bundle.main.object(forInfoDictionaryKey: key) as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        guard !raw.isEmpty, !raw.hasPrefix("$("), !raw.contains("YOUR") else { return nil }
        return raw
    }

    private static func url(for key: String) -> URL? {
        guard let raw = optionalValue(for: key), let url = URL(string: raw), url.scheme == "https", url.host != nil else { return nil }
        return url
    }

    /// YES/NO, true/false or 1/0; nil when not set.
    private static func flag(for key: String) -> Bool? {
        switch optionalValue(for: key)?.lowercased() {
        case "yes", "true", "1": true
        case "no", "false", "0": false
        default: nil
        }
    }

    private static func value(for key: String) throws -> String {
        let raw = (Bundle.main.object(forInfoDictionaryKey: key) as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        // An unfilled xcconfig leaves the literal "$(KEY)" or the placeholder text.
        guard !raw.isEmpty, !raw.hasPrefix("$("), !raw.contains("YOUR") else {
            throw ConfigError.missing(key)
        }
        return raw
    }
}
