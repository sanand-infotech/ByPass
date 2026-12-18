package com.sanand.bypass.ui.earnings

import android.text.format.DateFormat
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.Icon
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.ui.graphics.Color
import com.sanand.bypass.ui.theme.Radius
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.sanand.bypass.data.model.Trip
import com.sanand.bypass.data.payments.PaymentDates
import com.sanand.bypass.ui.theme.AppFont
import com.sanand.bypass.ui.theme.Brand
import com.sanand.bypass.ui.theme.Spacing
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale

/** Date texts matching the iOS `formatted(...)` styles, in the device locale. */
internal object EarningsDates {
    private fun skeleton(skeleton: String): DateTimeFormatter {
        val locale = Locale.getDefault()
        return DateTimeFormatter.ofPattern(DateFormat.getBestDateTimePattern(locale, skeleton), locale)
    }

    private fun local(instant: Instant) = instant.atZone(ZoneId.systemDefault())

    /** `.dateTime.weekday(.wide).month(.abbreviated).day()`: "Monday, Dec 14". */
    fun weekdayMonthDay(day: LocalDate): String = day.format(skeleton("EEEEMMMd"))

    /** `.dateTime.month(.abbreviated).day()`: "Dec 7". */
    fun monthDay(day: LocalDate): String = day.format(skeleton("MMMd"))

    /** `.dateTime.weekday(.abbreviated).month(.abbreviated).day()`: "Sat, Dec 5". */
    fun shortWeekdayMonthDay(day: LocalDate): String = day.format(skeleton("EEEMMMd"))

    /** `date: .abbreviated, time: .omitted`: "Dec 6, 2026". */
    fun date(day: LocalDate): String = day.format(DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM))
    fun date(instant: Instant): String = date(local(instant).toLocalDate())

    /** `date: .complete`: "Monday, December 14, 2026". */
    fun fullDate(day: LocalDate): String = day.format(DateTimeFormatter.ofLocalizedDate(FormatStyle.FULL))

    /** `date: .abbreviated, time: .shortened`: "Dec 6, 2026, 9:41 AM". */
    fun dateTime(instant: Instant): String =
        local(instant).format(DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT))

    /** `.dateTime.month(.abbreviated).day().hour().minute()`: "Dec 6, 9:41 AM". */
    fun monthDayTime(instant: Instant): String = local(instant).format(skeleton("MMMdjmm"))
}

/** "Trip UR-1031 · Sat, Nov 28" (iOS `tripTitle`). */
internal fun tripTitle(trip: Trip): String {
    val number = (trip.uniqueTripNumber ?: trip.tripNumber)?.takeIf { it.isNotEmpty() }
    val label = number?.let { "Trip $it" } ?: "Trip ${trip.id}"
    val day = PaymentDates.parseDate(trip.tripDate)?.let(EarningsDates::shortWeekdayMonthDay)
    return listOfNotNull(label, day).joinToString(" · ")
}

/** "Trip UR-1031" (iOS `EarningsView.tripLabel`). */
internal fun tripLabel(trip: Trip): String =
    (trip.uniqueTripNumber ?: trip.tripNumber)?.takeIf { it.isNotEmpty() }?.let { "Trip $it" } ?: "Trip ${trip.id}"

/** Upper-case grey card title (iOS `sectionTitle`). */
@Composable
internal fun SectionTitle(text: String, modifier: Modifier = Modifier) {
    Text(text, style = AppFont.semibold(12).copy(letterSpacing = androidx.compose.ui.unit.TextUnit(0.6f, androidx.compose.ui.unit.TextUnitType.Sp)), color = Brand.muted, modifier = modifier.padding(bottom = Spacing.xs))
}

/** Title left, value right (iOS `row(_:_:)`). */
@Composable
internal fun ValueRow(title: String, value: String, modifier: Modifier = Modifier) {
    Row(modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
        Text(title, style = AppFont.regular(14), color = Brand.muted, modifier = Modifier.padding(end = Spacing.m))
        Text(value, style = AppFont.medium(14), color = Brand.ink, textAlign = TextAlign.End, modifier = Modifier.weight(1f))
    }
}

/** Rounded multi-line text field on the surface colour (iOS `TextField(axis: .vertical)`). */
@Composable
internal fun NoteField(
    value: String,
    onValueChange: (String) -> Unit,
    placeholder: String,
    minLines: Int,
    maxLines: Int,
    modifier: Modifier = Modifier,
) {
    TextField(
        value = value,
        onValueChange = onValueChange,
        placeholder = { Text(placeholder, style = AppFont.regular(15), color = Brand.muted) },
        textStyle = AppFont.regular(15).copy(color = Brand.ink),
        minLines = minLines,
        maxLines = maxLines,
        shape = RoundedCornerShape(Radius.control),
        colors = TextFieldDefaults.colors(
            focusedContainerColor = Brand.surface,
            unfocusedContainerColor = Brand.surface,
            focusedIndicatorColor = Color.Transparent,
            unfocusedIndicatorColor = Color.Transparent,
            cursorColor = Brand.primary,
        ),
        modifier = modifier.fillMaxWidth(),
    )
}

@Composable
internal fun ErrorLabel(text: String) {
    Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(Spacing.xs)) {
        Icon(Icons.Filled.Warning, null, Modifier.size(16.dp), tint = Brand.danger)
        Text(text, style = AppFont.regular(13), color = Brand.danger)
    }
}
