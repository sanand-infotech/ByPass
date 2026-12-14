package com.urbroute.captain.ui.run

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentSize
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.automirrored.filled.Undo
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Draw
import androidx.compose.material.icons.filled.Flag
import androidx.compose.material.icons.outlined.Flag
import androidx.compose.material.icons.filled.Sos
import androidx.compose.material.icons.filled.HowToReg
import androidx.compose.material.icons.filled.LocationOff
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Map
import androidx.compose.material.icons.filled.MyLocation
import androidx.compose.material.icons.filled.Navigation
import androidx.compose.material.icons.filled.PersonOff
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material.icons.filled.Place
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material.icons.outlined.StarBorder
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CenterAlignedTopAppBar
import androidx.compose.material3.IconButton
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.urbroute.captain.data.model.Trip
import com.urbroute.captain.data.model.TripStatus
import com.urbroute.captain.ui.components.BusyOverlay
import com.urbroute.captain.ui.components.Card
import com.urbroute.captain.ui.components.EmptyState
import com.urbroute.captain.ui.components.Hairline
import com.urbroute.captain.ui.components.PrimaryButton
import com.urbroute.captain.ui.components.PulseRings
import com.urbroute.captain.ui.components.RouteIllustration
import com.urbroute.captain.ui.components.RouteIllustrationKind
import com.urbroute.captain.ui.components.SignatureActions
import com.urbroute.captain.ui.components.SignaturePad
import com.urbroute.captain.ui.components.SignatureState
import com.urbroute.captain.ui.components.StatusBadge
import com.urbroute.captain.ui.components.appear
import com.urbroute.captain.ui.components.pressable
import com.urbroute.captain.ui.components.rememberLocationPermission
import com.urbroute.captain.ui.components.rememberNotificationPermission
import com.urbroute.captain.ui.components.rememberSignatureState
import com.urbroute.captain.ui.nav.LocalNavigator
import com.urbroute.captain.ui.state.LocalSupport
import com.urbroute.captain.ui.support.TripEmergencySheet
import com.urbroute.captain.ui.support.NewTicketSheet
import com.urbroute.captain.ui.state.LocalTrips
import com.urbroute.captain.ui.state.LocalTripEarnings
import com.urbroute.captain.ui.state.LocalUser
import com.urbroute.captain.ui.state.TripsViewModel
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Radius
import com.urbroute.captain.ui.theme.Spacing
import com.urbroute.captain.ui.theme.color
import kotlinx.coroutines.launch
import java.util.Locale

/** Full-screen trip run: pickup, drop-off, passenger signature, feedback. Port of iOS `TripRunView`. */
@Composable
fun TripRunScreen(tripId: Long) {
    val trips = LocalTrips.current
    val navigator = LocalNavigator.current

    // Use `known` path: `trips.trip()` checks both today's list and the known-trips cache, so this
    // survives a list reload that temporarily doesn't include the trip being run.
    val trip = trips.trip(tripId)

    // Show a spinner while the initial load is in progress rather than "not found".
    if (trip == null) {
        Box(Modifier.fillMaxSize().background(Brand.canvas), contentAlignment = Alignment.Center) {
            if (trips.state is TripsViewModel.State.Loading || trips.state is TripsViewModel.State.Loading) {
                CircularProgressIndicator(color = Brand.yellow)
            } else {
                EmptyState(
                    title = "Trip not found",
                    message = "This trip is no longer assigned to you.",
                    actionTitle = "Close",
                    onAction = { navigator.back() },
                )
            }
        }
        return
    }

    val user = LocalUser.current
    val backend = remember(user.id) { runCatching { TripRunBackend.forUser(user) }.getOrNull() }
    if (backend == null) {
        Box(Modifier.fillMaxSize().background(Brand.canvas), contentAlignment = Alignment.Center) {
            EmptyState(
                title = "Driver profile incomplete",
                message = "Your driver profile is incomplete. Contact your administrator.",
                actionTitle = "Close",
                onAction = { navigator.back() },
            )
        }
        return
    }

    // The ViewModel is created once with the trip snapshot at open time (correct — the model owns
    // its own authoritative copy). External updates (address changes, etc.) are funnelled in via
    // `model.applyExternalUpdate(latest)` below, so the model always reflects the latest server state
    // for fields it doesn't own (passenger, addresses).
    val model: TripRunModel = viewModel(
        key = "trip-run-$tripId",
        factory = viewModelFactory { initializer { TripRunModel(trip, backend) } },
    )

    // Keep the model's passenger/address fields fresh if dispatch updates the trip while mid-run.
    // The model only merges fields it doesn't own (not status, actualTime, mileage).
    LaunchedEffect(trip) { model.applyExternalUpdate(trip) }

    TripRunContent(model)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TripRunContent(model: TripRunModel) {
    val trips = LocalTrips.current
    val navigator = LocalNavigator.current
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val askLocation = rememberLocationPermission()
    val askNotifications = rememberNotificationPermission()

    var pickupNote by rememberSaveable { mutableStateOf("") }
    var dropOffNote by rememberSaveable { mutableStateOf("") }
    var showFinishSheet by rememberSaveable { mutableStateOf(false) }
    var showNoShowDialog by rememberSaveable { mutableStateOf(false) }
    var noShowNote by rememberSaveable { mutableStateOf("") }
    var showReport by rememberSaveable { mutableStateOf(false) }
    var reportSent by rememberSaveable { mutableStateOf(false) }
    var showEmergency by rememberSaveable { mutableStateOf(false) }
    var emergencySent by rememberSaveable { mutableStateOf<Long?>(null) }
    val support = LocalSupport.current

    // ViewModel owns its own scope — no need for a coroutine context here.
    fun refreshTrips() { trips.loadAsync() }

    // Mirror every change into the shared list straight away: a trip finished ahead of schedule moves from
    // Upcoming to Completed immediately, and a round trip's return leg shows its swapped addresses.
    LaunchedEffect(model.trip) { trips.update(model.trip) }

    // When the trip reaches a final outcome, kick off a focused run-item fetch so the confirmed
    // payout appears on the earnings list without waiting for the next full sync.
    val earnings = LocalTripEarnings.current
    LaunchedEffect(model.outcome) {
        if (model.outcome == TripRunModel.Outcome.Completed) {
            earnings?.refreshForTrip(model.trip.id)
        }
    }

    fun close() {
        if (model.outcome == null) model.pause()
        refreshTrips()
        navigator.back()
    }

    /** Location (for the route) and notification (for the tracking notification) before a leg starts. */
    fun withPermissions(action: () -> Unit) {
        askLocation { _ ->
            askNotifications()
            action()
        }
    }

    // A trip resumed under way: make sure the route can be recorded.
    LaunchedEffect(Unit) {
        // Wait for the open transition to finish before starting the location service.
        kotlinx.coroutines.delay(450)
        // Starts straight away when permission is already granted (or in design mode).
        model.resumeRecording()
        if (model.isUnderWay && !model.isRecording.value) {
            askLocation { granted -> if (granted) { askNotifications(); model.resumeRecording() } }
        }
    }

    BackHandler(enabled = !model.isBusy) { close() }

    val title = model.trip.uniqueTripNumber?.let { "Trip $it" } ?: "Trip ${model.trip.id}"
    Scaffold(
        containerColor = Brand.canvas,
        topBar = {
            CenterAlignedTopAppBar(
                title = { Text(title, style = AppFont.semibold(17), color = Brand.ink) },
                navigationIcon = {
                    if (model.outcome == null) {
                        TextButton(onClick = { close() }) { Text("Close", style = AppFont.medium(16), color = Brand.ink) }
                    }
                },
                actions = {
                    // Breakdown, accident or any emergency mid-trip: 911, or an urgent ticket with location.
                    if (support != null && model.outcome == null) {
                        IconButton(onClick = { showEmergency = true }, modifier = Modifier.testTag("run-emergency")) {
                            Icon(Icons.Filled.Sos, "Emergency or breakdown", tint = Brand.danger)
                        }
                    }
                    // Report a passenger or a problem without leaving the trip; the ticket is tied to this trip.
                    if (support != null) {
                        IconButton(onClick = { showReport = true }, modifier = Modifier.testTag("run-report")) {
                            Icon(Icons.Outlined.Flag, "Report a problem", tint = Brand.ink)
                        }
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = Brand.canvas),
            )
        },
    ) { padding ->
        Box(Modifier.fillMaxSize().padding(padding)) {
            AnimatedContent(
                targetState = model.outcome,
                transitionSpec = { fadeIn() togetherWith fadeOut() },
                label = "outcome",
            ) { outcome ->
                when (outcome) {
                    TripRunModel.Outcome.Completed -> TripCompletedView(model) { close() }
                    TripRunModel.Outcome.ReturnLegReady -> ReturnLegReadyView(model.trip.passengerName) { close() }
                    TripRunModel.Outcome.NoShow -> NoShowView(model) { close() }
                    null -> Steps(
                        model = model,
                        pickupNote = pickupNote,
                        onPickupNote = { pickupNote = it },
                        dropOffNote = dropOffNote,
                        onDropOffNote = { dropOffNote = it },
                        onHeadToPickup = {
                            withPermissions {
                                scope.launch {
                                    if (model.headToPickup()) {
                                        refreshTrips()
                                        openNavigation(context, model.navigationUris(toPickup = true))
                                    }
                                }
                            }
                        },
                        onConfirmPickup = {
                            scope.launch { if (model.confirmPickup(pickupNote)) refreshTrips() }
                        },
                        onHeadToDropOff = {
                            withPermissions {
                                scope.launch {
                                    if (model.headToDropOff()) {
                                        refreshTrips()
                                        openNavigation(context, model.navigationUris(toPickup = false))
                                    }
                                }
                            }
                        },
                        onCollectSignature = { showFinishSheet = true },
                        onNoShow = { showNoShowDialog = true },
                        onDirections = { toPickup -> openNavigation(context, model.navigationUris(toPickup)) },
                    )
                }
            }

            AnimatedVisibility(model.isBusy && !showFinishSheet, enter = fadeIn(), exit = fadeOut()) {
                BusyOverlay("Updating status")
            }
        }
    }

    if (showNoShowDialog) {
        NoShowDialog(
            passenger = model.trip.passengerName,
            isRoundTripOutbound = model.plan.isAppointmentPhase,
            note = noShowNote,
            onNote = { noShowNote = it },
            busy = model.isBusy,
            onDismiss = { if (!model.isBusy) showNoShowDialog = false },
            onConfirm = {
                scope.launch {
                    // The dialog closes either way: a failure shows the error dialog below.
                    model.markNoShow(noShowNote)
                    showNoShowDialog = false
                    refreshTrips()
                }
            },
        )
    }

    if (showReport && support != null) {
        NewTicketSheet(
            support = support,
            onDismiss = { showReport = false },
            // Stay on the trip; the ticket is in Support and on the trip's detail screen.
            onCreated = { reportSent = true },
            preselectedTripId = model.trip.id,
        )
    }

    if (showEmergency && support != null) {
        TripEmergencySheet(
            support = support,
            tripId = model.trip.id,
            tripLabel = title,
            passengerOnBoard = model.passengerOnBoard,
            locate = { model.currentLocation() },
            onDismiss = { showEmergency = false },
            onSent = { ticket ->
                showEmergency = false
                emergencySent = ticket.id
            },
        )
    }

    emergencySent?.let { ticketId ->
        AlertDialog(
            onDismissRequest = { emergencySent = null },
            confirmButton = { TextButton(onClick = { emergencySent = null }) { Text("OK") } },
            dismissButton = {
                TextButton(onClick = { emergencySent = null; navigator.openTicket(ticketId) }) { Text("Open ticket") }
            },
            title = { Text("The office has been alerted", style = AppFont.semibold(17)) },
            text = {
                Text(
                    "Your location and this trip were sent as urgent ticket #$ticketId. Stay safe and keep your phone on; " +
                        "their reply will appear in Account > Support tickets.",
                    style = AppFont.regular(14),
                )
            },
        )
    }

    if (reportSent) {
        AlertDialog(
            onDismissRequest = { reportSent = false },
            confirmButton = { TextButton(onClick = { reportSent = false }) { Text("OK") } },
            title = { Text("Report sent", style = AppFont.semibold(17)) },
            text = { Text("The office has it. You'll see their reply in Account > Support tickets.", style = AppFont.regular(14)) },
        )
    }

    if (model.errorMessage != null && !showFinishSheet && !showNoShowDialog) {
        AlertDialog(
            onDismissRequest = { model.errorMessage = null },
            confirmButton = { TextButton(onClick = { model.errorMessage = null }) { Text("OK") } },
            title = { Text("Something went wrong", style = AppFont.semibold(17)) },
            text = { Text(model.errorMessage ?: "", style = AppFont.regular(14)) },
        )
    }

    if (showFinishSheet) {
        val sheetState = rememberModalBottomSheetState(
            skipPartiallyExpanded = true,
            confirmValueChange = { !model.isBusy },
        )
        fun dismissSheet() {
            scope.launch { sheetState.hide() }.invokeOnCompletion { showFinishSheet = false }
        }
        ModalBottomSheet(
            onDismissRequest = { if (!model.isBusy) showFinishSheet = false },
            sheetState = sheetState,
            sheetGesturesEnabled = false,
            containerColor = Brand.canvas,
        ) {
            FinishTripSheet(
                model = model,
                note = dropOffNote,
                onCancel = { dismissSheet() },
                onFinished = {
                    refreshTrips()
                    dismissSheet()
                },
            )
        }
    }
}

private fun openNavigation(context: Context, uris: List<Uri>) {
    for (uri in uris) {
        try {
            context.startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            return
        } catch (_: ActivityNotFoundException) {
            continue
        }
    }
}

// Steps

@Composable
private fun Steps(
    model: TripRunModel,
    pickupNote: String,
    onPickupNote: (String) -> Unit,
    dropOffNote: String,
    onDropOffNote: (String) -> Unit,
    onHeadToPickup: () -> Unit,
    onConfirmPickup: () -> Unit,
    onHeadToDropOff: () -> Unit,
    onCollectSignature: () -> Unit,
    onNoShow: () -> Unit,
    onDirections: (toPickup: Boolean) -> Unit,
) {
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(Spacing.l),
        verticalArrangement = Arrangement.spacedBy(Spacing.l),
    ) {
        Header(model)
        Column {
            TripRunModel.Step.entries.forEach { step ->
                val state = when {
                    step.number < model.step.number -> StepState.Done
                    step == model.step -> StepState.Active
                    else -> StepState.Upcoming
                }
                StepRow(
                    number = step.number,
                    title = stepTitle(step),
                    detail = stepDetail(model, step),
                    state = state,
                    isLast = step == TripRunModel.Step.DropOff,
                ) {
                    when (step) {
                        TripRunModel.Step.ToPickup ->
                            PrimaryButton("Start & get directions", onHeadToPickup, icon = Icons.Filled.Navigation)
                        TripRunModel.Step.Pickup -> Column(verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
                            NoteField("Pickup note (optional)", pickupNote, onPickupNote)
                            PrimaryButton("Passenger picked up", onConfirmPickup, icon = Icons.Filled.HowToReg)
                            DirectionsLink("Directions to pickup") { onDirections(true) }
                            if (model.canMarkNoShow) NoShowLink(onNoShow)
                        }
                        TripRunModel.Step.ToDropOff ->
                            PrimaryButton("Get directions to drop-off", onHeadToDropOff, icon = Icons.Filled.Navigation)
                        TripRunModel.Step.DropOff -> Column(verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
                            NoteField("Drop-off note (optional)", dropOffNote, onDropOffNote)
                            PrimaryButton("Collect signature", onCollectSignature, icon = Icons.Filled.Draw)
                            DirectionsLink("Directions to drop-off") { onDirections(false) }
                        }
                    }
                }
            }
        }
        if (model.step != TripRunModel.Step.DropOff || model.trip.tripStatus == TripStatus.Dropping) {
            Row(
                Modifier.padding(horizontal = Spacing.xs),
                horizontalArrangement = Arrangement.spacedBy(Spacing.s),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(Icons.Filled.MyLocation, null, Modifier.size(16.dp), tint = Brand.muted)
                Text(
                    "Keep Urban Captain running while you drive. Your route is recorded for mileage.",
                    style = AppFont.regular(12), color = Brand.muted,
                )
            }
        }
    }
}

@Composable
private fun Header(model: TripRunModel) {
    val context = LocalContext.current
    val digits = model.trip.passengers?.users?.mobile?.filter { it.isDigit() }?.takeIf { it.isNotEmpty() }
    Row(
        Modifier.fillMaxWidth().background(Brand.surface, RoundedCornerShape(22.dp)).padding(Spacing.l),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Spacing.m),
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(model.trip.passengerName, style = AppFont.bold(22), color = Brand.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Row(horizontalArrangement = Arrangement.spacedBy(Spacing.s), verticalAlignment = Alignment.CenterVertically) {
                Row(
                    Modifier.background(Brand.canvas, CircleShape).padding(horizontal = Spacing.s + 2.dp, vertical = 5.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Icon(
                        if (model.plan.isReturnPhase) Icons.AutoMirrored.Filled.Undo else Icons.AutoMirrored.Filled.ArrowForward,
                        null, Modifier.size(14.dp), tint = Brand.slate,
                    )
                    Text(model.legTitle, style = AppFont.medium(12), color = Brand.slate)
                }
                model.trip.tripStatus?.let { StatusBadge(it.title, it.color(Brand)) }
            }
        }
        if (digits != null) {
            Box(
                Modifier
                    .size(48.dp)
                    .background(Brand.yellow, CircleShape)
                    .pressable({
                        runCatching {
                            context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:$digits")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                        }
                    })
                    .semantics { contentDescription = "Call passenger" },
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Filled.Phone, null, Modifier.size(20.dp), tint = Brand.onYellow)
            }
        }
    }
}

private fun stepTitle(step: TripRunModel.Step) = when (step) {
    TripRunModel.Step.ToPickup -> "Head to pickup"
    TripRunModel.Step.Pickup -> "Pick up passenger"
    TripRunModel.Step.ToDropOff -> "Head to drop-off"
    TripRunModel.Step.DropOff -> "Drop off passenger"
}

private fun stepDetail(model: TripRunModel, step: TripRunModel.Step): String {
    fun note(raw: String?) = raw?.takeIf { it.isNotEmpty() && it != "NA" }?.let { "Note: $it" }
    val trip: Trip = model.trip
    return when (step) {
        TripRunModel.Step.ToPickup -> model.pickupAddress
        TripRunModel.Step.Pickup -> note(if (trip.apptCompleted) trip.returnPickupComment else trip.pickupComment)
            ?: "Confirm when the passenger is on board."
        TripRunModel.Step.ToDropOff -> model.dropOffAddress
        TripRunModel.Step.DropOff -> note(if (model.plan.isAppointmentPhase) trip.dropOffComment else trip.returnDropOffComment)
            ?: "The passenger signs to complete this leg."
    }
}

private enum class StepState { Done, Active, Upcoming }

@Composable
private fun StepRow(
    number: Int,
    title: String,
    detail: String,
    state: StepState,
    isLast: Boolean,
    actions: @Composable () -> Unit,
) {
    val haptics = LocalHapticFeedback.current
    var previous by remember { mutableStateOf(state) }
    LaunchedEffect(state) {
        if (state == StepState.Done && previous != StepState.Done) haptics.performHapticFeedback(HapticFeedbackType.Confirm)
        previous = state
    }
    val fill by animateColorAsState(
        when (state) { StepState.Done -> Brand.success; StepState.Active -> Brand.yellow; StepState.Upcoming -> Brand.border },
        label = "marker",
    )
    val lineColor by animateColorAsState(if (state == StepState.Done) Brand.success else Brand.border, label = "line")
    val strokeColor by animateColorAsState(if (state == StepState.Active) Brand.yellow else Brand.border, label = "stroke")
    val rowAlpha by animateFloatAsState(if (state == StepState.Upcoming) 0.55f else 1f, label = "alpha")

    Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(Spacing.m)) {
        Column(Modifier.width(32.dp).fillMaxHeight(), horizontalAlignment = Alignment.CenterHorizontally) {
            Box(Modifier.padding(top = Spacing.l).size(32.dp), contentAlignment = Alignment.Center) {
                if (state == StepState.Active) {
                    PulseRings(Brand.yellow, Modifier.wrapContentSize(unbounded = true), size = 32.dp, count = 1, periodMs = 2200)
                }
                Box(Modifier.size(32.dp).background(fill, CircleShape))
                AnimatedContent(
                    targetState = state,
                    transitionSpec = { (scaleIn() + fadeIn()) togetherWith fadeOut() },
                    label = "markerContent",
                ) { s ->
                    when (s) {
                        StepState.Done -> Icon(Icons.Filled.Check, null, Modifier.size(16.dp), tint = Color.White)
                        StepState.Active -> Text("$number", style = AppFont.bold(14), color = Brand.onYellow)
                        StepState.Upcoming -> Text("$number", style = AppFont.semibold(14), color = Brand.muted)
                    }
                }
            }
            if (!isLast) Box(Modifier.width(2.dp).weight(1f).background(lineColor))
        }
        Column(
            Modifier
                .weight(1f)
                .padding(bottom = if (isLast) 0.dp else Spacing.m)
                .alpha(rowAlpha)
                .background(Brand.surface.copy(alpha = if (state == StepState.Active) 1f else 0.6f), RoundedCornerShape(Radius.card))
                .border(if (state == StepState.Active) 1.5.dp else 1.dp, strokeColor, RoundedCornerShape(Radius.card))
                .padding(Spacing.l),
            verticalArrangement = Arrangement.spacedBy(Spacing.s),
        ) {
            Text("STEP $number", style = AppFont.medium(11).copy(letterSpacing = 0.8.sp), color = Brand.muted)
            Text(title, style = AppFont.semibold(16), color = Brand.ink)
            Text(detail, style = AppFont.regular(14), color = Brand.slate)
            AnimatedVisibility(
                visible = state == StepState.Active,
                enter = expandVertically() + fadeIn(),
                exit = shrinkVertically() + fadeOut(),
            ) {
                Box(Modifier.padding(top = Spacing.xs)) { actions() }
            }
        }
    }
}

@Composable
private fun NoteField(placeholder: String, text: String, onChange: (String) -> Unit, minLines: Int = 1, maxLines: Int = 4) {
    BasicTextField(
        value = text,
        onValueChange = onChange,
        textStyle = AppFont.regular(14).copy(color = Brand.ink),
        cursorBrush = SolidColor(Brand.ink),
        minLines = minLines,
        maxLines = maxLines,
        modifier = Modifier.fillMaxWidth(),
        decorationBox = { inner ->
            Box(Modifier.fillMaxWidth().background(Brand.canvas, RoundedCornerShape(Radius.control)).padding(Spacing.m)) {
                if (text.isEmpty()) Text(placeholder, style = AppFont.regular(14), color = Brand.muted)
                inner()
            }
        },
    )
}

@Composable
private fun DirectionsLink(text: String, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 40.dp).pressable(onClick),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Filled.Map, null, Modifier.size(16.dp), tint = Brand.slate)
        Spacer(Modifier.width(6.dp))
        Text(text, style = AppFont.medium(14), color = Brand.slate)
    }
}

@Composable
private fun NoShowLink(onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 40.dp).pressable(onClick).semantics { contentDescription = "Passenger didn't show up" },
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Filled.PersonOff, null, Modifier.size(16.dp), tint = Brand.danger)
        Spacer(Modifier.width(6.dp))
        Text("Passenger didn't show up", style = AppFont.medium(14), color = Brand.danger)
    }
}

// No-show

@Composable
private fun NoShowDialog(
    passenger: String,
    isRoundTripOutbound: Boolean,
    note: String,
    onNote: (String) -> Unit,
    busy: Boolean,
    onDismiss: () -> Unit,
    onConfirm: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        icon = { Icon(Icons.Filled.PersonOff, null, tint = Brand.danger) },
        title = { Text("Mark $passenger as a no-show?", style = AppFont.semibold(17), color = Brand.ink) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(Spacing.m)) {
                Text(
                    buildString {
                        append("The trip will be cancelled and dispatch will see it as a no-show in the trip history.")
                        if (isRoundTripOutbound) append(" Your organisation's rules decide whether the return trip is cancelled too.")
                        append(" Only do this after waiting at the pickup and trying to reach the passenger.")
                    },
                    style = AppFont.regular(14), color = Brand.slate,
                )
                NoteField("What happened? (optional)", note, { if (it.length <= 500) onNote(it) }, minLines = 2, maxLines = 4)
            }
        },
        confirmButton = {
            TextButton(onClick = onConfirm, enabled = !busy) {
                if (busy) {
                    CircularProgressIndicator(Modifier.size(18.dp), color = Brand.danger, strokeWidth = 2.dp)
                } else {
                    Text("Mark no-show", style = AppFont.semibold(15), color = Brand.danger)
                }
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss, enabled = !busy) { Text("Keep waiting", style = AppFont.medium(15), color = Brand.ink) }
        },
        containerColor = Brand.surface,
    )
}

@Composable
private fun NoShowView(model: TripRunModel, onDone: () -> Unit) {
    val haptics = LocalHapticFeedback.current
    LaunchedEffect(Unit) { haptics.performHapticFeedback(HapticFeedbackType.Confirm) }
    Column(
        Modifier.fillMaxSize().padding(Spacing.l),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(Spacing.l),
    ) {
        Spacer(Modifier.weight(1f))
        Box(Modifier.size(84.dp).background(Brand.danger, CircleShape), contentAlignment = Alignment.Center) {
            Icon(Icons.Filled.PersonOff, null, Modifier.size(44.dp), tint = Color.White)
        }
        Text("Marked as a no-show", style = AppFont.bold(26), color = Brand.ink)
        Text(
            buildString {
                append("The trip for ${model.trip.passengerName} was cancelled and dispatch has been told.")
                when {
                    model.noShowReturnCancelled -> append(" The return trip was cancelled too.")
                    model.plan.isAppointmentPhase -> append(" The return trip is still scheduled.")
                }
            },
            style = AppFont.regular(14), color = Brand.muted, textAlign = TextAlign.Center,
        )
        Spacer(Modifier.weight(1f))
        PrimaryButton("Done", onDone)
    }
}

// Finish: signature, then route confirmation

private val SignatureState.pointCount: Int get() = strokes.sumOf { it.size } + current.size
private val SignatureState.isSubstantial: Boolean get() = pointCount > 20

@Composable
private fun FinishTripSheet(model: TripRunModel, note: String, onCancel: () -> Unit, onFinished: () -> Unit) {
    val scope = rememberCoroutineScope()
    val signature = rememberSignatureState()
    var signaturePng by remember { mutableStateOf<ByteArray?>(null) }
    var hint by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(model.outcome) { if (model.outcome != null) onFinished() }

    Box(Modifier.fillMaxWidth()) {
        Column(Modifier.fillMaxWidth().navigationBarsPadding()) {
            Box(Modifier.fillMaxWidth().padding(horizontal = Spacing.s)) {
                TextButton(onClick = onCancel, enabled = !model.isBusy, modifier = Modifier.align(Alignment.CenterStart)) {
                    Text("Cancel", style = AppFont.medium(16), color = Brand.ink)
                }
                Text(
                    if (signaturePng == null) "Passenger signature" else "Confirm trip",
                    style = AppFont.semibold(17), color = Brand.ink, modifier = Modifier.align(Alignment.Center),
                )
            }
            AnimatedContent(
                targetState = signaturePng == null,
                transitionSpec = { fadeIn() togetherWith fadeOut() },
                label = "finishStage",
            ) { signing ->
                Column(
                    Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(Spacing.l),
                    verticalArrangement = Arrangement.spacedBy(Spacing.m),
                ) {
                    if (signing) {
                        SignatureStage(model, signature, hint, onHintClear = { hint = null }) {
                            if (!signature.isSubstantial) {
                                hint = "The signature is too short. Please ask the passenger to sign in full."
                                return@SignatureStage
                            }
                            val png = signature.exportPng()
                            if (png == null) {
                                hint = "The signature could not be saved. Please try again."
                                return@SignatureStage
                            }
                            scope.launch {
                                model.measureRoute()
                                signaturePng = png
                            }
                        }
                    } else {
                        SummaryStage(
                            model = model,
                            png = signaturePng,
                            onComplete = { signaturePng?.let { png -> scope.launch { model.finish(png, note) } } },
                            onSignAgain = {
                                signaturePng = null
                                signature.clear()
                            },
                        )
                    }
                }
            }
        }
        AnimatedVisibility(model.isBusy, enter = fadeIn(), exit = fadeOut(), modifier = Modifier.matchParentSize()) {
            BusyOverlay(if (signaturePng == null) "Getting your drop-off location" else "Completing trip")
        }
    }
}

@Composable
private fun SignatureStage(
    model: TripRunModel,
    signature: SignatureState,
    hint: String?,
    onHintClear: () -> Unit,
    onContinue: () -> Unit,
) {
    val firstName = model.trip.passengerName.split(" ").firstOrNull()?.takeIf { it.isNotBlank() }
        ?.lowercase()?.replaceFirstChar { it.titlecase(Locale.getDefault()) } ?: "The Passenger"
    Text("Hand the phone to $firstName to sign.", style = AppFont.semibold(17), color = Brand.ink)
    Text("The signature confirms the passenger was dropped off.", style = AppFont.regular(14), color = Brand.muted)
    SignaturePad(signature, height = 220.dp, onChange = onHintClear)
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        SignatureActions(
            canUndo = signature.canUndo,
            canRetake = !signature.isEmpty,
            onUndo = { signature.undo(); onHintClear() },
            onRetake = { signature.clear(); onHintClear() },
        )
        Spacer(Modifier.weight(1f))
        AnimatedVisibility(signature.isSubstantial, enter = fadeIn() + scaleIn(), exit = fadeOut()) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                Icon(Icons.Filled.CheckCircle, null, Modifier.size(16.dp), tint = Brand.success)
                Text("Signature looks good", style = AppFont.medium(13), color = Brand.success)
            }
        }
    }
    if (hint != null) Text(hint, style = AppFont.regular(13), color = Brand.danger)
    PrimaryButton(
        "Continue",
        onContinue,
        enabled = !signature.isEmpty,
        modifier = Modifier.alpha(if (signature.isEmpty) 0.5f else 1f),
    )
}

@Composable
private fun SummaryStage(model: TripRunModel, png: ByteArray?, onComplete: () -> Unit, onSignAgain: () -> Unit) {
    Card(Modifier.fillMaxWidth()) {
        Column(verticalArrangement = Arrangement.spacedBy(Spacing.m)) {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("Pickup → drop-off", style = AppFont.medium(13), color = Brand.muted)
                Text(String.format(Locale.US, "%.2f mi", model.measuredMiles ?: 0.0), style = AppFont.bold(34), color = Brand.ink)
                Text(
                    when (model.distanceSource) {
                        TripRunModel.DistanceSource.Gps -> "Measured from your GPS route, from pickup to your drop-off location."
                        TripRunModel.DistanceSource.RoadEstimate -> "Too little GPS data: estimated road distance from pickup to your drop-off location."
                        TripRunModel.DistanceSource.Unavailable -> "Could not be measured."
                    },
                    style = AppFont.regular(12), color = Brand.muted,
                )
            }
            Hairline()
            SummaryRow(
                if (model.finalPositionCaptured) Icons.Filled.LocationOn else Icons.Filled.LocationOff,
                "Drop-off location",
                if (model.finalPositionCaptured) "Captured" else "Not available",
            )
            Hairline()
            SummaryRow(Icons.Filled.Place, "GPS points on this leg", "${model.measuredPoints}")
            Hairline()
            SummaryRow(
                Icons.Filled.Flag, "This completes",
                when {
                    model.plan.isAppointmentPhase -> "Outbound leg"
                    model.plan.isReturnPhase -> "Return leg"
                    else -> "Trip"
                },
            )
        }
    }

    if (model.distanceSource == TripRunModel.DistanceSource.Unavailable) {
        Row(horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
            Icon(Icons.Filled.Warning, null, Modifier.size(18.dp), tint = Brand.warning)
            Text(
                "No route or location was available for this leg, so 0 miles will be saved. Turn on Location for Urban Captain to record mileage.",
                style = AppFont.regular(13), color = Brand.warning,
            )
        }
    }

    val bitmap = remember(png) { png?.let { android.graphics.BitmapFactory.decodeByteArray(it, 0, it.size)?.asImageBitmap() } }
    if (bitmap != null) {
        Column(verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
            Text("Signature", style = AppFont.medium(13), color = Brand.muted)
            Image(
                bitmap, "Passenger signature",
                contentScale = ContentScale.Fit,
                modifier = Modifier.fillMaxWidth().height(110.dp).background(Color.White, RoundedCornerShape(Radius.control)),
            )
        }
    }

    model.errorMessage?.let { Text(it, style = AppFont.regular(13), color = Brand.danger) }

    PrimaryButton(if (model.plan.isAppointmentPhase) "Complete drop-off" else "Complete trip", onComplete)
    TextButton(onClick = onSignAgain, modifier = Modifier.fillMaxWidth()) {
        Text("Sign again", style = AppFont.medium(14), color = Brand.slate)
    }
}

@Composable
private fun SummaryRow(icon: ImageVector, title: String, value: String) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, null, Modifier.size(18.dp), tint = Brand.slate)
        Spacer(Modifier.width(Spacing.s))
        Text(title, style = AppFont.regular(14), color = Brand.slate, modifier = Modifier.weight(1f))
        Text(value, style = AppFont.semibold(15), color = Brand.ink)
    }
}

// Outcomes

@Composable
private fun TripCompletedView(model: TripRunModel, onDone: () -> Unit) {
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    var rating by rememberSaveable { mutableIntStateOf(5) }
    var feedback by rememberSaveable { mutableStateOf("") }

    LaunchedEffect(Unit) { haptics.performHapticFeedback(HapticFeedbackType.Confirm) }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(Spacing.l),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(Spacing.l),
    ) {
        RouteIllustration(RouteIllustrationKind.AllDone, Modifier.padding(top = Spacing.l), height = 150.dp)
        Text("Trip completed", style = AppFont.bold(26), color = Brand.ink)
        Text(
            "${model.trip.passengerName} was dropped off and the signature is saved.",
            style = AppFont.regular(14), color = Brand.muted, textAlign = TextAlign.Center,
            modifier = Modifier.appear(100),
        )
        Card(Modifier.fillMaxWidth().appear(200)) {
            Column(verticalArrangement = Arrangement.spacedBy(Spacing.m)) {
                Text("How did the trip go?", style = AppFont.semibold(16), color = Brand.ink)
                Row(horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
                    (1..5).forEach { star ->
                        Star(star, rating) {
                            if (rating != star) haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
                            rating = star
                        }
                    }
                }
                NoteField("Anything dispatch should know? (optional)", feedback, { feedback = it }, minLines = 3, maxLines = 6)
            }
        }
        model.errorMessage?.let { Text(it, style = AppFont.regular(13), color = Brand.danger) }
        PrimaryButton(
            "Send feedback",
            { scope.launch { if (model.sendFeedback(rating, feedback)) onDone() } },
            busy = model.isBusy,
        )
        TextButton(onClick = onDone) { Text("Skip for now", style = AppFont.medium(15), color = Brand.slate) }
    }
}

@Composable
private fun Star(star: Int, rating: Int, onClick: () -> Unit) {
    val selected = star <= rating
    val bounce = remember { Animatable(1f) }
    val base by animateFloatAsState(
        if (star == rating) 1.15f else 1f,
        spring(dampingRatio = 0.55f, stiffness = 400f),
        label = "star",
    )
    LaunchedEffect(rating) {
        if (star == rating) {
            bounce.snapTo(1f)
            bounce.animateTo(1.25f, spring(dampingRatio = 0.5f, stiffness = 1500f))
            bounce.animateTo(1f, spring(dampingRatio = 0.45f, stiffness = 600f))
        }
    }
    Icon(
        if (selected) Icons.Filled.Star else Icons.Outlined.StarBorder,
        "$star star${if (star == 1) "" else "s"}",
        tint = if (selected) Brand.yellow else Brand.border,
        modifier = Modifier.size(36.dp).scale(base * bounce.value).pressable(onClick),
    )
}

@Composable
private fun ReturnLegReadyView(passenger: String, onDone: () -> Unit) {
    val haptics = LocalHapticFeedback.current
    val bounce = remember { Animatable(0.6f) }
    LaunchedEffect(Unit) {
        haptics.performHapticFeedback(HapticFeedbackType.Confirm)
        bounce.animateTo(1f, spring(dampingRatio = 0.45f, stiffness = 300f))
    }
    Column(
        Modifier.fillMaxSize().padding(Spacing.l),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(Spacing.l),
    ) {
        Spacer(Modifier.weight(1f))
        Box(Modifier.size(84.dp).scale(bounce.value).background(Brand.info, CircleShape), contentAlignment = Alignment.Center) {
            Icon(Icons.AutoMirrored.Filled.Undo, null, Modifier.size(44.dp), tint = Color.White)
        }
        Text("Drop-off complete", style = AppFont.bold(26), color = Brand.ink)
        Text(
            "$passenger's return trip is ready. Start it from the trip when the passenger is ready to go home.",
            style = AppFont.regular(14), color = Brand.muted, textAlign = TextAlign.Center,
        )
        Spacer(Modifier.weight(1f))
        PrimaryButton("Done", onDone)
    }
}
