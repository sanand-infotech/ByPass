package com.urbroute.captain.trips

import com.urbroute.captain.data.model.Trip
import com.urbroute.captain.data.model.TripStatus
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Pickup, appointment and will-call times, shown the way the portal shows them. */
class TripTimesTest {
    private fun trip(
        type: String = "one",
        pickup: String? = null,
        appointment: String? = null,
        returnPickup: String? = null,
        returnAppointment: String? = null,
    ) = Trip(
        id = 1, tripStatus = TripStatus.Pending, tripType = type,
        tripTimeOnly = pickup, appointmentTimeOnly = appointment,
        returnTripTimeOnly = returnPickup, returnAppointmentTimeOnly = returnAppointment,
    )

    @Test
    fun willCallWhenThereIsNoUsablePickupTime() {
        assertTrue(Trip.isWillCall(null))
        assertTrue(Trip.isWillCall(""))
        assertTrue(Trip.isWillCall("  "))
        assertTrue(Trip.isWillCall("null"))
        assertTrue(Trip.isWillCall("25:00:00"))
        assertTrue(Trip.isWillCall("09"))
        assertFalse(Trip.isWillCall("09:15:00"))
        assertFalse(Trip.isWillCall("00:00"))
        assertEquals("Will call", Trip.clockOrWillCall(null))
        assertEquals(Trip.clock("09:15:00"), Trip.clockOrWillCall("09:15:00"))
    }

    @Test
    fun pickupIsTripTimeNotTheAppointment() {
        val t = trip(pickup = "09:15:00", appointment = "10:00:00")
        assertEquals(Trip.clock("09:15:00"), t.pickupTimeText)
        assertEquals(Trip.clock("10:00:00"), t.appointmentTimeText)
    }

    @Test
    fun pickupWithoutTimeIsWillCallEvenWithAnAppointment() {
        val t = trip(appointment = "10:00:00")
        assertEquals("Will call", t.pickupTimeText)
        assertEquals(Trip.clock("10:00:00"), t.appointmentTimeText)
    }

    @Test
    fun noAppointmentTextWhenMissing() {
        assertNull(trip(pickup = "09:15:00").appointmentTimeText)
    }

    @Test
    fun roundTripAlwaysHasAReturnPickup() {
        val willCall = trip(type = "round", pickup = "09:15:00")
        assertEquals("Will call", willCall.returnPickupTimeText)
        assertNull(willCall.returnAppointmentTimeText)

        val timed = trip(type = "Round", pickup = "09:15:00", returnPickup = "14:30:00", returnAppointment = "14:00:00")
        assertEquals(Trip.clock("14:30:00"), timed.returnPickupTimeText)
        assertEquals(Trip.clock("14:00:00"), timed.returnAppointmentTimeText)
    }

    @Test
    fun oneWayTripHasNoReturnTimes() {
        val t = trip(pickup = "09:15:00", returnPickup = "14:30:00", returnAppointment = "14:00:00")
        assertNull(t.returnPickupTimeText)
        assertNull(t.returnAppointmentTimeText)
    }
}
