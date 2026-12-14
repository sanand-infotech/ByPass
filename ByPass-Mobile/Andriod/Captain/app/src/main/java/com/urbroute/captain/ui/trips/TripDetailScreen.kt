package com.urbroute.captain.ui.trips

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Accessible
import androidx.compose.material.icons.filled.ArrowCircleRight
import androidx.compose.material.icons.filled.Cancel
import androidx.compose.material.icons.filled.Map
import androidx.compose.material.icons.filled.MonetizationOn
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.ui.platform.testTag
import com.urbroute.captain.ui.state.LocalSettlements
import com.urbroute.captain.ui.state.LocalTripEarnings
import androidx.compose.material.icons.filled.MoreHoriz
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.Support
import androidx.compose.material.icons.filled.Verified
import androidx.compose.material.icons.outlined.Cancel
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import kotlinx.coroutines.launch
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarHost
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.urbroute.captain.data.model.Trip
import com.urbroute.captain.data.model.TripStatus
import com.urbroute.captain.ui.components.CaptainTopBar
import com.urbroute.captain.ui.components.EmptyState
import com.urbroute.captain.ui.components.Hairline
import com.urbroute.captain.ui.components.TripStatusBadge
import com.urbroute.captain.ui.components.pressable
import com.urbroute.captain.data.support.SupportTicket
import com.urbroute.captain.ui.components.StatusBadge
import com.urbroute.captain.ui.nav.LocalNavigator
import com.urbroute.captain.ui.state.LocalSupport
import com.urbroute.captain.ui.support.NewTicketSheet
import com.urbroute.captain.ui.support.color
import com.urbroute.captain.ui.state.LocalOpenTrips
import com.urbroute.captain.ui.state.LocalTrips
import com.urbroute.captain.ui.state.TripsViewModel
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Radius
import com.urbroute.captain.ui.theme.Spacing
import com.urbroute.captain.ui.components.PullRefresh

private val CardShape = RoundedCornerShape(22.dp)

/** One trip: passenger, route, schedule, notes, and the start / call / directions actions. Port of iOS TripDetailView. */
@Composable
fun TripDetailScreen(tripId: Long) {
    val trips = LocalTrips.current
    val openTrips = LocalOpenTrips.current
    val navigator = LocalNavigator.current
    val haptics = LocalHapticFeedback.current

    // Keep showing the last copy if the trip leaves the list (declined, reloaded) while this screen is open.
    val lastSeen = remember { arrayOfNulls<Trip>(1) }
    val latest = trips.trip(tripId)
    if (latest != null) lastSeen[0] = latest
    val trip = latest ?: lastSeen[0]

    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val earnings = rememberTripEarnings()
    val snackbar = remember { SnackbarHostState() }
    fun copy(address: String, label: String) {
        haptics.performHapticFeedback(HapticFeedbackType.Confirm)
        if (copyToClipboard(context, label, address)) {
            scope.launch {
                snackbar.currentSnackbarData?.dismiss()
                snackbar.showSnackbar("$label copied")
            }
        }
    }

    var menuOpen by remember { mutableStateOf(false) }
    var showDecline by remember { mutableStateOf(false) }
    var showReport by remember { mutableStateOf(false) }
    val support = LocalSupport.current

    val title = trip?.uniqueTripNumber?.takeIf { it.isNotBlank() }?.let { "Trip $it" } ?: "Trip $tripId"
    // Like Flutter (rides_page.dart), any trip that is not finished can be declined.
    val canDecline = openTrips != null && trip?.isRunnable == true

    Box(Modifier.fillMaxSize()) {
    Column(Modifier.fillMaxSize().background(Brand.canvas)) {
        CaptainTopBar(title = title, onBack = { navigator.back() }) {
            if (canDecline) {
                Box {
                    IconButton(onClick = { menuOpen = true }) {
                        Icon(Icons.Filled.MoreHoriz, contentDescription = "More trip actions", tint = Brand.ink)
                    }
                    DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }, containerColor = Brand.surface) {
                        DropdownMenuItem(
                            text = { Text("Decline trip", style = AppFont.medium(15), color = Brand.danger) },
                            leadingIcon = { Icon(Icons.Outlined.Cancel, null, tint = Brand.danger) },
                            onClick = {
                                menuOpen = false
                                showDecline = true
                            },
                        )
                    }
                }
            }
        }

        if (trip == null) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                if (trips.state is TripsViewModel.State.Loading) {
                    CircularProgressIndicator(color = Brand.yellow)
                } else {
                    EmptyState(
                        title = "Trip unavailable",
                        message = "This trip is no longer on your list for today.",
                        actionTitle = "Back",
                        onAction = { navigator.back() },
                    )
                }
            }
            return@Column
        }

        PullRefresh(
            onRefresh = {
                trips.load()
                earnings.refresh()
                support?.refreshTickets()
            },
            modifier = Modifier.weight(1f).fillMaxWidth(),
        ) {
            Column(
                Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .padding(Spacing.l),
                verticalArrangement = Arrangement.spacedBy(Spacing.l),
            ) {
                Hero(trip)
                if (trip.tripStatus?.isFinal == true) {
                    DetailCard("Trip summary") { TripSummary(trip, earnings.display(trip)) }
                    if (trip.tripStatus == TripStatus.Completed) {
                        EarningsLink(trip) { navigator.openTripEarnings(trip.id) }
                    }
                }
                DetailCard("Route") { CopyableRoute(trip, onCopy = ::copy) }
                DetailCard("Schedule") {
                    // Same times as the portal: pickup and appointment per leg; a leg without a pickup time is a will-call.
                    DetailRow("Pickup", trip.pickupTimeText)
                    trip.appointmentTimeText?.takeIf { it != trip.pickupTimeText }?.let { DetailRow("Appointment", it) }
                    trip.returnPickupTimeText?.let { DetailRow("Return pickup", it) }
                    trip.returnAppointmentTimeText?.takeIf { it != trip.returnPickupTimeText }?.let { DetailRow("Return appointment", it) }
                    trip.passengers?.users?.mobile?.takeIf { it.isNotBlank() }?.let { DetailRow("Passenger phone", it) }
                }
                val note = listOfNotNull(trip.pickupComment, trip.dropOffComment).firstOrNull { it.isNotBlank() }
                if (note != null) {
                    DetailCard("Notes") { Text(note, style = AppFont.regular(14), color = Brand.slate) }
                }
                if (support != null) {
                    SupportCard(
                        tickets = support.tickets.filter { it.tripId == trip.id },
                        onReport = { showReport = true },
                        onOpenTicket = { navigator.openTicket(it.id) },
                    )
                }
                if (canDecline) {
                    Column(
                        Modifier
                            .fillMaxWidth()
                            .heightIn(min = 60.dp)
                            .background(Brand.surface, CardShape)
                            .border(BorderStroke(1.dp, Brand.danger.copy(alpha = 0.25f)), CardShape)
                            .pressable(onClick = { showDecline = true })
                            .padding(vertical = Spacing.m),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(2.dp, Alignment.CenterVertically),
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Icon(Icons.Outlined.Cancel, null, Modifier.size(18.dp), tint = Brand.danger)
                            Text("Decline trip", style = AppFont.semibold(15), color = Brand.danger)
                        }
                        Text("Can't make it? Another driver can take it.", style = AppFont.regular(12), color = Brand.muted)
                    }
                }
                Spacer(Modifier.size(Spacing.l))
            }
        }

        ActionBar(
            trip = trip,
            onRun = {
                haptics.performHapticFeedback(HapticFeedbackType.ContextClick)
                navigator.runTrip(trip.id)
            },
        )
    }

    SnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter).padding(bottom = 96.dp))
    }

    if (showReport && trip != null && support != null) {
        NewTicketSheet(
            support = support,
            onDismiss = { showReport = false },
            onCreated = { ticket -> navigator.openTicket(ticket.id) },
            preselectedTripId = trip.id,
        )
    }
    if (showDecline && trip != null && openTrips != null) {
        DeclineTripSheet(
            trip = trip,
            onDismiss = { showDecline = false },
            onDecline = { reason ->
                openTrips.decline(trip, reason)
                trips.load()
            },
            onDeclined = {
                showDecline = false
                navigator.back()
            },
        )
    }
}

/** Tickets raised about this trip, and a way to raise another (wrong address, passenger problem, pay dispute). */
@Composable
private fun SupportCard(tickets: List<SupportTicket>, onReport: () -> Unit, onOpenTicket: (SupportTicket) -> Unit) {
    DetailCard("Problem with this trip?") {
        tickets.forEach { ticket ->
            Row(
                Modifier
                    .fillMaxWidth()
                    .pressable(onClick = { onOpenTicket(ticket) })
                    .testTag("trip-ticket-${ticket.id}"),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(Spacing.m),
            ) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(ticket.subject, style = AppFont.medium(14), color = Brand.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text("${ticket.reference} - ${ticket.category.title}", style = AppFont.regular(12), color = Brand.muted)
                }
                StatusBadge(ticket.status.title, ticket.status.color(Brand))
            }
        }
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 44.dp)
                .pressable(onClick = onReport)
                .testTag("trip-report-problem"),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Spacing.s),
        ) {
            Icon(Icons.Filled.Support, null, Modifier.size(20.dp), tint = Brand.info)
            Text(
                if (tickets.isEmpty()) "Report a problem with this trip" else "Report another problem",
                style = AppFont.semibold(14),
                color = Brand.info,
            )
        }
    }
}

/** Opens the trip's pay and settlement: status, transaction ID, early settlement and queries (iOS `earningsLink`). */
@Composable
private fun EarningsLink(trip: Trip, onClick: () -> Unit) {
    val settlements = LocalSettlements.current
    val model = LocalTripEarnings.current
    val status = settlements?.settlement(trip, model)
    Row(
        Modifier
            .fillMaxWidth()
            .background(Brand.surface, CardShape)
            .border(1.dp, Brand.border, CardShape)
            .pressable(onClick = onClick)
            .padding(Spacing.l)
            .testTag("trip-earnings-link"),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Spacing.m),
    ) {
        Icon(Icons.Filled.MonetizationOn, null, Modifier.size(24.dp), tint = Brand.success)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text("Earnings & settlement", style = AppFont.semibold(15), color = Brand.ink)
            Text(status?.title ?: "Pay, settlement status and transaction ID", style = AppFont.regular(12), color = Brand.muted)
        }
        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null, Modifier.size(20.dp), tint = Brand.muted)
    }
}

@Composable
private fun Hero(trip: Trip, modifier: Modifier = Modifier) {
    Column(
        modifier
            .fillMaxWidth()
            // A border instead of a shadow: shadows are re-rendered every frame while the screen slides in.
            .background(Brand.surface, CardShape)
            .border(1.dp, Brand.border, CardShape)
            .padding(Spacing.l),
        verticalArrangement = Arrangement.spacedBy(Spacing.m),
    ) {
        Row(verticalAlignment = Alignment.Top) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(trip.passengerName, style = AppFont.bold(24), color = Brand.ink)
                trip.passengers?.clientCode?.takeIf { it.isNotBlank() }?.let {
                    Text("Client $it", style = AppFont.regular(13), color = Brand.muted)
                }
            }
            TripStatusBadge(trip.tripStatus)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
            Chip(Icons.Filled.Schedule, trip.pickupTimeText)
            if (trip.wheelChair == true) Chip(Icons.AutoMirrored.Filled.Accessible, "Wheelchair")
        }
    }
}

@Composable
private fun Chip(icon: ImageVector, text: String) {
    Row(
        Modifier
            .background(Brand.canvas, CircleShape)
            .padding(horizontal = Spacing.m, vertical = Spacing.xs + 2.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Icon(icon, null, Modifier.size(15.dp), tint = Brand.slate)
        Text(text, style = AppFont.medium(13), color = Brand.slate)
    }
}

@Composable
private fun DetailCard(title: String, modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier.fillMaxWidth().background(Brand.surface, CardShape).padding(Spacing.l),
        verticalArrangement = Arrangement.spacedBy(Spacing.m),
    ) {
        Text(title, style = AppFont.semibold(15), color = Brand.ink)
        content()
    }
}

@Composable
private fun DetailRow(title: String, value: String) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(title, style = AppFont.regular(14), color = Brand.muted, modifier = Modifier.weight(1f))
        Text(value, style = AppFont.medium(15), color = Brand.ink, textAlign = TextAlign.End)
    }
}

/** Bottom bar: start or continue the trip, directions to the pickup, call the passenger. */
@Composable
private fun ActionBar(trip: Trip, onRun: () -> Unit) {
    val context = LocalContext.current
    val controlShape = RoundedCornerShape(Radius.control)
    Column(Modifier.fillMaxWidth().background(Brand.surface)) {
        Hairline()
        Row(
            Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = Spacing.l, vertical = Spacing.m),
            horizontalArrangement = Arrangement.spacedBy(Spacing.m),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            val status = trip.tripStatus
            if (trip.isRunnable) {
                val runTitle = when {
                    status == TripStatus.Pending -> "Start trip"
                    status == TripStatus.DroppedOff && trip.apptCompleted -> "Start return trip"
                    else -> "Continue trip"
                }
                Row(
                    Modifier
                        .weight(1f)
                        .heightIn(min = 52.dp)
                        .background(Brand.yellow, controlShape)
                        .pressable(onClick = onRun),
                    horizontalArrangement = Arrangement.spacedBy(Spacing.s, Alignment.CenterHorizontally),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(
                        if (status == TripStatus.Pending) Icons.Filled.PlayArrow else Icons.Filled.ArrowCircleRight,
                        null, Modifier.size(20.dp), tint = Brand.onYellow,
                    )
                    Text(runTitle, style = AppFont.semibold(16), color = Brand.onYellow)
                }
                trip.pickupLine?.let { address ->
                    SquareButton(Icons.Filled.Map, "Open pickup in Maps") { openDirections(context, address) }
                }
            } else if (status != null) {
                val cancelled = status == TripStatus.Cancelled
                val tint = if (cancelled) Brand.danger else Brand.success
                Row(
                    Modifier.weight(1f).heightIn(min = 52.dp).background(Brand.canvas, controlShape),
                    horizontalArrangement = Arrangement.spacedBy(Spacing.s, Alignment.CenterHorizontally),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(if (cancelled) Icons.Filled.Cancel else Icons.Filled.Verified, null, Modifier.size(20.dp), tint = tint)
                    Text(if (cancelled) "Trip cancelled" else "Trip completed", style = AppFont.semibold(16), color = tint)
                }
            }
            trip.passengerPhoneDigits?.let { digits ->
                SquareButton(Icons.Filled.Phone, "Call passenger") { dialPassenger(context, digits) }
            }
        }
    }
}

@Composable
private fun SquareButton(icon: ImageVector, label: String, onClick: () -> Unit) {
    val shape = RoundedCornerShape(Radius.control)
    Box(
        Modifier
            .size(52.dp)
            .background(Brand.surface, shape)
            .border(1.dp, Brand.border, shape)
            .pressable(onClick = onClick)
            .semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) {
        Icon(icon, null, Modifier.size(20.dp), tint = Brand.ink)
    }
}

/** Finished trips: driven vs planned distance and what the trip earned, with a per-leg breakdown. */
@Composable
private fun TripSummary(trip: Trip, earnings: TripEarningsDisplay?) {
    if (trip.tripStatus == TripStatus.Completed) {
        trip.droppedOffAt?.let { Text("Dropped off ${it.clockText()}", style = AppFont.regular(12), color = Brand.muted) }
    }
    TripFiguresStrip(TripDistance.of(trip), earnings, cancelled = trip.tripStatus == TripStatus.Cancelled)
    if (trip.isRoundTrip) {
        LegRow("Outbound", trip.mileage.pickup.milesCovered, trip.mileage.pickup.miles)
        LegRow("Return", trip.mileage.returnLeg.milesCovered, trip.mileage.returnLeg.miles)
    }
    Text(
        "Actual distance is measured from the GPS route recorded between pickup and drop-off. Planned distance comes from dispatch.",
        style = AppFont.regular(11),
        color = Brand.muted,
    )
}

@Composable
private fun LegRow(title: String, driven: Double, planned: Double) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(title, style = AppFont.regular(13), color = Brand.muted, modifier = Modifier.weight(1f))
        Text(
            "${TripDistance.text(driven.takeIf { it > 0 })} driven · ${TripDistance.text(planned.takeIf { it > 0 })} planned",
            style = AppFont.medium(13),
            color = Brand.ink,
        )
    }
}
