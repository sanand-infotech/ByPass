import Foundation
import Testing
@testable import UrbanCaptain

// Cases ported from the Android unit tests (Andriod/Captain/app/src/test): PasswordResetTest, NoShowTest,
// TripTimesTest, VehiclePaperworkContextTest, AccountDeletionTest and SocialSignInTest.

private struct MessageError: LocalizedError {
    let text: String
    init(_ text: String) { self.text = text }
    var errorDescription: String? { text }
}

// MARK: - Forgot password

struct PasswordResetTests {
    @Test func endpointPath() {
        #expect(PasswordReset.endpoint == "drivers/password-reset")
    }

    @Test func emailIsNormalisedAndChecked() {
        #expect(PasswordReset.normalizeEmail("  Driver@Example.COM ") == "driver@example.com")
        #expect(PasswordReset.isValidEmail(" driver@example.com "))
        #expect(!PasswordReset.isValidEmail("driver@"))
        #expect(!PasswordReset.isValidEmail("not an email"))
        #expect(!PasswordReset.isValidEmail(""))
    }

    @Test func codeKeepsDigitsOnly() {
        #expect(PasswordReset.cleanCode("123 456") == "123456")
        #expect(PasswordReset.cleanCode("12-34-56") == "123456")
        #expect(PasswordReset.isValidCode("123456"))
        #expect(PasswordReset.isValidCode("1234567890"))
        #expect(!PasswordReset.isValidCode("12345"))
        #expect(PasswordReset.cleanCode("123456789012").count == 10)
    }

    @Test func newPasswordRules() {
        #expect(PasswordReset.passwordProblem("new-pass-1", confirm: "new-pass-1") == nil)
        #expect(PasswordReset.passwordProblem("abc", confirm: "abc") == "Use at least 6 characters.")
        let long = String(repeating: "x", count: 31)
        #expect(PasswordReset.passwordProblem(long, confirm: long) == "Use 30 characters or fewer.")
        #expect(PasswordReset.passwordProblem("new-pass-1", confirm: "new-pass-2") == "The passwords don't match.")
    }

    @Test func sendErrorsForTheDriver() {
        #expect(PasswordReset.sendErrorMessage(PortalAPIError(status: 404, code: "no_account", message: "x")).contains("no driver account"))
        #expect(PasswordReset.sendErrorMessage(PortalAPIError(status: 429, code: "rate_limited", message: "x")).contains("Wait a minute"))
        #expect(PasswordReset.sendErrorMessage(PortalAPIError(status: 400, code: "invalid_payload", message: "x")) == "Enter a valid email address.")
        #expect(PasswordReset.sendErrorMessage(URLError(.notConnectedToInternet)).contains("No internet"))
        #expect(PasswordReset.sendErrorMessage(PortalAPIError(status: 502, code: "failed", message: "x")).contains("couldn't send"))
    }

    @Test func verifyAndUpdateErrors() {
        #expect(PasswordReset.verifyErrorMessage(MessageError("Token has expired or is invalid")).contains("isn't right"))
        #expect(PasswordReset.verifyErrorMessage(MessageError("Unable to resolve host")).contains("No internet"))
        #expect(PasswordReset.verifyErrorMessage(URLError(.timedOut)).contains("No internet"))
        #expect(PasswordReset.verifyErrorMessage(MessageError("For security purposes, you can only request this after 30 seconds")).contains("Too many attempts"))
        #expect(PasswordReset.updateErrorMessage(MessageError("New password should be different from the old password.")).contains("different"))
        #expect(PasswordReset.updateErrorMessage(MessageError("Password is too weak")) == "Choose a stronger password.")
        #expect(PasswordReset.updateErrorMessage(MessageError("boom")).contains("couldn't save"))
    }
}

// MARK: - No-show

struct NoShowTests {
    @Test func endpointPath() {
        #expect(NoShowResult.endpoint(tripId: 42) == "trips/42/no-show")
    }

    @Test func readsWhetherTheReturnLegWasCancelled() throws {
        func decode(_ json: String) throws -> NoShowResult.Response {
            try JSONDecoder().decode(NoShowResult.Response.self, from: Data(json.utf8))
        }
        #expect(NoShowResult.returnCancelled(try decode(#"{"tripId":42,"tripStatus":"cancelled","noShow":true,"returnCancelled":true}"#)))
        #expect(!NoShowResult.returnCancelled(try decode(#"{"tripId":42,"tripStatus":"cancelled","noShow":true,"returnCancelled":false}"#)))
        #expect(!NoShowResult.returnCancelled(nil))
        #expect(!NoShowResult.returnCancelled(try decode(#"{"tripId":42}"#)))
    }

    @Test func noteIsLeftOutWhenEmpty() throws {
        func json(_ note: String?) throws -> String {
            String(decoding: try JSONEncoder().encode(NoShowResult.Body(note: note)), as: UTF8.self)
        }
        #expect(try json(nil) == "{}")
        #expect(try json("   ") == "{}")
        #expect(try json(" Waited 10 min ") == #"{"note":"Waited 10 min"}"#)
        #expect(NoShowResult.Body(note: String(repeating: "x", count: 900)).note?.count == 500)
    }

    @Test func errorMessagesForTheDriver() {
        let alreadyDone = NoShowResult.errorMessage(PortalAPIError(status: 409, code: "invalid_state", message: "This trip is already cancelled."))
        #expect(alreadyDone.contains("already cancelled or completed"))
        #expect(NoShowResult.errorMessage(PortalAPIError(status: 403, code: "forbidden", message: "x")).contains("no longer assigned"))
        #expect(NoShowResult.errorMessage(PortalAPIError(status: 404, code: "not_found", message: "x")).contains("could not be found"))
        #expect(NoShowResult.errorMessage(URLError(.notConnectedToInternet)).contains("Check your connection"))
        #expect(NoShowResult.errorMessage(PortalAPIError(status: 500, code: nil, message: "boom")).contains("Check your connection"))
    }
}

// MARK: - Trip times

struct TripTimesTests {
    private func trip(
        type: String = "one",
        pickup: String? = nil,
        appointment: String? = nil,
        returnPickup: String? = nil,
        returnAppointment: String? = nil
    ) -> Trip {
        Trip(
            id: 1, tripStatus: .pending, tripType: type,
            pickUpAddress: nil, dropOffAddress: nil, pickupComment: nil, dropOffComment: nil,
            destinationName: nil, wheelChair: nil, orderIndex: nil,
            tripDate: nil, appointmentDate: nil, tripTimeOnly: pickup, appointmentTimeOnly: appointment,
            returnTripDate: nil, returnTripTimeOnly: returnPickup, returnAppointmentTimeOnly: returnAppointment,
            uniqueTripNumber: nil, passengers: nil
        )
    }

    @Test func willCallWhenThereIsNoUsablePickupTime() {
        #expect(Trip.isWillCall(nil))
        #expect(Trip.isWillCall(""))
        #expect(Trip.isWillCall("  "))
        #expect(Trip.isWillCall("null"))
        #expect(Trip.isWillCall("25:00:00"))
        #expect(Trip.isWillCall("09"))
        #expect(!Trip.isWillCall("09:15:00"))
        #expect(!Trip.isWillCall("00:00"))
        #expect(Trip.clockOrWillCall(nil) == "Will call")
        #expect(Trip.clockOrWillCall("09:15:00") == Trip.clock("09:15:00"))
    }

    @Test func pickupIsTripTimeNotTheAppointment() {
        let t = trip(pickup: "09:15:00", appointment: "10:00:00")
        #expect(t.pickupTimeText == Trip.clock("09:15:00"))
        #expect(t.appointmentTimeText == Trip.clock("10:00:00"))
    }

    @Test func pickupWithoutTimeIsWillCallEvenWithAnAppointment() {
        let t = trip(appointment: "10:00:00")
        #expect(t.pickupTimeText == "Will call")
        #expect(t.appointmentTimeText == Trip.clock("10:00:00"))
    }

    @Test func noAppointmentTextWhenMissing() {
        #expect(trip(pickup: "09:15:00").appointmentTimeText == nil)
    }

    @Test func roundTripAlwaysHasAReturnPickup() {
        let willCall = trip(type: "round", pickup: "09:15:00")
        #expect(willCall.returnPickupTimeText == "Will call")
        #expect(willCall.returnAppointmentTimeText == nil)

        let timed = trip(type: "Round", pickup: "09:15:00", returnPickup: "14:30:00", returnAppointment: "14:00:00")
        #expect(timed.returnPickupTimeText == Trip.clock("14:30:00"))
        #expect(timed.returnAppointmentTimeText == Trip.clock("14:00:00"))
    }

    @Test func oneWayTripHasNoReturnTimes() {
        let t = trip(pickup: "09:15:00", returnPickup: "14:30:00", returnAppointment: "14:00:00")
        #expect(t.returnPickupTimeText == nil)
        #expect(t.returnAppointmentTimeText == nil)
    }
}

// MARK: - Vehicle paperwork

struct VehiclePaperworkContextTests {
    private let van = DBVehicle(id: 1, licensePlate: "VAN-1", make: "Ford", model: "Transit", vin: nil, year: "2022")
    private let sedan = DBVehicle(id: 2, licensePlate: "CAR-2", make: "Toyota", model: "Camry", vin: nil, name: "Unit 2")
    private let papers = VehicleDetails(registrationNumber: "VAN-1", engineNumber: "E1", model: "Transit", insurancePolicyNumber: "P1")

    @Test func labelUsesNameElseYearMakeModelThenPlate() {
        #expect(VehiclePaperworkContext.label(van) == "2022 Ford Transit · VAN-1")
        #expect(VehiclePaperworkContext.label(sedan) == "Unit 2 · CAR-2")
        #expect(VehiclePaperworkContext.label(DBVehicle(id: 9, licensePlate: nil, make: nil, model: "null", vin: nil)) == "Vehicle #9")
    }

    @Test func noVehicleAssigned() {
        let context = VehiclePaperworkContext(assigned: [], snapshot: DriverDocumentsSnapshot(), myDriverId: 11)
        #expect(context.noVehicleAssigned)
        #expect(context.vehicleLabel == nil)
        #expect(!context.fromEarlierDriver)
    }

    @Test func picksTheVehicleThePaperworkBelongsTo() {
        let snapshot = DriverDocumentsSnapshot(vehicle: papers, vehicleReview: .submitted, vehicleId: 2, vehicleProvidedByDriverId: 11)
        let context = VehiclePaperworkContext(assigned: [van, sedan], snapshot: snapshot, myDriverId: 11)
        #expect(context.vehicleLabel == "Unit 2 · CAR-2")
        #expect(!context.fromEarlierDriver)
    }

    @Test func paperworkFromAnEarlierDriverOfTheVehicle() {
        let snapshot = DriverDocumentsSnapshot(vehicle: papers, vehicleReview: .verified, vehicleId: 1, vehicleProvidedByDriverId: 12)
        let context = VehiclePaperworkContext(assigned: [van], snapshot: snapshot, myDriverId: 11)
        #expect(context.vehicleLabel == "2022 Ford Transit · VAN-1")
        #expect(context.fromEarlierDriver)
    }

    /// Android has no "rejected" review; on iOS papers that are missing do not count as on file.
    @Test func papersNotOnFileFromAnotherDriverDoNotCount() {
        let snapshot = DriverDocumentsSnapshot(vehicle: papers, vehicleReview: .missing, vehicleId: 1, vehicleProvidedByDriverId: 12)
        #expect(!VehiclePaperworkContext(assigned: [van], snapshot: snapshot, myDriverId: 11).fromEarlierDriver)
    }
}

// MARK: - Account deletion

struct AccountDeletionTests {
    @Test func draftCarriesTheRequest() {
        let draft = AccountDeletion.draft(reason: "  Leaving the company  ", name: "Alex Driver", email: "alex@example.com")
        #expect(draft.category == .other)
        #expect(draft.subject == "Delete my account")
        #expect(draft.details == ["request": "account_deletion"])
        #expect(draft.description.hasPrefix("Please delete my driver account"))
        #expect(draft.description.contains("Name: Alex Driver"))
        #expect(draft.description.contains("Email: alex@example.com"))
        #expect(draft.description.hasSuffix("Reason: Leaving the company"))
        #expect(draft.tripId == nil)
    }

    @Test func emptyReasonIsLeftOut() {
        let draft = AccountDeletion.draft(reason: "   ", name: nil, email: nil)
        #expect(!draft.description.contains("Reason"))
        #expect(!draft.description.contains("Name"))
    }

    @Test func longReasonIsCut() {
        let draft = AccountDeletion.draft(reason: String(repeating: "x", count: 5000), name: nil, email: nil)
        #expect(draft.description.count < 1100)
    }

    private func ticket(_ id: Int64, _ status: TicketStatus, deletion: Bool, at seconds: TimeInterval) -> SupportTicket {
        SupportTicket(
            id: id, createdAt: Date(timeIntervalSince1970: seconds), lastMessageAt: Date(timeIntervalSince1970: seconds),
            category: .other, subject: "s", description: "d", tripId: nil, passengerId: nil,
            details: deletion ? ["request": "account_deletion"] : [:], status: status,
            closedBy: nil, closedAt: nil, resolutionNote: nil
        )
    }

    @Test func pendingPicksTheNewestOpenRequest() {
        let tickets = [
            ticket(1, .closed, deletion: true, at: 300),
            ticket(2, .open, deletion: false, at: 400),
            ticket(3, .answered, deletion: true, at: 200),
            ticket(4, .open, deletion: true, at: 100),
        ]
        #expect(AccountDeletion.pending(in: tickets)?.id == 3)
        #expect(AccountDeletion.pending(in: tickets.filter { $0.id != 3 && $0.id != 4 }) == nil)
    }

    @Test func ticketDetailsNameTheRequest() {
        let rows = TicketDetailsFormat.rows(for: ticket(9, .open, deletion: true, at: 1))
        #expect(rows.first?.0 == "Request")
        #expect(rows.first?.1 == "Delete my account")
    }
}

// MARK: - Sign in with Apple / Google

struct SocialSignInTests {
    @Test func nonceHashIsSha256Hex() {
        // FIPS 180-2 test vector.
        #expect(SocialSignIn.hash("abc") == "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
    }

    @Test func noncesAreRandomHex() {
        let a = SocialSignIn.newNonce()
        let b = SocialSignIn.newNonce()
        #expect(a.count == 64)
        #expect(a.allSatisfy { "0123456789abcdef".contains($0) })
        #expect(a != b)
    }

    @Test func closingTheSheetSaysNothing() {
        let appleCancel = NSError(domain: "com.apple.AuthenticationServices.AuthorizationError", code: 1001)
        let webCancel = NSError(domain: "com.apple.AuthenticationServices.WebAuthenticationSession", code: 1)
        #expect(SocialSignIn.failureMessage(.apple, error: appleCancel) == nil)
        #expect(SocialSignIn.failureMessage(.google, error: webCancel) == nil)
        #expect(SocialSignIn.failureMessage(.google, error: GoogleOAuth.CallbackError.denied("access_denied")) == nil)
    }

    @Test func failuresAreExplained() {
        #expect(SocialSignIn.failureMessage(.google, error: MessageError("No credentials available"))?.hasPrefix("No Google account") == true)
        #expect(SocialSignIn.failureMessage(.google, error: MessageError("Unable to resolve host \"example.supabase.co\""))
            == "No internet connection. Please try again.")
        #expect(SocialSignIn.failureMessage(.apple, error: MessageError("Unsupported provider: provider is not enabled"))
            == "Apple sign-in isn't available yet. Sign in with your email and password.")
        #expect(SocialSignIn.failureMessage(.google, error: MessageError("boom"))
            == "Google sign-in didn't work. Please try again, or sign in with email.")
    }

    @Test func unlinkedAccountNamesTheProvider() {
        #expect(SocialSignIn.notLinkedMessage(.apple).hasPrefix("This Apple account isn't linked to a driver."))
    }

    @Test func googleRequestUsesTheReversedClientIdAndPKCE() throws {
        let google = GoogleOAuth(clientID: "123-abc.apps.googleusercontent.com")
        #expect(google.callbackScheme == "com.googleusercontent.apps.123-abc")
        let request = google.authorizationRequest(hashedNonce: "hashed")
        let items = URLComponents(url: request.url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        func value(_ name: String) -> String? { items.first { $0.name == name }?.value }
        #expect(value("nonce") == "hashed")
        #expect(value("redirect_uri") == "com.googleusercontent.apps.123-abc:/oauth2redirect")
        #expect(value("code_challenge") == GoogleOAuth.codeChallenge(for: request.codeVerifier))
        #expect((43...128).contains(request.codeVerifier.count))

        let ok = URL(string: "com.googleusercontent.apps.123-abc:/oauth2redirect?state=\(request.state)&code=4/abc")!
        #expect(try GoogleOAuth.code(from: ok, expectedState: request.state) == "4/abc")
        let wrongState = URL(string: "com.googleusercontent.apps.123-abc:/oauth2redirect?state=other&code=4/abc")!
        #expect(throws: GoogleOAuth.CallbackError.invalid) { try GoogleOAuth.code(from: wrongState, expectedState: request.state) }
    }

    /// Base64url (no padding) SHA-256, checked against Python's hashlib/base64 for the same verifier.
    @Test func codeChallengeIsBase64urlSha256() {
        #expect(GoogleOAuth.codeChallenge(for: "dBjftJeZ4CVP-mpdfdFaRJ2ULd8SNfE8Rh7dMemp6Cc") == "scjmMyzbBSyfP1Zs_SS5DDqQobUdKJcBkfq_1BPbJ7w")
    }
}

// MARK: - Open trips through the portal

struct OpenTripsPortalTests {
    @Test func paths() {
        #expect(LiveOpenTripsBackend.cancelPath(tripId: 42) == "trips/42/cancel")
        #expect(LiveOpenTripsBackend.claimPath(tripId: 42) == "trips/42/claim")
    }

    @Test func declineReleasesTheTripToThePool() throws {
        let body = try JSONEncoder().encode(LiveOpenTripsBackend.DeclineBody(reason: "Road Blocked", releaseToPool: true))
        let object = try JSONSerialization.jsonObject(with: body) as? [String: Any]
        #expect(object?["reason"] as? String == "Road Blocked")
        #expect(object?["releaseToPool"] as? Bool == true)
    }

    @Test func claimConflictMeansAnotherDriverTookIt() {
        let taken = LiveOpenTripsBackend.acceptError(PortalAPIError(status: 409, code: "already_assigned", message: "x"))
        #expect((taken as? OpenTripError) == .alreadyTaken)
        let forbidden = LiveOpenTripsBackend.acceptError(PortalAPIError(status: 403, code: "forbidden", message: "x"))
        #expect((forbidden as? OpenTripError) == .notAllowed)
        let other = LiveOpenTripsBackend.acceptError(PortalAPIError(status: 500, code: nil, message: "x"))
        #expect(other is PortalAPIError)
    }

    @Test func readsThePortalListWithItsTrip() throws {
        let json = #"""
        {"items":[
          {"id":5,"created_at":"2026-12-13T10:00:00+00:00","cancelled_by":12,"reason":"Road Blocked","trip_id":42,
           "trip":{"id":42,"trip_status":"cancelled","trip_type":"one","trip_time_only":"09:15:00"}},
          {"id":"broken"}
        ]}
        """#
        let page = try JSONDecoder().decode(LiveOpenTripsBackend.DeclinedTripsPage.self, from: Data(json.utf8))
        #expect(page.items.count == 1)
        #expect(page.items.first?.tripId == 42)
        #expect(page.items.first?.trip?.id == 42)
        #expect(page.items.first?.trip?.pickupTimeText == Trip.clock("09:15:00"))
    }
}

// MARK: - Demo state

struct DemoModeTests {
    @Test func sampleAndLiveSessionsAreKeyedApart() {
        #expect(DemoMode.sessionKey(userId: 1, sample: true) == "sample-1")
        #expect(DemoMode.sessionKey(userId: 1, sample: false) == "live-1")
        #expect(DemoMode.sessionKey(userId: 1, sample: true) != DemoMode.sessionKey(userId: 1, sample: false))
    }
}
