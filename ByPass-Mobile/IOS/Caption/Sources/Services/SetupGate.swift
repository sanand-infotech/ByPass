import Foundation

/// The guided setup (signature, photo, licence, vehicle) runs once per driver on this device: the first time they
/// sign in. After that, anything still missing is listed under Account instead of blocking every launch.
enum SetupGate {
    /// Run the guided setup only when it hasn't run before for this driver, we actually know what is on file
    /// (a failed load must never look like "nothing uploaded"), and something is missing.
    static func shouldRun(alreadyShown: Bool, documentsKnown: Bool, hasMissing: Bool) -> Bool {
        !alreadyShown && documentsKnown && hasMissing
    }

    /// Keyed by "live-42" / "sample-1" so the demo driver never marks a real driver's setup as seen.
    static func key(sessionKey: String) -> String { "setup.shown.\(sessionKey)" }

    static func wasShown(sessionKey: String, defaults: UserDefaults = .standard) -> Bool {
        defaults.bool(forKey: key(sessionKey: sessionKey))
    }

    static func markShown(sessionKey: String, defaults: UserDefaults = .standard) {
        defaults.set(true, forKey: key(sessionKey: sessionKey))
    }
}
