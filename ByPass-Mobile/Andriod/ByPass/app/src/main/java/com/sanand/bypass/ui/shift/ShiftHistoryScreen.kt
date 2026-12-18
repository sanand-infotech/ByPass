package com.sanand.bypass.ui.shift

import com.sanand.bypass.core.Distance
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material3.IconButton
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.material.icons.filled.LocalCafe
import androidx.compose.material.icons.filled.Place
import androidx.compose.material.icons.outlined.Speed
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sanand.bypass.core.DebugFlags
import com.sanand.bypass.data.PullEvent
import com.sanand.bypass.data.PullType
import com.sanand.bypass.location.Geo
import com.sanand.bypass.ui.components.ByPassTopBar
import com.sanand.bypass.ui.components.EmptyState
import com.sanand.bypass.ui.components.Hairline
import com.sanand.bypass.ui.components.RouteIllustrationKind
import com.sanand.bypass.ui.components.StatusBadge
import com.sanand.bypass.ui.components.appear
import com.sanand.bypass.ui.components.pressable
import com.sanand.bypass.ui.components.shimmer
import com.sanand.bypass.ui.nav.LocalNavigator
import com.sanand.bypass.ui.state.LocalShift
import com.sanand.bypass.ui.state.ShiftViewModel
import com.sanand.bypass.ui.theme.AppFont
import com.sanand.bypass.ui.theme.Brand
import com.sanand.bypass.ui.theme.Spacing
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * Past pull-outs and pull-ins, one card per day, with times, places, hours and odometer distance (km).
 * Newest first; a date filter narrows it to a quick range, one day or a span of days.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ShiftHistoryScreen() {
    val navigator = LocalNavigator.current
    val shift = LocalShift.current
    var showDatePicker by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxSize().background(Brand.canvas)) {
        ByPassTopBar("Shift history", onBack = navigator::back) {
            if (shift != null) {
                IconButton(onClick = { showDatePicker = true }, modifier = Modifier.testTag("shift-pick-dates")) {
                    Icon(Icons.Outlined.CalendarMonth, "Choose dates", tint = Brand.ink)
                }
            }
        }
        if (shift == null) {
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top = 60.dp)) {
                EmptyState(
                    title = "Shifts unavailable",
                    message = "Your driver profile is not linked to an organization yet, so shifts cannot be shown. Ask dispatch to finish setting up your account.",
                    illustration = RouteIllustrationKind.Quiet,
                )
            }
            return@Column
        }

        val scope = rememberCoroutineScope()
        var refreshing by remember { mutableStateOf(false) }
        LaunchedEffect(Unit) {
            shift.load()
            // Design-mode shortcut: `shiftRange 7 | 30 | month | day | span` preselects a filter, once.
            if (!debugApplied) {
                debugApplied = true
                debugRange(DebugFlags.shiftRange)?.let(shift::select)
                if (DebugFlags.shiftPicker) showDatePicker = true
            }
        }
        val bottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()

        PullToRefreshBox(
            isRefreshing = refreshing,
            onRefresh = {
                scope.launch {
                    refreshing = true
                    try { shift.reloadHistory() } finally { refreshing = false }
                }
            },
            modifier = Modifier.fillMaxSize(),
        ) {
            when (val state = shift.loadState) {
                ShiftViewModel.LoadState.Idle, ShiftViewModel.LoadState.Loading -> Column(
                    Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(Spacing.l),
                ) { Skeleton() }
                is ShiftViewModel.LoadState.Failed -> Column(
                    Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top = 60.dp),
                ) {
                    EmptyState(
                        title = "Shifts unavailable",
                        message = state.message,
                        actionTitle = "Try again",
                        onAction = { scope.launch { shift.load() } },
                    )
                }
                ShiftViewModel.LoadState.Loaded -> {
                    if (shift.days.isEmpty() && shift.range == ShiftViewModel.HistoryRange.Recent) {
                        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top = 60.dp)) {
                            EmptyState(
                                title = "No shifts yet",
                                message = "Start a shift from the Home screen. Your pull-out and pull-in times and places will show here.",
                                illustration = RouteIllustrationKind.Quiet,
                            )
                        }
                    } else {
                        HistoryList(shift, bottom, onPickDates = { showDatePicker = true })
                    }
                }
            }
        }
    }

    if (showDatePicker && shift != null) {
        ShiftDateRangeSheet(
            current = shift.range,
            onApply = shift::select,
            onDismiss = { showDatePicker = false },
        )
    }
}

/** Debug launch extras apply once per process, not every time the screen opens. */
private var debugApplied = false

private fun debugRange(raw: String?): ShiftViewModel.HistoryRange? {
    val today = LocalDate.now()
    return when (raw) {
        "7" -> ShiftViewModel.HistoryRange.LastDays(7)
        "30" -> ShiftViewModel.HistoryRange.LastDays(30)
        "month" -> ShiftViewModel.HistoryRange.ThisMonth
        "day" -> ShiftViewModel.HistoryRange.Custom(today.minusDays(2), today.minusDays(2))
        "span" -> ShiftViewModel.HistoryRange.Custom(today.minusDays(40), today.minusDays(33))
        // Any ISO day (e.g. a Sunday, which the mock never has) for the empty state.
        else -> raw?.let { runCatching { LocalDate.parse(it) }.getOrNull() }?.let { ShiftViewModel.HistoryRange.Custom(it, it) }
    }
}

private val quickRanges = listOf(
    ShiftViewModel.HistoryRange.LastDays(1),
    ShiftViewModel.HistoryRange.Recent,
    ShiftViewModel.HistoryRange.LastDays(7),
    ShiftViewModel.HistoryRange.LastDays(30),
    ShiftViewModel.HistoryRange.ThisMonth,
)

@Composable
private fun HistoryList(shift: ShiftViewModel, bottom: Dp, onPickDates: () -> Unit) {
    val range = shift.range
    val days = shift.historyDays
    val sections = remember(days) { days.groupBy { it.date.withDayOfMonth(1) }.toList() }
    LazyColumn(
        Modifier.fillMaxSize().testTag("shift-history-list"),
        contentPadding = PaddingValues(start = Spacing.l, end = Spacing.l, top = Spacing.s, bottom = Spacing.l + bottom),
        verticalArrangement = Arrangement.spacedBy(Spacing.m),
    ) {
        item(key = "filter") { FilterBar(range, shift::select, onPickDates) }
        item(key = "summary") {
            val isRecent = range == ShiftViewModel.HistoryRange.Recent
            Summary(
                label = if (isRecent) "Last 7 days" else range.title,
                shifts = if (isRecent) shift.weekShifts else shift.rangeShifts,
                hours = if (isRecent) shift.weekHours else shift.rangeHours,
                miles = if (isRecent) null else shift.rangeMiles,
                showMiles = !isRecent,
                loading = shift.isLoadingRange,
            )
        }
        val error = shift.rangeError
        when {
            shift.isLoadingRange -> item(key = "loading") { Skeleton() }
            error != null -> item(key = "error") {
                EmptyState(
                    title = "Shifts unavailable",
                    message = error,
                    actionTitle = "Try again",
                    onAction = shift::retryRange,
                )
            }
            days.isEmpty() -> item(key = "empty") {
                EmptyState(
                    title = "No shifts in this period",
                    message = if (range == ShiftViewModel.HistoryRange.LastDays(1)) "No pull-outs or pull-ins recorded today yet. Pull out to start your shift, or try other dates."
                        else "No pull-outs or pull-ins were recorded for ${range.title}. Try other dates.",
                    illustration = RouteIllustrationKind.Quiet,
                    actionTitle = "Show recent shifts",
                    onAction = { shift.select(ShiftViewModel.HistoryRange.Recent) },
                    modifier = Modifier.testTag("shift-range-empty"),
                )
            }
            else -> {
                var index = 0
                sections.forEach { (month, monthDays) ->
                    if (sections.size > 1) {
                        item(key = "month-$month") {
                            val locale = LocalConfiguration.current.locales[0]
                            Text(
                                month.format(DateTimeFormatter.ofPattern("MMMM yyyy", locale)).uppercase(locale),
                                style = AppFont.semibold(12).copy(letterSpacing = 0.8.sp),
                                color = Brand.muted,
                                modifier = Modifier.padding(top = Spacing.s).semantics { heading() },
                            )
                        }
                    }
                    monthDays.forEach { day ->
                        val delay = minOf(index++, 6) * 40
                        item(key = day.date.toString()) { ShiftDayCard(day, Modifier.appear(delayMs = delay)) }
                    }
                }
            }
        }
    }
}

/** Date chip first (so a chosen day or span is always visible), then the quick ranges. */
@Composable
private fun FilterBar(
    range: ShiftViewModel.HistoryRange,
    onSelect: (ShiftViewModel.HistoryRange) -> Unit,
    onPickDates: () -> Unit,
) {
    val haptics = LocalHapticFeedback.current
    fun pick(r: ShiftViewModel.HistoryRange) {
        if (r != range) haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
        onSelect(r)
    }
    LazyRow(
        // Full-bleed: chips scroll under the screen edge instead of being clipped at the list padding.
        Modifier.fillMaxWidth().bleed(Spacing.l).testTag("shift-filter"),
        contentPadding = PaddingValues(horizontal = Spacing.l, vertical = 2.dp),
        horizontalArrangement = Arrangement.spacedBy(Spacing.s),
    ) {
        item(key = "dates") {
            if (range is ShiftViewModel.HistoryRange.Custom) {
                Chip(range.title, selected = true, icon = Icons.Outlined.CalendarMonth, clearable = true) {
                    pick(ShiftViewModel.HistoryRange.Recent)
                }
            } else {
                Chip("Pick dates", selected = false, icon = Icons.Outlined.CalendarMonth, onClick = onPickDates)
            }
        }
        items(quickRanges, key = { it.title }) { r ->
            Chip(r.title, selected = range == r) { pick(r) }
        }
    }
}

/** Widens the content by [horizontal] on both sides, cancelling the parent's padding. */
private fun Modifier.bleed(horizontal: Dp): Modifier = layout { measurable, constraints ->
    val extra = (horizontal * 2).roundToPx()
    val placeable = measurable.measure(
        constraints.copy(minWidth = constraints.minWidth + extra, maxWidth = constraints.maxWidth + extra),
    )
    layout(constraints.maxWidth, placeable.height) { placeable.place(-extra / 2, 0) }
}

@Composable
private fun Chip(
    title: String,
    selected: Boolean,
    icon: ImageVector? = null,
    clearable: Boolean = false,
    onClick: () -> Unit,
) {
    val content = if (selected) Brand.onPrimary else Brand.slate
    val shape = CircleShape
    Row(
        Modifier
            .heightIn(min = 36.dp)
            .background(if (selected) Brand.primary else Brand.surface, shape)
            .border(1.dp, if (selected) Color.Transparent else Brand.border, shape)
            .clip(shape)
            .pressable(onClick = onClick)
            .semantics {
                this.selected = selected
                role = Role.Button
                if (clearable) stateDescription = "Clears the date filter"
            }
            .padding(horizontal = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        if (icon != null) Icon(icon, null, Modifier.size(15.dp), tint = content)
        Text(title, style = AppFont.semibold(13), color = content, maxLines = 1)
        if (clearable) Icon(Icons.Filled.Close, null, Modifier.size(13.dp), tint = content)
    }
}

@Composable
private fun Summary(label: String, shifts: Int, hours: Double, miles: Double?, showMiles: Boolean, loading: Boolean) {
    Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
        val tile = Modifier.weight(1f).fillMaxHeight()
        Stat("$shifts", if (shifts == 1) "shift" else "shifts", label, loading, tile)
        Stat(String.format(Locale.US, "%.1f", hours), "hours", label, loading, tile)
        if (showMiles) Stat(miles?.let { "${it.toLong()}" } ?: "—", Distance.UNIT, "Odometer", loading, tile)
    }
}

@Composable
private fun Stat(value: String, unit: String, label: String, loading: Boolean, modifier: Modifier = Modifier) {
    Column(
        modifier
            .background(Brand.surface, RoundedCornerShape(18.dp))
            .padding(horizontal = 14.dp, vertical = Spacing.m + 2.dp)
            .semantics(mergeDescendants = true) {},
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        if (loading) {
            // Placeholder while the range loads (iOS `.redacted`).
            Box(Modifier.padding(vertical = 6.dp).fillMaxWidth(0.7f).height(22.dp).background(Brand.border, RoundedCornerShape(6.dp)).shimmer())
        } else {
            Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                AnimatedContent(
                    value,
                    transitionSpec = { (slideInVertically { it / 2 } + fadeIn()) togetherWith (slideOutVertically { -it / 2 } + fadeOut()) },
                    label = "stat",
                ) { Text(it, style = AppFont.bold(24), color = Brand.ink, maxLines = 1, softWrap = false) }
                Text(unit, style = AppFont.medium(13), color = Brand.muted, maxLines = 1, modifier = Modifier.padding(bottom = 5.dp))
            }
        }
        Text(label, style = AppFont.regular(12), color = Brand.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun Skeleton() {
    Column(verticalArrangement = Arrangement.spacedBy(Spacing.m)) {
        repeat(3) {
            Box(
                Modifier.fillMaxWidth().height(170.dp)
                    .background(Brand.surface, RoundedCornerShape(22.dp))
                    .shimmer(),
            )
        }
    }
}

@Composable
private fun ShiftDayCard(day: ShiftViewModel.Day, modifier: Modifier = Modifier) {
    val shape = RoundedCornerShape(22.dp)
    val isToday = day.date == LocalDate.now()
    Column(
        modifier
            .fillMaxWidth()
            .shadow(4.dp, shape, ambientColor = Color.Black.copy(alpha = 0.04f), spotColor = Color.Black.copy(alpha = 0.04f))
            .background(Brand.surface, shape)
            .padding(Spacing.l),
        verticalArrangement = Arrangement.spacedBy(Spacing.m),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(ShiftFormat.dayTitle(day.date), style = AppFont.semibold(16), color = Brand.ink, modifier = Modifier.weight(1f))
            val duration = day.duration
            if (duration != null) {
                StatusBadge(ShiftViewModel.duration(duration), Brand.info)
            } else if (day.isOpen) {
                StatusBadge(if (isToday) "On shift" else "No pull-in", if (isToday) Brand.success else Brand.warning)
            }
        }

        Column {
            val sessions = day.sessions.ifEmpty { listOf(ShiftViewModel.Session(null, null)) }
            sessions.forEachIndexed { index, session ->
                PullRow(PullType.PullOut, session.pullOut, isLast = false)
                PullRow(PullType.PullIn, session.pullIn, isLast = index == sessions.lastIndex)
                if (index < sessions.lastIndex) {
                    Row(
                        Modifier.padding(start = 24.dp, top = Spacing.xs, bottom = Spacing.xs),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Icon(Icons.Filled.LocalCafe, null, Modifier.size(14.dp), tint = Brand.muted)
                        Text(
                            ShiftViewModel.Day.breakBetween(session, sessions[index + 1])
                                ?.let { "Break · ${ShiftViewModel.duration(it)}" } ?: "Break",
                            style = AppFont.medium(12), color = Brand.muted,
                        )
                    }
                }
            }
        }
        if (day.sessions.size > 1) {
            Text("${day.sessions.size} shifts · breaks not counted in hours", style = AppFont.regular(12), color = Brand.muted)
        }

        day.miles?.let { miles ->
            Hairline()
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
                Icon(Icons.Outlined.Speed, null, Modifier.size(16.dp), tint = Brand.slate)
                Text("${miles.toLong()} ${Distance.UNIT} on the odometer", style = AppFont.medium(13), color = Brand.slate)
            }
        }
    }
}

/** One pull in a day card: dot on a timeline, time, place (opens in Maps), odometer. */
@Composable
private fun PullRow(type: PullType, event: PullEvent?, isLast: Boolean) {
    val context = LocalContext.current
    val color = if (type == PullType.PullOut) Brand.success else Brand.info
    var resolvedAddress by remember(event?.id) { mutableStateOf<String?>(null) }
    LaunchedEffect(event?.id) {
        // Older rows have only coordinates: look the address up for display.
        val coordinate = event?.coordinate
        if (event?.address == null && coordinate != null) resolvedAddress = Geo.address(coordinate)
    }
    val place = event?.address ?: resolvedAddress
    val surface = Brand.surface

    Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(Spacing.m)) {
        Column(Modifier.width(12.dp).fillMaxHeight(), horizontalAlignment = Alignment.CenterHorizontally) {
            Box(
                Modifier
                    .padding(top = 4.dp)
                    .size(12.dp)
                    .background(if (event == null) Brand.border else color, CircleShape)
                    .border(2.dp, surface, CircleShape),
            )
            if (!isLast) Box(Modifier.width(2.dp).weight(1f).background(Brand.border))
        }

        Column(
            Modifier.weight(1f).padding(bottom = if (isLast) 0.dp else Spacing.m),
            verticalArrangement = Arrangement.spacedBy(3.dp),
        ) {
            Row(verticalAlignment = Alignment.Bottom) {
                Text(
                    type.title.uppercase(),
                    style = AppFont.semibold(11).copy(letterSpacing = 0.6.sp),
                    color = Brand.muted,
                    modifier = Modifier.weight(1f),
                )
                val odometer = event?.odometer
                if (!odometer.isNullOrEmpty()) {
                    Text("$odometer ${Distance.UNIT}", style = AppFont.medium(12).copy(fontFeatureSettings = "tnum"), color = Brand.muted)
                }
            }
            if (event != null) {
                Text(ShiftFormat.clock(context, event.time), style = AppFont.bold(18), color = Brand.ink)
                val coordinate = event.coordinate
                if (coordinate != null) {
                    Row(
                        Modifier
                            .clickable { ShiftFormat.openInMaps(context, coordinate, type) }
                            .semantics { onClick(label = "Opens in Maps") { ShiftFormat.openInMaps(context, coordinate, type); true } },
                        verticalAlignment = Alignment.Top,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Icon(Icons.Filled.Place, null, Modifier.size(16.dp).padding(top = 1.dp), tint = Brand.info)
                        Text(
                            place ?: String.format(Locale.US, "%.4f, %.4f", coordinate.latitude, coordinate.longitude),
                            style = AppFont.regular(13),
                            color = Brand.info,
                            maxLines = 2,
                        )
                    }
                } else {
                    Text("Location not recorded", style = AppFont.regular(13), color = Brand.muted)
                }
            } else {
                Text("Not recorded", style = AppFont.medium(15), color = Brand.muted)
            }
        }
    }
}
