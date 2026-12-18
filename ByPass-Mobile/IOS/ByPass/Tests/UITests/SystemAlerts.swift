import XCTest

/// Accepts iOS permission prompts that appear over the app during UI tests.
enum SystemAlerts {
    private static let preferred = ["Allow", "Allow While Using App", "Keep Only While Using", "Allow Once", "OK", "Don\u{2019}t Allow"]

    @MainActor
    @discardableResult
    static func accept(_ alert: XCUIElement) -> Bool {
        for label in preferred {
            let button = alert.buttons[label]
            if button.exists { button.tap(); return true }
        }
        return false
    }

    /// Taps through any springboard alerts currently on screen (up to a few in a row).
    @MainActor
    static func dismissAll(timeout: TimeInterval = 2) {
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        for _ in 0..<4 {
            let alert = springboard.alerts.firstMatch
            guard alert.waitForExistence(timeout: timeout) else { return }
            if !accept(alert) { return }
        }
    }
}
