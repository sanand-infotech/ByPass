package com.urbroute.captain.support

import com.urbroute.captain.data.support.SupportCategory
import com.urbroute.captain.data.support.SupportTicket
import com.urbroute.captain.data.support.TicketDetailsFormat
import com.urbroute.captain.data.support.TripEmergency
import com.urbroute.captain.data.support.UrgentTickets
import com.urbroute.captain.data.support.VehicleChangeReason
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class UrgentTicketsTest {
    @Test
    fun breakdownWithPassengerGoesToVehicleQueueWithLocation() {
        val d = UrgentTickets.tripEmergency(
            TripEmergency.Breakdown, "  ", tripId = 42, tripLabel = "Trip UR-1002",
            passengerOnBoard = true, needsReplacement = true, lat = 37.774929, lon = -122.419416,
        )
        assertEquals(SupportCategory.Vehicle, d.category)
        assertEquals(42L, d.tripId)
        assertTrue(d.subject.startsWith("URGENT: Vehicle broke down"))
        assertEquals("trip_emergency", d.details["request"])
        assertEquals("breakdown", d.details["emergency"])
        assertEquals("true", d.details["passenger_on_board"])
        assertEquals("true", d.details["needs_replacement_vehicle"])
        assertEquals("37.77493,-122.41942", d.details["location"])
        assertTrue(d.description.contains("Vehicle broke down during Trip UR-1002."))
        assertTrue(d.description.contains("passenger is on board"))
        assertTrue(d.description.contains("https://maps.google.com/?q=37.77493,-122.41942"))
    }

    @Test
    fun medicalEmergencyGoesToTripQueueAndWorksWithoutLocation() {
        val d = UrgentTickets.tripEmergency(
            TripEmergency.Medical, "Passenger fainted", 7, "Trip 7",
            passengerOnBoard = false, needsReplacement = false, lat = null, lon = null,
        )
        assertEquals(SupportCategory.Trip, d.category)
        assertFalse(d.details.containsKey("location"))
        assertTrue(d.description.startsWith("Passenger fainted"))
        assertFalse(d.description.contains("replacement"))
    }

    @Test
    fun vehicleChangeRequest() {
        val d = UrgentTickets.vehicleChange(VehicleChangeReason.Capacity, "", "7ABC123 · Toyota Sienna")
        assertEquals(SupportCategory.Vehicle, d.category)
        assertNull(d.tripId)
        assertEquals("vehicle_change", d.details["request"])
        assertEquals("capacity", d.details["reason"])
        assertEquals("7ABC123 · Toyota Sienna", d.details["current_vehicle"])
        assertTrue(d.description.isNotBlank())
        assertEquals("7ABC123 · Toyota Sienna", UrgentTickets.vehicleLabel(" 7ABC123 ", "Toyota", "Sienna"))
        assertNull(UrgentTickets.vehicleLabel(null, " ", null))
    }

    @Test
    fun ticketDetailsShowTheNewFields() {
        val draft = UrgentTickets.tripEmergency(TripEmergency.Accident, "", 1, "Trip 1", true, false, 1.0, 2.0)
        val ticket = SupportTicket(
            id = 1, createdAt = Instant.EPOCH, lastMessageAt = Instant.EPOCH, category = draft.category,
            subject = draft.subject, description = draft.description, tripId = 1, details = draft.details,
        )
        val rows = TicketDetailsFormat.rows(ticket).toMap()
        assertEquals("Urgent help on a trip", rows["Request"])
        assertEquals("Accident", rows["What happened"])
        assertEquals("Yes", rows["Passenger on board"])
        assertEquals("Not needed", rows["Replacement vehicle"])
        assertEquals("1.00000,2.00000", rows["Location"])
    }
}
