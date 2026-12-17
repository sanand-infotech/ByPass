package com.sanand.bypass.data.payments

import com.sanand.bypass.core.DebugFlags
import com.sanand.bypass.data.SupabaseProvider
import io.github.jan.supabase.postgrest.postgrest
import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import java.time.LocalDate

/** Where a pay period is after the office approved it. Drivers never see draft or unapproved periods. */
enum class EarningsPeriodStatus(val raw: String, val title: String) {
    Approved("approved", "Approved"),
    Paid("paid", "Paid"),
    Closed("closed", "Closed");

    companion object {
        fun from(raw: String?): EarningsPeriodStatus? =
            entries.firstOrNull { it.raw == raw?.trim()?.lowercase() }
    }
}

/** One approved pay period for the signed-in driver: totals only, never per-trip amounts. */
data class EarningsPeriodSummary(
    val periodId: Long,
    val label: String,
    val periodStart: LocalDate?,
    val periodEnd: LocalDate?,
    val status: EarningsPeriodStatus,
    val currency: String,
    val tripCount: Int,
    val totalEarned: Double,
    val totalPaid: Double,
    val totalUnpaid: Double,
) {
    companion object {
        /**
         * One row of `driver_earnings_summary()`. PostgREST sends `numeric` as a number or a string, so every
         * amount goes through [PaymentJson]. Null when the row has no id or an unknown status.
         */
        fun from(row: JsonObject): EarningsPeriodSummary? {
            val id = PaymentJson.longOrNull(row["period_id"]) ?: return null
            val status = EarningsPeriodStatus.from(PaymentJson.stringOrNull(row["status"])) ?: return null
            return EarningsPeriodSummary(
                periodId = id,
                label = PaymentJson.string(row["label"]).trim(),
                periodStart = PaymentJson.stringOrNull(row["period_start"])?.let { PaymentDates.parseDate(it) },
                periodEnd = PaymentJson.stringOrNull(row["period_end"])?.let { PaymentDates.parseDate(it) },
                status = status,
                currency = PaymentJson.string(row["currency"]).trim().uppercase().ifEmpty { "INR" },
                tripCount = PaymentJson.long(row["trip_count"]).toInt().coerceAtLeast(0),
                totalEarned = PaymentMath.toMoney(PaymentJson.double(row["total_earned"])),
                totalPaid = PaymentMath.toMoney(PaymentJson.double(row["total_paid"])),
                totalUnpaid = PaymentMath.toMoney(PaymentJson.double(row["total_unpaid"])),
            )
        }
    }
}

/** The driver's approved earnings: headline totals plus each approved pay period, newest first. */
data class EarningsSummary(val periods: List<EarningsPeriodSummary>) {
    /** Currency of the headline totals: the newest period's. */
    val currency: String get() = periods.firstOrNull()?.currency ?: "INR"

    /** Periods counted in the headline. A period in another currency is listed but not added in. */
    private val counted: List<EarningsPeriodSummary> get() = periods.filter { it.currency == currency }

    val totalEarned: Double get() = PaymentMath.toMoney(counted.sumOf { it.totalEarned })
    val totalPaid: Double get() = PaymentMath.toMoney(counted.sumOf { it.totalPaid })
    val totalUnpaid: Double get() = PaymentMath.toMoney(counted.sumOf { it.totalUnpaid })
    val tripCount: Int get() = counted.sumOf { it.tripCount }

    /** True when some periods are in another currency and so are left out of the headline totals. */
    val hasOtherCurrencies: Boolean get() = periods.any { it.currency != currency }

    val isEmpty: Boolean get() = periods.isEmpty()

    companion object {
        /** Parses the RPC result, dropping rows it cannot read, newest period first. */
        fun from(rows: JsonElement?): EarningsSummary {
            val list = (rows as? JsonArray).orEmpty().mapNotNull { (it as? JsonObject)?.let(EarningsPeriodSummary::from) }
            return EarningsSummary(
                list.sortedWith(
                    compareByDescending<EarningsPeriodSummary> { it.periodEnd ?: it.periodStart ?: LocalDate.MIN }
                        .thenByDescending { it.periodId },
                ),
            )
        }
    }
}

/** Reads the driver's approved earnings totals. */
fun interface EarningsSummaryBackend {
    suspend fun fetch(): EarningsSummary

    companion object {
        fun current(): EarningsSummaryBackend = if (DebugFlags.mockData) MockEarningsSummaryBackend() else LiveEarningsSummaryBackend
    }
}

/**
 * `driver_earnings_summary()` through PostgREST with the signed-in driver's session. The function returns only
 * that driver's approved, paid or closed periods, so nothing per trip ever reaches the phone.
 */
object LiveEarningsSummaryBackend : EarningsSummaryBackend {
    override suspend fun fetch(): EarningsSummary {
        val result = SupabaseProvider.client.postgrest.rpc("driver_earnings_summary")
        return EarningsSummary.from(result.decodeAs<JsonArray>())
    }
}

/** Sample periods for demo mode (`mockData`): one approved and unpaid, one partly paid, one paid. */
class MockEarningsSummaryBackend(private val latency: Boolean = true) : EarningsSummaryBackend {
    override suspend fun fetch(): EarningsSummary {
        if (latency) delay(400)
        return EarningsSummary(PERIODS)
    }

    companion object {
        val PERIODS: List<EarningsPeriodSummary> by lazy {
            val today = LocalDate.now()
            val monday = today.minusDays((today.dayOfWeek.value - 1).toLong())
            fun week(weeksAgo: Long) = monday.minusWeeks(weeksAgo).let { it to it.plusDays(6) }
            val (s1, e1) = week(1)
            val (s2, e2) = week(2)
            val (s3, e3) = week(3)
            listOf(
                EarningsPeriodSummary(12, "Week ${s1.monthValue}/${s1.dayOfMonth}", s1, e1, EarningsPeriodStatus.Approved, "INR", 14, 486.20, 0.0, 486.20),
                EarningsPeriodSummary(11, "Week ${s2.monthValue}/${s2.dayOfMonth}", s2, e2, EarningsPeriodStatus.Approved, "INR", 11, 392.75, 200.0, 192.75),
                EarningsPeriodSummary(10, "Week ${s3.monthValue}/${s3.dayOfMonth}", s3, e3, EarningsPeriodStatus.Paid, "INR", 16, 571.40, 571.40, 0.0),
            )
        }
    }
}
