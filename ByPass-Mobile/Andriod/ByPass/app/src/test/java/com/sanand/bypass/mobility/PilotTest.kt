package com.sanand.bypass.mobility

import com.sanand.bypass.data.mobility.DocumentKind
import com.sanand.bypass.data.mobility.MobilityMe
import com.sanand.bypass.data.mobility.PilotApplication
import com.sanand.bypass.data.mobility.PilotDetailsDraft
import com.sanand.bypass.data.mobility.PilotRules
import com.sanand.bypass.data.mobility.VehicleType
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

class PilotTest {
    private val today = LocalDate.of(2026, 12, 18)
    private val ok = PilotDetailsDraft("gj01 2020 0012345", "01/05/2030", VehicleType.Auto, "Bajaj", "RE", "Green", "gj 01 ab-1234", 3)

    @Test fun `licence and registration are normalised like the portal`() {
        assertEquals("GJ0120200012345", PilotRules.normalizeLicence(ok.licenceNumber))
        assertEquals("GJ01AB1234", PilotRules.normalizeRegistration(ok.registration))
    }

    @Test fun `dates are read as Indian day-month-year or ISO`() {
        assertEquals("2030-05-01", PilotRules.parseDate("01/05/2030"))
        assertEquals("2030-05-01", PilotRules.parseDate("1-5-2030"))
        assertEquals("2030-05-01", PilotRules.parseDate("2030-05-01"))
        assertNull(PilotRules.parseDate("31/02/2030"))
        assertNull(PilotRules.parseDate("May 2030"))
    }

    @Test fun `the form catches the common mistakes before sending`() {
        assertNull(PilotRules.problem(ok, today))
        assertEquals("Your driving licence has expired.", PilotRules.problem(ok.copy(licenceExpiry = "18/12/2026"), today))
        assertEquals("Enter the licence number as printed on your licence.", PilotRules.problem(ok.copy(licenceNumber = "GJ01"), today))
        assertEquals("Enter the registration number, like GJ01AB1234.", PilotRules.problem(ok.copy(registration = "GJ1"), today))
        assertEquals("A bike can take up to 1 passenger.", PilotRules.problem(ok.copy(type = VehicleType.Bike, seats = 2), today))
        assertEquals("Enter the vehicle colour.", PilotRules.problem(ok.copy(colour = " "), today))
    }

    @Test fun `a sent-back application shows each document's state`() {
        val app = PilotApplication.from(
            Json.parseToJsonElement(
                """{"verification":"rejected","rejectionReason":"Upload a clear RC.","canEdit":true,
                    "licenceNumber":"GJ0120200012345","licenceExpiry":"2030-05-01",
                    "vehicle":{"id":7,"type":"auto","make":"Bajaj","model":"RE","colour":"Green","registration":"GJ01AB1234","seats":3},
                    "documents":[
                      {"id":5,"kind":"vehicle_rc","status":"rejected","reviewNote":"Cut off"},
                      {"id":4,"kind":"insurance","status":"pending"},
                      {"id":3,"kind":"vehicle_rc","status":"pending"},
                      {"id":2,"kind":"photo","status":"pending"},
                      {"id":1,"kind":"driving_licence","status":"approved"},
                      {"id":9,"kind":"selfie","status":"pending"}],
                    "missing":["vehicle_rc"]}""",
            ).jsonObject,
        )
        assertTrue(app.hasDetails)
        assertEquals(VehicleType.Auto, app.vehicle?.type)
        assertEquals("rejected", app.document(DocumentKind.VehicleRc)?.status) // newest first
        assertEquals("Cut off", app.document(DocumentKind.VehicleRc)?.reviewNote)
        assertEquals(5, app.documents.size) // unknown kinds are skipped
        assertEquals(listOf(DocumentKind.VehicleRc), app.missing)
        assertFalse(app.readyToSubmit)
        assertTrue(app.copy(missing = emptyList()).readyToSubmit)
        assertFalse(app.copy(missing = emptyList(), canEdit = false).readyToSubmit)
    }

    @Test fun `a whole-account suspension reason wins over a role's`() {
        val me = MobilityMe.from(
            Json.parseToJsonElement(
                """{"onboardingRequired":false,"account":{"id":"u1","name":"R","status":"suspended","suspendedReason":"Fake documents"},
                    "roles":[{"role":"pilot","status":"suspended","suspendedReason":"Complaint"}],"pilot":null,"organization":null}""",
            ).jsonObject,
        )
        assertEquals("Fake documents", me.suspendedReason)
        assertTrue(me.modes.isEmpty())
    }
}
