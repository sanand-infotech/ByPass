package com.urbroute.captain.data.payments

import java.math.BigDecimal
import java.math.RoundingMode
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.sign
import kotlin.math.truncate

/**
 * Port of `model/payments/payment_math.dart` (itself a verbatim copy of the desktop admin app's).
 * The driver app runs the same formula the admin app uses to build payroll, so any change here must be
 * made there too, or the number a driver sees stops being the number they are paid.
 *
 * Rounding note: Dart's `round()` / `roundToDouble()` round half away from zero. Kotlin's `round()` rounds
 * half to even and `Math.round` rounds half up, so neither is used: see [roundHalfAwayFromZero].
 */
object PaymentMath {
    /** Exact: 1 statute mile = 1.609344 km. */
    const val KM_PER_MILE = 1.609344
    const val MILES_PER_KM = 1.0 / KM_PER_MILE

    /** Converts a distance in statute miles into [unit]. */
    fun convertMiles(miles: Double, unit: PaymentDistanceUnit): Double =
        if (unit == PaymentDistanceUnit.Km) miles * KM_PER_MILE else miles

    /** Rounds using the profile's mode and increment. */
    fun applyRounding(value: Double, mode: PaymentRoundMode, increment: Double): Double {
        if (increment <= 0) return toMoney(value)
        val units = value / increment
        val rounded = when (mode) {
            PaymentRoundMode.None -> value
            PaymentRoundMode.Nearest -> roundHalfAwayFromZero(units) * increment
            PaymentRoundMode.Up -> ceil(units) * increment
            PaymentRoundMode.Down -> floor(units) * increment
        }
        return toMoney(rounded)
    }

    /** Snaps a value to 2 decimal places without leaving binary float noise. */
    fun toMoney(value: Double): Double = roundHalfAwayFromZero(value * 100) / 100

    /**
     * Snaps a non-monetary quantity (distance, minutes, a multiplier) to 4 decimal places, matching the
     * `numeric(12,4)` columns that store them.
     */
    fun toQuantity(value: Double): Double = roundHalfAwayFromZero(value * 10_000) / 10_000

    /** Dart `roundToDouble()` / Swift `rounded()`: ties go away from zero. Exact for every finite double. */
    fun roundHalfAwayFromZero(value: Double): Double {
        if (!value.isFinite()) return value
        val whole = truncate(value)
        val fraction = value - whole // Exact: no rounding error in this subtraction.
        return if (abs(fraction) >= 0.5) whole + sign(value) else whole
    }

    /** `formatMoney`: thousands separator and two decimals, optionally prefixed with a currency code. */
    fun formatMoney(value: Double, currency: String = ""): String {
        val negative = value < 0
        // Same digits as C's "%.2f" (exact binary value, ties to even), which the iOS port uses.
        val fixed = if (abs(value).isFinite()) {
            BigDecimal(abs(value)).setScale(2, RoundingMode.HALF_EVEN).toPlainString()
        } else {
            abs(value).toString()
        }
        val parts = fixed.split(".")
        val whole = parts[0]
        val grouped = StringBuilder()
        whole.forEachIndexed { i, digit ->
            if (i > 0 && (whole.length - i) % 3 == 0) grouped.append(',')
            grouped.append(digit)
        }
        val sign = if (negative) "-" else ""
        val fraction = parts.getOrNull(1) ?: "00"
        return if (currency.isEmpty()) "$sign$grouped.$fraction" else "$sign$currency $grouped.$fraction"
    }
}
