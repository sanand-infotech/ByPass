package com.sanand.bypass.mobility

import com.sanand.bypass.data.mobility.AppMode
import com.sanand.bypass.data.mobility.IndianMobile
import com.sanand.bypass.data.mobility.MobilityMe
import com.sanand.bypass.data.mobility.MobilityRole
import com.sanand.bypass.data.mobility.OnboardingDraft
import com.sanand.bypass.data.mobility.OnboardingRules
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MobilityTest {
    private fun me(json: String) = MobilityMe.from(Json.parseToJsonElement(json).jsonObject)

    private val newLogin = me("""{"onboardingRequired":true,"account":null,"roles":[],"pilot":null,"organization":null,"superAdmin":false}""")

    private val passengerAndPendingPilot = me(
        """{"onboardingRequired":false,
            "account":{"id":"u1","name":"Neha Patel","email":"neha@example.test","mobile":"+919876543210","cityId":1,
                       "emergencyName":null,"emergencyPhone":null,"photoPath":null,"status":"active"},
            "roles":[{"role":"passenger","status":"active","suspendedReason":null},
                     {"role":"pilot","status":"pending","suspendedReason":null}],
            "pilot":{"verification":"draft","rejectionReason":null,"quickRide":false,"parcels":false},
            "organization":null,"superAdmin":false}""",
    )

    @Test
    fun indianMobileMatchesThePortalRule() {
        assertEquals("+919876543210", IndianMobile.normalize("9876543210"))
        assertEquals("+919876543210", IndianMobile.normalize("+91 98765 43210"))
        assertEquals("+919876543210", IndianMobile.normalize("09876-543210"))
        assertEquals("+919876543210", IndianMobile.normalize("919876543210"))
        assertNull(IndianMobile.normalize("5876543210")) // Indian mobiles start with 6-9
        assertNull(IndianMobile.normalize("98765"))
        assertNull(IndianMobile.normalize("+1 415 555 0100"))
        assertEquals("+91 98765 43210", IndianMobile.format("+919876543210"))
    }

    @Test
    fun newLoginNeedsOnboardingAndHasNoModes() {
        assertTrue(newLogin.onboardingRequired)
        assertTrue(newLogin.modes.isEmpty())
        assertTrue(newLogin.addableRoles.isEmpty()) // a role needs an account first
        assertNull(newLogin.startMode(null))
    }

    @Test
    fun pendingPilotStillGetsPilotModeToFinishSetup() {
        val m = passengerAndPendingPilot
        assertEquals(listOf(AppMode.Passenger, AppMode.Pilot), m.modes)
        assertTrue(m.addableRoles.isEmpty())
        assertEquals(AppMode.Passenger, m.startMode(null))
        assertEquals(AppMode.Pilot, m.startMode(AppMode.Pilot))
        // A saved mode this login no longer has is ignored.
        assertEquals(AppMode.Passenger, m.startMode(AppMode.Organization))
        assertEquals("draft", m.pilot?.verification)
    }

    @Test
    fun suspendedRoleAndSuspendedAccountAreHidden() {
        val roleSuspended = me(
            """{"onboardingRequired":false,"account":{"id":"u1","name":"A","status":"active"},
                "roles":[{"role":"passenger","status":"active"},{"role":"pilot","status":"suspended","suspendedReason":"Expired RC"}],
                "organization":null}""",
        )
        assertEquals(listOf(AppMode.Passenger), roleSuspended.modes)
        assertEquals("Expired RC", roleSuspended.suspendedReason)

        val accountSuspended = me(
            """{"onboardingRequired":false,"account":{"id":"u1","name":"A","status":"suspended"},
                "roles":[{"role":"passenger","status":"active"}],"organization":{"orgId":3,"userType":"driver"}}""",
        )
        // The office role is separate and keeps working.
        assertEquals(listOf(AppMode.Organization), accountSuspended.modes)
        assertTrue(accountSuspended.addableRoles.isEmpty())
    }

    @Test
    fun onlyOfficeDriversGetTheOfficeMode() {
        val driver = me("""{"onboardingRequired":true,"account":null,"roles":[],"organization":{"orgId":3,"userType":"driver"}}""")
        assertEquals(listOf(AppMode.Organization), driver.modes)
        assertEquals(AppMode.Organization, driver.startMode(null))

        val dispatcher = me("""{"onboardingRequired":true,"account":null,"roles":[],"organization":{"orgId":3,"userType":"dispatcher"}}""")
        assertTrue(dispatcher.modes.isEmpty())
        assertNotNull(dispatcher.organization)
    }

    @Test
    fun unknownRolesFromANewerServerAreIgnored() {
        val m = me("""{"onboardingRequired":false,"account":{"id":"u1","name":"A","status":"active"},
                       "roles":[{"role":"passenger","status":"active"},{"role":"fleet_owner","status":"active"}]}""")
        assertEquals(listOf(AppMode.Passenger), m.modes)
        assertEquals(listOf(MobilityRole.Pilot), m.addableRoles)
    }

    @Test
    fun onboardingStepsCheckTheirOwnFields() {
        assertEquals("Enter your full name.", OnboardingRules.about(" N ", "9876543210", 1))
        assertEquals("Enter a 10-digit Indian mobile number.", OnboardingRules.about("Neha", "12345", 1))
        assertEquals("Choose your city.", OnboardingRules.about("Neha", "9876543210", null))
        assertNull(OnboardingRules.about("Neha Patel", "98765 43210", 1))

        // Emergency contact is optional, but must be complete and not the person's own number.
        assertNull(OnboardingRules.emergency("9876543210", "", ""))
        assertEquals("Enter your emergency contact's number.", OnboardingRules.emergency("9876543210", "Priya", ""))
        assertEquals(
            "Your emergency contact needs a different number from yours.",
            OnboardingRules.emergency("9876543210", "Priya", "+91 98765 43210"),
        )
        assertEquals("Enter your emergency contact's name.", OnboardingRules.emergency("9876543210", "", "9876543211"))
        assertNull(OnboardingRules.emergency("9876543210", "Priya Shah", "9876543211"))

        assertEquals("Choose Passenger, Pilot or both.", OnboardingRules.roles(emptySet()))
        val ok = OnboardingDraft("Neha Patel", "9876543210", 1, null, null, setOf(MobilityRole.Pilot))
        assertNull(OnboardingRules.problem(ok))
        assertFalse(OnboardingRules.problem(ok.copy(roles = emptySet())) == null)
    }
}
