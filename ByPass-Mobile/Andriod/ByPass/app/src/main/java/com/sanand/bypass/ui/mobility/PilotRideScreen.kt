package com.sanand.bypass.ui.mobility

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ChatBubbleOutline
import androidx.compose.material.icons.outlined.Navigation
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.KeyboardType
import com.sanand.bypass.data.mobility.Ride
import com.sanand.bypass.data.mobility.RideApi
import com.sanand.bypass.data.mobility.RideBooking
import com.sanand.bypass.data.mobility.RideRules
import com.sanand.bypass.location.RidePinger
import com.sanand.bypass.ui.account.ErrorText
import com.sanand.bypass.ui.components.ByPassTopBar
import com.sanand.bypass.ui.components.PrimaryButton
import com.sanand.bypass.ui.components.PullRefresh
import com.sanand.bypass.ui.components.RouteSummary
import com.sanand.bypass.ui.components.SecondaryButton
import com.sanand.bypass.ui.components.StatusBadge
import com.sanand.bypass.ui.components.rememberLocationPermission
import com.sanand.bypass.ui.components.rememberNotificationPermission
import com.sanand.bypass.ui.theme.AppFont
import com.sanand.bypass.ui.theme.Brand
import com.sanand.bypass.ui.theme.Radius
import com.sanand.bypass.ui.theme.Spacing
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * One of the pilot's rides: who's booked, start, the pickup code for each passenger, drop and no-show.
 * Starting shares the pilot's position with booked passengers until the ride ends.
 */
@Composable
fun PilotRideScreen(initial: Ride, onClose: () -> Unit, onChanged: () -> Unit, onChat: () -> Unit = {}) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val askLocation = rememberLocationPermission()
    val askNotifications = rememberNotificationPermission()
    var ride by remember { mutableStateOf(initial) }
    var busy by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var cancelling by remember { mutableStateOf(false) }
    var cancelError by remember { mutableStateOf<String?>(null) }
    val codes = remember { mutableStateMapOf<Long, String>() }
    val codeErrors = remember { mutableStateMapOf<Long, String>() }
    val sharing by RidePinger.rideId.collectAsState()

    BackHandler { onClose() }

    fun act(key: String, call: suspend () -> Ride, after: (Ride) -> Unit = {}) {
        busy = key
        error = null
        scope.launch {
            try {
                val updated = call()
                ride = updated
                after(updated)
                onChanged()
            } catch (e: Exception) {
                error = rideError(e)
            } finally {
                busy = null
            }
        }
    }

    fun share(r: Ride) {
        askNotifications()
        askLocation { granted ->
            if (!granted || !RidePinger.start(context, r.id)) {
                error = "Allow location so your passengers can see where you are."
            }
        }
    }

    // Keep sharing while the ride is under way (also after the app restarts); stop when it ends.
    LaunchedEffect(ride.status) {
        if (ride.status == "started") {
            if (sharing != ride.id) share(ride)
        } else if (sharing == ride.id) {
            RidePinger.stop(context)
        }
    }
    // The time-based buttons (start, no-show) appear without a manual refresh.
    var tick by remember { mutableStateOf(0) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(30_000)
            tick++
        }
    }

    Column(Modifier.fillMaxSize().background(Brand.canvas).statusBarsPadding()) {
        ByPassTopBar("Your ride", onBack = onClose)
        PullRefresh(onRefresh = { runCatching { ride = RideApi.get(ride.id) }.onFailure { (it as? Exception)?.let { e -> error = rideError(e) } } }) {
            Column(
                Modifier.fillMaxSize().verticalScroll(rememberScrollState()).imePadding().navigationBarsPadding()
                    .padding(horizontal = Spacing.l).padding(bottom = Spacing.xl),
                verticalArrangement = Arrangement.spacedBy(Spacing.m),
            ) {
                Column(
                    Modifier.fillMaxWidth().background(Brand.surface, RoundedCornerShape(Radius.card)).padding(Spacing.l),
                    verticalArrangement = Arrangement.spacedBy(Spacing.m),
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(RideRules.whenLabel(ride.departAt), style = AppFont.semibold(17), color = Brand.ink, modifier = Modifier.weight(1f))
                        StatusBadge(RideRules.rideStatusLabel(ride.status), rideStatusColor(ride.status), Modifier.testTag("ride-status"))
                    }
                    RouteSummary(ride.from.name, ride.to.name, destinationName = "Drop")
                    DetailLine("Seats", "${ride.seatsBooked} of ${ride.seatsTotal} booked")
                    DetailLine("Price", "${RideRules.money(ride.pricePerSeatPaise)} a seat")
                    DetailLine("Route", "${"%.1f".format(ride.routeKm)} km, about ${RideRules.durationLabel(ride.routeMin)}")
                    ride.notes?.let { DetailLine("Note", it) }
                    ride.cancelReason?.let { DetailLine("Cancelled", it) }
                }

                if (ride.status == "started" && sharing == ride.id) {
                    InfoCard(Icons.Outlined.Navigation, Brand.success, "Sharing your location", "Booked passengers can see you on the map until the last drop.", "ride-sharing", inset = false)
                }

                ErrorText(error, Modifier.testTag("ride-error"))

                if (ride.status == "open") {
                    val canStart = tick >= 0 && RideRules.canStart(ride)
                    PrimaryButton(
                        "Start ride",
                        onClick = { act("start", { RideApi.start(ride.id) }) { share(it) } },
                        enabled = canStart,
                        busy = busy == "start",
                        modifier = Modifier.testTag("ride-start"),
                    )
                    if (!canStart) {
                        Text(
                            if (ride.bookings.none { it.status == "confirmed" }) "You can start once someone has booked."
                            else "You can start from ${RideRules.timeLabel(ride.departAt.minusSeconds(RideRules.START_EARLY_MINUTES * 60))}.",
                            style = AppFont.regular(13), color = Brand.muted, modifier = Modifier.padding(start = Spacing.xs),
                        )
                    }
                }

                if (ride.status != "cancelled" && ride.bookings.any { it.status != "cancelled" }) {
                    SecondaryButton("Message passengers", onChat, icon = Icons.Outlined.ChatBubbleOutline, modifier = Modifier.testTag("ride-chat"))
                }

                Text("Passengers", style = AppFont.semibold(17), color = Brand.ink, modifier = Modifier.padding(top = Spacing.s))
                if (ride.bookings.isEmpty()) {
                    Text("No bookings yet.", style = AppFont.regular(14), color = Brand.muted)
                }
                ride.bookings.forEach { b ->
                    BookingCard(
                        ride, b,
                        code = codes[b.id].orEmpty(),
                        onCode = { v -> codes[b.id] = v.filter { it.isDigit() }.take(4); codeErrors.remove(b.id) },
                        codeError = codeErrors[b.id],
                        busy = busy,
                        tick = tick,
                        onPickup = {
                            busy = "pickup-${b.id}"
                            codeErrors.remove(b.id)
                            scope.launch {
                                try {
                                    ride = RideApi.pickup(b.id, codes[b.id].orEmpty())
                                    codes.remove(b.id)
                                    onChanged()
                                } catch (e: Exception) {
                                    rideError(e)?.let { codeErrors[b.id] = it }
                                } finally {
                                    busy = null
                                }
                            }
                        },
                        onDrop = { act("drop-${b.id}", { RideApi.drop(b.id) }) },
                        onNoShow = { act("noshow-${b.id}", { RideApi.noShow(b.id) }) },
                    )
                }

                if (ride.status == "open") {
                    SecondaryButton(
                        "Cancel ride", { cancelError = null; cancelling = true }, tint = Brand.danger,
                        modifier = Modifier.padding(top = Spacing.l).testTag("ride-cancel"),
                    )
                }
            }
        }
    }

    if (cancelling) {
        ReasonDialog(
            title = "Cancel this ride?",
            message = if (ride.bookings.any { it.status == "confirmed" }) "Everyone booked is told by email and their booking is cancelled." else "The ride is removed from search.",
            confirm = "Cancel ride",
            busy = busy == "cancel",
            error = cancelError,
            onDismiss = { cancelling = false },
            onConfirm = { reason ->
                busy = "cancel"
                scope.launch {
                    try {
                        ride = RideApi.cancelRide(ride.id, reason)
                        cancelling = false
                        onChanged()
                    } catch (e: Exception) {
                        cancelError = rideError(e)
                    } finally {
                        busy = null
                    }
                }
            },
        )
    }
}

@Composable
private fun BookingCard(
    ride: Ride,
    b: RideBooking,
    code: String,
    onCode: (String) -> Unit,
    codeError: String?,
    busy: String?,
    tick: Int,
    onPickup: () -> Unit,
    onDrop: () -> Unit,
    onNoShow: () -> Unit,
) {
    Column(
        Modifier.fillMaxWidth().background(Brand.surface, RoundedCornerShape(Radius.card)).padding(Spacing.l).testTag("booking-${b.id}"),
        verticalArrangement = Arrangement.spacedBy(Spacing.s),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(b.passengerName ?: "Passenger", style = AppFont.semibold(16), color = Brand.ink)
                Text(
                    "${RideRules.seatsLabel(b.seats)} · ${RideRules.money(b.farePaise)} · ${RideRules.paymentLabel(b.paymentMethod)}",
                    style = AppFont.regular(13), color = Brand.muted,
                )
            }
            StatusBadge(RideRules.bookingStatusLabel(b.status), rideStatusColor(b.status))
        }
        b.cancelReason?.takeIf { b.status == "cancelled" }?.let { Text(it, style = AppFont.regular(13), color = Brand.muted) }

        if (ride.status == "started" && b.status == "confirmed") {
            Text("Ask for their 4-digit code when they get in.", style = AppFont.regular(14), color = Brand.slate)
            MobilityField(code, onCode, "Pickup code", keyboardType = KeyboardType.NumberPassword, modifier = Modifier.testTag("pickup-code-${b.id}"))
            ErrorText(codeError, Modifier.testTag("pickup-error-${b.id}"))
            PrimaryButton(
                "Confirm pickup", onPickup, enabled = code.length == 4 && busy == null, busy = busy == "pickup-${b.id}",
                modifier = Modifier.testTag("pickup-${b.id}"),
            )
            if (tick >= 0 && RideRules.canNoShow(ride)) {
                TextButton(onClick = onNoShow, enabled = busy == null, modifier = Modifier.testTag("noshow-${b.id}")) {
                    Text("Passenger didn't come", style = AppFont.semibold(15), color = Brand.danger)
                }
            }
        }
        if (b.status == "picked_up") {
            PrimaryButton(
                "Drop off · collect ${RideRules.money(b.farePaise)} ${if (b.paymentMethod == "upi_qr") "by UPI" else "in cash"}",
                onDrop, enabled = busy == null, busy = busy == "drop-${b.id}", modifier = Modifier.testTag("drop-${b.id}"),
            )
        }
    }
}
