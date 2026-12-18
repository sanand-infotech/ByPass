package com.sanand.bypass.mobility

import com.sanand.bypass.data.mobility.Ride
import com.sanand.bypass.data.mobility.RideQuote
import com.sanand.bypass.data.mobility.RideRules
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime

class RidesTest {
    private val now = Instant.parse("2026-12-18T10:00:00Z")

    // The shape GET /api/v1/mobility/rides/{id} returns to the pilot.
    private fun ride(status: String = "open", depart: String = "2026-12-18T10:20:00Z", startedAt: String? = null, bookings: String = BOOKINGS, myBooking: String = "null") =
        Ride.from(
            Json.parseToJsonElement(
                """{"id":7,"status":"$status","from":{"name":"Sanand Circle","lat":22.9917,"lng":72.3817},
                "to":{"name":"Iscon Cross Roads","lat":23.0258,"lng":72.5074},"departAt":"$depart","etaAt":"2026-12-18T10:46:00+00:00",
                "routeKm":17.44,"routeMin":26,"seatsTotal":2,"seatsBooked":1,"seatsLeft":1,"pricePerSeatPaise":4000,"notes":null,
                "cancelReason":null,"startedAt":${startedAt?.let { "\"$it\"" } ?: "null"},"completedAt":null,
                "pilot":{"id":"p1","name":"Vikram"},"vehicle":{"type":"auto","make":"Bajaj","model":"RE","colour":"Green","registration":"GJ01XY7788"},
                "isMine":true,"myBooking":$myBooking,"bookings":$bookings}""",
            ).jsonObject,
        )

    @Test fun `a ride from the API is read in full`() {
        val r = ride()
        assertEquals(7L, r.id)
        assertEquals("Sanand Circle", r.from.name)
        assertEquals(72.5074, r.to.lng, 0.0)
        assertEquals(Instant.parse("2026-12-18T10:46:00Z"), r.etaAt)
        assertEquals("Green Bajaj RE", r.vehicle?.description)
        assertEquals(1, r.bookings.size)
        assertEquals("Asha", r.bookings[0].passengerName)
        assertEquals("upi_qr", r.bookings[0].paymentMethod)
        assertNull(r.myBooking)
    }

    @Test fun `a quote is read`() {
        val q = RideQuote.from(Json.parseToJsonElement("""{"quoteId":"q","routeKm":17.44,"routeMin":26,"etaAt":"2026-12-18T10:46:00.000Z","capPaise":5232,"suggestedPaise":4000,"maxSeats":3}""").jsonObject)
        assertEquals(5232, q.capPaise)
        assertEquals(3, q.maxSeats)
        assertNotNull(q.etaAt)
    }

    @Test fun `money is shown in rupees`() {
        assertEquals("₹40", RideRules.money(4000))
        assertEquals("₹40.50", RideRules.money(4050))
        assertEquals("₹1,250", RideRules.money(125000))
    }

    @Test fun `prices are typed in rupees`() {
        assertEquals(4000, RideRules.parseRupees("40"))
        assertEquals(4050, RideRules.parseRupees("40.5"))
        assertEquals(4005, RideRules.parseRupees("₹ 40.05"))
        assertNull(RideRules.parseRupees("40.555"))
        assertNull(RideRules.parseRupees("abc"))
        assertNull(RideRules.parseRupees(""))
    }

    @Test fun `price must be between 10 rupees and the cap`() {
        assertEquals("Enter a price per seat.", RideRules.priceProblem(null, 5232))
        assertEquals("The lowest price is ₹10 a seat.", RideRules.priceProblem(900, 5232))
        assertEquals("The highest price for this route is ₹52.32 a seat.", RideRules.priceProblem(6000, 5232))
        assertNull(RideRules.priceProblem(5232, 5232))
    }

    @Test fun `departure is India time, 15 minutes to 30 days ahead`() {
        assertEquals(Instant.parse("2026-12-18T04:00:00Z"), RideRules.departAt(LocalDate.of(2026, 12, 18), LocalTime.of(9, 30)))
        assertNotNull(RideRules.departProblem(now.plusSeconds(10 * 60), now))
        assertNull(RideRules.departProblem(now.plusSeconds(15 * 60), now))
        assertNotNull(RideRules.departProblem(now.plusSeconds(31L * 86_400), now))
    }

    @Test fun `start opens 30 minutes before departure once someone booked`() {
        assertTrue(RideRules.canStart(ride(depart = "2026-12-18T10:30:00Z"), now))
        assertFalse(RideRules.canStart(ride(depart = "2026-12-18T10:31:00Z"), now))
        assertFalse(RideRules.canStart(ride(bookings = "[]"), now))
        assertFalse(RideRules.canStart(ride(status = "started"), now))
    }

    @Test fun `no-show is allowed 10 minutes after the start`() {
        assertFalse(RideRules.canNoShow(ride(status = "started", startedAt = "2026-12-18T09:51:00Z"), now))
        assertTrue(RideRules.canNoShow(ride(status = "started", startedAt = "2026-12-18T09:50:00Z"), now))
        assertFalse(RideRules.canNoShow(ride(status = "open"), now))
    }

    @Test fun `passenger can cancel until departure and track once started`() {
        val mine = """{"id":9,"rideId":7,"seats":1,"farePaise":4000,"paymentMethod":"cash","status":"confirmed"}"""
        assertTrue(RideRules.passengerCanCancel(ride(myBooking = mine), now))
        assertFalse(RideRules.passengerCanCancel(ride(myBooking = mine, depart = "2026-12-18T09:59:00Z"), now))
        assertFalse(RideRules.passengerCanCancel(ride(myBooking = mine, status = "started"), now))
        assertTrue(RideRules.canTrack(ride(myBooking = mine, status = "started")))
        assertFalse(RideRules.canTrack(ride(myBooking = mine.replace("confirmed", "cancelled"), status = "started")))
        assertFalse(RideRules.canTrack(ride(status = "started")))
    }

    @Test fun `days and times read naturally`() {
        val today = LocalDate.of(2026, 12, 18)
        assertEquals("Today, 3:30 PM", RideRules.whenLabel(Instant.parse("2026-12-18T10:00:00Z"), today))
        assertEquals("Tomorrow, 9:00 AM", RideRules.whenLabel(Instant.parse("2026-12-19T03:30:00Z"), today))
        assertEquals("Sun 20 Dec, 9:00 AM", RideRules.whenLabel(Instant.parse("2026-12-20T03:30:00Z"), today))
        assertEquals("26 min", RideRules.durationLabel(26))
        assertEquals("1 h", RideRules.durationLabel(60))
        assertEquals("1 h 5 min", RideRules.durationLabel(65))
    }

    private companion object {
        const val BOOKINGS = """[{"id":1,"rideId":7,"passengerId":"a","seats":1,"farePaise":4000,"paymentMethod":"upi_qr","status":"confirmed",
            "cancelledBy":null,"cancelReason":null,"pickedUpAt":null,"droppedAt":null,"createdAt":"2026-12-18T09:00:00Z","passenger":{"id":"a","name":"Asha"}}]"""
    }
}
