import XCTest

/// Pull-out sheet: the odometer reading can be typed and the pull saved (mock data, no network).
final class PullSheetUITests: XCTestCase {
    @MainActor
    func testPullOutOdometerCanBeTypedAndSaved() throws {
        try run(pull: "out")
    }

    @MainActor
    func testPullInOdometerCanBeTypedAndSaved() throws {
        try run(pull: "in")
    }

    @MainActor
    private func run(pull: String) throws {
        let app = XCUIApplication()
        app.launchArguments = ["-mockData", "-skipSetup", "-openPull", pull]
        app.launch()
        SystemAlerts.dismissAll()

        let field = app.textFields["odometer-field"]
        XCTAssertTrue(field.waitForExistence(timeout: 15), "Odometer field not shown")
        // The keyboard opens by itself; no tap needed.
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5), "Keyboard did not open")
        app.typeText("48210")
        XCTAssertEqual(field.value as? String, "48210", "Typed reading did not stay in the field")

        let save = app.buttons["pull-save"]
        let enabled = NSPredicate(format: "isEnabled == true")
        expectation(for: enabled, evaluatedWith: save)
        waitForExpectations(timeout: 20)
        save.tap()
        XCTAssertTrue(field.waitForNonExistence(timeout: 10), "Sheet did not close after saving")
    }
}
