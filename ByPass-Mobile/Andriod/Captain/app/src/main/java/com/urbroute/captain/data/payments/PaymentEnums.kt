package com.urbroute.captain.data.payments

import kotlinx.serialization.json.JsonElement

/*
 * Enumerations mirroring the `payment_*` Postgres enums. Port of the Flutter app's
 * `model/payments/payment_enums.dart`. Parsing is case-insensitive and falls back to the same default
 * as Dart for unknown values.
 */

private inline fun <reified T : Enum<T>> parseEnum(raw: JsonElement?, fallback: T, dbValue: (T) -> String): T {
    val needle = PaymentJson.string(raw).trim().lowercase()
    return enumValues<T>().firstOrNull { dbValue(it).lowercase() == needle } ?: fallback
}

/** Who a payment profile applies to. */
enum class PaymentProfileScope(val dbValue: String, val label: String) {
    Default("default", "Default"),
    Driver("driver", "Driver"),
    Vehicle("vehicle", "Vehicle");

    companion object {
        fun parse(raw: JsonElement?): PaymentProfileScope = parseEnum(raw, Default) { it.dbValue }
    }
}

/** The unit a profile's `per_unit_rate` is denominated in. */
enum class PaymentDistanceUnit(val dbValue: String, val label: String, val shortLabel: String) {
    Mile("mile", "Miles", "mi"),
    Km("km", "Kilometres", "km");

    companion object {
        fun parse(raw: JsonElement?): PaymentDistanceUnit = parseEnum(raw, Mile) { it.dbValue }
    }
}

/** Which `trips.mileage` sub-field the formula bills on. */
enum class PaymentDistanceSource(val dbValue: String, val label: String) {
    MilesCovered("miles_covered", "Distance actually driven"),
    PlannedMiles("miles", "Planned route distance"),
    CustomerMiles("customer_miles", "Customer-provided distance");

    companion object {
        fun parse(raw: JsonElement?): PaymentDistanceSource = parseEnum(raw, MilesCovered) { it.dbValue }
    }
}

/** What a `daily_guarantee` is measured against. */
enum class PaymentGuaranteeBasis(val dbValue: String, val label: String) {
    PerCalendarDay("per_calendar_day", "Per calendar day"),
    PerWorkingShift("per_working_shift", "Per working shift");

    companion object {
        fun parse(raw: JsonElement?): PaymentGuaranteeBasis = parseEnum(raw, PerCalendarDay) { it.dbValue }
    }
}

enum class PaymentRoundMode(val dbValue: String, val label: String) {
    None("none", "No rounding"),
    Nearest("nearest", "Nearest"),
    Up("up", "Round up"),
    Down("down", "Round down");

    companion object {
        fun parse(raw: JsonElement?): PaymentRoundMode = parseEnum(raw, Nearest) { it.dbValue }
    }
}
