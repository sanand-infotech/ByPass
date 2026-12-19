package com.sanand.bypass.ui.mobility

import android.content.ActivityNotFoundException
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ChatBubbleOutline
import androidx.compose.material.icons.outlined.DirectionsCar
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material.icons.outlined.ElectricRickshaw
import androidx.compose.material.icons.outlined.TwoWheeler
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.sanand.bypass.data.api.PortalApiException
import com.sanand.bypass.data.mobility.ParcelReceiver
import com.sanand.bypass.data.mobility.ParcelRules
import com.sanand.bypass.data.mobility.ParcelSize
import com.sanand.bypass.data.mobility.Place
import com.sanand.bypass.data.mobility.QuickApi
import com.sanand.bypass.data.mobility.QuickEstimate
import com.sanand.bypass.data.mobility.QuickRequest
import com.sanand.bypass.data.mobility.QuickRules
import com.sanand.bypass.data.mobility.RideCodeStore
import com.sanand.bypass.data.mobility.RideRules
import com.sanand.bypass.data.mobility.VehicleType
import com.sanand.bypass.data.model.LatLon
import com.sanand.bypass.push.MobilityPush
import com.sanand.bypass.ui.account.ErrorText
import com.sanand.bypass.ui.components.ByPassTopBar
import com.sanand.bypass.ui.components.PrimaryButton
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
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.launch

internal fun VehicleType.icon(): ImageVector = when (this) {
    VehicleType.Bike -> Icons.Outlined.TwoWheeler
    VehicleType.Auto -> Icons.Outlined.ElectricRickshaw
    VehicleType.Car -> Icons.Outlined.DirectionsCar
}

/** Where to → the price of each vehicle → request. With [parcel], also the parcel and who receives it. */
@Composable
fun QuickBookScreen(onClose: () -> Unit, onRequested: (QuickRequest) -> Unit, parcel: Boolean = false) {
    val scope = rememberCoroutineScope()
    var pickup by remember { mutableStateOf<Place?>(null) }
    var drop by remember { mutableStateOf<Place?>(null) }
    var estimate by remember { mutableStateOf<QuickEstimate?>(null) }
    var vehicle by remember { mutableStateOf<VehicleType?>(null) }
    var payment by remember { mutableStateOf("cash") }
    var loading by remember { mutableStateOf(false) }
    var requesting by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var size by remember { mutableStateOf(ParcelSize.Small) }
    var weight by remember { mutableStateOf("1") }
    var receiverName by remember { mutableStateOf("") }
    var receiverPhone by remember { mutableStateOf("") }
    var contents by remember { mutableStateOf("") }
    var notes by remember { mutableStateOf("") }
    BackHandler { onClose() }

    suspend fun price() {
        val problem = QuickRules.tripProblem(pickup, drop)
        if (problem != null) {
            estimate = null
            if (pickup != null && drop != null) error = problem
            return
        }
        val kg = if (parcel) ParcelRules.weight(weight) else null
        if (parcel && kg == null) {
            estimate = null
            error = "Enter the weight in kg, up to ${ParcelRules.MAX_WEIGHT_KG.toInt()}."
            return
        }
        loading = true
        error = null
        try {
            val e = if (parcel) QuickApi.estimate(pickup!!, drop!!, size, kg) else QuickApi.estimate(pickup!!, drop!!)
            estimate = e
            // Keep the choice if it's still offered; else the cheapest vehicle with pilots nearby.
            vehicle = vehicle?.takeIf { v -> e.options.any { it.vehicleType == v && it.available } }
                ?: e.options.filter { it.available }.minByOrNull { it.farePaise }?.vehicleType
        } catch (e: Exception) {
            estimate = null
            error = rideError(e)
        } finally {
            loading = false
        }
    }
    LaunchedEffect(pickup, drop, size, weight) {
        if (parcel) delay(400) // let the weight be typed
        price()
    }

    Column(Modifier.fillMaxSize().background(Brand.canvas).statusBarsPadding()) {
        ByPassTopBar(if (parcel) "Send a parcel" else "Book a ride", onBack = onClose)
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding()
                .padding(horizontal = Spacing.l).padding(bottom = Spacing.xl),
            verticalArrangement = Arrangement.spacedBy(Spacing.m),
        ) {
            PlaceField("Pickup", pickup, if (parcel) "Where should the pilot collect it?" else "Where should the pilot pick you up?", { pickup = it }, Modifier.testTag("quick-pickup"))
            PlaceField("Drop", drop, if (parcel) "Where should it go?" else "Where are you going?", { drop = it }, Modifier.testTag("quick-drop"), near = pickup)

            if (parcel) {
                FieldTitle("Parcel size")
                ParcelSize.entries.forEach { sz ->
                    ChoiceCard(sz.label, sz.hint, size == sz, { size = sz }, Modifier.testTag("parcel-size-${sz.key}"))
                }
                FieldTitle("Weight (kg)")
                MobilityField(
                    weight, { v -> weight = v.filter { it.isDigit() || it == '.' || it == ',' }.take(5) }, "1",
                    keyboardType = KeyboardType.Decimal, modifier = Modifier.testTag("parcel-weight"),
                )
                FieldTitle("Receiver")
                MobilityField(receiverName, { receiverName = it.take(80) }, "Name", modifier = Modifier.testTag("parcel-receiver-name"))
                MobilityField(
                    receiverPhone, { v -> receiverPhone = v.filter { it.isDigit() || it == ' ' }.take(14) }, "Mobile number",
                    prefix = "+91", keyboardType = KeyboardType.Phone, modifier = Modifier.testTag("parcel-receiver-phone"),
                )
                Text("They get a link to track it and a code to give the pilot.", style = AppFont.regular(13), color = Brand.muted)
                FieldTitle("What's inside")
                MobilityField(contents, { contents = it.take(200) }, "Documents, a phone charger…", capitalization = KeyboardCapitalization.Sentences, modifier = Modifier.testTag("parcel-contents"))
                MobilityField(notes, { notes = it.take(300) }, "Note for the pilot (optional)", capitalization = KeyboardCapitalization.Sentences, modifier = Modifier.testTag("parcel-notes"))
                Text("No cash, valuables, liquids, or anything illegal or dangerous.", style = AppFont.regular(13), color = Brand.muted)
            }

            val e = estimate
            when {
                loading -> Row(horizontalArrangement = Arrangement.spacedBy(Spacing.s), verticalAlignment = Alignment.CenterVertically) {
                    CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = Brand.info)
                    Text("Checking prices…", style = AppFont.regular(14), color = Brand.muted)
                }
                e != null -> {
                    Text(
                        "${QuickRules.kmLabel(e.routeKm)} · about ${e.routeMin} min",
                        style = AppFont.medium(14), color = Brand.slate, modifier = Modifier.testTag("quick-route"),
                    )
                    FieldTitle(if (parcel) "Choose a vehicle" else "Choose a ride")
                    e.options.forEach { o ->
                        ChoiceCard(
                            "${o.vehicleType.label} · ${RideRules.money(o.farePaise)}",
                            if (o.available) "${o.pilotsNearby} nearby · pickup in ${QuickRules.etaLabel(o.etaPickupMin)}" else "No pilots nearby right now",
                            selected = vehicle == o.vehicleType,
                            onClick = { vehicle = o.vehicleType },
                            icon = o.vehicleType.icon(),
                            enabled = o.available,
                            modifier = Modifier.testTag("quick-option-${o.vehicleType.key}"),
                        )
                    }
                    if (e.options.none { it.available }) {
                        Text("No pilots are online near you. Try again in a few minutes.", style = AppFont.regular(14), color = Brand.muted)
                    }
                    FieldTitle("Pay the pilot by", Modifier.padding(top = Spacing.xs))
                    ChoiceCard("Cash", if (parcel) "Pay the pilot in cash" else "Pay at the end of the ride", payment == "cash", { payment = "cash" }, Modifier.testTag("quick-pay-cash"))
                    ChoiceCard("UPI", if (parcel) "Scan the pilot's UPI QR" else "Scan the pilot's QR at the end of the ride", payment == "upi_qr", { payment = "upi_qr" }, Modifier.testTag("quick-pay-upi"))
                }
            }

            ErrorText(error, Modifier.testTag("quick-book-error"))

            val chosen = estimate?.options?.firstOrNull { it.vehicleType == vehicle }
            if (estimate != null) {
                PrimaryButton(
                    chosen?.let { if (parcel) "Send parcel · ${RideRules.money(it.farePaise)}" else "Request ${it.vehicleType.label.lowercase()} · ${RideRules.money(it.farePaise)}" }
                        ?: if (parcel) "Choose a vehicle" else "Choose a ride",
                    onClick = {
                        val q = estimate ?: return@PrimaryButton
                        val v = chosen?.vehicleType ?: return@PrimaryButton
                        val receiver = if (parcel) {
                            ParcelRules.receiverProblem(receiverName, receiverPhone, contents)?.let { error = it; return@PrimaryButton }
                            ParcelReceiver(receiverName, receiverPhone, contents, notes)
                        } else null
                        requesting = true
                        error = null
                        scope.launch {
                            try {
                                onRequested(QuickApi.request(q.quoteId, v, payment, receiver))
                            } catch (ex: Exception) {
                                // An old price: get a fresh one and let the passenger confirm it.
                                if ((ex as? PortalApiException)?.code in setOf("quote_expired", "quote_used")) {
                                    price()
                                    error = "Prices were updated. Check and request again."
                                } else {
                                    error = rideError(ex)
                                }
                            } finally {
                                requesting = false
                            }
                        }
                    },
                    enabled = chosen?.available == true,
                    busy = requesting,
                    modifier = Modifier.padding(top = Spacing.s).testTag("quick-request"),
                )
            }
        }
    }
}

/** The passenger's quick ride, from "Finding a pilot" to "Trip complete". Refreshes every 3 s and on push. */
@Composable
fun PassengerTripScreen(
    initial: QuickRequest,
    onClose: () -> Unit,
    onBookAgain: () -> Unit,
    onChat: (QuickRequest) -> Unit = {},
    onReceipt: (Long) -> Unit = {},
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var r by remember { mutableStateOf(initial) }
    var code by remember { mutableStateOf(RideCodeStore.loadRequest(initial.id)) }
    var dropCode by remember { mutableStateOf(RideCodeStore.loadDrop(initial.id)) }
    var busy by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var confirmCancel by remember { mutableStateOf(false) }
    BackHandler { onClose() }

    suspend fun refresh() {
        runCatching { QuickApi.get(r.id) }.getOrNull()?.let { r = it }
    }
    // Over but not paid yet: keep checking so "Paid" shows as soon as the pilot collects.
    val awaitingPayment = r.status == "completed" && r.payment?.paid != true
    LaunchedEffect(r.id, r.isOpen, awaitingPayment) {
        if (!r.isOpen && !awaitingPayment) return@LaunchedEffect
        while (true) {
            delay(if (r.isOpen) 3_000 else 5_000)
            refresh()
        }
    }
    LaunchedEffect(r.id) {
        MobilityPush.events.filter { it.requestId == r.id }.collect { refresh() }
    }
    LaunchedEffect(r.status) {
        // The code isn't needed once on board, nor after the trip.
        if (r.status !in setOf("searching", "accepted", "arrived_pickup")) RideCodeStore.forgetRequest(r.id)
        if (!r.isOpen) RideCodeStore.forgetParcel(r.id)
    }
    fun openPhoto(kind: String) {
        busy = kind
        error = null
        scope.launch {
            try {
                val url = QuickApi.photoUrl(r.id, kind)
                context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            } catch (e: Exception) {
                error = if (e is ActivityNotFoundException) "No app can open the photo." else rideError(e)
            } finally {
                busy = null
            }
        }
    }

    Column(Modifier.fillMaxSize().background(Brand.canvas).statusBarsPadding()) {
        ByPassTopBar(if (r.isParcel) "Your parcel" else "Your ride", onBack = onClose)
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding()
                .padding(horizontal = Spacing.l).padding(bottom = Spacing.xl),
            verticalArrangement = Arrangement.spacedBy(Spacing.m),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    if (r.isParcel) ParcelRules.senderStatus(r) else QuickRules.passengerStatus(r), style = AppFont.bold(24), color = Brand.ink,
                    modifier = Modifier.weight(1f).testTag("quick-status").semantics { heading(); liveRegion = LiveRegionMode.Polite },
                )
                r.vehicleType?.let { StatusBadge(it.label, Brand.info) }
            }

            when (r.status) {
                "searching" -> Row(horizontalArrangement = Arrangement.spacedBy(Spacing.m), verticalAlignment = Alignment.CenterVertically) {
                    CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp, color = Brand.primary)
                    Text(if (r.isParcel) "We're asking pilots near you who take parcels." else "We're asking pilots near you. This usually takes under a minute.", style = AppFont.regular(14), color = Brand.slate, modifier = Modifier.weight(1f))
                }
                "expired" -> Text("No pilot took this ${if (r.isParcel) "parcel" else "ride"}. Pilots may be busy; try again in a few minutes.", style = AppFont.regular(14), color = Brand.slate)
                "cancelled" -> Text(
                    when (r.cancelledBy) {
                        "pilot" -> "The pilot cancelled${r.cancelReason?.let { ": $it" } ?: "."} You weren't charged."
                        "admin" -> "ByPass cancelled this ${if (r.isParcel) "delivery" else "ride"}${r.cancelReason?.let { ": $it" } ?: "."}"
                        else -> if (r.isParcel) "You cancelled this delivery." else "You cancelled this ride."
                    },
                    style = AppFont.regular(14), color = Brand.slate,
                )
            }

            if (r.isOnTrip) {
                val pilot = r.pilotPosition
                val target = if (r.status == "accepted" || r.status == "arrived_pickup") r.pickup else r.drop
                val pins = buildList {
                    pilot?.let { add(TripPin(1, r.pilotName ?: "Pilot", LatLon(it.lat, it.lng), Brand.yellow)) }
                    if (target.lat != null && target.lng != null) add(TripPin(2, target.name, LatLon(target.lat, target.lng), if (target == r.pickup) Brand.ink else Brand.success))
                }
                Box(Modifier.fillMaxWidth().height(260.dp).clip(RoundedCornerShape(Radius.card)).testTag("quick-map")) {
                    TripMap(
                        pins,
                        focus = pilot?.let { LatLon(it.lat, it.lng) } ?: target.lat?.let { LatLon(it, target.lng ?: 0.0) },
                        modifier = Modifier.fillMaxSize(),
                        locateButtonModifier = Modifier.align(Alignment.BottomEnd).padding(Spacing.m),
                    )
                }
                if (pilot == null) Text("Waiting for the pilot's position…", style = AppFont.regular(13), color = Brand.muted)
            }

            if (r.status == "accepted" || r.status == "arrived_pickup") {
                CodeCard(code, busy = busy == "code", title = "Pickup code", hint = if (r.isParcel) "Give the pilot this code when they collect the parcel." else "Tell the pilot this code when you get in. Don't share it before.", onNewCode = {
                    busy = "code"
                    error = null
                    scope.launch {
                        try {
                            code = QuickApi.newCode(r.id)
                        } catch (e: Exception) {
                            error = rideError(e)
                        } finally {
                            busy = null
                        }
                    }
                })
            }

            if (r.isParcel && r.isOpen) {
                val onTheWay = r.status == "in_progress" || r.status == "arrived_drop"
                CodeCard(
                    dropCode, busy = busy == "drop-code", title = "Delivery code", tag = "drop-code",
                    hint = "The receiver gives this code to the pilot. Send it to them with the tracking link.",
                    onNewCode = {
                        // Before pickup a new code would replace the pickup code; the delivery code can change once on the way.
                        if (!onTheWay) {
                            error = "You can get a new delivery code once the parcel is on its way."
                            return@CodeCard
                        }
                        busy = "drop-code"
                        error = null
                        scope.launch {
                            try {
                                dropCode = QuickApi.newCode(r.id, delivery = true)
                            } catch (e: Exception) {
                                error = rideError(e)
                            } finally {
                                busy = null
                            }
                        }
                    },
                )
                PrimaryButton(
                    "Send the receiver the link",
                    onClick = {
                        val text = ParcelRules.shareText(r.parcel?.receiverName, RideCodeStore.loadTrack(r.id), dropCode)
                        val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
                        context.startActivity(Intent.createChooser(send, "Send tracking link").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    },
                    icon = Icons.Outlined.Share,
                    modifier = Modifier.testTag("parcel-share"),
                )
            }

            if (r.pilotId != null && (r.isOnTrip || r.status == "completed")) {
                SecondaryButton("Message ${r.pilotName?.substringBefore(' ') ?: "the pilot"}", { onChat(r) }, icon = Icons.Outlined.ChatBubbleOutline, modifier = Modifier.testTag("quick-chat"))
            }

            Column(
                Modifier.fillMaxWidth().background(Brand.surface, RoundedCornerShape(Radius.card)).padding(Spacing.l),
                verticalArrangement = Arrangement.spacedBy(Spacing.m),
            ) {
                RouteSummary(r.pickup.name, r.drop.name, destinationName = "Drop")
                r.parcel?.let { p ->
                    DetailLine("Receiver", listOfNotNull(p.receiverName, p.receiverPhone).joinToString("\n"))
                    DetailLine("Parcel", "${p.size.label}${p.weightKg?.let { " · ${ParcelRules.kgLabel(it)}" } ?: ""}\n${p.contents}")
                }
                r.pilotName?.let { DetailLine("Pilot", it) }
                r.vehicle?.let { DetailLine("Vehicle", "${it.description}\n${it.registration}") }
                DetailLine("Fare", "${RideRules.money(r.totalPaise)} · ${RideRules.paymentLabel(r.paymentMethod)}")
                DetailLine("Trip", "${QuickRules.kmLabel(r.estKm)} · about ${r.estMin} min")
            }

            r.parcel?.let { p ->
                if (p.pickupPhoto) SecondaryButton("See the pickup photo", { openPhoto("pickup_photo") }, enabled = busy == null, modifier = Modifier.testTag("parcel-pickup-photo"))
                if (p.deliveryPhoto) SecondaryButton("See the delivery photo", { openPhoto("delivery_photo") }, enabled = busy == null, modifier = Modifier.testTag("parcel-delivery-photo"))
            }

            if (r.status == "completed") {
                Text(
                    if (r.payment?.paid == true) "Paid ${RideRules.money(r.payment!!.amountPaise)} · thank you."
                    else "Please pay ${RideRules.money(r.totalPaise)} ${if (r.paymentMethod == "upi_qr") "by scanning the pilot's UPI QR" else "in cash"}.",
                    style = AppFont.semibold(16), color = if (r.payment?.paid == true) Brand.success else Brand.ink, textAlign = TextAlign.Start,
                    modifier = Modifier.testTag("quick-pay-note").semantics { liveRegion = LiveRegionMode.Polite },
                )
                r.payment?.let { pay -> SecondaryButton("See receipt", { onReceipt(pay.id) }, modifier = Modifier.testTag("quick-receipt")) }
            }

            ErrorText(error, Modifier.testTag("quick-trip-error"))

            if (QuickRules.passengerCanCancel(r)) {
                SecondaryButton(if (r.isParcel) "Cancel delivery" else "Cancel ride", { confirmCancel = true }, tint = Brand.danger, modifier = Modifier.padding(top = Spacing.s).testTag("quick-cancel"))
            }
            if (r.status == "expired" || r.status == "cancelled") {
                PrimaryButton(if (r.isParcel) "Send again" else "Book again", onBookAgain, modifier = Modifier.testTag("quick-book-again"))
            }
            if (!r.isOpen) {
                SecondaryButton("Done", onClose, modifier = Modifier.testTag("quick-done"))
            }
        }
    }

    if (confirmCancel) {
        AlertDialog(
            onDismissRequest = { if (busy == null) confirmCancel = false },
            title = { Text(if (r.isParcel) "Cancel this delivery?" else "Cancel this ride?", style = AppFont.semibold(17)) },
            text = { Text(if (r.status == "searching") "We'll stop looking for a pilot." else "Your pilot is told at once.", style = AppFont.regular(14)) },
            confirmButton = {
                TextButton(
                    onClick = {
                        busy = "cancel"
                        scope.launch {
                            try {
                                r = QuickApi.cancel(r.id)
                            } catch (e: Exception) {
                                error = rideError(e)
                            } finally {
                                busy = null
                                confirmCancel = false
                            }
                        }
                    },
                    enabled = busy == null,
                    modifier = Modifier.testTag("quick-cancel-confirm"),
                ) { Text(if (r.isParcel) "Cancel delivery" else "Cancel ride", style = AppFont.semibold(15), color = Brand.danger) }
            },
            dismissButton = { TextButton(onClick = { confirmCancel = false }, enabled = busy == null) { Text("Keep", style = AppFont.semibold(15), color = Brand.ink) } },
            containerColor = Brand.surface,
        )
    }
}
