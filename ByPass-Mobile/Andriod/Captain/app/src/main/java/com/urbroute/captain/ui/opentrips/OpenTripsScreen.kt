package com.urbroute.captain.ui.opentrips

import android.text.format.DateUtils
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Accessible
import androidx.compose.material.icons.outlined.CalendarToday
import androidx.compose.material.icons.outlined.Feedback
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.Sync
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.urbroute.captain.data.OpenTrip
import com.urbroute.captain.ui.components.CaptainTopBar
import com.urbroute.captain.ui.components.EmptyState
import com.urbroute.captain.ui.components.RouteIllustrationKind
import com.urbroute.captain.ui.components.RouteSummary
import com.urbroute.captain.ui.components.SkeletonTripCard
import com.urbroute.captain.ui.components.StatusBadge
import com.urbroute.captain.ui.components.appear
import com.urbroute.captain.ui.components.pressable
import com.urbroute.captain.ui.nav.LocalNavigator
import com.urbroute.captain.ui.nav.Tab
import com.urbroute.captain.ui.state.LocalOpenTrips
import com.urbroute.captain.ui.state.LocalTrips
import com.urbroute.captain.ui.state.OpenTripsViewModel
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Radius
import com.urbroute.captain.ui.theme.Spacing
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

/** "Open trips": trips declined by drivers that any driver, including the one who declined, can take. */
@Composable
fun OpenTripsScreen() {
    val model = LocalOpenTrips.current
    Column(Modifier.fillMaxSize().background(Brand.canvas)) {
        CaptainTopBar("Open trips")
        if (model == null) {
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top = 60.dp)) {
                EmptyState(
                    title = "Open trips unavailable",
                    message = "Your driver profile is not linked to an organization yet, so open trips cannot be shown. Ask dispatch to finish setting up your account.",
                    illustration = RouteIllustrationKind.Quiet,
                )
            }
        } else {
            OpenTripsContent(model)
        }
    }
}

private data class Notice(val title: String, val text: String, val offersTrips: Boolean = false)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun OpenTripsContent(model: OpenTripsViewModel) {
    val trips = LocalTrips.current
    val navigator = LocalNavigator.current
    val haptics = LocalHapticFeedback.current
    val scope = rememberCoroutineScope()
    var refreshing by remember { mutableStateOf(false) }
    var confirming by remember { mutableStateOf<OpenTrip?>(null) }
    var notice by remember { mutableStateOf<Notice?>(null) }

    LaunchedEffect(Unit) { model.load() }

    fun accept(item: OpenTrip) {
        scope.launch {
            val error = model.accept(item)
            if (error != null) {
                haptics.performHapticFeedback(HapticFeedbackType.Reject)
                notice = Notice("Could not accept", error)
                model.load()
            } else {
                trips.load()
                val day = item.trip?.laterDayText?.let { " for $it" } ?: ""
                haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                notice = Notice(
                    "Trip accepted",
                    "${item.trip?.passengerName ?: "The trip"}$day is now in your Trips list, ready to start.",
                    offersTrips = true,
                )
            }
        }
    }

    PullToRefreshBox(
        isRefreshing = refreshing,
        onRefresh = {
            scope.launch {
                refreshing = true
                try { model.load() } finally { refreshing = false }
            }
        },
        modifier = Modifier.fillMaxSize(),
    ) {
        when (val state = model.state) {
            OpenTripsViewModel.State.Loading -> Column(
                Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(Spacing.l)
                    .testTag("open-trips-loading"),
                verticalArrangement = Arrangement.spacedBy(Spacing.m),
            ) {
                repeat(3) { SkeletonTripCard() }
            }
            is OpenTripsViewModel.State.Failed -> Column(
                Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top = 60.dp),
            ) {
                EmptyState(
                    title = "Open trips unavailable",
                    message = state.message,
                    actionTitle = "Try again",
                    onAction = { scope.launch { model.load() } },
                )
            }
            OpenTripsViewModel.State.Loaded -> if (model.items.isEmpty()) {
                Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top = 60.dp)) {
                    EmptyState(
                        title = "No open trips",
                        message = "When a driver declines a trip it shows up here, and you can take it.",
                        illustration = RouteIllustrationKind.Quiet,
                    )
                }
            } else {
                LazyColumn(
                    Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(Spacing.l),
                    verticalArrangement = Arrangement.spacedBy(Spacing.m),
                ) {
                    item(key = "intro") {
                        Text(
                            "Trips declined by drivers. Accept one to add it to your trips.",
                            style = AppFont.regular(13),
                            color = Brand.muted,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                    items(model.items, key = { it.id }) { item ->
                        OpenTripCard(
                            item = item,
                            declinedByMe = item.cancelledBy == model.driverId,
                            isAccepting = model.acceptingId == item.id,
                            isDisabled = model.acceptingId != null,
                            onAccept = { confirming = item },
                            modifier = Modifier.animateItem(),
                        )
                    }
                }
            }
        }
    }

    confirming?.let { item ->
        AlertDialog(
            onDismissRequest = { confirming = null },
            title = { Text("Accept this trip?", style = AppFont.semibold(18)) },
            text = {
                Text(
                    "${item.trip?.passengerName ?: "This trip"} will be added to your trips and the passenger will be told a driver is on the way.",
                    style = AppFont.regular(14),
                )
            },
            confirmButton = {
                TextButton(
                    onClick = { confirming = null; accept(item) },
                    modifier = Modifier.testTag("open-trip-confirm"),
                ) { Text("Accept trip", style = AppFont.semibold(15), color = Brand.info) }
            },
            dismissButton = {
                TextButton(onClick = { confirming = null }) { Text("Not now", style = AppFont.medium(15), color = Brand.info) }
            },
            containerColor = Brand.surface,
            titleContentColor = Brand.ink,
            textContentColor = Brand.slate,
        )
    }

    notice?.let { current ->
        AlertDialog(
            onDismissRequest = { notice = null },
            title = { Text(current.title, style = AppFont.semibold(18)) },
            text = { Text(current.text, style = AppFont.regular(14)) },
            confirmButton = {
                if (current.offersTrips) {
                    TextButton(
                        onClick = {
                            notice = null
                            navigator.selectTab(Tab.Trips)
                        },
                        modifier = Modifier.testTag("open-trip-view-trips"),
                    ) { Text("View in Trips", style = AppFont.semibold(15), color = Brand.info) }
                } else {
                    TextButton(onClick = { notice = null }) { Text("OK", style = AppFont.semibold(15), color = Brand.info) }
                }
            },
            dismissButton = if (current.offersTrips) {
                { TextButton(onClick = { notice = null }) { Text("OK", style = AppFont.medium(15), color = Brand.info) } }
            } else {
                null
            },
            containerColor = Brand.surface,
            titleContentColor = Brand.ink,
            textContentColor = Brand.slate,
        )
    }
}

@Composable
private fun OpenTripCard(
    item: OpenTrip,
    declinedByMe: Boolean,
    isAccepting: Boolean,
    isDisabled: Boolean,
    onAccept: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val trip = item.trip
    val shape = RoundedCornerShape(22.dp)
    Column(
        modifier
            .fillMaxWidth()
            .appear()
            .shadow(6.dp, shape, ambientColor = Color.Black.copy(alpha = 0.05f), spotColor = Color.Black.copy(alpha = 0.05f))
            .background(Brand.surface, shape)
            .padding(Spacing.l)
            .testTag("open-trip-${item.id}"),
        verticalArrangement = Arrangement.spacedBy(Spacing.m),
    ) {
        Row(verticalAlignment = Alignment.Top) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(trip?.passengerName ?: "Trip ${item.tripId}", style = AppFont.semibold(17), color = Brand.ink)
                Text(subtitle(item), style = AppFont.regular(13), color = Brand.muted)
            }
            if (declinedByMe) StatusBadge("You declined", Brand.info)
        }

        val reason = item.reason
        if (!reason.isNullOrEmpty()) {
            Row(
                Modifier
                    .fillMaxWidth()
                    .background(Brand.canvas, RoundedCornerShape(10.dp))
                    .padding(horizontal = Spacing.m, vertical = Spacing.s),
                horizontalArrangement = Arrangement.spacedBy(Spacing.s),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(Icons.Outlined.Feedback, null, Modifier.size(16.dp), tint = Brand.slate)
                Text(reason, style = AppFont.medium(13), color = Brand.slate)
            }
        }

        RouteSummary(
            pickup = trip?.pickUpAddress?.singleLine.orEmpty(),
            dropOff = trip?.dropOffAddress?.singleLine ?: trip?.destinationName.orEmpty(),
        )

        Row(horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
            Chip(Icons.Outlined.Schedule, trip?.pickupTimeText ?: "--")
            val date = trip?.tripDate ?: trip?.appointmentDate
            if (!date.isNullOrEmpty()) Chip(Icons.Outlined.CalendarToday, day(date))
            if (trip?.isRoundTrip == true) Chip(Icons.Outlined.Sync, "Round trip")
            if (trip?.wheelChair == true) Chip(Icons.AutoMirrored.Outlined.Accessible, "Wheelchair")
        }

        Box(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
                .alpha(if (isDisabled && !isAccepting) 0.5f else 1f)
                .pressable(onClick = onAccept, enabled = !isDisabled)
                .background(Brand.yellow, RoundedCornerShape(Radius.control))
                .testTag("open-trip-accept-${item.id}"),
            contentAlignment = Alignment.Center,
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
                if (isAccepting) CircularProgressIndicator(Modifier.size(18.dp), color = Brand.onYellow, strokeWidth = 2.dp)
                Text(if (isAccepting) "Accepting…" else "Accept trip", style = AppFont.semibold(16), color = Brand.onYellow)
            }
        }
    }
}

@Composable
private fun Chip(icon: ImageVector, text: String) {
    Row(
        Modifier
            .background(Brand.canvas, CircleShape)
            .padding(horizontal = Spacing.s + 2.dp, vertical = Spacing.xs + 1.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Icon(icon, null, Modifier.size(13.dp), tint = Brand.slate)
        Text(text, style = AppFont.medium(12), color = Brand.slate, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** "Trip 1042 · Declined 2 hours ago". */
private fun subtitle(item: OpenTrip): String {
    val parts = mutableListOf<String>()
    val number = item.trip?.uniqueTripNumber
    if (!number.isNullOrEmpty()) parts += "Trip $number"
    item.createdAt?.let { created ->
        val relative = DateUtils.getRelativeTimeSpanString(
            created.toEpochMilli(), System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS,
        ).toString()
        parts += "Declined ${relative.replaceFirstChar { it.lowercase(Locale.getDefault()) }}"
    }
    return if (parts.isEmpty()) "Declined trip" else parts.joinToString(" · ")
}

/** "2026-12-07" → "Dec 7". */
private fun day(raw: String): String =
    runCatching { LocalDate.parse(raw.take(10)).format(DateTimeFormatter.ofPattern("MMM d", Locale.getDefault())) }
        .getOrDefault(raw)
