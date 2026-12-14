package com.urbroute.captain.trips

import com.urbroute.captain.data.model.*
import org.junit.Assert.*
import org.junit.Test

class RoundTripLegsTest {
    private val home = TripAddress("1 Home St", "Town", "CA", "90001")
    private val clinic = TripAddress("9 Clinic Rd", "Town", "CA", "90002")
    private fun leg(id: Long, number: String, status: TripStatus, pick: TripAddress?, drop: TripAddress?) =
        Trip(id = id, tripNumber = number, tripType = "round", tripStatus = status, pickUpAddress = pick, dropOffAddress = drop,
            passengers = PassengerRef(5, null, null))

    @Test fun legBWaitsForLegAThenGetsItsPickup() {
        val a = leg(1, "T100A", TripStatus.Pending, home, clinic)
        val b = leg(2, "T100B", TripStatus.Pending, null, home)
        assertTrue(RoundTripLegs.waitsForOutbound(b, listOf(a, b)))
        assertFalse(RoundTripLegs.waitsForOutbound(a, listOf(a, b)))
        assertEquals(clinic, RoundTripLegs.withLinkedAddresses(listOf(a, b))[1].pickUpAddress)
        val done = a.copy(tripStatus = TripStatus.Completed)
        assertFalse(RoundTripLegs.waitsForOutbound(b, listOf(done, b)))
    }
}
