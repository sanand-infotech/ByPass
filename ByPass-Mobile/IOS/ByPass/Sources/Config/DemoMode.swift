import Foundation
import os

/// Sample-data mode: "Explore the demo" on the sign-in screen (for App Review), or `-mockData` in debug builds.
/// Every backend is then an in-memory sample and nothing is sent to the server.
///
/// Sample and live state are kept apart: the sample driver's id (1) can match a real account, so the main screen
/// is keyed by `sessionKey(userId:)` and signing in for real always starts from a fresh state.
enum DemoMode {
    private static let active: OSAllocatedUnfairLock<Bool> = {
        #if DEBUG
        OSAllocatedUnfairLock(initialState: ProcessInfo.processInfo.arguments.contains("-mockData"))
        #else
        OSAllocatedUnfairLock(initialState: false)
        #endif
    }()

    static var isActive: Bool { active.withLock { $0 } }

    static func start() { active.withLock { $0 = true } }

    static func stop() { active.withLock { $0 = false } }

    /// "sample-1" or "live-42": per-session state is keyed by this, never by the user id alone.
    static func sessionKey(userId: Int64) -> String {
        sessionKey(userId: userId, sample: isActive)
    }

    static func sessionKey(userId: Int64, sample: Bool) -> String {
        "\(sample ? "sample" : "live")-\(userId)"
    }
}
