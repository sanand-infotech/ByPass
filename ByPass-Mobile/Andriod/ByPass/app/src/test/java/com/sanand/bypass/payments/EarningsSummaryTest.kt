package com.sanand.bypass.payments

import com.sanand.bypass.data.payments.EarningsPeriodStatus
import com.sanand.bypass.data.payments.EarningsPeriodSummary
import com.sanand.bypass.data.payments.EarningsSummary
import com.sanand.bypass.data.payments.EarningsSummaryBackend
import com.sanand.bypass.data.payments.MockEarningsSummaryBackend
import com.sanand.bypass.data.payments.moneyText
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.util.Locale

class EarningsSummaryTest {
    private fun summary(json: String) = EarningsSummary.from(Json.parseToJsonElement(json))

    @Test fun mapsRpcRowsWithNumbersOrStrings() {
        val result = summary(
            """[
              {"period_id": 12, "label": "Week 49", "period_start": "2026-12-07", "period_end": "2026-12-13",
               "status": "approved", "currency": "inr", "trip_count": 14,
               "total_earned": "486.2", "total_paid": 0, "total_unpaid": "486.20"},
              {"period_id": "11", "label": null, "period_start": "2026-11-30", "period_end": "2026-12-06",
               "status": "PAID", "currency": "INR", "trip_count": "3",
               "total_earned": 75.005, "total_paid": 75.005, "total_unpaid": 0}
            ]""",
        )
        assertEquals(2, result.periods.size)
        val first = result.periods[0]
        assertEquals(12L, first.periodId)
        assertEquals("Week 49", first.label)
        assertEquals(LocalDate.of(2026, 12, 7), first.periodStart)
        assertEquals(LocalDate.of(2026, 12, 13), first.periodEnd)
        assertEquals(EarningsPeriodStatus.Approved, first.status)
        assertEquals("INR", first.currency)
        assertEquals(14, first.tripCount)
        assertEquals(486.20, first.totalEarned, 0.0)
        assertEquals(486.20, first.totalUnpaid, 0.0)

        val second = result.periods[1]
        assertEquals(11L, second.periodId)
        assertEquals("", second.label)
        assertEquals(EarningsPeriodStatus.Paid, second.status)
        assertEquals(3, second.tripCount)
        assertEquals(75.01, second.totalEarned, 0.0) // Rounded to cents, half away from zero.
    }

    @Test fun totalsAddUpEveryPeriod() {
        val result = summary(
            """[
              {"period_id": 3, "period_end": "2026-12-13", "status": "approved", "currency": "INR", "trip_count": 2,
               "total_earned": 100.10, "total_paid": 0, "total_unpaid": 100.10},
              {"period_id": 2, "period_end": "2026-12-06", "status": "paid", "currency": "INR", "trip_count": 5,
               "total_earned": 200.20, "total_paid": 150.00, "total_unpaid": 50.20},
              {"period_id": 1, "period_end": "2026-11-29", "status": "closed", "currency": "INR", "trip_count": 1,
               "total_earned": 0.1, "total_paid": 0.1, "total_unpaid": 0}
            ]""",
        )
        assertEquals(300.40, result.totalEarned, 0.0)
        assertEquals(150.10, result.totalPaid, 0.0)
        assertEquals(150.30, result.totalUnpaid, 0.0)
        assertEquals(8, result.tripCount)
        assertEquals("INR", result.currency)
        assertFalse(result.hasOtherCurrencies)
        assertFalse(result.isEmpty)
    }

    @Test fun newestPeriodFirstWhateverTheRowOrder() {
        val result = summary(
            """[
              {"period_id": 1, "period_end": "2026-11-29", "status": "paid"},
              {"period_id": 3, "period_end": "2026-12-13", "status": "approved"},
              {"period_id": 2, "period_end": "2026-12-06", "status": "closed"}
            ]""",
        )
        assertEquals(listOf(3L, 2L, 1L), result.periods.map { it.periodId })
    }

    @Test fun unreadableOrUnapprovedRowsAreDropped() {
        val result = summary(
            """[
              {"period_id": 1, "status": "draft", "total_earned": 999},
              {"period_id": null, "status": "approved", "total_earned": 999},
              {"status": "approved"},
              "not a row",
              {"period_id": 4, "status": "approved", "total_earned": 10, "total_unpaid": 10}
            ]""",
        )
        assertEquals(listOf(4L), result.periods.map { it.periodId })
        assertEquals(10.0, result.totalEarned, 0.0)
        assertEquals("INR", result.periods[0].currency) // Missing currency defaults to INR.
    }

    @Test fun emptyOrNonArrayResultIsEmpty() {
        assertTrue(summary("[]").isEmpty)
        assertTrue(summary("null").isEmpty)
        assertTrue(summary("""{"error": "x"}""").isEmpty)
        val empty = EarningsSummary(emptyList())
        assertEquals(0.0, empty.totalEarned, 0.0)
        assertEquals(0, empty.tripCount)
        assertEquals("INR", empty.currency)
    }

    @Test fun otherCurrenciesAreListedButLeftOutOfTheHeadline() {
        val result = summary(
            """[
              {"period_id": 2, "period_end": "2026-12-13", "status": "approved", "currency": "CAD", "trip_count": 2,
               "total_earned": 50, "total_paid": 0, "total_unpaid": 50},
              {"period_id": 1, "period_end": "2026-12-06", "status": "paid", "currency": "INR", "trip_count": 4,
               "total_earned": 80, "total_paid": 80, "total_unpaid": 0}
            ]""",
        )
        assertEquals("CAD", result.currency)
        assertEquals(50.0, result.totalEarned, 0.0)
        assertEquals(2, result.tripCount)
        assertTrue(result.hasOtherCurrencies)
        assertEquals(2, result.periods.size)
    }

    @Test fun statusParsing() {
        assertEquals(EarningsPeriodStatus.Closed, EarningsPeriodStatus.from(" Closed "))
        assertNull(EarningsPeriodStatus.from("pending"))
        assertNull(EarningsPeriodStatus.from(null))
        assertEquals(listOf("Approved", "Paid", "Closed"), EarningsPeriodStatus.entries.map { it.title })
    }

    @Test fun mockBackendReturnsApprovedPeriodsOnly() = runBlocking {
        val backend: EarningsSummaryBackend = MockEarningsSummaryBackend(latency = false)
        val result = backend.fetch()
        assertEquals(3, result.periods.size)
        assertTrue(result.periods.all { it.status in EarningsPeriodStatus.entries })
        assertEquals(PaymentSums.earned(result.periods), result.totalEarned, 0.001)
        assertEquals(result.totalEarned, result.totalPaid + result.totalUnpaid, 0.001)
    }

    @Test fun moneyIsCurrencyFormatted() {
        assertEquals("$25.00", moneyText(25.0, "USD", Locale.US))
        assertEquals("$1,234.50", moneyText(1234.5, "USD", Locale.US))
    }
}

private object PaymentSums {
    fun earned(periods: List<EarningsPeriodSummary>) = periods.sumOf { it.totalEarned }
}
