package com.urbroute.captain.payments

import com.urbroute.captain.data.MockTripEarningsRepository
import com.urbroute.captain.data.TripEarningsRepository
import com.urbroute.captain.data.mock.MockData
import com.urbroute.captain.data.model.Trip
import com.urbroute.captain.data.model.TripLegMileage
import com.urbroute.captain.data.model.TripMileage
import com.urbroute.captain.data.model.TripStatus
import com.urbroute.captain.data.payments.ConfirmedRunItem
import com.urbroute.captain.data.payments.PaymentDates
import com.urbroute.captain.data.payments.PaymentDistanceSource
import com.urbroute.captain.data.payments.PaymentDistanceUnit
import com.urbroute.captain.data.payments.PaymentProfile
import com.urbroute.captain.data.payments.PaymentProfileScope
import com.urbroute.captain.data.payments.PaymentRoundMode
import com.urbroute.captain.data.payments.PaymentTripMapper
import com.urbroute.captain.data.payments.TripEarnings
import com.urbroute.captain.ui.state.TripEarningsViewModel
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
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
import java.util.concurrent.atomic.AtomicInteger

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
        assertTrue(profile.currency == "USD" && profile.priority == 100L)
    }

    @Test fun runItemFromJson() {
        val row = rows("""[{"id": 1, "trip_id": 6, "driver_id": 7, "net_amount": "45.48", "paid_amount": 0, "is_paid": false, "currency": "USD"}]""")[0]
        val item = ConfirmedRunItem.from(row)
        assertTrue(item.tripId == 6L && item.netAmount == 45.48 && !item.isPaid && item.outstanding == 45.48)
        same(1.0, item.multiplier)
    }
}

// View model

private class ScriptedRepository(
    override val driverId: Long = 7,
    override val vehicleId: Long? = 3,
    val profiles: suspend () -> List<PaymentProfile>,
    val runs: suspend () -> List<ConfirmedRunItem>,
) : TripEarningsRepository {
    override suspend fun fetchProfiles() = profiles()
    override suspend fun fetchRunItems() = runs()
    override suspend fun fetchRunItemForTrip(tripId: Long) = runs().firstOrNull { it.tripId == tripId }
}

private class Boom : Exception()

private fun sampleTrip(id: Long, miles: Double, status: TripStatus = TripStatus.Completed) = Trip(
    id = id, tripStatus = status, tripType = "one", wheelChair = false,
    tripDate = "2026-03-11", appointmentTimeOnly = "10:00:00",
    mileage = TripMileage(pickup = TripLegMileage(milesCovered = miles)), driverId = 7,
)

class TripEarningsViewModelTest {
    private val rate = PaymentProfile(id = 1, orgId = 1, name = "Standard", baseFare = 25.0, includedDistance = 5.0, perUnitRate = 2.10)

    @Test fun beforeSyncThereAreNoProfiles() {
        val model = TripEarningsViewModel(ScriptedRepository(profiles = { emptyList() }, runs = { emptyList() }))
        val earnings = model.earnings(sampleTrip(1, 10.0))
        assertFalse(earnings.hasProfiles)
        assertTrue(earnings.isSkipped)
    }

    @Test fun estimateThenConfirmed() = runBlocking {
        val model = TripEarningsViewModel(ScriptedRepository(
            profiles = { listOf(rate) },
            runs = { listOf(ConfirmedRunItem(tripId = 2, netAmount = 50.0, isPaid = true)) },
        ))
        model.sync()
        val estimate = model.earnings(sampleTrip(1, 15.0))
        assertTrue(estimate.hasProfiles && !estimate.isConfirmed)
        same(46.0, estimate.headlineAmount) // 25 + 10 x 2.10
        val confirmed = model.earnings(sampleTrip(2, 15.0))
        assertTrue(confirmed.headlineAmount == 50.0 && confirmed.paymentStatus == "Paid")
        val cancelled = model.earnings(sampleTrip(3, 15.0, TripStatus.Cancelled))
        assertTrue(cancelled.isSkipped)
        assertEquals("Cancelled trip is not payable under this profile", cancelled.skipReason)
        assertNotNull(model.lastSynced)
    }

    @Test fun emptyOrFailedSyncKeepsTheCache() = runBlocking {
        val calls = AtomicInteger()
        val model = TripEarningsViewModel(ScriptedRepository(
            profiles = {
                when (calls.incrementAndGet()) {
                    1 -> listOf(rate)
                    2 -> emptyList()
                    else -> throw Boom()
                }
            },
            runs = { listOf(ConfirmedRunItem(tripId = 2, netAmount = 50.0)) },
        ))
        model.sync()
        assertTrue(model.hasProfiles)
        model.sync() // Empty profiles: cache kept.
        assertTrue(model.hasProfiles)
        same(46.0, model.earnings(sampleTrip(1, 15.0)).headlineAmount)
        model.sync() // Failure: cache kept, error reported.
        assertTrue(model.hasProfiles)
        assertEquals("Could not refresh your earnings.", model.lastError)
        same(50.0, model.confirmed(2)!!.netAmount)
        same(46.0, model.earnings(sampleTrip(1, 15.0)).headlineAmount)
    }

    @Test fun overlappingSyncsShareOneRequest() = runBlocking {
        val profileCalls = AtomicInteger()
        val runCalls = AtomicInteger()
        val model = TripEarningsViewModel(ScriptedRepository(
            profiles = {
                profileCalls.incrementAndGet()
                delay(200)
                listOf(rate)
            },
            runs = { runCalls.incrementAndGet(); emptyList() },
        ))
        val first = async { model.sync() }
        val second = async { model.sync() }
        first.await()
        second.await()
        assertEquals(1, profileCalls.get())
        assertEquals(1, runCalls.get())
        assertTrue(model.hasProfiles && !model.isSyncing)
    }

    @Test fun mockDataShowsEstimateConfirmedAndNotPayable() = runBlocking {
        val model = TripEarningsViewModel(MockTripEarningsRepository())
        model.sync()
        val trips = MockData.trips()
        fun earnings(id: Long): TripEarnings = model.earnings(trips.first { it.id == id })
        val five = earnings(5)
        assertTrue(!five.isConfirmed && five.headlineAmount == 25.0 && five.paymentStatus == "Not finalised yet")
        val six = earnings(6)
        same(43.48, six.calculation.netAmount)
        assertTrue(six.isConfirmed && six.headlineAmount == 45.48 && six.paymentStatus == "Pending")
        val eight = earnings(8)
        assertTrue(eight.isSkipped && !eight.isBillable)
        same(30.0, earnings(1).headlineAmount) // Wheelchair: $25 base + $5 surcharge.
        // Ids 1-4 are unchanged; the new trips are listed.
        assertEquals(listOf(1L, 2L, 3L, 4L, 5L, 6L, 8L), trips.map { it.id })
    }
}
