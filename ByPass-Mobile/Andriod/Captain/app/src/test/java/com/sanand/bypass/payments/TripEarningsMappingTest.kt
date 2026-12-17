package com.sanand.bypass.payments

import com.sanand.bypass.data.model.Trip
import com.sanand.bypass.data.model.TripStatus
import com.sanand.bypass.data.payments.ConfirmedRunItem
import com.sanand.bypass.data.payments.PaymentDates
import com.sanand.bypass.data.payments.PaymentDistanceSource
import com.sanand.bypass.data.payments.PaymentDistanceUnit
import com.sanand.bypass.data.payments.PaymentProfile
import com.sanand.bypass.data.payments.PaymentProfileScope
import com.sanand.bypass.data.payments.PaymentRoundMode
import com.sanand.bypass.data.payments.PaymentTripMapper
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.LocalDate

private fun decodeTrip(json: String): Trip = Trip.from(Json.parseToJsonElement(json).jsonObject)

private fun rows(json: String): List<JsonObject> = Json.parseToJsonElement(json).jsonArray.map { it.jsonObject }

class TripDecodingTest {
    @Test fun decodesPaymentFields() {
        val trip = decodeTrip(
            """{"id": 6, "driver_id": "7", "space_type": "wch", "extra_passengers": [{"name": "A"}, {"name": "B"}],
             "return_appointment_date": "2026-03-11", "trip_date": "2026-03-11", "trip_type": "round"}""",
        )
        assertEquals(7L, trip.driverId)
        assertEquals("wch", trip.spaceType)
        assertEquals(2, trip.extraPassengerCount)
        assertEquals("2026-03-11", trip.returnAppointmentDate)
    }

    @Test fun extraPassengersAsNumberOrString() {
        assertEquals(3, decodeTrip("""{"id": 1, "extra_passengers": 3}""").extraPassengerCount)
        assertEquals(2, decodeTrip("""{"id": 1, "extra_passengers": " 2 "}""").extraPassengerCount)
        assertNull(decodeTrip("""{"id": 1, "extra_passengers": null}""").extraPassengerCount)
        assertNull(decodeTrip("""{"id": 1}""").extraPassengerCount)
        assertEquals(0, decodeTrip("""{"id": 1, "extra_passengers": {"x": 1}}""").extraPassengerCount)
    }

    @Test fun badValuesNeverDropTheTrip() {
        val trip = decodeTrip(
            """{"id": 9, "driver_id": {"oops": true}, "space_type": 5, "extra_passengers": "many",
             "return_appointment_date": false, "trip_status": "cancelled"}""",
        )
        assertEquals(9L, trip.id)
        assertNull(trip.driverId)
        assertEquals(0, trip.extraPassengerCount)
        assertEquals(TripStatus.Cancelled, trip.tripStatus)
    }

    @Test fun fractionalDriverIdIsTruncatedLikeDart() {
        assertEquals(7L, decodeTrip("""{"id": 1, "driver_id": 7.0}""").driverId)
        assertNull(decodeTrip("""{"id": 1, "driver_id": "7.5"}""").driverId)
        assertNull(decodeTrip("""{"id": 1, "driver_id": true}""").driverId)
    }
}

class TripMapperTest {
    private val mapper = PaymentTripMapper()

    @Test fun needsDriverAndDate() {
        assertNull(mapper.input(decodeTrip("""{"id": 1, "trip_date": "2026-03-11"}"""), 3))
        assertNull(mapper.input(decodeTrip("""{"id": 1, "driver_id": 7}"""), 3))
    }

    @Test fun mapsBothLegsOfARoundTrip() {
        val trip = decodeTrip(
            """{"id": 6, "driver_id": 7, "trip_date": "2026-03-11", "trip_type": "round", "trip_status": "completed",
             "appointment_time_only": "09:00:00", "return_appointment_time_only": "11:00",
             "return_appointment_date": "2026-03-11", "wheel_chair": true, "extra_passengers": [1],
             "mileage": {"pickup": {"miles": 6.8, "miles_covered": "7.3"}, "return": {"miles": 6.8, "miles_covered": 6.5}},
             "actual_time": {"pickup": {"pickup": "2026-03-11T09:10:00.000", "drop": "2026-03-11T09:40:00.000"},
                             "return": {"pickup": "2026-03-11T11:05:00", "drop": "2026-03-11T11:30:00"}}}""",
        )
        val input = assertNotNullAndGet(mapper.input(trip, 3))
        assertTrue(input.tripId == 6L && input.driverId == 7L && input.vehicleId == 3L)
        assertTrue(input.isRoundTrip && input.legs.size == 2)
        same(13.8, input.distance(PaymentDistanceSource.MilesCovered))
        same(6.8, input.distance(PaymentDistanceSource.PlannedMiles))
        same(55.0, input.loadedMinutes)
        same(15.0, input.lateMinutes)
        assertTrue(input.isAccessible && input.hasExtraPassengers)
        assertFalse(input.cancelled)
        assertEquals(local(2026, 3, 11, 9, 0), input.outbound.scheduledPickup)
        assertEquals(9 * 60 + 10, input.pickupMinutesOfDay)
    }

    @Test fun oneWayTripHasNoReturnLeg() {
        val trip = decodeTrip(
            """{"id": 5, "driver_id": 7, "trip_date": "2026-03-11T00:00:00+00:00", "trip_type": "one", "trip_status": "cancelled",
             "mileage": {"pickup": {"miles_covered": 4}, "return": {"miles_covered": 9}}}""",
        )
        val input = assertNotNullAndGet(mapper.input(trip, null))
        assertNull(input.inbound)
        same(4.0, input.distance(PaymentDistanceSource.MilesCovered))
        assertTrue(input.cancelled)
        assertEquals(LocalDate.of(2026, 3, 11), input.tripDate)
    }

    @Test fun zonedTimestampsReadTheirClockInUtcLikeDart() {
        val zoned = PaymentDates.tryParse("2026-03-11T23:30:00Z")
        assertEquals(true, zoned?.isUtc)
        assertEquals(Instant.ofEpochSecond(1_773_271_800), zoned?.instant)
        val offset = PaymentDates.tryParse("2026-03-11T23:30:00+02:00")
        assertEquals(Instant.ofEpochSecond(1_773_271_800 - 7200), offset?.instant)
        assertEquals(false, PaymentDates.tryParse("2026-03-11T23:30:00")?.isUtc)
        assertNull(PaymentDates.tryParse("not a date"))
    }

    private fun <T> assertNotNullAndGet(value: T?): T {
        assertNotNull(value)
        return value!!
    }
}

class PaymentJsonTest {
    @Test fun profileFromJsonToleratesStringsAndNulls() {
        val row = rows(
            """[{"id": 4, "org_id": 1, "name": "Night shift", "scope": "Vehicle", "vehicle_id": "3", "driver_id": null,
              "base_fare": "25.00", "included_distance": 5, "per_unit_rate": "2.1", "minimum_fare": null,
              "is_active": "t", "night_start": "22:00:00", "round_mode": "UP", "round_increment": "0.5",
              "effective_from": "2026-01-01", "distance_unit": "km", "distance_source": "miles"}]""",
        )[0]
        val profile = PaymentProfile.from(row)
        assertTrue(profile.id == 4L && profile.orgId == 1L)
        assertTrue(profile.scope == PaymentProfileScope.Vehicle && profile.vehicleId == 3L && profile.driverId == null)
        assertTrue(profile.baseFare == 25.0 && profile.includedDistance == 5.0 && profile.perUnitRate == 2.1)
        same(0.0, profile.minimumFare)
        assertTrue(profile.isActive)
        assertTrue(profile.nightStartMinutes == 22 * 60 && profile.nightEndMinutes == 6 * 60)
        assertTrue(profile.roundMode == PaymentRoundMode.Up && profile.roundIncrement == 0.5)
        assertEquals(LocalDate.of(2026, 1, 1), profile.effectiveFrom)
        assertTrue(profile.distanceUnit == PaymentDistanceUnit.Km && profile.distanceSource == PaymentDistanceSource.PlannedMiles)
        assertTrue(profile.currency == "INR" && profile.priority == 100L)
    }

    @Test fun runItemFromJson() {
        val row = rows("""[{"id": 1, "trip_id": 6, "driver_id": 7, "net_amount": "45.48", "paid_amount": 0, "is_paid": false, "currency": "USD"}]""")[0]
        val item = ConfirmedRunItem.from(row)
        assertTrue(item.tripId == 6L && item.netAmount == 45.48 && !item.isPaid && item.outstanding == 45.48)
        same(1.0, item.multiplier)
    }
}
