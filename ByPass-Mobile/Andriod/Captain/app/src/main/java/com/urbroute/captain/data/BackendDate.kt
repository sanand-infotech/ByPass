package com.urbroute.captain.data

import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/** Dates as the backend stores them: ISO-8601 with or without zone and fractions. */
object BackendDate {
    fun parse(raw: String?): Instant? {
        val text = raw?.trim()?.replace(' ', 'T') ?: return null
        if (text.isEmpty()) return null
        runCatching { return OffsetDateTime.parse(text).toInstant() }
        runCatching { return Instant.parse(text) }
        // "+00" offsets (no minutes) from Postgres.
        runCatching { return OffsetDateTime.parse("$text:00").toInstant() }
        runCatching { return LocalDateTime.parse(text).atZone(ZoneId.systemDefault()).toInstant() }
        runCatching { return LocalDate.parse(text.take(10)).atStartOfDay(ZoneId.systemDefault()).toInstant() }
        return null
    }

    /** ISO-8601 with milliseconds and offset, as the Flutter app writes timestamps. */
    fun timestamp(instant: Instant = Instant.now()): String =
        OffsetDateTime.ofInstant(instant, ZoneId.systemDefault()).format(DateTimeFormatter.ISO_OFFSET_DATE_TIME)

    fun dayString(date: LocalDate): String = date.format(DateTimeFormatter.ISO_LOCAL_DATE)
}
