import XCTest
@testable import ByPass

/// Same cases as the Android MobilityTest, so both apps follow one set of rules.
final class MobilityTests: XCTestCase {
    private func me(_ json: String) throws -> MobilityMe {
        try JSONDecoder().decode(MobilityMe.self, from: Data(json.utf8))
    }

    func testIndianMobileMatchesThePortalRule() {
        XCTAssertEqual(IndianMobile.normalize("9876543210"), "+919876543210")
        XCTAssertEqual(IndianMobile.normalize("+91 98765 43210"), "+919876543210")
        XCTAssertEqual(IndianMobile.normalize("09876-543210"), "+919876543210")
        XCTAssertEqual(IndianMobile.normalize("919876543210"), "+919876543210")
        XCTAssertNil(IndianMobile.normalize("5876543210")) // Indian mobiles start with 6-9
        XCTAssertNil(IndianMobile.normalize("98765"))
        XCTAssertNil(IndianMobile.normalize("+1 415 555 0100"))
        XCTAssertEqual(IndianMobile.format("+919876543210"), "+91 98765 43210")
        XCTAssertEqual(IndianMobile.local("+919876543210"), "9876543210")
    }

    func testNewLoginNeedsOnboardingAndHasNoModes() throws {
        let m = try me(#"{"onboardingRequired":true,"account":null,"roles":[],"pilot":null,"organization":null,"superAdmin":false}"#)
        XCTAssertTrue(m.onboardingRequired)
        XCTAssertTrue(m.modes.isEmpty)
        XCTAssertTrue(m.addableRoles.isEmpty) // a role needs an account first
        XCTAssertNil(m.startMode(saved: nil))
    }

    func testPendingPilotStillGetsPilotModeToFinishSetup() throws {
        let m = try me(#"""
        {"onboardingRequired":false,
         "account":{"id":"7d0c8a3e-0000-4000-8000-000000000001","name":"Neha Patel","email":"neha@example.test","mobile":"+919876543210",
                    "cityId":1,"emergencyName":null,"emergencyPhone":null,"photoPath":null,"status":"active"},
         "roles":[{"role":"passenger","status":"active","suspendedReason":null},{"role":"pilot","status":"pending","suspendedReason":null}],
         "pilot":{"verification":"draft","rejectionReason":null,"quickRide":false,"parcels":false},
         "organization":null,"superAdmin":false}
        """#)
        XCTAssertEqual(m.modes, [.passenger, .pilot])
        XCTAssertTrue(m.addableRoles.isEmpty)
        XCTAssertEqual(m.startMode(saved: nil), .passenger)
        XCTAssertEqual(m.startMode(saved: .pilot), .pilot)
        XCTAssertEqual(m.startMode(saved: .organization), .passenger) // a mode this login no longer has is ignored
        XCTAssertEqual(roleStatusText(m, .pilot), "Setup not finished")
        XCTAssertNil(roleStatusText(m, .passenger))
    }

    func testSuspendedRoleAndSuspendedAccountAreHidden() throws {
        let roleSuspended = try me(#"""
        {"onboardingRequired":false,"account":{"id":"a","name":"A","status":"active"},
         "roles":[{"role":"passenger","status":"active"},{"role":"pilot","status":"suspended","suspendedReason":"Expired RC"}]}
        """#)
        XCTAssertEqual(roleSuspended.modes, [.passenger])
        XCTAssertEqual(roleSuspended.suspendedReason, "Expired RC")

        let accountSuspended = try me(#"""
        {"onboardingRequired":false,"account":{"id":"a","name":"A","status":"suspended"},
         "roles":[{"role":"passenger","status":"active"}],"organization":{"orgId":3,"userType":"driver"}}
        """#)
        XCTAssertEqual(accountSuspended.modes, [.organization]) // the office role is separate and keeps working
        XCTAssertTrue(accountSuspended.addableRoles.isEmpty)
    }

    func testOnlyOfficeDriversGetTheOfficeMode() throws {
        let driver = try me(#"{"onboardingRequired":true,"account":null,"roles":[],"organization":{"orgId":3,"userType":"driver"}}"#)
        XCTAssertEqual(driver.modes, [.organization])
        XCTAssertEqual(driver.startMode(saved: nil), .organization)

        let dispatcher = try me(#"{"onboardingRequired":true,"account":null,"roles":[],"organization":{"orgId":3,"userType":"dispatcher"}}"#)
        XCTAssertTrue(dispatcher.modes.isEmpty)
        XCTAssertNotNil(dispatcher.organization)
    }

    func testUnknownRolesFromANewerServerAreIgnored() throws {
        let m = try me(#"""
        {"onboardingRequired":false,"account":{"id":"a","name":"A","status":"active"},
         "roles":[{"role":"passenger","status":"active"},{"role":"fleet_owner","status":"active"}]}
        """#)
        XCTAssertEqual(m.modes, [.passenger])
        XCTAssertEqual(m.addableRoles, [.pilot])
    }

    func testOnboardingStepsCheckTheirOwnFields() {
        XCTAssertEqual(OnboardingRules.about(name: " N ", mobile: "9876543210", cityId: 1), "Enter your full name.")
        XCTAssertEqual(OnboardingRules.about(name: "Neha", mobile: "12345", cityId: 1), "Enter a 10-digit Indian mobile number.")
        XCTAssertEqual(OnboardingRules.about(name: "Neha", mobile: "9876543210", cityId: nil), "Choose your city.")
        XCTAssertNil(OnboardingRules.about(name: "Neha Patel", mobile: "98765 43210", cityId: 1))

        XCTAssertNil(OnboardingRules.emergency(ownMobile: "9876543210", name: "", phone: ""))
        XCTAssertEqual(OnboardingRules.emergency(ownMobile: "9876543210", name: "Priya", phone: ""), "Enter your emergency contact's number.")
        XCTAssertEqual(OnboardingRules.emergency(ownMobile: "9876543210", name: "Priya", phone: "+91 98765 43210"),
                       "Your emergency contact needs a different number from yours.")
        XCTAssertEqual(OnboardingRules.emergency(ownMobile: "9876543210", name: "", phone: "9876543211"), "Enter your emergency contact's name.")
        XCTAssertNil(OnboardingRules.emergency(ownMobile: "9876543210", name: "Priya Shah", phone: "9876543211"))

        XCTAssertEqual(OnboardingRules.roles([]), "Choose Passenger, Pilot or both.")
        let ok = OnboardingDraft(name: "Neha Patel", mobile: "9876543210", cityId: 1, emergencyName: "", emergencyPhone: "", roles: [.pilot])
        XCTAssertNil(OnboardingRules.problem(ok))
        var noRoles = ok
        noRoles.roles = []
        XCTAssertNotNil(OnboardingRules.problem(noRoles))
    }

    func testProfileChangesSendOnlyWhatChanged() throws {
        let changes = MobilityAPI.ProfileChanges(name: "Neha Rao")
        let json = try XCTUnwrap(String(data: JSONEncoder().encode(changes), encoding: .utf8))
        XCTAssertEqual(json, #"{"name":"Neha Rao"}"#)
        XCTAssertTrue(MobilityAPI.ProfileChanges().isEmpty)
    }
}
