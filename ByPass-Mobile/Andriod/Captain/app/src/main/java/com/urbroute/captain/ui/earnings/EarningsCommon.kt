package com.urbroute.captain.ui.earnings

import android.text.format.DateFormat
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.CenterAlignedTopAppBar
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.urbroute.captain.data.model.Trip
import com.urbroute.captain.data.payments.PaymentDates
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Spacing
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.time.temporal.WeekFields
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

/** Earnings filter. Port of iOS `EarningsPeriod`. */
enum class EarningsPeriod(val title: String) {
    AllTime("All time"),
    Monthly("This month"),
    Weekly("This week"),
    IndividualTrip("Individual trip");

    fun includes(trip: Trip, selectedTripId: Long?, today: LocalDate = LocalDate.now(), locale: Locale = Locale.getDefault()): Boolean {
        if (this == IndividualTrip) return trip.id == selectedTripId
        if (this == AllTime) return true
        val day = PaymentDates.parseDate(trip.tripDate ?: trip.appointmentDate) ?: return false
        if (this == Monthly) return day.year == today.year && day.month == today.month
        // Calendar weeks in the device locale, like iOS `Calendar.current`.
        val fields = WeekFields.of(locale)
        val start = today.with(fields.dayOfWeek(), 1)
        return !day.isBefore(start) && day.isBefore(start.plusDays(7))
    }
}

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

/**
 * Full-height modal sheet with an iOS-style inline navigation bar: Cancel / Done on the left and a centred title.
 * [content] receives a close action that animates the sheet away.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun SettlementSheet(
    title: String,
    closeTitle: String,
    onDismiss: () -> Unit,
    content: @Composable (close: () -> Unit) -> Unit,
) {
    val state = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    val close: () -> Unit = { scope.launch { state.hide() }.invokeOnCompletion { onDismiss() } }
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = state,
        containerColor = Brand.canvas,
        dragHandle = null,
    ) {
        Column(Modifier.fillMaxSize().padding(top = Spacing.s).imePadding()) {
            CenterAlignedTopAppBar(
                title = { Text(title, style = AppFont.semibold(17), color = Brand.ink) },
                navigationIcon = {
                    TextButton(onClick = close, modifier = Modifier.testTag("sheet-close")) {
                        Text(closeTitle, style = AppFont.regular(16), color = Brand.info)
                    }
                },
                windowInsets = WindowInsets(0),
                colors = TopAppBarDefaults.topAppBarColors(containerColor = Brand.canvas),
            )
            Box(Modifier.weight(1f).fillMaxWidth()) { content(close) }
        }
    }
}

/** Surface card with a hairline border and [spacing] between children (iOS `.card()`). */
@Composable
internal fun SettlementCard(
    modifier: Modifier = Modifier,
    spacing: androidx.compose.ui.unit.Dp = Spacing.s,
    content: @Composable androidx.compose.foundation.layout.ColumnScope.() -> Unit,
) {
    val shape = androidx.compose.foundation.shape.RoundedCornerShape(com.urbroute.captain.ui.theme.Radius.card)
    Column(
        modifier
            .fillMaxWidth()
            .background(Brand.surface, shape)
            .border(1.dp, Brand.border, shape)
            .padding(Spacing.l),
        verticalArrangement = Arrangement.spacedBy(spacing),
        content = content,
    )
}
