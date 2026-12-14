package com.urbroute.captain.ui.shift

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.text.format.DateFormat
import com.urbroute.captain.data.PullType
import com.urbroute.captain.data.model.LatLon
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/** Formatting shared by the pull sheet and shift history. */
internal object ShiftFormat {
    /** "9:41 AM" or "09:41", following the device 12/24-hour setting (iOS `.dateTime.hour().minute()`). */
    fun clock(context: Context, time: Instant): String {
        val pattern = if (DateFormat.is24HourFormat(context)) "HH:mm" else "h:mm a"
        return time.atZone(ZoneId.systemDefault()).format(DateTimeFormatter.ofPattern(pattern, Locale.getDefault()))
    }

    /** "Monday, December 7" (iOS `.weekday(.wide).month().day()`). */
    fun weekdayMonthDay(time: Instant): String =
        time.atZone(ZoneId.systemDefault()).format(DateTimeFormatter.ofPattern("EEEE, MMMM d", Locale.getDefault()))

    /** "Today", "Yesterday" or "Monday, Dec 7". */
    fun dayTitle(date: LocalDate): String {
        val today = LocalDate.now()
        return when (date) {
            today -> "Today"
            today.minusDays(1) -> "Yesterday"
            else -> date.format(DateTimeFormatter.ofPattern("EEEE, MMM d", Locale.getDefault()))
        }
    }

    /** Opens the position in the device's maps app. */
    fun openInMaps(context: Context, point: LatLon, type: PullType) {
        val lat = point.latitude
        val lon = point.longitude
        val uri = Uri.parse("geo:$lat,$lon?q=$lat,$lon(${Uri.encode(type.title)})")
        try {
            context.startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (_: ActivityNotFoundException) {
            val web = Uri.parse("https://www.openstreetmap.org/?mlat=$lat&mlon=$lon#map=17/$lat/$lon")
            runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, web).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        }
    }
}
