import Firebase
import Foundation

/// Configures Firebase only when GoogleService-Info.plist is bundled, so the app
/// still launches (without push) if the file has not been added yet.
enum FirebaseBootstrap {
    static func configureIfAvailable() {
        guard Bundle.main.path(forResource: "GoogleService-Info", ofType: "plist") != nil else {
            print("[Firebase] GoogleService-Info.plist not bundled; Firebase not configured.")
            return
        }
        if FirebaseApp.app() == nil {
            FirebaseApp.configure()
        }
    }
}
