import XCTest

/// Pilot and passenger flows against a LOCAL Supabase stack and dev portal (never production). The app plays one side;
/// the test plays the other through the API, the way the Android two-emulator runs did.
///
/// Skipped unless the local settings are passed in (xcodebuild hands `TEST_RUNNER_<NAME>` to the runner as `<NAME>`):
///   TEST_RUNNER_BYPASS_E2E_SUPABASE_URL, TEST_RUNNER_BYPASS_E2E_ANON_KEY, TEST_RUNNER_BYPASS_E2E_PORTAL_URL,
///   TEST_RUNNER_BYPASS_E2E_API_KEY, TEST_RUNNER_BYPASS_E2E_PASSWORD, and the seeded accounts
///   TEST_RUNNER_BYPASS_E2E_PILOT, TEST_RUNNER_BYPASS_E2E_RIVAL (a second approved pilot), TEST_RUNNER_BYPASS_E2E_PASSENGER.
/// The app must be built against the same stack, and the simulator's location set to the pickup (23.03, 72.56).
final class MobilityLocalUITests: XCTestCase {
    private var app: XCUIApplication!
    private var env: [String: String] { ProcessInfo.processInfo.environment }
    private let api = LocalAPI()

    private let pickup: [String: Any] = ["name": "Law Garden", "lat": 23.03, "lng": 72.56]
    private let drop: [String: Any] = ["name": "Kankaria Lake", "lat": 23.0063, "lng": 72.6012]

    override func setUp() async throws {
        continueAfterFailure = false
        guard env["BYPASS_E2E_PORTAL_URL"] != nil, env["BYPASS_E2E_PILOT"] != nil else {
            throw XCTSkip("Local e2e settings not given")
        }
        // With a real pilot app on the other side (test 4), leave the pilots' online state alone.
        try await api.cleanUp(keepPilotsOnline: env["BYPASS_E2E_HANDOFF", default: ""].isEmpty == false)
    }

    // MARK: Pilot on iOS, passenger through the API

    @MainActor
    func test1PilotTakesAQuickRideAndCollectsCash() async throws {
        signIn(env["BYPASS_E2E_PILOT"]!)
        let online = expect(app.switches["quick-online"], "online switch", timeout: 30)
        for _ in 0..<3 where (online.value as? String) != "1" {
            XCTAssertTrue(waitFor { online.isEnabled && online.isHittable }, "online switch stayed disabled")
            online.tap()
            allowLocationIfAsked()
            _ = waitFor(8) { (online.value as? String) == "1" }
        }
        XCTAssertEqual(online.value as? String, "1", "pilot did not go online")
        try await Task.sleep(for: .seconds(4)) // first position ping

        let passenger = try await api.token(env["BYPASS_E2E_PASSENGER"]!)
        let est = try await api.portal("POST", "mobility/estimate", ["pickup": pickup, "drop": drop], passenger)
        let created = try await api.portal("POST", "mobility/requests",
                                       ["quoteId": est["quoteId"] as! String, "vehicleType": "auto", "paymentMethod": "cash"], passenger)
        let code = try XCTUnwrap(created["pickupOtp"] as? String)
        let id = try XCTUnwrap((created["request"] as? [String: Any])?["id"] as? Int)
        // With a passenger app on another phone following along, tell it which trip to watch.
        if let handoff = env["BYPASS_E2E_HANDOFF"], !handoff.isEmpty {
            try JSONSerialization.data(withJSONObject: ["id": id]).write(to: URL(fileURLWithPath: handoff))
        }

        tapEnabled(app.buttons["offer-accept"], "incoming offer", timeout: 40)
        tapEnabled(app.buttons["pilot-arrived"], "arrived button", timeout: 20)
        let field = expect(app.textFields["pilot-otp"], "pickup code field", timeout: 20)
        field.tap()
        field.typeText(code)
        tapEnabled(app.buttons["pilot-start"], "start button")
        tapEnabled(app.buttons["pilot-complete"], "end trip button", timeout: 20)
        tapEnabled(app.buttons["pilot-collect"], "collect button", timeout: 20)
        tapEnabled(app.buttons["collect-cash"], "cash option")
        tapEnabled(app.buttons["collect-confirm"], "received button")
        expect(app.staticTexts["collect-done"], "paid confirmation", timeout: 20)

        let after = try await api.portal("GET", "mobility/requests/\(id)", nil, passenger)
        let request = after["request"] as? [String: Any] ?? after
        XCTAssertEqual(request["status"] as? String, "completed")
        XCTAssertEqual((request["payment"] as? [String: Any])?["status"] as? String, "collected")

        tapEnabled(app.buttons["collect-close"], "done button")
        tapEnabled(app.buttons["pilot-trip-done"], "trip done button", timeout: 10)
        expect(app.switches["quick-online"], "home screen", timeout: 15)
        scrollTap(app.buttons["mobility-earnings"])
        expect(app.staticTexts["earnings-net"], "earnings total", timeout: 20)
    }

    // MARK: Passenger on iOS, pilot through the API

    @MainActor
    func test2PassengerFollowsAQuickRideChatsAndSeesItPaid() async throws {
        let passenger = try await api.token(env["BYPASS_E2E_PASSENGER"]!)
        let pilot = try await api.token(env["BYPASS_E2E_RIVAL"]!)
        _ = try await api.portal("PATCH", "mobility/pilot/availability", ["online": true, "quickRide": true], pilot)
        try await api.ping(pilot, lat: 23.031, lng: 72.56)
        let est = try await api.portal("POST", "mobility/estimate", ["pickup": pickup, "drop": drop], passenger)
        let created = try await api.portal("POST", "mobility/requests",
                                       ["quoteId": est["quoteId"] as! String, "vehicleType": "auto", "paymentMethod": "upi_qr"], passenger)
        let code = try XCTUnwrap(created["pickupOtp"] as? String)
        let id = try XCTUnwrap((created["request"] as? [String: Any])?["id"] as? Int)

        // The app opens the passenger's open trip on its own. This phone didn't book it, so it has no code yet.
        signIn(env["BYPASS_E2E_PASSENGER"]!)
        let status = expect(app.staticTexts["quick-status"], "trip status", timeout: 30)
        try await api.acceptWhenOffered(id, pilot)
        XCTAssertTrue(waitFor(30) { status.label != "Finding a pilot" }, "status stayed \(status.label)")

        _ = try await api.portal("POST", "mobility/requests/\(id)/chat", ["kind": "text", "body": "At the gate"], pilot)
        scrollTap(app.buttons["quick-chat"])
        expect(app.descendants(matching: .any).containing(NSPredicate(format: "label CONTAINS 'At the gate'")).firstMatch,
               "pilot's message", timeout: 15)
        tapEnabled(app.buttons["chat-quick-0"], "quick reply")
        let replied = try await api.waitForAPI { [api] in
            let chat = try await api.portal("GET", "mobility/requests/\(id)/chat", nil, pilot)
            let messages = chat["messages"] as? [[String: Any]] ?? []
            return messages.contains { ($0["mine"] as? Bool) == false && ($0["kind"] as? String) == "quick_reply" }
        }
        XCTAssertTrue(replied, "the quick reply did not reach the pilot")
        app.navigationBars.buttons.element(boundBy: 0).tap()

        _ = try await api.portal("POST", "mobility/requests/\(id)/arrived", [:], pilot)
        _ = try await api.portal("POST", "mobility/requests/\(id)/start", ["otp": code], pilot)
        _ = try await api.portal("POST", "mobility/requests/\(id)/complete", [:], pilot)
        expect(app.staticTexts["quick-pay-note"], "pay note", timeout: 20)
        let payments = try await api.portal("GET", "mobility/payments?as=pilot", nil, pilot)
        let pay = try XCTUnwrap((payments["payments"] as? [[String: Any]])?.first { ($0["requestId"] as? Int) == id })
        _ = try await api.portal("POST", "mobility/payments/\(pay["id"] as! Int)/collect", ["method": "upi_qr"], pilot)
        let paid = app.staticTexts.containing(NSPredicate(format: "label BEGINSWITH 'Paid'")).firstMatch
        expect(paid, "trip screen shows paid", timeout: 20)
    }

    // MARK: Shared ride: pilot on iOS, booking through the API (runs last: a started ride keeps the pilot "on a trip")

    @MainActor
    func test3PilotRunsASharedRide() async throws {
        let pilot = try await api.token(env["BYPASS_E2E_PILOT"]!)
        let passenger = try await api.token(env["BYPASS_E2E_PASSENGER"]!)
        let depart = ISO8601DateFormatter().string(from: Date().addingTimeInterval(20 * 60))
        let quote = try await api.portal("POST", "mobility/rides/quote", ["from": pickup, "to": drop, "departAt": depart], pilot)
        let price = min(4000, quote["capPaise"] as? Int ?? 4000)
        let ride = try await api.portal("POST", "mobility/rides",
                                    ["quoteId": quote["quoteId"] as! String, "departAt": depart, "seats": 2, "pricePerSeatPaise": price], pilot)
        let rideId = try XCTUnwrap(ride["id"] as? Int)
        let booked = try await api.portal("POST", "mobility/rides/\(rideId)/book", ["seats": 1, "paymentMethod": "cash"], passenger)
        let bookingId = try XCTUnwrap(booked["bookingId"] as? Int)
        let code = try XCTUnwrap(booked["otp"] as? String)

        signIn(env["BYPASS_E2E_PILOT"]!)
        scrollTap(app.buttons["my-ride-0"])
        tapEnabled(app.buttons["ride-start"], "start ride", timeout: 20)
        allowLocationIfAsked()
        let field = expect(app.textFields["pickup-code-\(bookingId)"], "pickup code field", timeout: 20)
        field.tap()
        field.typeText(code)
        tapEnabled(app.buttons["pickup-\(bookingId)"], "confirm pickup")
        scrollTap(app.buttons["drop-\(bookingId)"])

        // Signing the app in as the pilot signed the passenger out everywhere, so take a fresh token.
        let passengerNow = try await api.token(env["BYPASS_E2E_PASSENGER"]!)
        let dropped = try await api.waitForAPI { [api] in
            let mine = try await api.portal("GET", "mobility/rides/\(rideId)", nil, passengerNow)
            return ((mine["myBooking"] as? [String: Any])?["status"] as? String) == "completed"
        }
        XCTAssertTrue(dropped, "the booking was not completed")
    }

    // MARK: Cross-platform: passenger on iOS, pilot on the Android app (driven separately)

    /// Runs only with TEST_RUNNER_BYPASS_E2E_HANDOFF set to a file path on the Mac. The test books the trip as the
    /// passenger and writes the request id and pickup code there, the way a passenger would tell the pilot; whoever
    /// drives the Android pilot app reads it. The test then follows the trip on iOS: accepted, a chat message from the
    /// pilot answered with a quick reply, and the fare shown as paid once the pilot collects it.
    @MainActor
    func test4PassengerWithAndroidPilot() async throws {
        guard let handoff = env["BYPASS_E2E_HANDOFF"], !handoff.isEmpty else { throw XCTSkip("No Android pilot on the other side") }
        let passenger = try await api.token(env["BYPASS_E2E_PASSENGER"]!)
        let est = try await api.portal("POST", "mobility/estimate", ["pickup": pickup, "drop": drop], passenger)
        let created = try await api.portal("POST", "mobility/requests",
                                           ["quoteId": est["quoteId"] as! String, "vehicleType": "auto", "paymentMethod": "cash"], passenger)
        let code = try XCTUnwrap(created["pickupOtp"] as? String)
        let id = try XCTUnwrap((created["request"] as? [String: Any])?["id"] as? Int)
        try JSONSerialization.data(withJSONObject: ["id": id, "code": code]).write(to: URL(fileURLWithPath: handoff))

        signIn(env["BYPASS_E2E_PASSENGER"]!)
        let status = expect(app.staticTexts["quick-status"], "trip status", timeout: 30)
        XCTAssertTrue(waitFor(240) { status.label != "Finding a pilot" }, "no pilot accepted on Android")

        let bubble = app.descendants(matching: .any).matching(NSPredicate(format: "identifier BEGINSWITH 'chat-bubble-'")).firstMatch
        scrollTap(app.buttons["quick-chat"])
        expect(bubble, "a message from the Android pilot", timeout: 240)
        tapEnabled(app.buttons["chat-quick-1"], "quick reply")
        app.navigationBars.buttons.element(boundBy: 0).tap()

        let paid = app.staticTexts.containing(NSPredicate(format: "label BEGINSWITH 'Paid'")).firstMatch
        expect(paid, "trip shown as paid after the Android pilot collects", timeout: 300)
        let after = try await api.portal("GET", "mobility/requests/\(id)", nil, try await api.token(env["BYPASS_E2E_PASSENGER"]!))
        let request = after["request"] as? [String: Any] ?? after
        XCTAssertEqual(request["status"] as? String, "completed")
        XCTAssertEqual((request["payment"] as? [String: Any])?["status"] as? String, "collected")
    }

    // MARK: Helpers: app

    @MainActor
    private func signIn(_ email: String) {
        app = XCUIApplication()
        addUIInterruptionMonitor(withDescription: "System alert") { alert in
            for label in ["Allow While Using App", "Allow", "Allow Once", "Not Now", "OK"] where alert.buttons[label].exists {
                alert.buttons[label].tap(); return true
            }
            return false
        }
        app.launch()
        if !app.buttons["sign-in"].waitForExistence(timeout: 8) {
            scrollTap(app.buttons["Sign out"])
            let confirm = app.buttons.matching(identifier: "Sign out").element(boundBy: 1)
            if confirm.waitForExistence(timeout: 3) { confirm.tap() }
        }
        let emailField = expect(app.textFields["name@company.com"], "email field", timeout: 15)
        emailField.tap()
        emailField.typeText(email)
        let password = app.secureTextFields["Your password"]
        expect(password, "password field").tap()
        password.typeText(env["BYPASS_E2E_PASSWORD"]!)
        app.buttons["sign-in"].tap()
        for _ in 0..<6 where !dismissSavePassword() {
            RunLoop.current.run(until: Date().addingTimeInterval(1))
        }
    }

    /// iOS offers to save the password after sign-in, sometimes seconds later; the sheet swallows taps until answered.
    @MainActor
    @discardableResult
    private func dismissSavePassword() -> Bool {
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        for button in [app.buttons["Not Now"], springboard.buttons["Not Now"]] where button.exists {
            button.tap()
            return true
        }
        return false
    }

    @MainActor
    private func allowLocationIfAsked() {
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        for label in ["Allow While Using App", "Allow Once", "Change to Always Allow", "Keep Only While Using"] {
            let b = springboard.buttons[label]
            if b.waitForExistence(timeout: 2) { b.tap() }
        }
    }

    @MainActor
    @discardableResult
    private func expect(_ element: XCUIElement, _ what: String, timeout: TimeInterval = 10) -> XCUIElement {
        XCTAssertTrue(element.waitForExistence(timeout: timeout), "Missing: \(what)")
        return element
    }

    /// Waits until the button is enabled, then taps it.
    @MainActor
    private func tapEnabled(_ element: XCUIElement, _ what: String, timeout: TimeInterval = 10) {
        dismissSavePassword()
        expect(element, what, timeout: timeout)
        XCTAssertTrue(waitFor(10) { element.isEnabled && element.isHittable }, "Not enabled: \(what)")
        element.tap()
    }

    @MainActor
    private func scrollTap(_ element: XCUIElement) {
        dismissSavePassword()
        var tries = 0
        while !(element.exists && element.isHittable) && tries < 10 {
            app.swipeUp()
            tries += 1
        }
        XCTAssertTrue(element.waitForExistence(timeout: 3), "Missing: \(element)")
        element.tap()
    }

    @MainActor
    private func waitFor(_ seconds: TimeInterval = 15, _ condition: () -> Bool) -> Bool {
        let end = Date().addingTimeInterval(seconds)
        while Date() < end {
            if condition() { return true }
            RunLoop.current.run(until: Date().addingTimeInterval(0.5))
        }
        return condition()
    }
}

/// The other side of each flow, through the local API. Sendable so the async test code can use it freely.
private struct LocalAPI: Sendable {
    let env = ProcessInfo.processInfo.environment

    struct APIError: Error, CustomStringConvertible { let description: String }

    func token(_ email: String) async throws -> String {
        var req = URLRequest(url: URL(string: "\(env["BYPASS_E2E_SUPABASE_URL"]!)/auth/v1/token?grant_type=password")!)
        req.httpMethod = "POST"
        req.setValue(env["BYPASS_E2E_ANON_KEY"], forHTTPHeaderField: "apikey")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONSerialization.data(withJSONObject: ["email": email, "password": env["BYPASS_E2E_PASSWORD"]!])
        let (data, _) = try await URLSession.shared.data(for: req)
        guard let t = (try JSONSerialization.jsonObject(with: data) as? [String: Any])?["access_token"] as? String else {
            throw APIError(description: "sign-in failed for a test account")
        }
        return t
    }

    @discardableResult
    func portal(_ method: String, _ path: String, _ body: [String: Any]?, _ token: String) async throws -> [String: Any] {
        var req = URLRequest(url: URL(string: "\(env["BYPASS_E2E_PORTAL_URL"]!)/api/v1/\(path)")!)
        req.httpMethod = method
        req.setValue(env["BYPASS_E2E_API_KEY"], forHTTPHeaderField: "x-api-key")
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        if let body {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        let (data, response) = try await URLSession.shared.data(for: req)
        let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
        guard (response as? HTTPURLResponse).map({ (200..<300).contains($0.statusCode) }) == true else {
            throw APIError(description: "\(method) \(path): \(String(data: data, encoding: .utf8) ?? "")")
        }
        return json["data"] as? [String: Any] ?? [:]
    }

    func ping(_ token: String, lat: Double, lng: Double) async throws {
        var req = URLRequest(url: URL(string: "\(env["BYPASS_E2E_SUPABASE_URL"]!)/rest/v1/rpc/ping")!)
        req.httpMethod = "POST"
        req.setValue(env["BYPASS_E2E_ANON_KEY"], forHTTPHeaderField: "apikey")
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        req.setValue("mobility", forHTTPHeaderField: "Content-Profile")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONSerialization.data(withJSONObject: ["p_lat": lat, "p_lng": lng])
        let (data, response) = try await URLSession.shared.data(for: req)
        guard (response as? HTTPURLResponse).map({ (200..<300).contains($0.statusCode) }) == true else {
            throw APIError(description: "ping: \(String(data: data, encoding: .utf8) ?? "")")
        }
    }

    /// Dispatch offers the request to the nearest pilots a few seconds after it is made.
    func acceptWhenOffered(_ id: Int, _ pilot: String) async throws {
        let end = Date().addingTimeInterval(40)
        while Date() < end {
            try await ping(pilot, lat: 23.031, lng: 72.56)
            let offers = try await portal("GET", "mobility/pilot/offers", nil, pilot)
            if (offers["offers"] as? [[String: Any]])?.contains(where: { ($0["requestId"] as? Int) == id }) == true {
                try await portal("POST", "mobility/requests/\(id)/accept", [:], pilot)
                return
            }
            try await Task.sleep(for: .seconds(2))
        }
        throw APIError(description: "no offer for request \(id)")
    }

    func waitForAPI(_ seconds: TimeInterval = 20, _ condition: @Sendable () async throws -> Bool) async throws -> Bool {
        let end = Date().addingTimeInterval(seconds)
        while Date() < end {
            if try await condition() { return true }
            try await Task.sleep(for: .seconds(1))
        }
        return false
    }

    /// Leaves both pilots offline and nobody with an open trip or ride, so each test starts clean.
    func cleanUp(keepPilotsOnline: Bool = false) async throws {
        for email in [env["BYPASS_E2E_PASSENGER"]!] {
            let t = try await token(email)
            if let active = (try? await portal("GET", "mobility/requests/active", nil, t))?["request"] as? [String: Any],
               let id = active["id"] as? Int, ["searching", "accepted", "arrived_pickup"].contains(active["status"] as? String ?? "") {
                _ = try? await portal("POST", "mobility/requests/\(id)/cancel", ["reason": "Test clean-up"], t)
            }
        }
        let passenger = try await token(env["BYPASS_E2E_PASSENGER"]!)
        for email in [env["BYPASS_E2E_PILOT"]!, env["BYPASS_E2E_RIVAL"]!] {
            let t = try await token(email)
            if let rides = (try? await portal("GET", "mobility/rides/mine", nil, t))?["rides"] as? [[String: Any]] {
                for r in rides where ["open", "full"].contains(r["status"] as? String ?? "") {
                    _ = try? await portal("POST", "mobility/rides/\(r["id"] as! Int)/cancel", ["reason": "Test clean-up"], t)
                }
                // A started ride can't be cancelled: finish it, picking up and dropping each booking.
                for r in rides where (r["status"] as? String) == "started" {
                    for b in r["bookings"] as? [[String: Any]] ?? [] {
                        guard let id = b["id"] as? Int else { continue }
                        if (b["status"] as? String) == "confirmed",
                           let otp = (try? await portal("POST", "mobility/bookings/\(id)/otp", [:], passenger))?["otp"] as? String {
                            _ = try? await portal("POST", "mobility/bookings/\(id)/pickup", ["otp": otp], t)
                        }
                        _ = try? await portal("POST", "mobility/bookings/\(id)/drop", [:], t)
                    }
                }
            }
            if !keepPilotsOnline { _ = try? await portal("PATCH", "mobility/pilot/availability", ["online": false], t) }
        }
    }
}
