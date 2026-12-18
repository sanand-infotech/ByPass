package com.sanand.bypass.mobility

import com.sanand.bypass.data.mobility.Availability
import com.sanand.bypass.data.mobility.Place
import com.sanand.bypass.data.mobility.QuickEstimate
import com.sanand.bypass.data.mobility.QuickOffer
import com.sanand.bypass.data.mobility.QuickRequest
import com.sanand.bypass.data.mobility.QuickRules
import com.sanand.bypass.data.mobility.VehicleType
import com.sanand.bypass.push.MobilityPushEvent
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class QuickTest {
    private fun json(s: String) = Json.parseToJsonElement(s).jsonObject

    // The shape POST /api/v1/mobility/estimate returns.
    @Test fun parsesEstimate() {
        val e = QuickEstimate.from(
            json(
                """{"quoteId":"3f1c","expiresAt":"2026-12-18T10:05:00Z","routeKm":6.79,"routeMin":10,"polyline":null,
                "options":[{"vehicleType":"bike","farePaise":6900,"pilotsNearby":0,"etaPickupMin":0},
                {"vehicleType":"auto","farePaise":14700,"pilotsNearby":4,"etaPickupMin":3},{"vehicleType":"boat","farePaise":1}]}""",
            ),
        )
        assertEquals("3f1c", e.quoteId)
        assertEquals(2, e.options.size) // the unknown vehicle is skipped
        assertFalse(e.options[0].available)
        assertEquals(VehicleType.Auto, e.options[1].vehicleType)
        assertTrue(e.options[1].available)
    }

    private fun request(status: String, by: String? = null) = QuickRequest.from(
        json(
            """{"id":4,"kind":"ride","status":"$status","pickup":{"name":"Lal Darwaja","lat":23.0225,"lng":72.5714},
            "drop":{"name":"Usmanpura","lat":23.05,"lng":72.53},"vehicleType":"auto","estKm":6.79,"estMin":10,
            "farePaise":14700,"waitPaise":0,"totalPaise":14700,"paymentMethod":"cash","createdAt":"2026-12-18T17:19:06.452434+00:00",
            "acceptedAt":null,"arrivedAt":null,"startedAt":null,"completedAt":null,"cancelledAt":null,
            "cancelledBy":${by?.let { "\"$it\"" } ?: "null"},"cancelReason":null,"isRequester":true,"isPilot":false,
            "pilot":{"id":"p1","name":"Sim Pilot 2"},"passenger":null,
            "vehicle":{"type":"auto","make":"Bajaj","model":"RE","colour":"Green","registration":"GJ01570002"},
            "pilotPosition":{"lat":23.03,"lng":72.57,"heading":90,"updatedAt":"2026-12-18T17:19:10Z"}}""",
        ),
    )

    @Test fun parsesRequest() {
        val r = request("accepted")
        assertEquals(4L, r.id)
        assertEquals("Lal Darwaja", r.pickup.name)
        assertEquals(23.05, r.drop.lat!!, 1e-9)
        assertEquals(VehicleType.Auto, r.vehicleType)
        assertEquals(14700, r.totalPaise)
        assertEquals("Sim Pilot 2", r.pilotName)
        assertEquals("GJ01570002", r.vehicle?.registration)
        assertNotNull(r.pilotPosition)
        assertNotNull(r.createdAt)
        assertTrue(r.isOpen)
        assertTrue(r.isOnTrip)
    }

    @Test fun statusesAndWhoCanCancel() {
        assertEquals("Finding a pilot", QuickRules.passengerStatus(request("searching")))
        assertEquals("Pilot has arrived", QuickRules.passengerStatus(request("arrived_pickup")))
        assertEquals("You cancelled", QuickRules.passengerStatus(request("cancelled", "passenger")))
        assertEquals("Cancelled", QuickRules.passengerStatus(request("cancelled", "pilot")))
        assertEquals("No pilot found", QuickRules.passengerStatus(request("expired")))
        assertTrue(QuickRules.passengerCanCancel(request("searching")))
        assertTrue(QuickRules.passengerCanCancel(request("arrived_pickup")))
        assertFalse(QuickRules.passengerCanCancel(request("in_progress")))
        assertTrue(QuickRules.pilotCanCancel(request("accepted")))
        assertFalse(QuickRules.pilotCanCancel(request("in_progress")))
        assertFalse(request("completed").isOpen)
        assertFalse(request("searching").isOnTrip)
    }

    @Test fun parsesOffer() {
        val o = QuickOffer.from(
            json(
                """{"requestId":9,"kind":"ride","vehicleType":"auto","pickup":{"name":"Lal Darwaja","lat":23.0225,"lng":72.5714},
                "dropName":"Usmanpura","distanceM":1240,"estKm":6.79,"estMin":10,"farePaise":14700,"paymentMethod":"upi_qr",
                "expiresAt":"2026-12-18T10:00:20Z"}""",
            ),
        )!!
        assertEquals(9L, o.requestId)
        assertEquals("1.2 km", QuickRules.distanceLabel(o.distanceM))
        assertEquals(15, QuickRules.secondsLeft(o.expiresAt, Instant.parse("2026-12-18T10:00:05Z")))
        assertEquals(0, QuickRules.secondsLeft(o.expiresAt, Instant.parse("2026-12-18T10:01:00Z")))
        assertNull(QuickOffer.from(json("""{"kind":"ride"}""")))
    }

    @Test fun tripNeedsTwoPlacesApart() {
        val a = Place("A", null, 23.0225, 72.5714)
        val near = Place("B", null, 23.0235, 72.5714) // about 110 m
        val far = Place("C", null, 23.05, 72.53)
        assertEquals("Choose where to be picked up.", QuickRules.tripProblem(null, far))
        assertEquals("Choose where you're going.", QuickRules.tripProblem(a, null))
        assertEquals("The pickup and the drop are too close.", QuickRules.tripProblem(a, near))
        assertNull(QuickRules.tripProblem(a, far))
    }

    @Test fun labels() {
        assertEquals("850 m", QuickRules.distanceLabel(850))
        assertEquals("6.8 km", QuickRules.kmLabel(6.79))
        assertEquals("12 km", QuickRules.kmLabel(12.4))
        assertEquals("about 1 min", QuickRules.etaLabel(1))
        assertEquals("about 4 min", QuickRules.etaLabel(4))
    }

    @Test fun availabilityAndPushData() {
        assertTrue(Availability.from(json("""{"state":"on_trip","quickRide":true,"parcels":false}""")).online)
        assertFalse(Availability.from(json("""{"state":"offline"}""")).online)
        assertEquals(MobilityPushEvent("offer", 26), MobilityPushEvent.from(mapOf("type" to "offer", "request_id" to "26")))
        assertEquals(MobilityPushEvent("request", null), MobilityPushEvent.from(mapOf("type" to "Request")))
        assertNull(MobilityPushEvent.from(mapOf("tripId" to "5"))) // office-driver pushes stay with PushRouter
    }
}
