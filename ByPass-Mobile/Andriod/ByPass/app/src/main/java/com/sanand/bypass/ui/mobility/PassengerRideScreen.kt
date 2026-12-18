package com.sanand.bypass.ui.mobility

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ChatBubbleOutline
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.sanand.bypass.data.mobility.PilotPosition
import com.sanand.bypass.data.mobility.Ride
import com.sanand.bypass.data.mobility.RideApi
import com.sanand.bypass.data.mobility.RideCodeStore
import com.sanand.bypass.data.mobility.RideRules
import com.sanand.bypass.data.model.LatLon
import com.sanand.bypass.ui.account.ErrorText
import com.sanand.bypass.ui.components.ByPassTopBar
import com.sanand.bypass.ui.components.PrimaryButton
import com.sanand.bypass.ui.components.PullRefresh
import com.sanand.bypass.ui.components.RouteSummary
import com.sanand.bypass.ui.components.SecondaryButton
import com.sanand.bypass.ui.components.StatusBadge
import com.sanand.bypass.ui.home.TripMap
import com.sanand.bypass.ui.home.TripPin
import com.sanand.bypass.ui.theme.AppFont
import com.sanand.bypass.ui.theme.Brand
import com.sanand.bypass.ui.theme.Radius
import com.sanand.bypass.ui.theme.Spacing
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.Duration
import java.time.Instant

/**
 * A ride for the passenger: details and booking before; afterwards the pickup code, cancel, and the pilot on
 * the map once the ride has started.
 */
@Composable
fun PassengerRideScreen(initial: Ride, seatsWanted: Int, onClose: () -> Unit, onChanged: () -> Unit, onChat: () -> Unit = {}) {
    val scope = rememberCoroutineScope()
    var ride by remember { mutableStateOf(initial) }
    var seats by remember { mutableStateOf(seatsWanted.coerceIn(1, maxOf(1, minOf(4, initial.seatsLeft)))) }
    var payment by remember { mutableStateOf("cash") }
    var busy by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var confirmCancel by remember { mutableStateOf(false) }
    var code by remember { mutableStateOf(ride.myBooking?.id?.let(RideCodeStore::load)) }
    var position by remember { mutableStateOf<PilotPosition?>(null) }
    BackHandler { onClose() }

    val booking = ride.myBooking?.takeIf { it.status != "cancelled" || ride.status == "cancelled" }
    LaunchedEffect(booking?.id) { code = booking?.id?.let(RideCodeStore::load) }

    // Refresh while something can change (the pilot starts, picks up, drops); the pilot's position every 5 s.
    LaunchedEffect(ride.id, ride.status, booking?.status) {
        if (booking == null || !ride.isLive) return@LaunchedEffect
        while (true) {
            if (RideRules.canTrack(ride) && ride.pilotId != null) {
                position = runCatching { RideApi.pilotPosition(ride.pilotId!!) }.getOrNull() ?: position
            }
            delay(5_000)
            runCatching { RideApi.get(ride.id) }.getOrNull()?.let {
                if (it != ride) {
                    ride = it
                    onChanged()
                }
            }
        }
    }
    LaunchedEffect(booking?.status) {
        // The code isn't needed after pickup.
        if (booking != null && booking.status != "confirmed") RideCodeStore.forget(booking.id)
    }

    Column(Modifier.fillMaxSize().background(Brand.canvas).statusBarsPadding()) {
        ByPassTopBar(if (booking == null) "Ride details" else "Your booking", onBack = onClose)
        PullRefresh(onRefresh = { runCatching { ride = RideApi.get(ride.id) } }) {
            Column(
                Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding()
                    .padding(horizontal = Spacing.l).padding(bottom = Spacing.xl),
                verticalArrangement = Arrangement.spacedBy(Spacing.m),
            ) {
                if (booking != null && RideRules.canTrack(ride)) {
                    val pins = buildList {
                        position?.let { add(TripPin(1, ride.pilotName ?: "Pilot", LatLon(it.lat, it.lng), Brand.yellow)) }
                        add(TripPin(2, ride.from.name, LatLon(ride.from.lat, ride.from.lng), Brand.ink))
                        add(TripPin(3, ride.to.name, LatLon(ride.to.lat, ride.to.lng), Brand.success))
                    }
                    Box(Modifier.fillMaxWidth().height(260.dp).clip(RoundedCornerShape(Radius.card)).testTag("track-map")) {
                        TripMap(
                            pins,
                            focus = position?.let { LatLon(it.lat, it.lng) } ?: LatLon(ride.from.lat, ride.from.lng),
                            modifier = Modifier.fillMaxSize(),
                            locateButtonModifier = Modifier.align(Alignment.BottomEnd).padding(Spacing.m),
                        )
                    }
                    Text(
                        position?.updatedAt?.let { "Pilot's position, updated ${ago(it)}" } ?: "Waiting for the pilot's position…",
                        style = AppFont.regular(13), color = Brand.muted, modifier = Modifier.testTag("track-status"),
                    )
                }

                if (booking != null && booking.status == "confirmed" && ride.isLive) {
                    CodeCard(code, busy = busy == "code", onNewCode = {
                        busy = "code"
                        error = null
                        scope.launch {
                            try {
                                code = RideApi.newCode(booking.id)
                            } catch (e: Exception) {
                                error = rideError(e)
                            } finally {
                                busy = null
                            }
                        }
                    })
                }

                Column(
                    Modifier.fillMaxWidth().background(Brand.surface, RoundedCornerShape(Radius.card)).padding(Spacing.l),
                    verticalArrangement = Arrangement.spacedBy(Spacing.m),
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(RideRules.whenLabel(ride.departAt), style = AppFont.semibold(17), color = Brand.ink, modifier = Modifier.weight(1f))
                        val label = booking?.let { RideRules.bookingStatusLabel(it.status) } ?: RideRules.rideStatusLabel(ride.status)
                        StatusBadge(label, rideStatusColor(booking?.status ?: ride.status), Modifier.testTag("passenger-status"))
                    }
                    RouteSummary(ride.from.name, ride.to.name, destinationName = "Drop")
                    Text(
                        "The pilot starts and ends at these points. Be at the start point a few minutes early.",
                        style = AppFont.regular(13), color = Brand.muted,
                    )
                    DetailLine("Arrives about", RideRules.timeLabel(ride.etaAt))
                    DetailLine("Pilot", ride.pilotName ?: "—")
                    ride.vehicle?.let { DetailLine("Vehicle", "${it.description}\n${it.registration}") }
                    DetailLine("Price", "${RideRules.money(ride.pricePerSeatPaise)} a seat")
                    if (booking != null) {
                        DetailLine("Your booking", "${RideRules.seatsLabel(booking.seats)} · ${RideRules.money(booking.farePaise)} · ${RideRules.paymentLabel(booking.paymentMethod)}")
                    } else {
                        DetailLine("Seats left", "${ride.seatsLeft}")
                    }
                    ride.notes?.let { DetailLine("Note", it) }
                    (booking?.cancelReason ?: ride.cancelReason)?.takeIf { booking?.status == "cancelled" || ride.status == "cancelled" }?.let {
                        DetailLine("Cancelled", it)
                    }
                }

                if (booking != null && booking.status != "cancelled" && ride.status != "cancelled") {
                    SecondaryButton("Message the pilot", onChat, icon = Icons.Outlined.ChatBubbleOutline, modifier = Modifier.testTag("booking-chat"))
                }

                ErrorText(error, Modifier.testTag("passenger-error"))

                if (booking == null && ride.status == "open") {
                    SeatStepper(seats, { seats = it }, min = 1, max = maxOf(1, minOf(4, ride.seatsLeft)))
                    FieldTitle("Pay the pilot by", Modifier.padding(top = Spacing.xs))
                    ChoiceCard("Cash", "Pay at the end of the ride", payment == "cash", { payment = "cash" }, Modifier.testTag("pay-cash"))
                    ChoiceCard("UPI", "Scan the pilot's QR at the end of the ride", payment == "upi_qr", { payment = "upi_qr" }, Modifier.testTag("pay-upi"))
                    PrimaryButton(
                        "Book ${RideRules.seatsLabel(seats)} · ${RideRules.money(seats * ride.pricePerSeatPaise)}",
                        onClick = {
                            busy = "book"
                            error = null
                            scope.launch {
                                try {
                                    ride = RideApi.book(ride.id, seats, payment)
                                    code = ride.myBooking?.id?.let(RideCodeStore::load)
                                    onChanged()
                                } catch (e: Exception) {
                                    error = rideError(e)
                                } finally {
                                    busy = null
                                }
                            }
                        },
                        enabled = ride.seatsLeft > 0,
                        busy = busy == "book",
                        modifier = Modifier.padding(top = Spacing.s).testTag("book"),
                    )
                }

                if (booking != null && RideRules.passengerCanCancel(ride)) {
                    SecondaryButton("Cancel booking", { confirmCancel = true }, tint = Brand.danger, modifier = Modifier.padding(top = Spacing.m).testTag("booking-cancel"))
                }
            }
        }
    }

    if (confirmCancel && booking != null) {
        AlertDialog(
            onDismissRequest = { if (busy == null) confirmCancel = false },
            title = { Text("Cancel your booking?", style = AppFont.semibold(17)) },
            text = { Text("The pilot is told and your seats are offered to others.", style = AppFont.regular(14)) },
            confirmButton = {
                TextButton(
                    onClick = {
                        busy = "cancel"
                        scope.launch {
                            try {
                                ride = RideApi.cancelBooking(booking.id)
                                RideCodeStore.forget(booking.id)
                                onChanged()
                            } catch (e: Exception) {
                                error = rideError(e)
                            } finally {
                                busy = null
                                confirmCancel = false
                            }
                        }
                    },
                    enabled = busy == null,
                    modifier = Modifier.testTag("booking-cancel-confirm"),
                ) { Text("Cancel booking", style = AppFont.semibold(15), color = Brand.danger) }
            },
            dismissButton = { TextButton(onClick = { confirmCancel = false }, enabled = busy == null) { Text("Keep", style = AppFont.semibold(15), color = Brand.ink) } },
            containerColor = Brand.surface,
        )
    }
}

/** The 4-digit code the passenger shows the pilot at pickup. */
@Composable
internal fun CodeCard(
    code: String?,
    busy: Boolean,
    onNewCode: () -> Unit,
    title: String = "Pickup code",
    hint: String = "Tell the pilot this code when you get in. Don't share it before.",
    tag: String = "pickup-code",
) {
    Column(
        Modifier.fillMaxWidth().background(Brand.surface, RoundedCornerShape(Radius.card)).padding(Spacing.l),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(Spacing.s),
    ) {
        Text(title, style = AppFont.medium(14), color = Brand.muted)
        if (code != null) {
            Text(
                code.toCharArray().joinToString("  "),
                style = AppFont.bold(40), color = Brand.ink,
                modifier = Modifier.testTag(tag).semantics { contentDescription = "$title ${code.toCharArray().joinToString(" ")}" },
            )
            Text(hint, style = AppFont.regular(13), color = Brand.muted, textAlign = TextAlign.Center)
        } else {
            Text("Your code isn't on this phone. Get a new one to show the pilot.", style = AppFont.regular(14), color = Brand.slate, textAlign = TextAlign.Center)
        }
        TextButton(onClick = onNewCode, enabled = !busy, modifier = Modifier.testTag("new-code")) {
            Text(if (busy) "Getting a new code…" else "Get a new code", style = AppFont.semibold(15), color = Brand.info)
        }
    }
}

private fun ago(at: Instant): String {
    val s = Duration.between(at, Instant.now()).seconds.coerceAtLeast(0)
    return when {
        s < 10 -> "just now"
        s < 60 -> "$s seconds ago"
        else -> "${s / 60} min ago"
    }
}
