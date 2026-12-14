package com.urbroute.captain.payments

import com.urbroute.captain.data.MockTripEarningsRepository
import com.urbroute.captain.data.mock.MockData
import com.urbroute.captain.data.model.Trip
import com.urbroute.captain.data.model.TripLegMileage
import com.urbroute.captain.data.model.TripMileage
import com.urbroute.captain.data.model.TripStatus
import com.urbroute.captain.data.payments.EarlySettlementLine
import com.urbroute.captain.data.payments.EarlySettlementRequest
import com.urbroute.captain.data.payments.EarlySettlementScope
import com.urbroute.captain.data.payments.EarlySettlementStatus
import com.urbroute.captain.data.payments.MockSettlementBackend
import com.urbroute.captain.data.payments.PayoutQuery
import com.urbroute.captain.data.payments.PayoutQueryDraft
import com.urbroute.captain.data.payments.PayoutQueryReason
import com.urbroute.captain.data.payments.SettlementBackend
import com.urbroute.captain.data.payments.SettlementError
import com.urbroute.captain.data.payments.SettlementSchedule
import com.urbroute.captain.data.payments.moneyText
import com.urbroute.captain.ui.state.SettlementViewModel
import com.urbroute.captain.ui.state.TripEarningsViewModel
import com.urbroute.captain.ui.state.TripSettlement
import com.urbroute.captain.ui.theme.LightBrand
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.double
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.time.Instant
import java.time.LocalDate
import java.util.Locale

/** A backend with a fixed request list, for the status rules. */
private class FixedBackend(
    private val requests: List<EarlySettlementRequest> = emptyList(),
    private val schedule: SettlementSchedule? = SettlementSchedule(autoGenerate = true, runWeekday = 1, fromOrg = true),
    private val notEnabled: Boolean = false,
) : SettlementBackend {
    override suspend fun fetchSchedule() = schedule
    override suspend fun fetchEarlyRequests(): List<EarlySettlementRequest> {
        if (notEnabled) throw SettlementError.NotEnabled
        return requests
    }
    override suspend fun requestEarlySettlement(scope: EarlySettlementScope, lines: List<EarlySettlementLine>, currency: String, note: String?) =
        throw UnsupportedOperationException()
    override suspend fun fetchQueries(): List<PayoutQuery> = emptyList()
    override suspend fun raiseQuery(draft: PayoutQueryDraft) = throw UnsupportedOperationException()
}

private fun request(id: Long, trips: List<Long>, status: EarlySettlementStatus, reference: String? = null, note: String? = null) =
    EarlySettlementRequest(
        id = id, createdAt = Instant.parse("2026-12-06T10:00:00Z"), scope = EarlySettlementScope.SelectedTrips,
        tripIds = trips, requestedAmount = 31.30, status = status, paymentReference = reference,
        paidAt = if (status == EarlySettlementStatus.Paid) Instant.parse("2026-12-06T12:00:00Z") else null,
        resolutionNote = note,
    )

/** Completed one-way trip on [day] with [miles] covered (estimate 25 + (miles - 5) x 2.10). */
private fun completed(id: Long, day: String, miles: Double, status: TripStatus = TripStatus.Completed): Trip =
    MockData.trip(id, "Passenger $id", status, "09:00:00", "1 Main St", "94111", "Clinic", "2 Main St", "94115", wheelchair = false, type = "one")
        .copy(tripDate = day, mileage = TripMileage(pickup = TripLegMileage(miles = miles, milesCovered = miles)), returnAppointmentDate = null)

private suspend fun syncedEarnings(): TripEarningsViewModel =
    TripEarningsViewModel(MockTripEarningsRepository()).also { it.sync() }

class SettlementScheduleTest {
    @Test
    fun weekStartsOnTheConfiguredDay() {
        val monday = SettlementSchedule()
        val wednesday = LocalDate.of(2026, 12, 9)
        assertEquals(SettlementSchedule.Week(LocalDate.of(2026, 12, 7), LocalDate.of(2026, 12, 14)), monday.week(wednesday))
        // The start day itself belongs to its own week; the next start day does not.
        assertTrue(LocalDate.of(2026, 12, 7) in monday.week(LocalDate.of(2026, 12, 7)))
        assertFalse(LocalDate.of(2026, 12, 14) in monday.week(wednesday))

        val sunday = SettlementSchedule(weekStart = 7)
        assertEquals(LocalDate.of(2026, 12, 6), sunday.week(wednesday).start)
        assertEquals(LocalDate.of(2026, 12, 6), sunday.week(LocalDate.of(2026, 12, 6)).start)
        assertEquals(LocalDate.of(2026, 12, 12), sunday.week(wednesday).last)
    }

    @Test
    fun runDateIsTheFirstRunWeekdayOnOrAfterTheWeekCloses() {
        val wednesday = LocalDate.of(2026, 12, 9)
        // No run day: the day the week closes.
        assertEquals(LocalDate.of(2026, 12, 14), SettlementSchedule().runDate(wednesday))
        // Monday run, Monday week start: the Monday the week closes.
        assertEquals(LocalDate.of(2026, 12, 14), SettlementSchedule(runWeekday = 1).runDate(wednesday))
        // Wednesday run: two days after.
        assertEquals(LocalDate.of(2026, 12, 16), SettlementSchedule(runWeekday = 3).runDate(wednesday))
        // Sunday run (ISO 7 and 0 both mean Sunday, as on iOS).
        assertEquals(LocalDate.of(2026, 12, 20), SettlementSchedule(runWeekday = 7).runDate(wednesday))
        assertEquals(LocalDate.of(2026, 12, 20), SettlementSchedule(runWeekday = 0).runDate(wednesday))
        // A trip last Saturday goes into the settlement prepared this Monday.
        assertEquals(LocalDate.of(2026, 12, 7), SettlementSchedule(runWeekday = 1).runDate(LocalDate.of(2026, 12, 5)))
    }

    @Test
    fun summaryMatchesIos() {
        assertEquals(
            "Settled automatically every Monday for trips completed the week before (Monday to Sunday).",
            SettlementSchedule(autoGenerate = true, runWeekday = 1, fromOrg = true).summary,
        )
        assertEquals("Settled every week for trips completed Monday to Sunday, after the week closes.", SettlementSchedule().summary)
        assertEquals(
            "Settled every week for trips completed Sunday to Saturday, after the week closes.",
            SettlementSchedule(weekStart = 7).summary,
        )
        assertEquals(
            "Monthly settlements. Trips are settled after their period closes.",
            SettlementSchedule(frequency = "monthly", fromOrg = true).summary,
        )
        // Not read from the org (RLS): never names a cadence other than weekly.
        assertEquals("Settled every week for trips completed Monday to Sunday, after the week closes.", SettlementSchedule(frequency = "monthly").summary)
        assertEquals("Every two weeks", SettlementSchedule(frequency = "biweekly").cadenceTitle)
    }

    @Test
    fun scheduleFromSettingsRow() {
        val row = Json.parseToJsonElement(
            """{"org_id":1,"week_start":7,"auto_generate":true,"auto_generate_frequency":"weekly","default_frequency":"monthly",
               "auto_generate_weekday":2,"currency":"CAD","timezone":"America/Toronto"}""",
        ).jsonObject
        val schedule = SettlementSchedule.from(row)
        assertEquals(7, schedule.weekStart)
        assertEquals("weekly", schedule.frequency)
        assertEquals(2, schedule.runWeekday)
        assertEquals("CAD", schedule.currency)
        assertEquals("America/Toronto", schedule.zone.id)
        assertTrue(schedule.fromOrg)
        assertFalse(SettlementSchedule().fromOrg)
    }

    @Test
    fun moneyIsCurrencyFormatted() {
        assertEquals("$25.00", moneyText(25.0, "USD", Locale.US))
        assertEquals("$1,234.50", moneyText(1234.5, "USD", Locale.US))
    }
}

class SettlementStatusTest {
    @Test
    fun paidPendingRequestedAndUnsettled() = runBlocking {
        val earnings = syncedEarnings()
        val vm = SettlementViewModel(MockSettlementBackend(latency = false)).also { it.load() }

        // 31: the office's line, paid by bank transfer.
        val paid = vm.settlement(completed(31, "2026-11-28", 4.1), earnings)
        assertTrue(paid is TripSettlement.Paid)
        assertEquals("Paid", paid.title)
        assertEquals("ACH-20261206-48812", paid.reference)
        assertEquals(25.0, paid.amount!!, 0.001)
        assertFalse(paid.isEligibleForEarly)
        assertTrue(paid.isPaid)
        assertEquals(LightBrand.success, paid.color(LightBrand))

        // 6: settled, not paid yet. Still eligible for early settlement (the outstanding part).
        val pending = vm.settlement(completed(6, "2026-12-07", 13.8), earnings)
        assertTrue(pending is TripSettlement.SettledPending)
        assertEquals("Settled · payment pending", pending.title)
        assertTrue(pending.isEligibleForEarly)
        assertEquals(45.48, pending.amount!!, 0.001)
        assertEquals(LightBrand.warning, pending.color(LightBrand))

        // 33: in open request #71.
        val requested = vm.settlement(completed(33, "2026-12-04", 7.5), earnings)
        assertTrue(requested is TripSettlement.EarlyRequested)
        assertEquals("Early settlement requested", requested.title)
        assertEquals(71L, (requested as TripSettlement.EarlyRequested).request.id)
        assertFalse(requested.isEligibleForEarly)

        // 32: unsettled, in the settlement prepared on the Monday after its week.
        val unsettled = vm.settlement(completed(32, "2026-12-05", 5.9), earnings)
        assertTrue(unsettled is TripSettlement.AwaitingWeekly)
        unsettled as TripSettlement.AwaitingWeekly
        assertEquals("Unsettled", unsettled.title)
        assertEquals(LocalDate.of(2026, 12, 7), unsettled.runDate)
        assertEquals(25.0 + 0.9 * 2.10, unsettled.amount, 0.001)
        assertNull(unsettled.declined)
        assertTrue(unsettled.isEligibleForEarly)
        assertEquals(LightBrand.info, unsettled.color(LightBrand))
    }

    @Test
    fun declinedRequestLeavesTheTripInTheWeeklySettlement() = runBlocking {
        val earnings = syncedEarnings()
        val vm = SettlementViewModel(FixedBackend(listOf(request(80, listOf(32), EarlySettlementStatus.Rejected, note = "Not this week")))).also { it.load() }
        val status = vm.settlement(completed(32, "2026-12-05", 5.9), earnings)
        assertTrue(status is TripSettlement.AwaitingWeekly)
        assertEquals(80L, (status as TripSettlement.AwaitingWeekly).declined?.id)
        assertTrue(status.isEligibleForEarly)
    }

    @Test
    fun approvedAndPaidEarlyRequests() = runBlocking {
        val earnings = syncedEarnings()
        val vm = SettlementViewModel(
            FixedBackend(
                listOf(
                    request(81, listOf(32), EarlySettlementStatus.Approved),
                    request(82, listOf(40), EarlySettlementStatus.Paid, reference = "EFT-1"),
                ),
            ),
        ).also { it.load() }
        assertEquals("Early settlement approved", vm.settlement(completed(32, "2026-12-05", 5.9), earnings).title)
        val paidEarly = vm.settlement(completed(40, "2026-12-05", 5.0), earnings)
        assertTrue(paidEarly is TripSettlement.PaidEarly)
        assertEquals("Paid", paidEarly.title)
        assertEquals("EFT-1", paidEarly.reference)
        assertEquals(Instant.parse("2026-12-06T12:00:00Z"), paidEarly.paidAt)
    }

    @Test
    fun notPayableAndLoading() = runBlocking {
        val vm = SettlementViewModel(FixedBackend()).also { it.load() }
        val trip = completed(32, "2026-12-05", 5.9)
        // No earnings model: no pay rate.
        assertEquals(TripSettlement.NotPayable("No pay rate"), vm.settlement(trip, null))
        // Before the first sync: loading.
        assertEquals(TripSettlement.Loading, vm.settlement(trip, TripEarningsViewModel(MockTripEarningsRepository())))

        val earnings = syncedEarnings()
        val cancelled = vm.settlement(completed(8, "2026-12-05", 3.0, TripStatus.Cancelled), earnings)
        assertEquals(TripSettlement.NotPayable("Cancelled · not payable"), cancelled)
        assertFalse(cancelled.isEligibleForEarly)
        assertNull(cancelled.amount)
        assertEquals(LightBrand.muted, cancelled.color(LightBrand))
        assertEquals(TripSettlement.NotPayable("Not finished"), vm.settlement(completed(9, "2026-12-05", 3.0, TripStatus.DroppedOff), earnings))
    }

    @Test
    fun eligibleAndWeekToDate() = runBlocking {
        val earnings = syncedEarnings()
        val vm = SettlementViewModel(MockSettlementBackend(latency = false)).also { it.load() }
        val trips = listOf(
            completed(31, "2026-11-28", 4.1), // paid
            completed(32, "2026-12-05", 5.9), // unsettled, last week
            completed(33, "2026-12-04", 7.5), // requested
            completed(34, "2026-12-07", 6.0), // unsettled, this week
            completed(8, "2026-12-08", 3.0, TripStatus.Cancelled),
        )
        assertEquals(listOf(32L, 34L), vm.eligible(trips, earnings).map { it.id })
        assertEquals(listOf(34L), vm.weekToDate(trips, earnings, now = LocalDate.of(2026, 12, 9)).map { it.id })
        assertEquals(listOf(32L), vm.weekToDate(trips, earnings, now = LocalDate.of(2026, 12, 6)).map { it.id })
    }

    @Test
    fun earlyRequestAndQueryThroughTheMock() = runBlocking {
        val earnings = syncedEarnings()
        val vm = SettlementViewModel(MockSettlementBackend(latency = false)).also { it.load() }
        val trip32 = completed(32, "2026-12-05", 5.9)
        vm.requestEarly(listOf(trip32), EarlySettlementScope.SelectedTrips, "  ", earnings)
        assertEquals(2, vm.requests.size)
        assertNull(vm.requests.first().note)
        assertEquals(listOf(32L), vm.requests.first().tripIds)
        assertTrue(vm.settlement(trip32, earnings) is TripSettlement.EarlyRequested)
        // Already requested: nothing eligible is left, so a repeat sends nothing.
        vm.requestEarly(listOf(trip32), EarlySettlementScope.SelectedTrips, null, earnings)
        assertEquals(2, vm.requests.size)

        val trip31 = completed(31, "2026-11-28", 4.1)
        vm.raiseQuery(trip31, PayoutQueryReason.PaymentNotReceived, " Chase 4412 ", earnings)
        assertEquals("Chase 4412", vm.openQuery(31)?.details)
        assertEquals("Settled, but not in my bank account", vm.latestQuery(31)?.reasonTitle)
        try {
            vm.raiseQuery(trip31, PayoutQueryReason.Other, "again", earnings)
            fail("Second open query should be refused")
        } catch (e: SettlementError.AlreadyQueried) {
            // Expected.
        }
    }

    @Test
    fun missingTableTurnsEarlySettlementOff() = runBlocking {
        val vm = SettlementViewModel(FixedBackend(notEnabled = true, schedule = null))
        vm.load()
        assertFalse(vm.earlyEnabled)
        assertTrue(vm.isLoaded)
        // RLS hid payment_settings: defaults, not from the org.
        assertFalse(vm.schedule.fromOrg)
    }
}

class SettlementBackendTest {
    @Test
    fun missingTableDetection() {
        assertTrue(SettlementBackend.isMissingTable("42P01", null))
        assertTrue(SettlementBackend.isMissingTable("PGRST205", null))
        assertTrue(SettlementBackend.isMissingTable(null, "relation \"public.early_settlement_requests\" does not exist"))
        assertTrue(SettlementBackend.isMissingTable(null, "Could not find the table 'public.trip_payout_disputes' in the schema cache"))
        assertFalse(SettlementBackend.isMissingTable("23505", "duplicate key value violates unique constraint"))
    }

    @Test
    fun reasonKeysMatchIos() {
        assertEquals(
            listOf(
                "payment_not_received", "amount_too_low", "distance_wrong", "time_not_counted",
                "surcharge_missing", "trip_not_paid", "trip_was_cancelled", "other",
            ),
            PayoutQueryReason.entries.map { it.raw },
        )
    }

    @Test
    fun snapshotsMatchIosShape() {
        val early = SettlementBackend.earlySnapshot(listOf(EarlySettlementLine(32, 26.8949, false), EarlySettlementLine(6, 45.48, true)))
        val trips = early["trips"]!!.jsonArray
        assertEquals(32L, trips[0].jsonObject["trip_id"]!!.jsonPrimitive.long)
        assertEquals(26.89, trips[0].jsonObject["amount"]!!.jsonPrimitive.double, 0.0)
        assertTrue(trips[1].jsonObject["confirmed"]!!.jsonPrimitive.boolean)
        assertEquals("android", early["requested_from"]!!.jsonPrimitive.content)

        val line = MockTripEarningsRepository.RUN_ITEMS.first { it.tripId == 31L }
        val query = SettlementBackend.querySnapshot(
            PayoutQueryDraft(31, PayoutQueryReason.PaymentNotReceived, null, 25.0, "USD", 1, "Standard rate", line),
        )
        assertEquals(25.0, query["reported_at_display"]!!.jsonObject["net_amount"]!!.jsonPrimitive.double, 0.0)
        val settlement: JsonObject = query["settlement"]!!.jsonObject
        assertEquals(488L, settlement["run_item_id"]!!.jsonPrimitive.long)
        assertEquals("ACH-20261206-48812", settlement["payment_reference"]!!.jsonPrimitive.content)
        assertTrue(settlement["is_paid"]!!.jsonPrimitive.boolean)
    }

    @Test
    fun requestJsonParsing() {
        val json = Json.parseToJsonElement(
            """{"id":"71","created_at":"2026-12-06T10:00:00+00:00","scope":"week_to_date","trip_ids":[33,"34"],
               "requested_amount":"31.30","currency":"USD","status":"rejected","resolution_note":"No","paid_at":null}""",
        ).jsonObject
        val parsed = EarlySettlementRequest.from(json)
        assertEquals(71L, parsed.id)
        assertEquals(EarlySettlementScope.WeekToDate, parsed.scope)
        assertEquals(listOf(33L, 34L), parsed.tripIds)
        assertEquals(31.30, parsed.requestedAmount, 0.0)
        assertEquals("Declined", parsed.status.title)
        assertFalse(parsed.status.isOpen)
        assertNull(parsed.paidAt)
        assertEquals("Under review", PayoutQuery(1, 2, "other", status = "under_review").statusTitle)
    }
}
