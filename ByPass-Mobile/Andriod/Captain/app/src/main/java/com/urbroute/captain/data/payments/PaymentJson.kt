package com.urbroute.captain.data.payments

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.ZoneOffset

/**
 * Tolerant JSON coercion for the payment rows, ported from `asDouble` / `asInt` / `asString` / `asBool`
 * in the Flutter app's `model/payments/payment_enums.dart` and `payment_utils.dart` (via the iOS port).
 *
 * PostgREST returns `numeric` as either a JSON number or a string depending on the column, so every
 * money and rate read goes through these instead of a typed decode. None of them throws.
 */
object PaymentJson {
    /** Dart `null`: a missing key or JSON null. */
    fun isNull(value: JsonElement?): Boolean = value == null || value is JsonNull

    private fun isBoolean(value: JsonElement?): Boolean =
        value is JsonPrimitive && !value.isString && value !is JsonNull && value.booleanOrNull != null

    /** A JSON number (not a string, not a boolean): its literal text. */
    private fun numberText(value: JsonElement?): String? {
        if (value !is JsonPrimitive || value is JsonNull || value.isString || isBoolean(value)) return null
        return value.content
    }

    /** Swift `Double(text)`: no trailing `f`/`d` type suffix, which Java's parser would accept. */
    private fun parseDouble(text: String): Double? {
        if (text.isEmpty() || text.last() in "fFdD") return null
        return text.toDoubleOrNull()
    }

    fun double(value: JsonElement?, fallback: Double = 0.0): Double = doubleOrNull(value) ?: fallback

    /** `asDoubleOrNull`. */
    fun doubleOrNull(value: JsonElement?): Double? {
        numberText(value)?.let { return parseDouble(it) }
        if (value is JsonPrimitive && value.isString) return parseDouble(value.content.trim())
        return null
    }

    fun long(value: JsonElement?, fallback: Long = 0): Long = longOrNull(value) ?: fallback

    /** `asIntOrNull`: an integer, a number truncated toward zero, or an integer string. */
    fun longOrNull(value: JsonElement?): Long? {
        numberText(value)?.let { text ->
            text.toLongOrNull()?.let { return it }
            val number = parseDouble(text) ?: return null
            if (!number.isFinite()) return null
            return number.toLong() // Truncates a fractional number, like Dart's `toInt()`.
        }
        if (value is JsonPrimitive && value.isString) return value.content.trim().toLongOrNull()
        return null
    }

    fun string(value: JsonElement?, fallback: String = ""): String {
        if (isNull(value)) return fallback
        if (value is JsonPrimitive) return value.content
        return value.toString()
    }

    fun stringOrNull(value: JsonElement?): String? = if (isNull(value)) null else string(value)

    fun bool(value: JsonElement?, fallback: Boolean = false): Boolean {
        if (isBoolean(value)) return (value as JsonPrimitive).booleanOrNull ?: fallback
        numberText(value)?.let { text -> parseDouble(text)?.let { return it != 0.0 } }
        if (value is JsonPrimitive && value.isString) {
            when (value.content.trim().lowercase()) {
                "true", "t", "1" -> return true
                "false", "f", "0" -> return false
            }
        }
        return fallback
    }

    fun obj(value: JsonElement?): JsonObject? = value as? JsonObject

    fun array(value: JsonElement?): JsonArray? = value as? JsonArray
}

/**
 * A parsed timestamp. Dart quirk kept on purpose: a timestamp that carries a zone (`Z` or `+00:00`)
 * parses to a UTC `DateTime`, and its hour / day are then UTC wall-clock values. A zone-less string is
 * local. [isUtc] records which one it was so day and clock-time reads match the Dart engine.
 */
data class PaymentInstant(val instant: Instant, val isUtc: Boolean)

/**
 * Date handling with the same rules as Dart's `DateTime.tryParse` and the payment helpers
 * (`asDateOrNull`, `parseDate`, `parseTimestamp`, `combineDateAndTime`).
 *
 * "Local" is the device's current time zone, read on every call ([zone]).
 */
object PaymentDates {
    val zone: ZoneId get() = ZoneId.systemDefault()

    /** The same pattern Dart's `DateTime.parse` uses. */
    private val pattern = Regex(
        """^([+-]?\d{4,6})-?(\d\d)-?(\d\d)(?:[ T](\d\d)(?::?(\d\d)(?::?(\d\d)(?:[.,](\d+))?)?)?( ?[zZ]| ?([-+])(\d\d)(?::?(\d\d))?)?)?$""",
    )

    /** Dart `DateTime.tryParse`. Does not trim, like Dart. Out-of-range fields roll over, like Dart. */
    fun tryParse(text: String): PaymentInstant? {
        val match = pattern.matchEntire(text) ?: return null
        fun group(index: Int): String? = match.groups[index]?.value
        val year = group(1)?.toIntOrNull() ?: return null
        val month = group(2)?.toIntOrNull() ?: return null
        val day = group(3)?.toIntOrNull() ?: return null
        val hour = group(4)?.toIntOrNull() ?: 0
        val minute = group(5)?.toIntOrNull() ?: 0
        val second = group(6)?.toIntOrNull() ?: 0
        var microsecond = 0
        group(7)?.let { fraction -> microsecond = fraction.take(6).padEnd(6, '0').toIntOrNull() ?: 0 }
        val isUtc = group(8) != null
        val wall = lenient(year, month, day, hour, minute, second) ?: return null
        var instant = runCatching {
            (if (isUtc) wall.toInstant(ZoneOffset.UTC) else wall.atZone(zone).toInstant())
        }.getOrNull() ?: return null
        instant = instant.plusNanos(microsecond * 1_000L)
        val sign = group(9)
        val offsetHours = group(10)?.toIntOrNull()
        if (isUtc && sign != null && offsetHours != null) {
            val offsetMinutes = group(11)?.toIntOrNull() ?: 0
            val offset = offsetHours * 3600L + offsetMinutes * 60L
            // "+05:00" means local = UTC + 5h, so UTC = local - 5h.
            instant = if (sign == "-") instant.plusSeconds(offset) else instant.minusSeconds(offset)
        }
        return PaymentInstant(instant, isUtc)
    }

    /** Builds a wall-clock time, rolling out-of-range fields over (month 13, 25:00) like Dart and Foundation. */
    private fun lenient(year: Int, month: Int, day: Int, hour: Int = 0, minute: Int = 0, second: Int = 0): LocalDateTime? =
        runCatching {
            LocalDateTime.of(year, 1, 1, 0, 0)
                .plusMonths(month - 1L).plusDays(day - 1L)
                .plusHours(hour.toLong()).plusMinutes(minute.toLong()).plusSeconds(second.toLong())
        }.getOrNull()

    /**
     * `asDateOrNull` / `parseDate`: the calendar day of the value (read in UTC when the text had a zone,
     * as Dart does). [trim] mirrors `parseDate`, which trims first.
     */
    fun parseDate(text: String?, trim: Boolean = true): LocalDate? {
        var value = text ?: return null
        if (trim) value = value.trim()
        if (value.isEmpty()) return null
        val parsed = tryParse(value) ?: return null
        return parsed.instant.atZone(if (parsed.isUtc) ZoneOffset.UTC else zone).toLocalDate()
    }

    /** `parseTimestamp`: a full instant, trimmed first. */
    fun parseTimestamp(text: String?): PaymentInstant? {
        val value = text?.trim()?.takeIf { it.isNotEmpty() } ?: return null
        return tryParse(value)
    }

    /** `combineDateAndTime`: a `date` column plus a `time` column ("HH:MM" or "HH:MM:SS") as LOCAL time. */
    fun combine(date: LocalDate?, time: String?): Instant? {
        if (date == null || time == null) return null
        val text = time.trim()
        if (text.isEmpty()) return null
        val parts = text.split(":")
        if (parts.size < 2) return null
        val hours = parts[0].trim().toIntOrNull() ?: return null
        val minutes = parts[1].trim().toIntOrNull() ?: return null
        val wall = lenient(date.year, date.monthValue, date.dayOfMonth, hours, minutes) ?: return null
        return runCatching { wall.atZone(zone).toInstant() }.getOrNull()
    }

    /** Dart `b.difference(a).inMinutes`: whole minutes, truncated toward zero. */
    fun wholeMinutes(start: Instant, end: Instant): Long {
        val duration = Duration.between(start, end)
        // Duration.toMinutes floors negative values; Dart truncates toward zero.
        val micros = runCatching { duration.toNanos() / 1_000 }.getOrElse { duration.seconds * 1_000_000 }
        return micros / 60_000_000
    }

    /** Local midnight of [date] as an instant. */
    fun startOfDay(date: LocalDate): Instant = date.atStartOfDay(zone).toInstant()

    /** A local wall-clock time as an instant (test and mock helper). */
    fun local(year: Int, month: Int, day: Int, hour: Int = 0, minute: Int = 0): Instant =
        LocalDateTime.of(year, month, day, hour, minute).atZone(zone).toInstant()
}
