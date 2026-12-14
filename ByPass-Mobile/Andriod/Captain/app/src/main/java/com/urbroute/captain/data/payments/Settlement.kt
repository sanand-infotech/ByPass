package com.urbroute.captain.data.payments

import kotlinx.serialization.json.JsonObject
import java.text.NumberFormat
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.Currency
import java.util.Locale

/** "$25.00" style money text for the settlement screens (iOS `moneyText`). */
fun moneyText(amount: Double, currency: String = "USD", locale: Locale = Locale.getDefault()): String {
    val code = currency.ifEmpty { "USD" }
    return runCatching {
        NumberFormat.getCurrencyInstance(locale).apply {
            this.currency = Currency.getInstance(code)
            minimumFractionDigits = 2
            maximumFractionDigits = 2
        }.format(amount)
    }.getOrElse { PaymentMath.formatMoney(amount, code) }
}

// region Schedule

/**
 * The org's settlement schedule from `payment_settings`. Drivers can read it once
 * `database_migration_payment_driver_settlement.sql` is applied; until then the column defaults are used
 * (weeks start Monday, weekly), and [fromOrg] is false so the screen does not promise a weekday.
 * Port of iOS `SettlementSchedule`.
 */
data class SettlementSchedule(
    /** ISO weekday the settlement week starts on: 1 = Monday ... 7 = Sunday. */
    val weekStart: Int = 1,
    val autoGenerate: Boolean = false,
    /** `payment_period_frequency`: daily, weekly, biweekly, monthly, custom. */
    val frequency: String = "weekly",
    /** ISO weekday automatic settlements run on, when the office set one. */
    val runWeekday: Int? = null,
    val currency: String = "USD",
    val zone: ZoneId = ZoneId.systemDefault(),
    /** True when read from the org's settings row. */
    val fromOrg: Boolean = false,
) {
    /** A settlement week: `start <= day < end`. */
    data class Week(val start: LocalDate, val end: LocalDate) {
        operator fun contains(day: LocalDate): Boolean = !day.isBefore(start) && day.isBefore(end)
        /** The week's last day. */
        val last: LocalDate get() = end.minusDays(1)
    }

    /** The settlement week that contains [date]. */
    fun week(containing: LocalDate): Week {
        val offset = Math.floorMod(containing.dayOfWeek.value - isoDay(weekStart), 7)
        val start = containing.minusDays(offset.toLong())
        return Week(start, start.plusDays(7))
    }

    /**
     * When the regular settlement covering [forWeekOf]'s week is prepared: the first run weekday on or after
     * the week closes. Without a configured run day, the day the week closes.
     */
    fun runDate(forWeekOf: LocalDate): LocalDate {
        val weekEnd = week(forWeekOf).end
        val iso = runWeekday ?: return weekEnd
        val target = isoDay(iso)
        for (i in 0L until 7L) {
            val day = weekEnd.plusDays(i)
            if (day.dayOfWeek.value == target) return day
        }
        return weekEnd
    }

    /** Today in the schedule's time zone. */
    fun today(): LocalDate = LocalDate.now(zone)

    val cadenceTitle: String
        get() = when (frequency) {
            "daily" -> "Daily"
            "biweekly" -> "Every two weeks"
            "monthly" -> "Monthly"
            "custom" -> "Custom schedule"
            else -> "Weekly"
        }

    val weekStartName: String get() = weekdayName(weekStart)
    val weekEndName: String get() = weekdayName((weekStart + 5) % 7 + 1)
    val runWeekdayName: String? get() = runWeekday?.let(::weekdayName)

    /** One line for the Earnings header. Same text as iOS. */
    val summary: String
        get() {
            val span = "$weekStartName to $weekEndName"
            if (frequency == "weekly" || !fromOrg) {
                val day = runWeekdayName
                if (day != null && autoGenerate) {
                    return "Settled automatically every $day for trips completed the week before ($span)."
                }
                return "Settled every week for trips completed $span, after the week closes."
            }
            return "$cadenceTitle settlements. Trips are settled after their period closes."
        }

    companion object {
        /** Normalises an ISO weekday the way iOS `calendarWeekday(iso:)` does (0 and 7 are Sunday, 8 is Monday). */
        fun isoDay(iso: Int): Int = Math.floorMod(iso - 1, 7) + 1

        fun weekdayName(iso: Int): String {
            val names = listOf("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
            return names[iso.coerceIn(1, 7) - 1]
        }

        /** The schedule from a `payment_settings` row. */
        fun from(row: JsonObject): SettlementSchedule {
            val auto = PaymentJson.bool(row["auto_generate"])
            return SettlementSchedule(
                weekStart = PaymentJson.long(row["week_start"], 1).toInt(),
                autoGenerate = auto,
                frequency = PaymentJson.string(
                    if (auto) row["auto_generate_frequency"] else row["default_frequency"], "weekly",
                ).ifEmpty { "weekly" },
                runWeekday = PaymentJson.longOrNull(row["auto_generate_weekday"])?.toInt(),
                currency = PaymentJson.string(row["currency"], "USD"),
                zone = PaymentJson.stringOrNull(row["timezone"])?.let { runCatching { ZoneId.of(it) }.getOrNull() }
                    ?: ZoneId.systemDefault(),
                fromOrg = true,
            )
        }
    }
}

// endregion

// region Early settlement

enum class EarlySettlementScope(val raw: String, val title: String) {
    SelectedTrips("selected_trips", "Selected trips"),
    WeekToDate("week_to_date", "This week so far");

    companion object {
        fun from(raw: String?): EarlySettlementScope? = entries.firstOrNull { it.raw == raw }
    }
}

enum class EarlySettlementStatus(val raw: String, val title: String) {
    Requested("requested", "Requested"),
    Approved("approved", "Approved"),
    Rejected("rejected", "Declined"),
    Paid("paid", "Paid"),
    Cancelled("cancelled", "Cancelled");

    /** Still waiting on the office: its trips cannot be requested again. */
    val isOpen: Boolean get() = this == Requested || this == Approved

    companion object {
        fun from(raw: String?): EarlySettlementStatus? = entries.firstOrNull { it.raw == raw }
    }
}

data class EarlySettlementRequest(
    val id: Long,
    val createdAt: Instant,
    val scope: EarlySettlementScope,
    val tripIds: List<Long>,
    val requestedAmount: Double,
    val currency: String = "USD",
    val status: EarlySettlementStatus,
    val note: String? = null,
    val resolutionNote: String? = null,
    val paymentReference: String? = null,
    val paidAt: Instant? = null,
) {
    companion object {
        fun from(json: JsonObject): EarlySettlementRequest = EarlySettlementRequest(
            id = PaymentJson.long(json["id"]),
            createdAt = PaymentDates.parseTimestamp(PaymentJson.stringOrNull(json["created_at"]))?.instant ?: Instant.now(),
            scope = EarlySettlementScope.from(PaymentJson.string(json["scope"])) ?: EarlySettlementScope.SelectedTrips,
            tripIds = PaymentJson.array(json["trip_ids"])?.map { PaymentJson.long(it) } ?: emptyList(),
            requestedAmount = PaymentJson.double(json["requested_amount"]),
            currency = PaymentJson.string(json["currency"], "USD"),
            status = EarlySettlementStatus.from(PaymentJson.string(json["status"])) ?: EarlySettlementStatus.Requested,
            note = PaymentJson.stringOrNull(json["note"]),
            resolutionNote = PaymentJson.stringOrNull(json["resolution_note"]),
            paymentReference = PaymentJson.stringOrNull(json["payment_reference"]),
            paidAt = PaymentDates.parseTimestamp(PaymentJson.stringOrNull(json["paid_at"]))?.instant,
        )
    }
}

/** One trip in a new early settlement request, with the figure the driver was shown. */
data class EarlySettlementLine(val tripId: Long, val amount: Double, val isConfirmed: Boolean)

// endregion

// region Payment queries

/** Reason keys stored in `trip_payout_disputes.reason`, shared with the Flutter app, iOS and the admin console. */
enum class PayoutQueryReason(val raw: String, val title: String) {
    PaymentNotReceived("payment_not_received", "Settled, but not in my bank account"),
    AmountTooLow("amount_too_low", "Amount looks too low"),
    DistanceWrong("distance_wrong", "Distance recorded is wrong"),
    TimeNotCounted("time_not_counted", "My time was not counted"),
    SurchargeMissing("surcharge_missing", "Missing surcharge"),
    TripNotPaid("trip_not_paid", "Trip was never paid"),
    TripWasCancelled("trip_was_cancelled", "I completed it but it shows cancelled"),
    Other("other", "Something else");

    companion object {
        fun from(raw: String?): PayoutQueryReason? = entries.firstOrNull { it.raw == raw }
    }
}

data class PayoutQuery(
    val id: Long,
    val tripId: Long,
    val reason: String,
    val details: String? = null,
    val status: String = "open",
    val resolutionNote: String? = null,
    val createdAt: Instant = Instant.now(),
) {
    val isOpen: Boolean get() = status == "open" || status == "under_review"

    val statusTitle: String
        get() = when (status) {
            "open" -> "Open"
            "under_review" -> "Under review"
            "resolved" -> "Resolved"
            "rejected" -> "Closed"
            // Swift `capitalized`: first letter of each word upper-case.
            else -> status.split(" ").joinToString(" ") { w -> w.lowercase().replaceFirstChar { it.uppercase() } }
        }

    val reasonTitle: String get() = PayoutQueryReason.from(reason)?.title ?: reason

    companion object {
        fun from(json: JsonObject): PayoutQuery = PayoutQuery(
            id = PaymentJson.long(json["id"]),
            tripId = PaymentJson.long(json["trip_id"]),
            reason = PaymentJson.string(json["reason"], "other"),
            details = PaymentJson.stringOrNull(json["details"]),
            status = PaymentJson.string(json["status"], "open"),
            resolutionNote = PaymentJson.stringOrNull(json["resolution_note"]),
            createdAt = PaymentDates.parseTimestamp(PaymentJson.stringOrNull(json["created_at"]))?.instant ?: Instant.now(),
        )
    }
}

/** What the driver sends with a query: the reason, their note, and a frozen copy of what they were shown. */
data class PayoutQueryDraft(
    val tripId: Long,
    val reason: PayoutQueryReason,
    val details: String?,
    val reportedAmount: Double,
    val currency: String,
    val profileId: Long?,
    val profileName: String?,
    val confirmed: ConfirmedRunItem?,
)

// endregion

/** Same messages as iOS `SettlementError`. */
sealed class SettlementError(message: String) : Exception(message) {
    /** The backend tables for this feature are not installed yet. */
    data object NotEnabled : SettlementError(
        "Early settlement isn't enabled for your organisation yet. Your trips will be settled in the regular weekly settlement.",
    ) { private fun readResolve(): Any = NotEnabled }

    data object AlreadyRequested : SettlementError(
        "One or more of these trips already has an open early settlement request.",
    ) { private fun readResolve(): Any = AlreadyRequested }

    data object AlreadyQueried : SettlementError(
        "You already have an open query for this trip. The office will reply to it.",
    ) { private fun readResolve(): Any = AlreadyQueried }

    data object NoDriver : SettlementError("Your driver profile is not set up. Contact dispatch.") {
        private fun readResolve(): Any = NoDriver
    }
}
