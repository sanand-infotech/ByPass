import Foundation
import Supabase

/// One shared Supabase client, built from AppConfig.
/// Uses the same project, anon key and tables as the Flutter app.
enum SupabaseService {
    static func makeClient() throws -> SupabaseClient {
        #if DEBUG
        let logger: (any SupabaseLogger)? = ConsoleSupabaseLogger()
        #else
        let logger: (any SupabaseLogger)? = nil
        #endif
        return SupabaseClient(
            supabaseURL: try AppConfig.supabaseURL(),
            supabaseKey: try AppConfig.supabaseAnonKey(),
            options: SupabaseClientOptions(
                auth: .init(storage: ResilientAuthStorage(), emitLocalSessionAsInitialSession: true),
                global: .init(logger: logger)
            )
        )
    }
}

/// Session storage that never loses the signed-in session.
///
/// The SDK keeps the session in the Keychain and silently treats the user as signed out when a Keychain
/// read or write fails (for example in a build without Keychain entitlements). Database requests then go out
/// with only the anon key, Row Level Security hides the driver's `users` row, and the app shows
/// "We could not find your data". This storage still uses the Keychain, but also keeps an in-memory copy,
/// so the current session always reaches the database even when the Keychain is unavailable.
final class ResilientAuthStorage: AuthLocalStorage, @unchecked Sendable {
    private let keychain = KeychainLocalStorage()
    private var memory: [String: Data] = [:]
    private let lock = NSLock()

    func store(key: String, value: Data) throws {
        lock.withLock { memory[key] = value }
        do {
            try keychain.store(key: key, value: value)
        } catch {
            debugLog("Keychain store failed, keeping the session in memory: \(error)")
        }
    }

    func retrieve(key: String) throws -> Data? {
        if let value = lock.withLock({ memory[key] }) {
            return value
        }
        do {
            let value = try keychain.retrieve(key: key)
            if let value { lock.withLock { memory[key] = value } }
            return value
        } catch {
            // "Item not found" just means nothing is saved yet; only report real Keychain failures.
            if !"\(error)".contains("errSecItemNotFound") {
                debugLog("Keychain read failed: \(error)")
            }
            return nil
        }
    }

    func remove(key: String) throws {
        lock.withLock { _ = memory.removeValue(forKey: key) }
        try? keychain.remove(key: key)
    }

    private func debugLog(_ text: String) {
        #if DEBUG
        print("[auth-storage] \(text)")
        #endif
    }
}

#if DEBUG
/// Prints Supabase SDK warnings and errors to the Xcode console in debug builds.
struct ConsoleSupabaseLogger: SupabaseLogger {
    func log(message: SupabaseLogMessage) {
        guard message.level == .warning || message.level == .error else { return }
        print("[supabase] \(message.description)")
    }
}
#endif
