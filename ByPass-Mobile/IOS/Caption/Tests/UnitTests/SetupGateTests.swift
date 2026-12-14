import XCTest
@testable import UrbanCaptain

final class SetupGateTests: XCTestCase {
    func testRunsOnlyOnFirstSignInWhenSomethingIsMissing() {
        XCTAssertTrue(SetupGate.shouldRun(alreadyShown: false, documentsKnown: true, hasMissing: true))
        XCTAssertFalse(SetupGate.shouldRun(alreadyShown: true, documentsKnown: true, hasMissing: true))
        XCTAssertFalse(SetupGate.shouldRun(alreadyShown: false, documentsKnown: true, hasMissing: false))
    }

    func testFailedDocumentLoadNeverStartsSetup() {
        XCTAssertFalse(SetupGate.shouldRun(alreadyShown: false, documentsKnown: false, hasMissing: true))
    }

    func testShownFlagIsPerDriverAndSurvivesRelaunch() throws {
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "SetupGateTests"))
        defaults.removePersistentDomain(forName: "SetupGateTests")
        XCTAssertFalse(SetupGate.wasShown(sessionKey: "live-42", defaults: defaults))
        SetupGate.markShown(sessionKey: "live-42", defaults: defaults)
        XCTAssertTrue(SetupGate.wasShown(sessionKey: "live-42", defaults: defaults))
        XCTAssertFalse(SetupGate.wasShown(sessionKey: "live-7", defaults: defaults))
        XCTAssertFalse(SetupGate.wasShown(sessionKey: "sample-42", defaults: defaults))
        defaults.removePersistentDomain(forName: "SetupGateTests")
    }
}
