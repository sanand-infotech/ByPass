import Foundation
import Supabase

/// An error returned by the portal REST API (`{ ok: false, error: { message, code } }`), or a non-JSON failure.
struct PortalAPIError: LocalizedError, Equatable {
    let status: Int
    let code: String?
    let message: String
    /// A wrong trip code: how many tries are left before it locks.
    var attemptsLeft: Int? = nil
    /// Rate limited: seconds to wait.
    var retryAfter: Int? = nil

    var errorDescription: String? { message }

    /// The user token was missing or rejected. Only reported after a session refresh and retry also failed.
    var isAuthFailure: Bool {
        status == 401 && (code == "invalid_supabase_token" || code == "missing_supabase_token")
    }

    /// The backing table is not set up on the server yet (portal answers 501 `not_enabled`).
    var isNotEnabled: Bool { status == 501 }
}

/// Calls the ByPass portal REST API (`ByPass-Portal`, `/api/v1/*`), the same API the Android app uses.
///
/// Every request carries the portal API key (`x-api-key`) and the signed-in driver's Supabase access token
/// (`Authorization: Bearer`). The portal runs the database queries as that user, so Row Level Security still applies.
struct PortalAPIClient: Sendable {
    let baseURL: URL
    let apiKey: String
    let supabase: SupabaseClient
    var session: URLSession = .shared

    /// Nil when the portal is not configured in Config/Secrets.xcconfig.
    static func make(supabase: SupabaseClient) -> PortalAPIClient? {
        guard let config = AppConfig.portal() else { return nil }
        return PortalAPIClient(baseURL: config.baseURL, apiKey: config.apiKey, supabase: supabase)
    }

    func get<Response: Decodable>(_ path: String, query: [String: String] = [:], as type: Response.Type) async throws -> Response? {
        try await send("GET", path, query: query, body: Optional<EmptyBody>.none)
    }

    func post<Body: Encodable, Response: Decodable>(_ path: String, body: Body, as type: Response.Type) async throws -> Response? {
        try await send("POST", path, query: [:], body: body)
    }

    func patch<Body: Encodable, Response: Decodable>(_ path: String, body: Body, as type: Response.Type) async throws -> Response? {
        try await send("PATCH", path, query: [:], body: body)
    }

    /// GET whose query values may be missing (dropped when nil).
    func get<Response: Decodable>(_ path: String, optionalQuery: [String: String?], as type: Response.Type) async throws -> Response? {
        try await send("GET", path, query: optionalQuery.compactMapValues { $0 }, body: Optional<EmptyBody>.none)
    }

    /// DELETE with a JSON body (the push token to remove).
    func delete<Body: Encodable>(_ path: String, body: Body) async throws {
        let _: IgnoredResponse? = try await send("DELETE", path, query: [:], body: body)
    }

    /// PUT the bytes to a one-time Storage upload link from the portal. No API key or token: the link is the permission.
    func uploadToSignedURL(_ url: String, data: Data, contentType: String) async throws {
        guard let target = URL(string: url) else {
            throw PortalAPIError(status: 0, code: "invalid_url", message: "The upload didn't go through. Try again.")
        }
        var request = URLRequest(url: target)
        request.httpMethod = "PUT"
        request.timeoutInterval = 120
        request.setValue(contentType, forHTTPHeaderField: "Content-Type")
        let (_, response) = try await session.upload(for: request, from: data)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            throw PortalAPIError(status: status, code: "upload_failed",
                                 message: status == 413 ? "That file is too large." : "The upload didn't go through. Try again.")
        }
    }

    /// POST whose response body the caller does not need. `requireAuth: false` sends only the API key, for the
    /// few endpoints that work before sign-in (forgot password).
    func post<Body: Encodable>(_ path: String, body: Body, requireAuth: Bool = true) async throws {
        if requireAuth {
            let _: IgnoredResponse? = try await send("POST", path, query: [:], body: body)
        } else {
            let _: IgnoredResponse? = try await perform("POST", path, query: [:], body: body, token: nil)
        }
    }

    // MARK: - Transport

    private func send<Body: Encodable, Response: Decodable>(
        _ method: String,
        _ path: String,
        query: [String: String],
        body: Body?
    ) async throws -> Response? {
        do {
            return try await perform(method, path, query: query, body: body, token: try await accessToken())
        } catch let error as PortalAPIError where error.isAuthFailure {
            // An expired access token is normal after the app sat in the background: refresh once and retry
            // before treating it as a sign-out, so a still-valid refresh token never logs the driver out.
            guard let refreshed = try? await supabase.auth.refreshSession().accessToken else { throw error }
            return try await perform(method, path, query: query, body: body, token: refreshed)
        }
    }

    private func accessToken() async throws -> String {
        // `session` refreshes an expired access token itself when the refresh token is still valid.
        guard let token = try? await supabase.auth.session.accessToken, !token.isEmpty else {
            throw PortalAPIError(status: 401, code: "missing_supabase_token", message: "No active session. Please sign in again.")
        }
        return token
    }

    private func perform<Body: Encodable, Response: Decodable>(
        _ method: String,
        _ path: String,
        query: [String: String],
        body: Body?,
        token: String?
    ) async throws -> Response? {
        var components = URLComponents(url: baseURL.appendingPathComponent(path), resolvingAgainstBaseURL: false)
        let items = query.filter { !$0.value.isEmpty }.map { URLQueryItem(name: $0.key, value: $0.value) }
        if !items.isEmpty { components?.queryItems = items.sorted { $0.name < $1.name } }
        guard let url = components?.url else {
            throw PortalAPIError(status: 0, code: "invalid_url", message: "Invalid portal address.")
        }

        var request = URLRequest(url: url)
        request.httpMethod = method
        request.timeoutInterval = 60
        request.setValue(apiKey, forHTTPHeaderField: "x-api-key")
        if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONEncoder().encode(body)
        }

        let (data, response) = try await session.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        #if DEBUG
        print("[portal] \(method) \(path) -> \(status)")
        #endif

        guard let envelope = try? JSONDecoder().decode(Envelope<Response>.self, from: data) else {
            if status >= 400 {
                // Bodies that are not the portal envelope (for example Vercel's 413 for a too-large upload).
                let message = status == 413
                    ? "The image is too large to upload. Please try again with a smaller photo."
                    : "Server error (HTTP \(status))."
                throw PortalAPIError(status: status, code: nil, message: message)
            }
            if Response.self == IgnoredResponse.self { return nil }
            throw PortalAPIError(status: status, code: "invalid_response", message: "Unexpected response from the server.")
        }
        guard status < 400, envelope.ok else {
            throw PortalAPIError(
                status: status,
                code: envelope.error?.code,
                message: envelope.error?.message ?? "Request failed (HTTP \(status)).",
                attemptsLeft: envelope.error?.attemptsLeft,
                retryAfter: envelope.error?.retryAfter
            )
        }
        return envelope.data
    }

    private struct Envelope<T: Decodable>: Decodable {
        let ok: Bool
        let data: T?
        let error: ErrorBody?
    }

    private struct ErrorBody: Decodable {
        let message: String?
        let code: String?
        let attemptsLeft: Int?
        let retryAfter: Int?
    }

    private struct EmptyBody: Encodable {}
}

/// Decodes any JSON value and discards it, for calls whose response body is not used.
struct IgnoredResponse: Decodable {
    init(from decoder: Decoder) throws {}
}
