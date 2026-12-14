package com.urbroute.captain.ui.home

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.automirrored.filled.Accessible
import androidx.compose.material.icons.filled.Autorenew
import androidx.compose.material.icons.filled.DirectionsCar
import androidx.compose.material.icons.filled.LocalCafe
import androidx.compose.material.icons.filled.ExpandLess
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material.icons.filled.Tag
import androidx.compose.material.icons.filled.TurnRight
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.unit.dp
import com.urbroute.captain.core.DebugFlags
import com.urbroute.captain.data.PullType
import com.urbroute.captain.data.model.Trip
import com.urbroute.captain.data.model.TripStatus
import com.urbroute.captain.ui.components.PulseRings
import com.urbroute.captain.ui.components.PullRefresh
import com.urbroute.captain.ui.components.RouteIllustration
import com.urbroute.captain.ui.components.RouteIllustrationKind
import com.urbroute.captain.ui.components.SkeletonTripCard
import com.urbroute.captain.ui.components.TripStatusBadge
import com.urbroute.captain.ui.components.Motion
import com.urbroute.captain.ui.components.appear
import com.urbroute.captain.ui.components.pressable
import com.urbroute.captain.ui.components.reduceMotion
import com.urbroute.captain.ui.nav.LocalNavigator
import com.urbroute.captain.ui.state.ShiftViewModel
import com.urbroute.captain.ui.state.TripsViewModel
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Radius
import com.urbroute.captain.ui.theme.Spacing
import com.urbroute.captain.ui.theme.color
import com.urbroute.captain.ui.trips.TripRouteSummary
import com.urbroute.captain.ui.trips.TripRow
import com.urbroute.captain.ui.trips.dialPassenger
import com.urbroute.captain.ui.trips.droppedOffAt
import com.urbroute.captain.ui.trips.openDirections
import com.urbroute.captain.ui.trips.pickupLine
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

/** The three panel heights. */
enum class PanelDetent { Collapsed, Medium, Expanded }

private fun initialDetent(): PanelDetent = when (DebugFlags.panel) {
    "collapsed" -> PanelDetent.Collapsed
    "expanded" -> PanelDetent.Expanded
    else -> PanelDetent.Medium
}

/** Past the first and last detent the panel resists, like a native sheet. */
private fun rubberBand(value: Float, low: Float, high: Float): Float = when {
    value < low -> low - (low - value) * 0.25f
    value > high -> high + (value - high) * 0.25f
    else -> value
}

/**
 * The Home bottom panel. It follows the finger and settles at one of three heights:
 * collapsed (a compact bar), medium (the next trip) and expanded (the whole day with quick actions).
 * Drag anywhere on it while collapsed or medium; when expanded the list scrolls and the header (or an
 * over-scroll at the top of the list) drags it back down. Port of iOS TripsPanel.
 */
@Composable
fun TripsPanel(
    trips: TripsViewModel,
    shift: ShiftViewModel?,
    onPull: (PullType) -> Unit,
    modifier: Modifier = Modifier,
    /** Keep room at the top for the online bar (only shown without shift tracking). */
    reserveTop: Boolean = true,
) {
    val density = LocalDensity.current
    val haptics = LocalHapticFeedback.current
    val reduce = reduceMotion()
    val scope = rememberCoroutineScope()

    var detent by remember { mutableStateOf(initialDetent()) }
    var headerPx by remember { mutableFloatStateOf(with(density) { 132.dp.toPx() }) }
    var primaryPx by remember { mutableFloatStateOf(with(density) { 250.dp.toPx() }) }
    /** Shown height in px; negative until first laid out. */
    var heightPx by remember { mutableFloatStateOf(-1f) }
    /** Height under the finger before rubber-banding. */
    var rawPx by remember { mutableFloatStateOf(0f) }
    var dragging by remember { mutableStateOf(false) }
    var settleTick by remember { mutableIntStateOf(0) }
    val flingVelocity = remember { floatArrayOf(0f) }

    // Detent haptic, not on first show.
    val firstDetent = remember { booleanArrayOf(true) }
    LaunchedEffect(detent) {
        if (firstDetent[0]) firstDetent[0] = false else haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
    }

    BoxWithConstraints(modifier.fillMaxSize()) {
        val statusBarPx = WindowInsets.statusBars.getTop(density).toFloat()
        val available = constraints.maxHeight.toFloat() - statusBarPx
        val px = { dp: Float -> dp * density.density }
        val collapsed = headerPx
        // Expanded leaves a strip of map (and the online bar, when there is one) above the panel.
        val expanded = maxOf(collapsed + px(200f), available - px(if (reserveTop) 104f else 56f))
        val medium = minOf(maxOf(collapsed + px(120f), headerPx + primaryPx + px(16f)), available * 0.70f, expanded)
        fun heightOf(d: PanelDetent) = when (d) {
            PanelDetent.Collapsed -> collapsed
            PanelDetent.Medium -> medium
            PanelDetent.Expanded -> expanded
        }
        val target = heightOf(detent)

        // Settle at the target: after a drag (with its fling velocity) and when measured heights change.
        LaunchedEffect(target, settleTick, dragging) {
            if (dragging) return@LaunchedEffect
            if (heightPx < 0f) { heightPx = target; return@LaunchedEffect }
            val velocity = flingVelocity[0]
            flingVelocity[0] = 0f
            val anim = Animatable(heightPx)
            anim.animateTo(
                target,
                if (reduce) tween(200) else spring(dampingRatio = 0.89f, stiffness = 320f),
                initialVelocity = velocity,
            ) { heightPx = value }
        }

        fun beginDrag() {
            if (!dragging) {
                rawPx = if (heightPx < 0f) target else heightPx
                dragging = true
            }
        }
        fun dragBy(dy: Float) {
            rawPx -= dy
            heightPx = rubberBand(rawPx, collapsed, expanded)
        }
        /** [velocityY] is the finger velocity in px/s, positive downward. */
        fun endDrag(velocityY: Float) {
            // Where the finger was heading, so a flick goes further than a slow drag.
            val projected = rawPx - velocityY * 0.2f
            detent = PanelDetent.entries.minBy { kotlin.math.abs(heightOf(it) - projected) }
            flingVelocity[0] = -velocityY
            settleTick++
            dragging = false
        }
        fun move(to: PanelDetent) {
            detent = to
            settleTick++
        }

        val dragModifier = Modifier.pointerInput(collapsed, medium, expanded) {
            val tracker = VelocityTracker()
            var total = 0f
            detectVerticalDragGestures(
                onDragStart = {
                    tracker.resetTracking()
                    total = 0f
                    beginDrag()
                },
                onVerticalDrag = { change, dy ->
                    change.consume()
                    total += dy
                    tracker.addPosition(change.uptimeMillis, Offset(0f, total))
                    dragBy(dy)
                },
                onDragEnd = { endDrag(tracker.calculateVelocity().y) },
                onDragCancel = { endDrag(0f) },
            )
        }

        // Expanded: the list scrolls; pulling down at its top moves the panel.
        val nested = remember(collapsed, medium, expanded) {
            object : NestedScrollConnection {
                override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
                    if (dragging && source == NestedScrollSource.UserInput && available.y < 0f) {
                        val room = expanded - rawPx
                        val take = minOf(-available.y, room)
                        if (take > 0f) {
                            dragBy(-take)
                            return Offset(0f, -take)
                        }
                    }
                    return Offset.Zero
                }

                override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset {
                    if (source == NestedScrollSource.UserInput && available.y > 0f) {
                        beginDrag()
                        dragBy(available.y)
                        return Offset(0f, available.y)
                    }
                    return Offset.Zero
                }

                override suspend fun onPreFling(available: Velocity): Velocity {
                    if (dragging) {
                        endDrag(available.y)
                        return available
                    }
                    return Velocity.Zero
                }
            }
        }

        val shown = if (heightPx < 0f) target else heightPx
        val reveal = ((shown - collapsed) / px(60f)).coerceIn(0f, 1f)
        val shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp)

        Column(
            Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .height(with(density) { shown.toDp() })
                .shadow(18.dp, shape, ambientColor = Color.Black.copy(alpha = 0.14f), spotColor = Color.Black.copy(alpha = 0.14f))
                .clip(shape)
                .background(Brand.canvas)
                .semantics {
                    customActions = listOf(
                        CustomAccessibilityAction("Expand trips") { move(PanelDetent.Expanded); true },
                        CustomAccessibilityAction("Collapse trips") { move(PanelDetent.Collapsed); true },
                    )
                },
        ) {
            PanelHeader(
                trips = trips,
                shift = shift,
                detent = detent,
                onToggle = { move(if (detent == PanelDetent.Expanded) PanelDetent.Medium else PanelDetent.Expanded) },
                onPull = onPull,
                modifier = Modifier
                    .onSizeChanged { headerPx = it.height.toFloat() }
                    .then(dragModifier)
                    .pointerInput(detent) {
                        detectTapGestures { if (detent == PanelDetent.Collapsed) move(PanelDetent.Medium) }
                    },
            )
            val scroll = rememberScrollState()
            LaunchedEffect(detent) { if (detent != PanelDetent.Expanded) scroll.animateScrollTo(0) }
            Box(
                Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .alpha(reveal)
                    .then(if (detent == PanelDetent.Expanded) Modifier.nestedScroll(nested) else dragModifier),
            ) {
                // Expanded: pulling down at the top of the list reloads (the handle above still drags the
                // panel). Smaller detents don't scroll, so the pull never reaches here and drags the panel.
                PullRefresh(
                    onRefresh = {
                        trips.load()
                        shift?.load()
                    },
                    modifier = Modifier.fillMaxSize(),
                ) {
                    Column(
                        Modifier
                            .fillMaxSize()
                            .verticalScroll(scroll, enabled = detent == PanelDetent.Expanded)
                            .padding(horizontal = Spacing.l)
                            .padding(bottom = Spacing.xl),
                    ) {
                        PanelContent(trips, detent, onPrimaryHeight = { primaryPx = it }, onExpand = { move(PanelDetent.Expanded) })
                    }
                }
            }
        }
    }
}

// MARK: Header

@Composable
private fun PanelHeader(
    trips: TripsViewModel,
    shift: ShiftViewModel?,
    detent: PanelDetent,
    onToggle: () -> Unit,
    onPull: (PullType) -> Unit,
    modifier: Modifier = Modifier,
) {
    val rotation by animateFloatAsState(if (detent == PanelDetent.Expanded) 180f else 0f, Motion.snappy(), label = "chevron")
    Column(
        modifier.fillMaxWidth().padding(horizontal = Spacing.l).padding(bottom = Spacing.m),
        verticalArrangement = Arrangement.spacedBy(Spacing.m),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(
            Modifier
                .padding(top = Spacing.s)
                .size(40.dp, 5.dp)
                .background(Brand.muted.copy(alpha = 0.35f), CircleShape)
                .semantics { contentDescription = "Trips panel. Swipe up for all of today's trips" },
        )
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text("Today", style = AppFont.bold(22), color = Brand.ink)
                AnimatedContent(
                    subtitle(trips, detent),
                    transitionSpec = {
                        (slideInVertically { it / 2 } + fadeIn()) togetherWith (slideOutVertically { -it / 2 } + fadeOut())
                    },
                    label = "subtitle",
                ) {
                    Text(it, style = AppFont.regular(13), color = Brand.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
            Box(
                Modifier
                    .size(36.dp)
                    .background(Brand.surface, CircleShape)
                    .pressable(onClick = onToggle)
                    .semantics { contentDescription = if (detent == PanelDetent.Expanded) "Show less" else "Show all trips" },
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Filled.KeyboardArrowUp, null, Modifier.size(22.dp).rotate(rotation), tint = Brand.ink)
            }
        }
        if (shift != null) {
            val navigator = LocalNavigator.current
            // Tapping the strip (outside its Pull out / Pull in button) opens today's shift history.
            ShiftStrip(shift, onPull, onOpen = {
                shift.select(ShiftViewModel.HistoryRange.LastDays(1))
                navigator.openShiftHistory()
            })
        }
    }
}

private fun subtitle(trips: TripsViewModel, detent: PanelDetent): String {
    if (trips.state !is TripsViewModel.State.Loaded) return "Loading trips…"
    val next = trips.next
    if (detent == PanelDetent.Collapsed && next != null) return "Next ${next.pickupTimeText} · ${next.passengerName}"
    val done = trips.done.count { it.tripStatus == TripStatus.Completed }
    return "${trips.upcoming.size} left · $done done"
}

// MARK: Content

@Composable
private fun PanelContent(trips: TripsViewModel, detent: PanelDetent, onPrimaryHeight: (Float) -> Unit, onExpand: () -> Unit) {
    val navigator = LocalNavigator.current
    val scope = rememberCoroutineScope()
    Column(Modifier.fillMaxWidth().animateContentSize(Motion.snappy()), verticalArrangement = Arrangement.spacedBy(Spacing.l)) {
        Box(Modifier.onSizeChanged { onPrimaryHeight(it.height.toFloat()) }) {
            when (val state = trips.state) {
                TripsViewModel.State.Loading -> SkeletonTripCard()
                is TripsViewModel.State.Failed -> Column(verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
                    Text(state.message, style = AppFont.regular(14), color = Brand.muted)
                    Text(
                        "Try again",
                        style = AppFont.semibold(14),
                        color = Brand.info,
                        modifier = Modifier.pressable(onClick = { scope.launch { trips.load() } }),
                    )
                }
                is TripsViewModel.State.Loaded -> if (trips.upcoming.isEmpty()) {
                    PanelEmptyState(
                        finished = trips.done.count { it.tripStatus == TripStatus.Completed },
                        hadTrips = trips.trips.isNotEmpty(),
                    )
                } else {
                    Column(verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
                        AnimatedContent(
                            trips.next,
                            contentKey = { it?.id },
                            transitionSpec = {
                                (slideInHorizontally { it } + fadeIn()) togetherWith (slideOutHorizontally { -it } + fadeOut())
                            },
                            label = "next",
                        ) { next ->
                            if (next != null) NextTripCard(next, onOpen = { navigator.openTrip(next.id) })
                        }
                        AnimatedVisibility(detent == PanelDetent.Medium && trips.trips.size > 1, enter = fadeIn(), exit = fadeOut()) {
                            Row(
                                Modifier.fillMaxWidth().heightIn(min = 32.dp).pressable(onClick = onExpand),
                                horizontalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterHorizontally),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Icon(Icons.Filled.ExpandLess, null, Modifier.size(18.dp), tint = Brand.muted)
                                Text("Swipe up for all ${trips.trips.size} trips", style = AppFont.medium(13), color = Brand.muted)
                            }
                        }
                    }
                }
            }
        }

        if (trips.state is TripsViewModel.State.Loaded && trips.trips.isNotEmpty()) {
            DayStats(trips, onOpen = { navigator.openTrip(it) })
            val later = trips.upcoming.drop(1)
            if (later.isNotEmpty()) {
                PanelSection("Later today")
                Column {
                    later.forEachIndexed { index, trip ->
                        androidx.compose.runtime.key(trip.id) {
                            TripTimelineCard(trip, isLast = index == later.lastIndex, onOpen = { navigator.openTrip(trip.id) })
                        }
                    }
                }
            }
            if (trips.done.isNotEmpty()) {
                PanelSection("Finished")
                Column(verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
                    trips.done.forEach { trip ->
                        androidx.compose.runtime.key(trip.id) {
                            TripRow(trip, Modifier.alpha(0.75f).pressable(onClick = { navigator.openTrip(trip.id) }))
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun PanelSection(title: String) {
    Text(title, style = AppFont.semibold(15), color = Brand.ink, modifier = Modifier.padding(top = Spacing.xs))
}

@Composable
private fun DayStats(trips: TripsViewModel, onOpen: (Long) -> Unit) {
    val upcoming = trips.upcoming
    val completed = trips.done.filter { it.tripStatus == TripStatus.Completed }
    // To do: the next trip. Done: the most recently dropped-off completed trip (the list is in driver order,
    // not finish order; without drop-off times, the last one). Last pickup: the trip whose time it shows.
    val nextId = upcoming.firstOrNull()?.id
    val lastDoneId = (completed.filter { it.droppedOffAt != null }.maxByOrNull { it.droppedOffAt!! } ?: completed.lastOrNull())?.id
    val lastUpcoming = upcoming.lastOrNull()
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
        Stat("${upcoming.size}", "To do", Brand.warning, Modifier.weight(1f), "stat-todo", nextId?.let { { onOpen(it) } })
        Stat("${completed.size}", "Done", Brand.success, Modifier.weight(1f), "stat-done", lastDoneId?.let { { onOpen(it) } })
        Stat(
            lastUpcoming?.pickupTimeText ?: "—", "Last pickup", Brand.info, Modifier.weight(1f), "stat-last-pickup",
            lastUpcoming?.id?.let { { onOpen(it) } },
        )
    }
}

@Composable
private fun Stat(value: String, label: String, color: Color, modifier: Modifier, tag: String, onClick: (() -> Unit)?) {
    val shape = RoundedCornerShape(14.dp)
    Column(
        modifier
            .testTag(tag)
            .clip(shape)
            .background(Brand.surface, shape)
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(Spacing.m),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        AnimatedContent(value, transitionSpec = {
            (slideInVertically { it / 2 } + fadeIn()) togetherWith (slideOutVertically { -it / 2 } + fadeOut())
        }, label = "stat") {
            Text(it, style = AppFont.bold(18), color = Brand.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            Box(Modifier.size(6.dp).background(color, CircleShape))
            Text(label, style = AppFont.regular(12), color = Brand.muted, maxLines = 1)
        }
    }
}

/** The next pickup, large, with a "View trip" button. */
@Composable
private fun NextTripCard(trip: Trip, onOpen: () -> Unit) {
    val shape = RoundedCornerShape(22.dp)
    Column(
        Modifier
            .fillMaxWidth()
            .shadow(12.dp, shape, ambientColor = Color.Black.copy(alpha = 0.06f), spotColor = Color.Black.copy(alpha = 0.06f))
            .background(Brand.surface, shape)
            .padding(Spacing.l),
        verticalArrangement = Arrangement.spacedBy(Spacing.m),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("NEXT TRIP", style = AppFont.semibold(11), color = Brand.muted, modifier = Modifier.weight(1f))
            TripStatusBadge(trip.tripStatus)
        }
        Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
            Text(trip.pickupTimeText, style = AppFont.bold(28), color = Brand.ink)
            Text(
                trip.passengerName, style = AppFont.medium(15), color = Brand.slate, maxLines = 1, overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(bottom = 5.dp),
            )
        }
        TripRouteSummary(trip)
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 50.dp)
                .background(Brand.yellow, RoundedCornerShape(Radius.control))
                .pressable(onClick = onOpen),
            horizontalArrangement = Arrangement.spacedBy(Spacing.s, Alignment.CenterHorizontally),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("View trip", style = AppFont.semibold(16), color = Brand.onYellow)
            Icon(Icons.AutoMirrored.Filled.ArrowForward, null, Modifier.size(16.dp), tint = Brand.onYellow)
        }
    }
}

/** Shown when nothing is left: a waiting scene, or a small celebration when the day is done. */
@Composable
private fun PanelEmptyState(finished: Int, hadTrips: Boolean) {
    val haptics = LocalHapticFeedback.current
    LaunchedEffect(hadTrips, finished) {
        if (hadTrips && finished > 0) haptics.performHapticFeedback(HapticFeedbackType.Confirm)
    }
    val title = if (hadTrips) "All done for today" else "No trips today"
    val message = when {
        hadTrips && finished > 0 -> "You completed $finished trip${if (finished == 1) "" else "s"}. Great driving!"
        hadTrips -> "Nothing left on your list. New trips from dispatch will show here."
        else -> "Stay pulled out. New trips from dispatch show up here automatically."
    }
    Column(
        Modifier.fillMaxWidth().padding(vertical = Spacing.s).appear(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(Spacing.s),
    ) {
        RouteIllustration(if (hadTrips) RouteIllustrationKind.AllDone else RouteIllustrationKind.Waiting, height = 118.dp)
        Text(title, style = AppFont.semibold(17), color = Brand.ink)
        Text(message, style = AppFont.regular(14), color = Brand.muted, textAlign = TextAlign.Center)
    }
}

// MARK: Shift strip

private val clockFormat: DateTimeFormatter =
    DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT).withZone(ZoneId.systemDefault())

/** Pull-out / pull-in control in the panel header, always one tap away. */
@Composable
private fun ShiftStrip(shift: ShiftViewModel, onPull: (PullType) -> Unit, onOpen: () -> Unit = {}) {
    // Ticks every 30 s so the on-shift duration stays current.
    val now by produceState(Instant.now()) {
        while (true) {
            delay(30_000)
            value = Instant.now()
        }
    }
    val status = shift.status
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(Brand.surface, RoundedCornerShape(16.dp))
            .clickable(onClickLabel = "Open today's shift history", onClick = onOpen)
            .testTag("shift-strip")
            .padding(horizontal = Spacing.m, vertical = Spacing.s + 2.dp)
            .animateContentSize(Motion.snappy()),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Spacing.m),
    ) {
        Box(Modifier.size(28.dp), contentAlignment = Alignment.Center) {
            when (status) {
                ShiftViewModel.Status.OffShift ->
                    Icon(Icons.Filled.DirectionsCar, null, Modifier.size(20.dp), tint = Brand.muted)
                is ShiftViewModel.Status.OnShift -> {
                    PulseRings(Brand.success, size = 10.dp, count = 2, periodMs = 1800)
                    Box(Modifier.size(10.dp).background(Brand.success, CircleShape))
                }
                is ShiftViewModel.Status.OnBreak ->
                    Icon(Icons.Filled.LocalCafe, null, Modifier.size(19.dp).appear(), tint = Brand.warning)
            }
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
            val title = when (status) {
                ShiftViewModel.Status.OffShift -> "Not on shift"
                is ShiftViewModel.Status.OnShift -> "On shift · ${ShiftViewModel.duration(Duration.between(status.since, now))}"
                is ShiftViewModel.Status.OnBreak -> "On break · ${ShiftViewModel.duration(Duration.between(status.since, now))}"
            }
            Text(title, style = AppFont.semibold(14), color = Brand.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
            val detail = when (status) {
                ShiftViewModel.Status.OffShift -> "Pull out to start your day"
                is ShiftViewModel.Status.OnShift -> {
                    val place = shift.openPullOut?.address?.takeIf { it.isNotBlank() }?.let { " · ${it.substringBefore(",")}" } ?: ""
                    "Pulled out ${clockFormat.format(status.since)}$place"
                }
                is ShiftViewModel.Status.OnBreak ->
                    "Pulled in ${clockFormat.format(status.since)} · ${ShiftViewModel.duration(status.worked)} worked today"
            }
            Text(detail, style = AppFont.regular(12), color = Brand.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        when (status) {
            ShiftViewModel.Status.OffShift -> ShiftPill("Pull out", filled = true, hint = "Records your pull-out time and location") { onPull(PullType.PullOut) }
            is ShiftViewModel.Status.OnShift -> ShiftPill("Pull in", filled = false, hint = "Records your pull-in time and location") { onPull(PullType.PullIn) }
            is ShiftViewModel.Status.OnBreak -> ShiftPill("Pull out", filled = true, hint = "Ends your break and records your pull-out") { onPull(PullType.PullOut) }
        }
    }
}

@Composable
private fun ShiftPill(title: String, filled: Boolean, hint: String, onClick: () -> Unit) {
    Box(
        Modifier
            .heightIn(min = 34.dp)
            .background(if (filled) Brand.yellow else Brand.canvas, CircleShape)
            .border(1.dp, if (filled) Color.Transparent else Brand.border, CircleShape)
            .pressable(onClick = onClick)
            .semantics { contentDescription = "$title. $hint" }
            .padding(horizontal = Spacing.m + 2.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(title, style = AppFont.semibold(13), color = if (filled) Brand.onYellow else Brand.ink)
    }
}

// MARK: Timeline card

/** A trip on the day's timeline: time rail on the left, details and quick actions on the right. */
@Composable
private fun TripTimelineCard(trip: Trip, isLast: Boolean, onOpen: () -> Unit) {
    val context = LocalContext.current
    Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(Spacing.m)) {
        Column(
            Modifier.width(62.dp).fillMaxHeight(),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(Spacing.xs),
        ) {
            Text(trip.pickupTimeText, style = AppFont.semibold(13), color = Brand.ink, maxLines = 1)
            trip.laterDayText?.let { Text(it, style = AppFont.medium(10), color = Brand.info, maxLines = 1) }
            Box(
                Modifier
                    .size(10.dp)
                    .border(2.dp, Brand.canvas, CircleShape)
                    .background(trip.tripStatus?.color(Brand) ?: Brand.muted, CircleShape),
            )
            if (!isLast) Box(Modifier.width(2.dp).weight(1f).background(Brand.border))
        }
        Column(
            Modifier
                .weight(1f)
                .padding(bottom = Spacing.s)
                .background(Brand.surface, RoundedCornerShape(18.dp))
                .padding(Spacing.m),
            verticalArrangement = Arrangement.spacedBy(Spacing.m),
        ) {
            Column(Modifier.pressable(onClick = onOpen), verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        trip.passengerName, style = AppFont.semibold(16), color = Brand.ink, maxLines = 1,
                        overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
                    )
                    TripStatusBadge(trip.tripStatus)
                }
                TripRouteSummary(trip)
                Row(horizontalArrangement = Arrangement.spacedBy(Spacing.xs)) {
                    if (trip.wheelChair == true) TimelineChip(Icons.AutoMirrored.Filled.Accessible, "Wheelchair")
                    if (trip.isRoundTrip) TimelineChip(Icons.Filled.Autorenew, "Round trip")
                    trip.uniqueTripNumber?.takeIf { it.isNotBlank() }?.let { TimelineChip(Icons.Filled.Tag, it) }
                }
            }
            val address = trip.pickupLine
            val digits = trip.passengerPhoneDigits
            if (address != null || digits != null) {
                Row(horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
                    if (address != null) QuickAction("Directions", Icons.Filled.TurnRight, Modifier.weight(1f)) { openDirections(context, address) }
                    if (digits != null) QuickAction("Call", Icons.Filled.Phone, Modifier.weight(1f)) { dialPassenger(context, digits) }
                }
            }
        }
    }
}

@Composable
private fun TimelineChip(icon: ImageVector, text: String) {
    Row(
        Modifier.background(Brand.canvas, CircleShape).padding(horizontal = Spacing.s, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Icon(icon, null, Modifier.size(12.dp), tint = Brand.slate)
        Text(text, style = AppFont.medium(11), color = Brand.slate, maxLines = 1)
    }
}

@Composable
private fun QuickAction(title: String, icon: ImageVector, modifier: Modifier, onClick: () -> Unit) {
    Row(
        modifier
            .heightIn(min = 36.dp)
            .background(Brand.canvas, RoundedCornerShape(10.dp))
            .pressable(onClick = onClick),
        horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, null, Modifier.size(16.dp), tint = Brand.ink)
        Text(title, style = AppFont.semibold(13), color = Brand.ink)
    }
}
