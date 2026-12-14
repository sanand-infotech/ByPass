package com.urbroute.captain.ui.shift

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerColors
import androidx.compose.material3.DatePickerDefaults
import androidx.compose.material3.DateRangePicker
import androidx.compose.material3.DisplayMode
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SelectableDates
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberDateRangePickerState
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import com.urbroute.captain.ui.state.ShiftViewModel
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Spacing
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.time.temporal.ChronoUnit

/** Picks one day or a span of days for Shift history. Future days cannot be chosen. Port of iOS ShiftDateRangeSheet. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun ShiftDateRangeSheet(
    current: ShiftViewModel.HistoryRange,
    onApply: (ShiftViewModel.HistoryRange) -> Unit,
    onDismiss: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val today = remember { LocalDate.now() }
    val custom = current as? ShiftViewModel.HistoryRange.Custom
    val customStart = custom?.let { minOf(it.start, it.end) }
    val customEnd = custom?.let { maxOf(it.start, it.end) }
    val startsSingle = custom == null || customStart == customEnd

    var single by remember { mutableStateOf(startsSingle) }
    val dayState = rememberDatePickerState(
        initialSelectedDateMillis = (if (startsSingle && customStart != null) customStart else today).utcMillis(),
        selectableDates = PastAndToday,
    )
    val spanState = rememberDateRangePickerState(
        initialSelectedStartDateMillis = (if (!startsSingle) customStart!! else today.minusDays(6)).utcMillis(),
        initialSelectedEndDateMillis = (if (!startsSingle) customEnd!! else today).utcMillis(),
        selectableDates = PastAndToday,
    )

    fun close(apply: ShiftViewModel.HistoryRange? = null) {
        apply?.let(onApply)
        scope.launch { sheetState.hide() }.invokeOnCompletion { onDismiss() }
    }

    val choice: ShiftViewModel.HistoryRange? = if (single) {
        dayState.selectedDateMillis?.localDate()?.let { ShiftViewModel.HistoryRange.Custom(it, it) }
    } else {
        // A start without an end yet counts as that one day.
        spanState.selectedStartDateMillis?.localDate()?.let { start ->
            ShiftViewModel.HistoryRange.Custom(start, spanState.selectedEndDateMillis?.localDate() ?: start)
        }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = Brand.canvas,
        dragHandle = null,
    ) {
        Column(Modifier.fillMaxSize().testTag("shift-date-sheet")) {
            // Title bar, like the iOS inline title with Cancel and Show.
            Box(Modifier.fillMaxWidth().height(52.dp).padding(horizontal = Spacing.s)) {
                TextButton(onClick = { close() }, modifier = Modifier.align(Alignment.CenterStart)) {
                    Text("Cancel", style = AppFont.medium(16), color = Brand.info)
                }
                Text("Choose dates", style = AppFont.semibold(17), color = Brand.ink, modifier = Modifier.align(Alignment.Center))
                TextButton(
                    onClick = { close(choice) },
                    enabled = choice != null,
                    modifier = Modifier.align(Alignment.CenterEnd).testTag("shift-date-show"),
                ) {
                    Text("Show", style = AppFont.semibold(16), color = if (choice != null) Brand.info else Brand.muted)
                }
            }

            SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(horizontal = Spacing.l)) {
                listOf("Single day" to true, "Date range" to false).forEachIndexed { index, (title, isSingle) ->
                    SegmentedButton(
                        selected = single == isSingle,
                        onClick = { single = isSingle },
                        shape = SegmentedButtonDefaults.itemShape(index, 2),
                        icon = {},
                        colors = SegmentedButtonDefaults.colors(
                            activeContainerColor = Brand.yellow,
                            activeContentColor = Brand.onYellow,
                            activeBorderColor = Brand.border,
                            inactiveContainerColor = Brand.surface,
                            inactiveContentColor = Brand.slate,
                            inactiveBorderColor = Brand.border,
                        ),
                    ) { Text(title, style = AppFont.semibold(14)) }
                }
            }

            val colors = pickerColors()
            if (single) {
                DatePicker(
                    state = dayState,
                    modifier = Modifier.fillMaxWidth().weight(1f).padding(top = Spacing.s),
                    title = null,
                    showModeToggle = false,
                    colors = colors,
                )
            } else {
                val days = spanState.selectedStartDateMillis?.let { start ->
                    ChronoUnit.DAYS.between(start.localDate(), (spanState.selectedEndDateMillis ?: start).localDate()) + 1
                }
                DateRangePicker(
                    state = spanState,
                    modifier = Modifier.fillMaxWidth().weight(1f).padding(top = Spacing.s),
                    title = null,
                    showModeToggle = false,
                    colors = colors,
                )
                Text(
                    when (days) {
                        null -> "Choose a start day"
                        1L -> "1 day selected"
                        else -> "$days days selected"
                    },
                    style = AppFont.regular(13),
                    color = Brand.muted,
                    modifier = Modifier.padding(horizontal = Spacing.l, vertical = Spacing.m),
                )
            }
        }
    }
}

/** Today and earlier: shifts cannot be in the future. Picker millis are UTC midnights. */
@OptIn(ExperimentalMaterial3Api::class)
private object PastAndToday : SelectableDates {
    override fun isSelectableDate(utcTimeMillis: Long) = utcTimeMillis <= LocalDate.now().utcMillis()
    override fun isSelectableYear(year: Int) = year <= LocalDate.now().year
}

private fun LocalDate.utcMillis(): Long = atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()
private fun Long.localDate(): LocalDate = Instant.ofEpochMilli(this).atOffset(ZoneOffset.UTC).toLocalDate()

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun pickerColors(): DatePickerColors {
    val brand = Brand
    return DatePickerDefaults.colors(
        containerColor = brand.canvas,
        headlineContentColor = brand.ink,
        weekdayContentColor = brand.muted,
        subheadContentColor = brand.muted,
        navigationContentColor = brand.ink,
        yearContentColor = brand.ink,
        currentYearContentColor = brand.ink,
        selectedYearContentColor = brand.onYellow,
        selectedYearContainerColor = brand.yellow,
        dayContentColor = brand.ink,
        disabledDayContentColor = brand.muted.copy(alpha = 0.4f),
        selectedDayContentColor = brand.onYellow,
        selectedDayContainerColor = brand.yellow,
        todayContentColor = brand.ink,
        todayDateBorderColor = brand.yellow,
        dayInSelectionRangeContentColor = brand.ink,
        dayInSelectionRangeContainerColor = brand.yellow.copy(alpha = 0.25f),
        dividerColor = brand.border,
    )
}
