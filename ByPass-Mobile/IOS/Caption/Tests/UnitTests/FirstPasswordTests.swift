import Foundation
import Testing
@testable import UrbanCaptain

/// First-login password rules (same as the portal's password-policy.ts).
struct FirstPasswordTests {
    @Test func acceptsAGoodPassword() {
        #expect(FirstPassword.problem("Captain2026", confirm: "Captain2026") == nil)
    }

    @Test func rejectsWeakOrPaddedPasswords() {
        #expect(FirstPassword.problem("abc12", confirm: "abc12") != nil)
        #expect(FirstPassword.problem("abcdefghij", confirm: "abcdefghij") != nil)
        #expect(FirstPassword.problem("1234567890", confirm: "1234567890") != nil)
        #expect(FirstPassword.problem(" Captain2026", confirm: " Captain2026") != nil)
        let long = "a1" + String(repeating: "x", count: 71)
        #expect(FirstPassword.problem(long, confirm: long) != nil)
    }

    @Test func rejectsMismatchAndReuse() {
        #expect(FirstPassword.problem("Captain2026", confirm: "Captain2027") == "The passwords don't match.")
        #expect(FirstPassword.problem("Temp12345", confirm: "Temp12345", temporary: "Temp12345") != nil)
    }

    @Test func checklistTicks() {
        #expect(FirstPassword.rules("").map(\.met) == [false, false, false])
        #expect(FirstPassword.rules("Captain2026").map(\.met) == [true, true, true])
    }

    @Test func showsPortalPolicyMessagesOnly() {
        #expect(FirstPassword.saveErrorMessage(PortalAPIError(status: 400, code: "weak_password", message: "Too short")) == "Too short")
        #expect(FirstPassword.saveErrorMessage(PortalAPIError(status: 500, code: "update_failed", message: "boom"))
            == "We couldn't save your password. Please try again.")
    }
}
