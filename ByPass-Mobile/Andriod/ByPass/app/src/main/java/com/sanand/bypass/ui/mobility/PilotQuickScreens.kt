package com.sanand.bypass.ui.mobility

import android.content.Intent
import android.net.Uri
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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Call
import androidx.compose.material.icons.outlined.ChatBubbleOutline
import androidx.compose.material.icons.outlined.Navigation
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.sanand.bypass.data.api.PortalApiException
import com.sanand.bypass.data.mobility.Availability
import com.sanand.bypass.data.mobility.ParcelRules
import com.sanand.bypass.data.mobility.PaymentRules
import com.sanand.bypass.data.mobility.QuickApi
import com.sanand.bypass.data.mobility.QuickOffer
import com.sanand.bypass.data.mobility.QuickRequest
import com.sanand.bypass.data.mobility.QuickRules
import com.sanand.bypass.data.mobility.RideRules
import com.sanand.bypass.data.mobility.WrongCode
import com.sanand.bypass.data.model.LatLon
import com.sanand.bypass.location.RidePinger
import com.sanand.bypass.location.TripLocationService
import com.sanand.bypass.push.MobilityPush
import com.sanand.bypass.ui.account.ErrorText
import com.sanand.bypass.ui.account.PhotoInputSection
import com.sanand.bypass.ui.components.ByPassTopBar
import com.sanand.bypass.ui.components.PrimaryButton
import com.sanand.bypass.ui.components.RouteSummary
import com.sanand.bypass.ui.components.SecondaryButton
import com.sanand.bypass.ui.components.StatusBadge
import com.sanand.bypass.ui.components.rememberLocationPermission
import com.sanand.bypass.ui.components.rememberNotificationPermission
import com.sanand.bypass.ui.home.TripMap
import com.sanand.bypass.ui.home.TripPin
import com.sanand.bypass.ui.theme.AppFont
import com.sanand.bypass.ui.theme.Brand
import com.sanand.bypass.ui.theme.Radius
import com.sanand.bypass.ui.theme.Spacing
import com.sanand.bypass.ui.trips.openDirections
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.launch
import java.time.Instant

/** "Quick rides" on the pilot home: go online or offline, and which requests to take. */
@Composable
internal fun QuickRidePanel(availability: Availability?, busy: Boolean, error: String?, onOnline: (Boolean) -> Unit, onParcels: (Boolean) -> Unit) {
    val online = availability?.online == true
    Column(
        Modifier.padding(horizontal = Spacing.l).fillMaxWidth().clip(RoundedCornerShape(Radius.card)).background(Brand.surface).padding(Spacing.l),
        verticalArrangement = Arrangement.spacedBy(Spacing.m),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.m)) {
            Box(Modifier.size(12.dp).clip(CircleShape).background(if (online) Brand.success else Brand.border))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    when {
                        availability == null -> "Quick rides"
                        availability.state == "on_trip" -> "On a trip"
                        online -> "You're online"
                        else -> "You're offline"
                    },
                    style = AppFont.semibold(17), color = Brand.ink,
                    modifier = Modifier.testTag("quick-online-state").semantics { liveRegion = LiveRegionMode.Polite },
                )
                Text(
                    if (online) "Ride requests near you appear here. Keep ByPass open or allow notifications." else "Go online to get ride requests near you.",
                    style = AppFont.regular(13), color = Brand.muted,
                )
            }
            if (busy) {
                CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp, color = Brand.primary)
            } else {
                Switch(
                    checked = online,
                    onCheckedChange = onOnline,
                    enabled = availability != null && availability.state != "on_trip",
                    colors = SwitchDefaults.colors(checkedTrackColor = Brand.success),
                    modifier = Modifier.testTag("quick-online").semantics { contentDescription = if (online) "Go offline" else "Go online" },
                )
            }
        }
        if (availability != null) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Parcels too", style = AppFont.medium(15), color = Brand.ink)
                    Text("Also get parcel deliveries.", style = AppFont.regular(13), color = Brand.muted)
                }
                Switch(
                    checked = availability.parcels,
                    onCheckedChange = onParcels,
                    enabled = !busy,
                    modifier = Modifier.testTag("quick-parcels"),
                )
            }
        }
        ErrorText(error, Modifier.testTag("quick-online-error"))
    }
}

/** A new request: the fare, how far the pickup is, a countdown, Accept or Decline. */
@Composable
fun IncomingRequestScreen(offer: QuickOffer, onAccepted: (QuickRequest) -> Unit, onGone: () -> Unit) {
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var left by remember { mutableIntStateOf(QuickRules.secondsLeft(offer.expiresAt)) }
    BackHandler(enabled = busy == null) { onGone() }
    LaunchedEffect(offer.requestId) {
        while (left > 0) {
            delay(1_000)
            left = QuickRules.secondsLeft(offer.expiresAt, Instant.now())
        }
        if (busy == null) onGone()
    }

    Column(
        Modifier.fillMaxSize().background(Brand.canvas).statusBarsPadding().navigationBarsPadding().padding(Spacing.l),
        verticalArrangement = Arrangement.spacedBy(Spacing.l),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                if (offer.kind == "parcel") "New parcel request" else "New ride request",
                style = AppFont.bold(26), color = Brand.ink, modifier = Modifier.weight(1f).semantics { heading() },
            )
            Box(contentAlignment = Alignment.Center) {
                CircularProgressIndicator(
                    progress = { (left / 20f).coerceIn(0f, 1f) },
                    modifier = Modifier.size(52.dp), strokeWidth = 4.dp, color = if (left <= 5) Brand.danger else Brand.primary, trackColor = Brand.border,
                )
                Text("$left", style = AppFont.bold(18), color = Brand.ink, modifier = Modifier.testTag("offer-seconds").semantics { contentDescription = "$left seconds left" })
            }
        }
        Text(RideRules.money(offer.farePaise), style = AppFont.bold(44), color = Brand.ink, modifier = Modifier.testTag("offer-fare"))
        Text(
            "${RideRules.paymentLabel(offer.paymentMethod)} · ${QuickRules.kmLabel(offer.estKm)} trip · about ${offer.estMin} min",
            style = AppFont.medium(15), color = Brand.slate,
        )
        Column(
            Modifier.fillMaxWidth().background(Brand.surface, RoundedCornerShape(Radius.card)).padding(Spacing.l),
            verticalArrangement = Arrangement.spacedBy(Spacing.s),
        ) {
            Text("Pickup ${QuickRules.distanceLabel(offer.distanceM)} away", style = AppFont.semibold(15), color = Brand.info, modifier = Modifier.testTag("offer-distance"))
            RouteSummary(offer.pickup.name, offer.dropName, destinationName = "Drop")
        }
        ErrorText(error, Modifier.testTag("offer-error"))
        Box(Modifier.weight(1f))
        PrimaryButton(
            "Accept",
            onClick = {
                busy = "accept"
                error = null
                scope.launch {
                    try {
                        onAccepted(QuickApi.accept(offer.requestId))
                    } catch (e: Exception) {
                        val code = (e as? PortalApiException)?.code
                        error = when (code) {
                            "already_taken" -> "Another pilot took this ride."
                            "offer_expired" -> "This request has expired."
                            else -> rideError(e)
                        }
                        busy = null
                        if (code == "already_taken" || code == "offer_expired") {
                            delay(1_500)
                            onGone()
                        }
                    }
                }
            },
            enabled = left > 0 && busy == null,
            busy = busy == "accept",
            modifier = Modifier.testTag("offer-accept"),
        )
        SecondaryButton(
            "Decline",
            onClick = {
                busy = "reject"
                scope.launch {
                    runCatching { QuickApi.reject(offer.requestId) }
                    onGone()
                }
            },
            enabled = busy == null,
            modifier = Modifier.testTag("offer-decline"),
        )
    }
}

/** The pilot's quick trip: to the pickup, the passenger's code, to the drop, end. Shares the position throughout. */
@Composable
fun PilotTripScreen(
    initial: QuickRequest,
    onClose: () -> Unit,
    onFinished: (QuickRequest) -> Unit,
    onChat: (QuickRequest) -> Unit = {},
    onCollect: (Long) -> Unit = {},
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val askLocation = rememberLocationPermission()
    val askNotifications = rememberNotificationPermission()
    var r by remember { mutableStateOf(initial) }
    var busy by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var otp by remember { mutableStateOf("") }
    var cancelling by remember { mutableStateOf(false) }
    var cancelError by remember { mutableStateOf<String?>(null) }
    // Parcels: the photo for this step, and its upload (kept so a wrong code doesn't upload it again).
    var photo by remember { mutableStateOf<ByteArray?>(null) }
    var uploaded by remember { mutableStateOf<Pair<ByteArray, String>?>(null) }
    val me by TripLocationService.latest.collectAsState()
    BackHandler { onClose() }

    // Share the position while the trip is on (also after the app restarts).
    LaunchedEffect(r.id, r.isOnTrip) {
        if (r.isOnTrip) {
            askNotifications()
            askLocation { granted ->
                if (!granted || !RidePinger.quickTrip(context, r.id)) error = "Allow location so your passenger can see where you are."
            }
        }
    }
    suspend fun refresh() {
        runCatching { QuickApi.get(r.id) }.getOrNull()?.let { r = it }
    }
    LaunchedEffect(r.id, r.isOpen) {
        if (!r.isOpen) return@LaunchedEffect
        while (true) {
            delay(5_000)
            refresh()
        }
    }
    LaunchedEffect(r.id) {
        // Back from Collect: show the payment as it is now.
        if (!r.isOpen) refresh()
        MobilityPush.events.filter { it.requestId == r.id }.collect { refresh() }
    }
    LaunchedEffect(r.status) {
        // Over: the server put the pilot back online; keep dispatch's position fresh.
        if (!r.isOpen) {
            RidePinger.online(context)
            onFinished(r)
        }
    }

    LaunchedEffect(r.status) {
        // Each step has its own photo and code.
        photo = null
        uploaded = null
        otp = ""
    }

    suspend fun photoPath(kind: String): String {
        val png = photo ?: throw PortalApiException(422, "photo_required", "Take a photo of the parcel first.")
        uploaded?.takeIf { it.first === png }?.let { return it.second }
        return QuickApi.uploadPhoto(r.id, kind, png).also { uploaded = png to it }
    }

    fun act(key: String, call: suspend () -> QuickRequest) {
        busy = key
        error = null
        scope.launch {
            try {
                r = call()
            } catch (e: WrongCode) {
                error = e.message // already says how many tries are left
                otp = ""
            } catch (e: Exception) {
                error = rideError(e)
            } finally {
                busy = null
            }
        }
    }

    val toPickup = r.status == "accepted" || r.status == "arrived_pickup"
    val target = if (toPickup) r.pickup else r.drop
    Column(Modifier.fillMaxSize().background(Brand.canvas).statusBarsPadding()) {
        val status = if (r.isParcel) ParcelRules.pilotStatus(r) else QuickRules.pilotStatus(r)
        ByPassTopBar(status, onBack = onClose)
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding()
                .padding(horizontal = Spacing.l).padding(bottom = Spacing.xl),
            verticalArrangement = Arrangement.spacedBy(Spacing.m),
        ) {
            if (r.isOnTrip && target.lat != null && target.lng != null) {
                val pins = buildList {
                    me?.let { add(TripPin(1, "You", LatLon(it.latitude, it.longitude), Brand.yellow)) }
                    add(TripPin(2, target.name, LatLon(target.lat, target.lng), if (toPickup) Brand.ink else Brand.success))
                }
                Box(Modifier.fillMaxWidth().height(240.dp).clip(RoundedCornerShape(Radius.card)).testTag("pilot-trip-map")) {
                    TripMap(pins, focus = LatLon(target.lat, target.lng), modifier = Modifier.fillMaxSize(), locateButtonModifier = Modifier.align(Alignment.BottomEnd).padding(Spacing.m))
                }
                SecondaryButton(
                    if (toPickup) "Navigate to pickup" else "Navigate to drop",
                    { openDirections(context, "${target.lat},${target.lng}") },
                    icon = Icons.Outlined.Navigation,
                    modifier = Modifier.testTag("pilot-navigate"),
                )
            }

            Column(
                Modifier.fillMaxWidth().background(Brand.surface, RoundedCornerShape(Radius.card)).padding(Spacing.l),
                verticalArrangement = Arrangement.spacedBy(Spacing.m),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        if (r.isParcel) "Parcel from ${r.passengerName ?: "the sender"}" else r.passengerName ?: "Passenger",
                        style = AppFont.semibold(17), color = Brand.ink, modifier = Modifier.weight(1f),
                    )
                    StatusBadge(status, rideStatusColor(if (r.isOpen) "started" else r.status), Modifier.testTag("pilot-trip-status"))
                }
                RouteSummary(r.pickup.name, r.drop.name, destinationName = "Drop")
                r.parcel?.let { p ->
                    DetailLine("Parcel", "${p.size.label}${p.weightKg?.let { " · ${ParcelRules.kgLabel(it)}" } ?: ""}\n${p.contents}")
                    p.notes?.let { DetailLine("Note", it) }
                    DetailLine("Receiver", p.receiverName)
                    p.receiverPhone?.takeIf { r.isOnTrip }?.let { phone ->
                        SecondaryButton(
                            "Call ${p.receiverName.substringBefore(' ')}",
                            { runCatching { context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:$phone")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } },
                            icon = Icons.Outlined.Call,
                            modifier = Modifier.testTag("parcel-call-receiver"),
                        )
                    }
                }
                DetailLine("Fare", "${RideRules.money(r.totalPaise)} · ${RideRules.paymentLabel(r.paymentMethod)}")
                DetailLine("Trip", "${QuickRules.kmLabel(r.estKm)} · about ${r.estMin} min")
                if (r.status == "cancelled") r.cancelReason?.let { DetailLine("Cancelled", it) } ?: DetailLine("Cancelled", "The passenger cancelled.")
            }

            if (r.isOnTrip || r.status == "completed") {
                SecondaryButton(
                    "Message ${r.passengerName?.substringBefore(' ') ?: if (r.isParcel) "the sender" else "the passenger"}",
                    { onChat(r) }, icon = Icons.Outlined.ChatBubbleOutline, modifier = Modifier.testTag("pilot-chat"),
                )
            }

            ErrorText(error, Modifier.testTag("pilot-trip-error"))

            if (r.isParcel) when (r.status) {
                "accepted" -> PrimaryButton("I've arrived at the pickup", { act("arrived") { QuickApi.arrived(r.id) } }, busy = busy == "arrived", modifier = Modifier.testTag("pilot-arrived"))
                "arrived_pickup" -> {
                    FieldTitle("Take a photo of the parcel")
                    PhotoInputSection(photo, { photo = it }, Modifier.testTag("parcel-pickup-photo-input"))
                    FieldTitle("Ask the sender for their 4-digit code")
                    MobilityField(otp, { v -> otp = v.filter { it.isDigit() }.take(4) }, "1234", keyboardType = KeyboardType.NumberPassword, modifier = Modifier.testTag("pilot-otp"))
                    PrimaryButton(
                        "Collect parcel",
                        { act("start") { QuickApi.start(r.id, otp, photoPath("pickup_photo")) } },
                        enabled = otp.length == 4 && photo != null, busy = busy == "start", modifier = Modifier.testTag("pilot-start"),
                    )
                }
                "in_progress" -> PrimaryButton("I've arrived at the drop", { act("arrived-drop") { QuickApi.arrivedDrop(r.id) } }, busy = busy == "arrived-drop", modifier = Modifier.testTag("pilot-arrived-drop"))
                "arrived_drop" -> {
                    FieldTitle("Take a photo of the delivered parcel")
                    PhotoInputSection(photo, { photo = it }, Modifier.testTag("parcel-delivery-photo-input"))
                    FieldTitle("Ask the receiver for the delivery code")
                    MobilityField(otp, { v -> otp = v.filter { it.isDigit() }.take(4) }, "1234", keyboardType = KeyboardType.NumberPassword, modifier = Modifier.testTag("pilot-drop-otp"))
                    PrimaryButton(
                        "Deliver parcel",
                        { act("complete") { QuickApi.complete(r.id, otp, photoPath("delivery_photo")).first } },
                        enabled = otp.length == 4 && photo != null, busy = busy == "complete", modifier = Modifier.testTag("pilot-deliver"),
                    )
                }
                "completed" -> CollectPanel(r, onCollect)
            } else when (r.status) {
                "accepted" -> PrimaryButton("I've arrived at the pickup", { act("arrived") { QuickApi.arrived(r.id) } }, busy = busy == "arrived", modifier = Modifier.testTag("pilot-arrived"))
                "arrived_pickup" -> {
                    FieldTitle("Ask the passenger for their 4-digit code")
                    MobilityField(
                        otp, { v -> otp = v.filter { it.isDigit() }.take(4) }, "1234",
                        keyboardType = KeyboardType.NumberPassword, modifier = Modifier.testTag("pilot-otp"),
                    )
                    PrimaryButton("Start trip", { act("start") { QuickApi.start(r.id, otp) } }, enabled = otp.length == 4, busy = busy == "start", modifier = Modifier.testTag("pilot-start"))
                }
                "in_progress", "arrived_drop" -> PrimaryButton("End trip", { act("complete") { QuickApi.complete(r.id).first } }, busy = busy == "complete", modifier = Modifier.testTag("pilot-complete"))
                "completed" -> CollectPanel(r, onCollect)
            }
            if (QuickRules.pilotCanCancel(r)) {
                SecondaryButton("Cancel trip", { cancelling = true }, tint = Brand.danger, modifier = Modifier.padding(top = Spacing.s).testTag("pilot-cancel"))
            }
            if (!r.isOpen) SecondaryButton("Done", onClose, modifier = Modifier.testTag("pilot-trip-done"))
        }
    }

    if (cancelling) {
        ReasonDialog(
            title = "Cancel this trip?",
            message = "Tell the passenger why. Cancelling often lowers your priority for new requests.",
            confirm = "Cancel trip",
            onDismiss = { cancelling = false; cancelError = null },
            onConfirm = { reason ->
                busy = "cancel"
                cancelError = null
                scope.launch {
                    try {
                        r = QuickApi.cancel(r.id, reason)
                        cancelling = false
                    } catch (e: Exception) {
                        cancelError = rideError(e)
                    } finally {
                        busy = null
                    }
                }
            },
            busy = busy == "cancel",
            error = cancelError,
        )
    }
}

/** Polls the pilot's offers while online; the push only makes it sooner. */
@Composable
internal fun OfferWatcher(active: Boolean, onOffer: (QuickOffer) -> Unit) {
    var nudge by remember { mutableIntStateOf(0) }
    LaunchedEffect(active) { if (active) MobilityPush.events.filter { it.type == "offer" }.collect { nudge++ } }
    LaunchedEffect(active, nudge) {
        if (!active) return@LaunchedEffect
        while (true) {
            runCatching { QuickApi.offers() }.getOrNull()
                ?.firstOrNull { QuickRules.secondsLeft(it.expiresAt) > 2 }
                ?.let { onOffer(it); return@LaunchedEffect }
            delay(4_000)
        }
    }
}

/** After the trip: collect the fare, or show that it's paid. */
@Composable
private fun CollectPanel(r: QuickRequest, onCollect: (Long) -> Unit) {
    val pay = r.payment
    when {
        pay?.paid == true -> Text(
            "Paid ${RideRules.money(pay.amountPaise)} · ${PaymentRules.methodLabel(pay.method)}",
            style = AppFont.semibold(16), color = Brand.success,
            modifier = Modifier.testTag("pilot-paid").semantics { liveRegion = LiveRegionMode.Polite },
        )
        pay != null && pay.status == "due" -> {
            Text(
                "${if (r.isParcel) "Delivered. " else ""}Collect ${RideRules.money(pay.amountPaise)} ${if (pay.method == "upi_qr") "by UPI" else "in cash"}.",
                style = AppFont.semibold(16), color = Brand.ink, modifier = Modifier.testTag("pilot-collect-note"),
            )
            PrimaryButton("Collect ${RideRules.money(pay.amountPaise)}", { onCollect(pay.id) }, modifier = Modifier.testTag("pilot-collect"))
        }
        pay != null -> Text(PaymentRules.statusLabel(pay.status), style = AppFont.semibold(16), color = Brand.ink, modifier = Modifier.testTag("pilot-collect-note"))
        else -> Text(
            "Collect ${RideRules.money(r.totalPaise)} ${if (r.paymentMethod == "upi_qr") "by UPI" else "in cash"}.",
            style = AppFont.semibold(16), color = Brand.ink, modifier = Modifier.testTag("pilot-collect-note"),
        )
    }
}
