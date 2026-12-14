import XCTest

/// End-to-end checks of every driver feature on sample data (`-mockData`): no network, no account.
/// Run on a dedicated simulator so nothing else taps the screen meanwhile.
final class AppFlowUITests: XCTestCase {
    private var app: XCUIApplication!

    override func setUp() {
        continueAfterFailure = false
    }

    // MARK: Helpers

    @MainActor
    private func launch(_ extra: [String] = []) {
        app = XCUIApplication()
        app.launchArguments = ["-mockData", "-skipSetup"] + extra
        // System permission prompts (notifications, location) would swallow taps.
        addUIInterruptionMonitor(withDescription: "System alert") { alert in
            SystemAlerts.accept(alert)
        }
        app.launch()
        SystemAlerts.dismissAll()
    }

    /// Accepts a location permission alert if one shows (normally pre-granted by the test script).
    @MainActor
    private func allowLocationIfAsked() {
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        for label in ["Allow While Using App", "Allow Once"] {
            let button = springboard.buttons[label]
            if button.waitForExistence(timeout: 1) { button.tap(); return }
        }
    }

    /// Buttons that open Apple Maps send the app to the background: bring it back.
    @MainActor
    private func returnFromMaps() {
        allowLocationIfAsked()
        if app.state != .runningForeground {
            app.activate()
        }
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 10))
    }

    @MainActor
    @discardableResult
    private func expect(_ element: XCUIElement, _ message: String, timeout: TimeInterval = 10) -> XCUIElement {
        XCTAssertTrue(element.waitForExistence(timeout: timeout), message)
        return element
    }

    @MainActor
    private func text(_ value: String) -> XCUIElement {
        app.staticTexts[value].firstMatch
    }

    @MainActor
    private func containing(_ value: String) -> XCUIElement {
        app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", value)).firstMatch
    }

    @MainActor
    private func tab(_ name: String) {
        SystemAlerts.dismissAll()
        expect(app.tabBars.buttons[name], "Tab \(name) missing").tap()
    }

    /// Scrolls until the element can be tapped, then taps it.
    @MainActor
    private func scrollTap(_ element: XCUIElement, in container: XCUIElement? = nil, _ message: String) {
        let scroller = container ?? app.scrollViews.firstMatch
        var tries = 0
        while !(element.exists && element.isHittable) && tries < 8 {
            scroller.swipeUp()
            tries += 1
        }
        expect(element, message, timeout: 3).tap()
    }

    @MainActor
    private func scrollTapFromRoot(_ element: XCUIElement, _ message: String) {
        var tries = 0
        while !(element.exists && element.isHittable) && tries < 8 {
            app.swipeUp()
            tries += 1
        }
        expect(element, message, timeout: 3).tap()
    }

    // MARK: Home

    @MainActor
    func test01_HomePanelAndOnlineToggle() {
        launch()
        expect(text("Today"), "Home panel header missing", timeout: 15)
        expect(text("NEXT TRIP"), "Next trip card missing")
        expect(text("Maria Gonzalez"), "Next passenger missing")
        expect(text("Not on shift"), "Shift strip missing")

        // No separate online button: Pull out on the shift strip opens the pull-out sheet. Closing it changes nothing.
        XCTAssertFalse(app.buttons["online-toggle"].exists, "The Go online button should be gone")
        app.buttons["Pull out"].firstMatch.tap()
        expect(app.textFields["odometer-field"], "Pull out should open the pull-out sheet")
        // No Close button on the pull sheet: it is swiped down.
        XCTAssertFalse(app.buttons["Close"].exists, "Pull sheet should not show a Close button")
        XCTAssertFalse(app.buttons["Done"].exists, "Pull sheet should not show a Done button")
        for _ in 0..<3 where app.textFields["odometer-field"].exists {
            // Drag the sheet down by its title bar, as a driver would.
            let top = app.navigationBars.firstMatch.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
            top.press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.98)))
            _ = app.textFields["odometer-field"].waitForNonExistence(timeout: 2)
        }
        XCTAssertTrue(app.textFields["odometer-field"].waitForNonExistence(timeout: 5), "Sheet did not close")
        expect(text("Not on shift"), "Closing the sheet should change nothing")

        // Expand with the chevron: full day with stats and timeline.
        app.buttons["Show all trips"].tap()
        expect(text("Later today"), "Expanded list missing")
        expect(text("To do"), "Day stats missing")
        expect(app.buttons["Directions"].firstMatch, "Quick actions missing")

        // Collapse by dragging the header down.
        app.buttons["Show less"].tap()
        let header = text("Today")
        header.press(forDuration: 0.05, thenDragTo: app.tabBars.firstMatch)
        expect(containing("Next 8:30"), "Collapsed bar should show the next pickup")

        // Swipe back up from the bar.
        header.swipeUp()
        expect(app.buttons["View trip"], "Medium sheet with the next trip missing").tap()
        expect(text("Route"), "Trip detail did not open")
        expect(text("Schedule"), "Trip detail schedule missing")
    }

    // MARK: Trips tab

    @MainActor
    func test02_TripsTabFilters() {
        launch(["-startTab", "trips"])
        expect(app.navigationBars["Trips"], "Trips screen missing", timeout: 15)
        expect(text("Maria Gonzalez"), "Trip list missing")

        app.buttons["filter-Completed"].tap()
        expect(text("Lena Brooks"), "Completed trip missing under Completed")
        XCTAssertFalse(text("James Carter").exists, "Pending trip shown under Completed")
        expect(app.buttons["copy-pickup"].firstMatch, "Pickup copy button missing on completed trip")
        expect(app.buttons["copy-dropoff"].firstMatch, "Drop-off copy button missing on completed trip")

        app.buttons["filter-Upcoming"].tap()
        expect(text("James Carter"), "Pending trip missing under Upcoming")
        XCTAssertFalse(text("Lena Brooks").exists, "Completed trip shown under Upcoming")

        app.buttons["filter-Completed"].tap()
        text("Lena Brooks").tap()
        expect(text("Trip completed"), "Completed trip should show its final state")
    }

    // MARK: Decline → Open trips

    @MainActor
    func test03_DeclineTripGoesToOpenTrips() {
        launch(["-startTab", "trips"])
        expect(text("James Carter"), "Pending trip missing", timeout: 15).tap()
        expect(app.buttons["Start trip"], "Pending trip should offer Start trip")

        // Decline from the ⋯ menu.
        expect(app.buttons["More trip actions"], "Trip menu missing").tap()
        expect(app.buttons["Decline trip"], "Decline action missing").tap()
        expect(text("Why can't you take this trip?"), "Decline sheet missing")
        let confirm = app.buttons["decline-confirm"]
        XCTAssertFalse(confirm.isEnabled, "Decline should need a reason")
        app.buttons["Road Blocked"].tap()
        XCTAssertTrue(confirm.isEnabled, "Decline should be enabled after choosing a reason")
        confirm.tap()

        // Back on the list; the trip is now offered to every driver.
        expect(app.navigationBars["Trips"], "Did not return to the list after declining")
        tab("Open trips")
        expect(text("James Carter"), "Declined trip not in Open trips")
        expect(containing("You declined"), "Own declined trip should be marked")
        expect(text("Road Blocked"), "Decline reason missing")
    }

    @MainActor
    func test04_DeclineWithOtherReasonNeedsText() {
        launch(["-startTab", "trips"])
        expect(text("James Carter"), "Pending trip missing", timeout: 15).tap()
        app.buttons["More trip actions"].tap()
        app.buttons["Decline trip"].tap()
        app.buttons["Other"].tap()
        let confirm = app.buttons["decline-confirm"]
        XCTAssertFalse(confirm.isEnabled, "Other needs a written reason")
        let field = app.textFields["Tell dispatch what happened"]
        expect(field, "Other reason field missing").tap()
        field.typeText("Flat tyre")
        XCTAssertTrue(confirm.isEnabled, "Decline should be enabled with a written reason")
        app.buttons["Close"].tap()
        expect(app.buttons["Start trip"], "Closing the sheet should keep the trip")
    }

    // MARK: Open trips

    @MainActor
    func test05_AcceptOpenTrip() {
        launch(["-startTab", "open"])
        expect(app.navigationBars["Open trips"], "Open trips screen missing", timeout: 15)
        expect(text("Robert Kim"), "Sample open trip missing")
        expect(text("Vehicle Breakdown"), "Decline reason missing")

        app.buttons["Accept trip"].firstMatch.tap()
        // Confirmation dialog, then the result alert.
        let sheetAccept = app.sheets.buttons["Accept trip"].exists ? app.sheets.buttons["Accept trip"] : app.buttons["Accept trip"].firstMatch
        expect(sheetAccept, "Confirmation missing").tap()
        expect(app.alerts["Trip accepted"], "Accepted alert missing")
        app.alerts.buttons["View in Trips"].tap()

        expect(app.navigationBars["Trips"], "Did not switch to Trips")
        expect(text("Robert Kim"), "Accepted trip not in Trips")
    }

    // MARK: Full trip run

    @MainActor
    func test06_FullTripRunWithSignatureAndFeedback() {
        launch(["-runTrip", "2"])
        expect(text("James Carter"), "Trip run screen missing", timeout: 15)

        // Step 1: start and navigate to pickup (opens Maps).
        expect(app.buttons["Start & get directions"], "Step 1 action missing").tap()
        returnFromMaps()

        // Step 2: passenger picked up.
        let pickedUp = expect(app.buttons["Passenger picked up"], "Step 2 action missing", timeout: 15)
        scrollTap(pickedUp, "Picked up button not reachable")

        // Step 3: navigate to drop-off (opens Maps).
        let toDrop = expect(app.buttons["Get directions to drop-off"], "Step 3 action missing", timeout: 20)
        scrollTap(toDrop, "Drop-off directions not reachable")
        returnFromMaps()

        // Step 4: signature.
        let collect = expect(app.buttons["Collect signature"], "Step 4 action missing", timeout: 15)
        scrollTap(collect, "Collect signature not reachable")
        let pad = expect(app.descendants(matching: .any)["signature-pad"].firstMatch, "Signature pad missing")
        let start = pad.coordinate(withNormalizedOffset: CGVector(dx: 0.15, dy: 0.6))
        let mid = pad.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.25))
        let end = pad.coordinate(withNormalizedOffset: CGVector(dx: 0.85, dy: 0.7))
        start.press(forDuration: 0.1, thenDragTo: mid)
        mid.press(forDuration: 0.1, thenDragTo: end)
        end.press(forDuration: 0.1, thenDragTo: start)
        expect(app.staticTexts["Signature looks good"], "Signature not accepted")
        app.buttons["Continue"].tap()

        // Summary with the measured pickup → drop-off distance.
        expect(text("Pickup → drop-off"), "Distance summary missing", timeout: 25)
        expect(text("Drop-off location"), "Drop-off location row missing")
        app.buttons["Complete trip"].tap()

        // Completion and feedback.
        expect(text("Trip completed"), "Completion screen missing", timeout: 15)
        app.buttons["4 stars"].tap()
        app.buttons["Send feedback"].tap()
        XCTAssertTrue(text("Trip completed").waitForNonExistence(timeout: 10), "Feedback did not close the run")
    }

    // MARK: Shift

    @MainActor
    func test07_PullOutPullInAndHistory() {
        launch()
        expect(text("Not on shift"), "Shift strip missing", timeout: 15)

        // The first pull-out of the day starts sharing location.
        app.buttons["Pull out"].firstMatch.tap()
        let field = expect(app.textFields["odometer-field"], "Pull out should open the pull-out sheet")
        expect(containing("Saving starts sharing your live location"), "Pull-out note missing")
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5), "Keyboard should open by itself")
        app.typeText("48210")
        savePull()
        XCTAssertTrue(field.waitForNonExistence(timeout: 10), "Pull-out sheet did not close")
        expect(containing("On shift"), "Strip should show On shift")

        // Pull in: a lower reading is refused, a higher one shows the shift distance.
        app.buttons["Pull in"].firstMatch.tap()
        expect(app.textFields["odometer-field"], "Pull in should open the pull-in sheet")
        expect(containing("starts a break"), "Pull-in note missing")
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
        app.typeText("48000")
        expect(containing("Lower than your pull-out reading"), "Lower reading should be refused")
        XCTAssertFalse(app.buttons["pull-save"].isEnabled, "Save should be off for a lower reading")
        // Focus is still in the field with the cursor at the end: delete the reading and type a new one.
        app.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 5))
        app.typeText("48296")
        expect(containing("Shift distance: 86 mi"), "Shift distance missing")
        savePull()
        expect(containing("On break"), "Pull-in should be a break", timeout: 10)

        // Pull out again: a second pull-out the same day.
        app.buttons["Pull out"].firstMatch.tap()
        expect(containing("Welcome back"), "Resume note missing")
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
        app.typeText("48296")
        savePull()
        expect(containing("On shift"), "Second pull-out should be on shift", timeout: 10)

        // And pull in again.
        app.buttons["Pull in"].firstMatch.tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
        app.typeText("48310")
        savePull()
        expect(containing("On break"), "Strip pull-in should be a break", timeout: 10)
        expect(containing("On break"), "Strip pull-in should start a break", timeout: 10)

        // History keeps both shifts, with the break between them.
        app.tabBars.buttons["Account"].tap()
        expect(app.staticTexts["Shift history"], "Shift history row missing").tap()
        expect(app.navigationBars["Shift history"], "Shift history missing")
        expect(text("Today"), "Today's shift missing in history")
        expect(containing("2 shifts"), "Both shifts should be listed")
        expect(containing("Break ·"), "Break missing")
        expect(containing("100 mi on the odometer"), "Shift miles missing")
    }

    @MainActor
    private func savePull() {
        let save = app.buttons["pull-save"]
        expectation(for: NSPredicate(format: "isEnabled == true"), evaluatedWith: save)
        waitForExpectations(timeout: 20)
        save.tap()
    }

    // MARK: Account

    @MainActor
    func test08_AccountScreens() {
        launch(["-startTab", "account"])
        expect(app.staticTexts["Trip history"], "Trip history row missing", timeout: 15).tap()
        expect(text("Lena Brooks"), "Trip history list missing")
        app.navigationBars.buttons.element(boundBy: 0).tap()

        expect(app.staticTexts["Shift history"], "Shift history row missing").tap()
        expect(containing("on the odometer"), "Shift history days missing")
        expect(containing("Last 7 days"), "Week summary missing")
        app.navigationBars.buttons.element(boundBy: 0).tap()

        expect(app.staticTexts["Documents & vehicle"], "Documents row missing").tap()
        expect(app.navigationBars.firstMatch, "Documents screen missing")
        app.navigationBars.buttons.element(boundBy: 0).tap()

        // The Account list grew (earnings, payment details): scroll the row into view first.
        let changePassword = app.staticTexts["Change password"]
        for _ in 0..<3 where !changePassword.isHittable { app.swipeUp() }
        expect(changePassword, "Change password row missing").tap()
        expect(app.secureTextFields.firstMatch, "Password fields missing")
    }

    @MainActor
    func test10_EarningsAndDocuments() {
        launch(["-startTab", "account"])
        scrollTapFromRoot(text("Earnings"), "Earnings row missing")
        expect(app.navigationBars["Earnings"], "Earnings screen missing")
        expect(text("TOTAL EARNINGS"), "Earnings summary missing")
        app.navigationBars.buttons.element(boundBy: 0).tap()

        scrollTapFromRoot(text("Driver profile"), "Driver profile row missing")
        scrollTapFromRoot(text("My Documents"), "My Documents entry missing")
        expect(app.navigationBars["My Documents"], "My Documents screen missing")
    }

    // MARK: Empty states

    @MainActor
    func test09_EmptyStates() {
        launch(["-mockEmpty"])
        expect(text("No trips today"), "Empty state missing", timeout: 15)
        expect(containing("Stay online"), "Empty state message missing")
        app.terminate()

        launch(["-mockAllDone"])
        expect(text("All done for today"), "All-done state missing", timeout: 15)
        expect(containing("You completed"), "All-done count missing")
        tab("Trips")
        app.buttons["filter-Upcoming"].tap()
        expect(text("Nothing left to do"), "Upcoming empty state missing")
    }

    // MARK: Earnings & settlement

    /// Saves a screenshot for review (design mode only).
    @MainActor
    private func shot(_ name: String, folder: String = "ios_settle") {
        let dir = URL(fileURLWithPath: "/private/tmp/claude-501/s/784656974036/scratchpad/\(folder)")
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: dir.appendingPathComponent("\(name).png"))
    }

    @MainActor
    func test11_EarningsSettlementQueryAndEarlyRequest() {
        launch(["-startTab", "account", "-openEarnings"])
        expect(app.staticTexts["settlement-schedule"], "Weekly schedule missing", timeout: 15)
        XCTAssertTrue(app.staticTexts["settlement-schedule"].label.contains("every Monday"), "Schedule should name the run day")
        expect(app.buttons["settle-early"], "Settle early button missing")
        shot("01_earnings_overview")

        // How settlements work.
        app.buttons["settlement-info"].tap()
        expect(text("Regular weekly settlement"), "Settlement explainer missing")
        expect(text("Early settlement request"), "Early explainer missing")
        shot("02_how_settlements_work")
        app.navigationBars.buttons.element(boundBy: 0).tap()

        // A paid trip: transaction ID and "Payment not received?".
        let paid = app.buttons["earnings-trip-31"].firstMatch
        scrollTapFromRoot(paid, "Paid trip row missing")
        expect(app.staticTexts["payment-reference"], "Transaction ID missing")
        XCTAssertEqual(app.staticTexts["payment-reference"].label, "ACH-20261206-48812")
        shot("03_paid_trip_detail")
        scrollTap(app.buttons["payment-not-received"], "Payment not received button missing")
        expect(app.buttons["query-reason-payment_not_received"], "Reason missing")
        let details = expect(app.textFields["query-details"], "Details field missing")
        app.swipeUp()
        details.tap()
        if !app.keyboards.firstMatch.waitForExistence(timeout: 3) { app.swipeUp(); details.tap() }
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5), "Keyboard did not open")
        details.typeText("Checked my Chase account ending 4412 today")
        shot("04_payment_query_sheet")
        scrollTapFromRoot(app.buttons["query-send"], "Send button missing")
        expect(text("Your query was sent"), "Query not sent", timeout: 10)
        app.buttons["Done"].tap()
        expect(app.descendants(matching: .any)["payout-query-card"].firstMatch, "Query status missing on the trip")
        shot("05_query_status")
        app.navigationBars.buttons.element(boundBy: 0).tap()

        // Early settlement: pick trips, then week to date.
        app.swipeDown()
        expect(app.buttons["settle-early"], "Settle early missing").tap()
        let unsettled = expect(app.buttons["early-trip-32"], "Unsettled trip 32 not offered")
        XCTAssertFalse(app.buttons["early-trip-33"].exists, "Trip already in a request must not be offered")
        XCTAssertFalse(app.buttons["early-trip-31"].exists, "Paid trip must not be offered")
        unsettled.tap()
        shot("06_early_select_trips")
        app.buttons["This week so far"].tap()
        expect(app.descendants(matching: .any)["early-week-summary"].firstMatch, "Week-to-date summary missing")
        shot("07_early_week_to_date")
        app.buttons["Selected trips"].tap()
        app.buttons["early-submit"].tap()
        expect(text("Early settlement requested"), "Request not sent", timeout: 10)
        shot("08_early_requested")
        app.buttons["Done"].tap()
        expect(containing("Request #"), "Request list missing")

        // Trip history: a trip opens its full details, which link to earnings.
        app.navigationBars.buttons.element(boundBy: 0).tap()
        expect(app.staticTexts["Trip history"], "Trip history row missing").tap()
        scrollTapFromRoot(app.buttons["history-trip-31"].firstMatch, "History trip missing")
        expect(text("Marcus Lee"), "Trip details missing")
        scrollTap(app.buttons["trip-earnings-link"], "Earnings link missing")
        expect(app.staticTexts["payment-reference"], "Earnings from history missing")
        shot("09_history_trip_to_earnings")
    }
    // MARK: Support, profile requests, pull time, navigation (light and dark)

    @MainActor
    func test12_SupportTicketsLight() { supportFlow("light") }

    @MainActor
    func test13_SupportTicketsDark() { supportFlow("dark") }

    @MainActor
    func test14_ProfileUpdateRequestsLight() { profileFlow("light") }

    @MainActor
    func test15_ProfileUpdateRequestsDark() { profileFlow("dark") }

    @MainActor
    private func pick(_ picker: XCUIElement, _ option: String, _ message: String) {
        expect(picker, "\(message): picker missing").tap()
        let item = app.buttons[option].firstMatch
        if item.waitForExistence(timeout: 3) { item.tap(); return }
        let any = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", option)).firstMatch
        expect(any, "\(message): option \(option) missing").tap()
    }

    @MainActor
    private func ticketStatus(_ title: String) {
        let badge = expect(app.descendants(matching: .any)["ticket-status"].firstMatch, "Ticket status missing", timeout: 10)
        expectation(for: NSPredicate(format: "label == %@", "Status: \(title)"), evaluatedWith: badge)
        waitForExpectations(timeout: 10)
    }

    @MainActor
    private func supportFlow(_ mode: String) {
        launch(["-startTab", "account", "-openSupport", "-appearance", mode])
        let folder = "ios_v2"
        expect(app.buttons["ticket-1201"], "Open ticket missing", timeout: 15)
        XCTAssertFalse(app.buttons["ticket-1188"].exists, "Closed tickets start folded")
        shot("\(mode)_01_support_list", folder: folder)

        // Office replied: mark as replied, then reply, then close.
        app.buttons["ticket-1201"].tap()
        ticketStatus("Office replied")
        expect(containing("trace ACH-20261206-48812"), "Office message missing")
        expect(containing("Transaction ID"), "Payment details missing")
        shot("\(mode)_02_ticket_answered", folder: folder)
        expect(app.buttons["ticket-mark-replied"], "Mark as replied missing").tap()
        ticketStatus("You replied")
        XCTAssertFalse(app.buttons["ticket-mark-replied"].exists, "Mark as replied only while the office is waiting")
        let reply = expect(app.textFields["ticket-reply-field"], "Reply field missing")
        reply.tap()
        reply.typeText("Account ending 4412")
        app.buttons["ticket-send"].tap()
        expect(text("Account ending 4412"), "Reply not shown")
        shot("\(mode)_03_ticket_replied", folder: folder)
        app.buttons["ticket-close"].tap()
        expect(app.alerts.buttons["Close ticket"], "Close confirmation missing").tap()
        expect(text("You closed this ticket"), "Ticket not closed")
        XCTAssertFalse(app.textFields["ticket-reply-field"].exists, "A closed ticket has no reply box")
        shot("\(mode)_04_ticket_closed", folder: folder)
        app.navigationBars.buttons.element(boundBy: 0).tap()

        // Payment ticket: issue, trip, prefilled transaction ID.
        expect(app.buttons["support-new-ticket"], "New ticket missing").tap()
        expect(app.buttons["support-category-payment"], "Payment category missing")
        shot("\(mode)_05_categories", folder: folder)
        app.buttons["support-category-payment"].tap()
        pick(app.buttons["payment-issue"].firstMatch, "Settled but not in my bank", "Payment issue")
        pick(app.buttons["trip-picker"].firstMatch, "UR-1031", "Trip")
        let referenceField = expect(app.textFields["payment-reference-field"], "Reference field missing")
        XCTAssertEqual(referenceField.value as? String, "ACH-20261206-48812", "Transaction ID should be prefilled from the paid trip")
        let message = app.textFields["ticket-message"]
        scrollTapFromRoot(message, "Message field missing")
        message.typeText("Still not in my account")
        shot("\(mode)_06_payment_form", folder: folder)
        scrollTapFromRoot(app.buttons["ticket-submit"], "Send missing")
        ticketStatus("Open")
        expect(text("Settled but not in my bank"), "Payment issue missing on the new ticket")
        shot("\(mode)_07_payment_ticket", folder: folder)
        app.navigationBars.buttons.element(boundBy: 0).tap()

        // Passenger report: trip and passenger from dropdowns.
        expect(app.buttons["support-new-ticket"], "New ticket missing").tap()
        expect(app.buttons["support-category-passenger"], "Passenger category missing").tap()
        XCTAssertFalse(app.buttons["ticket-submit"].isEnabled, "A passenger report needs a trip and passenger")
        pick(app.buttons["passenger-picker"].firstMatch, "Henry Wu", "Passenger")
        pick(app.buttons["trip-picker"].firstMatch, "Henry Wu", "Trip")
        pick(app.buttons["passenger-incident"].firstMatch, "Kept me waiting", "Incident")
        let what = app.textFields["ticket-message"]
        scrollTapFromRoot(what, "Message field missing")
        what.typeText("Waited 25 minutes at pickup")
        shot("\(mode)_08_passenger_form", folder: folder)
        scrollTapFromRoot(app.buttons["ticket-submit"], "Send missing")
        expect(text("Henry Wu"), "Passenger missing on the report", timeout: 10)
        expect(text("Kept me waiting"), "Incident missing on the report")
        shot("\(mode)_09_passenger_ticket", folder: folder)
    }

    @MainActor
    private func profileFlow(_ mode: String) {
        launch(["-startTab", "account", "-openProfile", "-appearance", mode])
        let folder = "ios_v2"
        let status = expect(app.staticTexts["profile-status"], "Status badge missing", timeout: 15)
        XCTAssertEqual(status.label, "Status: Active", "Badge should read Active")
        XCTAssertFalse(containing("Active driver").exists, "Old label should be gone")
        expect(text("Add a second number"), "Alternate phone row missing")
        expect(containing("Pending: O-"), "Pending blood group request missing")
        shot("\(mode)_10_profile_top", folder: folder)
        app.swipeUp()
        expect(text("2021 Toyota Sienna"), "Vehicle title missing")
        expect(text("Wheelchair accessible"), "Vehicle capacity missing")
        shot("\(mode)_11_profile_vehicle", folder: folder)
        app.swipeDown()

        // Alternate phone: a request, then it shows as pending.
        expect(app.buttons["profile-edit-alternate_phone"], "Add alternate phone missing").tap()
        let field = expect(app.textFields["profile-new-value"], "New value field missing")
        field.tap()
        field.typeText("12")
        expect(text("Enter a valid phone number."), "Short number should be refused")
        XCTAssertFalse(app.buttons["profile-request-send"].isEnabled)
        field.typeText("3 456 7890")
        shot("\(mode)_12_profile_request", folder: folder)
        app.buttons["profile-request-send"].tap()
        expect(text("Sent for approval"), "Request not sent", timeout: 10)
        app.buttons["Done"].tap()
        expect(containing("Pending: 123 456 7890"), "Pending alternate phone missing")
        expect(app.descendants(matching: .any)["profile-pending-banner"].firstMatch, "Pending banner missing")

        // Blood group already has a pending request: no second one.
        app.buttons["profile-edit-blood_group"].tap()
        expect(app.descendants(matching: .any)["profile-request-pending"].firstMatch, "Pending request should block a second one")
        shot("\(mode)_13_profile_pending_block", folder: folder)
        app.buttons["Cancel"].tap()
        app.swipeUp()
        app.swipeUp()
        expect(app.descendants(matching: .any)["profile-requests"].firstMatch, "Request history missing")
        shot("\(mode)_14_profile_requests", folder: folder)
    }

    /// Pull sheet: no Close / Done buttons, time shown = time now; stat tiles and earnings open their pages.
    @MainActor
    func test16_PullTimeAndNavigation() {
        launch(["-appearance", "dark"])
        expect(text("Not on shift"), "Shift strip missing", timeout: 15)
        app.buttons["Pull out"].firstMatch.tap()
        expect(app.textFields["odometer-field"], "Pull-out sheet missing")
        XCTAssertFalse(app.buttons["Close"].exists, "No Close button")
        XCTAssertFalse(app.buttons["Done"].exists, "No Done button above the keyboard")
        let save = app.buttons["pull-save"]
        let now = Date()
        let shown = [now, now.addingTimeInterval(-60), now.addingTimeInterval(60)].map { $0.formatted(.dateTime.hour().minute()) }
        XCTAssertTrue(shown.contains { save.label.contains($0) }, "Save button should show the current time, got \(save.label)")
        shot("dark_15_pull_out_sheet", folder: "ios_v2")
        app.typeText("48210")
        savePull()
        XCTAssertTrue(app.textFields["odometer-field"].waitForNonExistence(timeout: 10))

        // Pull-in: readable button in dark mode, time follows the clock.
        app.buttons["Pull in"].tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
        app.typeText("48300")
        expectation(for: NSPredicate(format: "isEnabled == true"), evaluatedWith: save)
        waitForExpectations(timeout: 20)
        let label = save.label
        let nowIn = Date()
        let shownIn = [nowIn, nowIn.addingTimeInterval(-60)].map { "Pull in at \($0.formatted(.dateTime.hour().minute()))" }
        XCTAssertTrue(shownIn.contains(label), "Pull-in button should show the current time, got \(label)")
        shot("dark_16_pull_in_sheet", folder: "ios_v2")
        save.tap()
        expect(containing("On break"), "Pull-in should save", timeout: 10)
        expect(containing("Pulled in"), "Pull-in time missing on the strip")
        shot("dark_17_pulled_in", folder: "ios_v2")

        // Stat tiles open the trip they are about.
        app.buttons["Show all trips"].tap()
        expect(app.buttons["stat-todo"], "To do tile missing").tap()
        expect(app.navigationBars.buttons.element(boundBy: 0), "Trip detail did not open")
        expect(text("Maria Gonzalez"), "To do should open the next trip")
        app.navigationBars.buttons.element(boundBy: 0).tap()
        expect(app.buttons["stat-last-pickup"], "Last pickup tile missing").tap()
        expect(app.navigationBars.buttons.element(boundBy: 0), "Last pickup did not open a trip")
        shot("dark_18_last_pickup_trip", folder: "ios_v2")
        app.navigationBars.buttons.element(boundBy: 0).tap()

        // Trips: the Earned tile opens Earnings; a trip's Earnings figure opens its earnings page.
        tab("Trips")
        expect(app.buttons["trips-earned-header"], "Earned tile missing", timeout: 15).tap()
        expect(app.navigationBars["Earnings"], "Earned tile should open Earnings")
        app.navigationBars.buttons.element(boundBy: 0).tap()
        let figure = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'trip-earnings-'")).firstMatch
        scrollTap(figure, "Trip earnings figure missing")
        expect(app.navigationBars["Trip earnings"], "Earnings figure should open the trip's earnings")
        shot("dark_19_trip_earnings_from_trips", folder: "ios_v2")
    }
}
