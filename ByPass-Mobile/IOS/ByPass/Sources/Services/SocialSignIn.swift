import CryptoKit
import Foundation

/// Rules for "Sign in with Apple" / "Continue with Google", kept free of UI types so they can be unit-tested.
/// Drivers are created by their office, so an Apple or Google account only gets in when its email is the one the
/// office registered (Supabase links the two by verified email).
enum SocialSignIn {
    enum Provider: String, Sendable {
        case apple, google

        var title: String {
            switch self {
            case .apple: "Apple"
            case .google: "Google"
            }
        }
    }

    /// A fresh random nonce (64 hex characters). The provider gets `hash(nonce)` inside the ID token;
    /// Supabase gets the raw value and compares.
    static func newNonce() -> String {
        var generator = SystemRandomNumberGenerator()
        return (0..<32).map { _ in String(format: "%02x", UInt8.random(in: 0...255, using: &generator)) }.joined()
    }

    /// SHA-256 of `raw` as lowercase hex, the form Apple and Google expect for `nonce`.
    static func hash(_ raw: String) -> String {
        SHA256.hash(data: Data(raw.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    /// Signed in, but the account has no active driver record (403 `user_inactive` from the portal, or no driver row).
    static func notLinkedMessage(_ provider: Provider) -> String {
        "This \(provider.title) account isn't linked to a driver. Sign in with the email your office registered, "
            + "or ask your dispatcher to add it."
    }

    /// Shown under the buttons: Apple's "Hide My Email" gives a relay address the office doesn't know.
    static let hint = "Use the Apple or Google account with the email your office registered. "
        + "If you hide your email with Apple, the account can't be matched to your driver record."

    /// What to tell the driver when the sign-in failed. Nil means the driver closed the sheet: say nothing.
    static func failureMessage(_ provider: Provider, error: Error) -> String? {
        let type = String(describing: Swift.type(of: error)).lowercased()
        let text = PasswordReset.describe(error)
        let nsError = error as NSError
        // ASAuthorizationError.canceled (1001) and ASWebAuthenticationSessionError.canceledLogin (1).
        if (nsError.domain == "com.apple.AuthenticationServices.AuthorizationError" && nsError.code == 1001)
            || (nsError.domain == "com.apple.AuthenticationServices.WebAuthenticationSession" && nsError.code == 1)
            || type.contains("cancel") || text.contains("cancel") || text.contains("access_denied") {
            return nil
        }
        if text.contains("no credentials") {
            return "No Google account is signed in on this phone. Add one in Settings, or sign in with email."
        }
        if PasswordReset.isNetworkError(error) || text.contains("network") {
            return "No internet connection. Please try again."
        }
        if text.contains("provider is not enabled") || text.contains("unsupported provider") {
            return "\(provider.title) sign-in isn't available yet. Sign in with your email and password."
        }
        return "\(provider.title) sign-in didn't work. Please try again, or sign in with email."
    }
}

/// Google sign-in without the Google SDK: the OAuth 2.0 authorization-code flow with PKCE for an iOS-type client,
/// in an `ASWebAuthenticationSession`, then the ID token goes to Supabase (`signInWithIdToken`). These are the pure
/// parts (URLs, request body, callback parsing); the session itself runs in the sign-in screen.
struct GoogleOAuth: Sendable {
    let clientID: String

    /// "com.googleusercontent.apps.123-abc", the redirect scheme Google assigns to an iOS client.
    var callbackScheme: String {
        clientID.split(separator: ".").reversed().joined(separator: ".")
    }

    var redirectURI: String { "\(callbackScheme):/oauth2redirect" }

    struct Request: Sendable {
        let url: URL
        let state: String
        let codeVerifier: String
    }

    func authorizationRequest(hashedNonce: String) -> Request {
        let verifier = SocialSignIn.newNonce() + SocialSignIn.newNonce().prefix(32)
        let state = SocialSignIn.newNonce()
        var components = URLComponents(string: "https://accounts.google.com/o/oauth2/v2/auth")!
        components.queryItems = [
            URLQueryItem(name: "client_id", value: clientID),
            URLQueryItem(name: "redirect_uri", value: redirectURI),
            URLQueryItem(name: "response_type", value: "code"),
            URLQueryItem(name: "scope", value: "openid email profile"),
            URLQueryItem(name: "code_challenge", value: Self.codeChallenge(for: verifier)),
            URLQueryItem(name: "code_challenge_method", value: "S256"),
            URLQueryItem(name: "nonce", value: hashedNonce),
            URLQueryItem(name: "state", value: state),
            URLQueryItem(name: "prompt", value: "select_account"),
        ]
        return Request(url: components.url!, state: state, codeVerifier: verifier)
    }

    /// Base64url SHA-256 of the verifier (RFC 7636).
    static func codeChallenge(for verifier: String) -> String {
        Data(SHA256.hash(data: Data(verifier.utf8)))
            .base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    enum CallbackError: LocalizedError, Equatable {
        case denied(String)
        case invalid

        var errorDescription: String? {
            switch self {
            case .denied(let reason): reason
            case .invalid: "Google sign-in returned an unexpected answer."
            }
        }
    }

    /// The authorization code from the redirect, after checking `state`.
    static func code(from callback: URL, expectedState: String) throws -> String {
        let items = URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems ?? []
        func value(_ name: String) -> String? { items.first { $0.name == name }?.value }
        if let error = value("error") { throw CallbackError.denied(error) }
        guard value("state") == expectedState, let code = value("code"), !code.isEmpty else { throw CallbackError.invalid }
        return code
    }

    /// Exchanges the code for the Google ID token. iOS clients are public: no client secret.
    func idToken(code: String, codeVerifier: String, session: URLSession = .shared) async throws -> String {
        var request = URLRequest(url: URL(string: "https://oauth2.googleapis.com/token")!)
        request.httpMethod = "POST"
        request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        var form = URLComponents()
        form.queryItems = [
            URLQueryItem(name: "code", value: code),
            URLQueryItem(name: "client_id", value: clientID),
            URLQueryItem(name: "redirect_uri", value: redirectURI),
            URLQueryItem(name: "grant_type", value: "authorization_code"),
            URLQueryItem(name: "code_verifier", value: codeVerifier),
        ]
        request.httpBody = form.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B").data(using: .utf8)
        let (data, _) = try await session.data(for: request)
        struct TokenResponse: Decodable { let id_token: String? }
        guard let token = try? JSONDecoder().decode(TokenResponse.self, from: data).id_token, !token.isEmpty else {
            throw CallbackError.invalid
        }
        return token
    }
}
