package com.urbroute.captain.ui.home

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.urbroute.captain.core.DebugFlags
import com.urbroute.captain.data.PullType
import com.urbroute.captain.ui.components.rememberLocationPermission
import com.urbroute.captain.ui.shift.PullSheet
import com.urbroute.captain.ui.state.DrivingController
import com.urbroute.captain.ui.state.LocalDriving
import com.urbroute.captain.ui.state.LocalShift
import com.urbroute.captain.ui.state.LocalTrips
import com.urbroute.captain.ui.state.ShiftViewModel
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Spacing
import com.urbroute.captain.ui.theme.color

/** The `openPull` debug flag opens the pull sheet once per app run, not on every return to Home. */
private var debugPullConsumed = false

private fun debugPullType(): PullType? {
    if (debugPullConsumed) return null
    val raw = DebugFlags.openPull ?: return null
    debugPullConsumed = true
    return if (raw == "in") PullType.PullIn else PullType.PullOut
}

/** The shift model whose online state was already matched once this app run (see [HomeScreen]'s reconcile). */
private var reconciledShift: ShiftViewModel? = null

/** Map-first home: live map with pickup pins, the online control on top and today's trips in a panel. Port of iOS HomeView. */
@Composable
fun HomeScreen() {
    val trips = LocalTrips.current
    val driving = LocalDriving.current
    val shift = LocalShift.current
    val requestLocation = rememberLocationPermission()
    var pullSheet by remember { mutableStateOf(if (shift != null) debugPullType() else null) }

    val brand = Brand
    val coordinates = trips.coordinates
    val pins = trips.upcoming.mapNotNull { trip ->
        coordinates[trip.id]?.let { TripPin(trip.id, trip.passengerName, it, trip.tripStatus?.color(brand) ?: brand.info) }
    }
    val isDriving = driving.mode == DrivingController.Mode.Driving

    /**
     * Go online / Go offline, kept in step with the shift (iOS HomeView.toggleOnline):
     * - offline and not on shift (first shift of the day, or back from a break): the pull-out sheet, which takes
     *   the driver online when saved;
     * - online and on shift: the pull-in sheet, which starts a break (offline) when saved;
     * - on shift but offline (e.g. location was off): just go online again, no second pull-out;
     * - online but not on shift: just go offline.
     * Without shift tracking it falls back to the plain toggle.
     */
    fun toggleOnline() {
        if (shift == null) {
            if (isDriving) driving.goOnBreak() else requestLocation { driving.startDriving() }
            return
        }
        if (isDriving) {
            if (shift.isOnShift) pullSheet = PullType.PullIn else driving.goOnBreak()
        } else {
            if (shift.isOnShift) requestLocation { driving.startDriving() } else pullSheet = PullType.PullOut
        }
    }

    // After the first successful shift load, match the online state to it once per app run: an open shift resumes
    // going online, and a driver who is not on shift is offline (also on the backend). A failed load changes nothing.
    val loaded = shift?.loadState == ShiftViewModel.LoadState.Loaded
    LaunchedEffect(shift, loaded) {
        if (shift == null || !loaded || reconciledShift === shift) return@LaunchedEffect
        reconciledShift = shift
        if (shift.isOnShift) {
            if (driving.mode != DrivingController.Mode.Driving) driving.startDriving()
        } else {
            driving.syncOffline()
        }
    }

    val focus = trips.next?.let { coordinates[it.id] } ?: pins.firstOrNull()?.point

    Box(Modifier.fillMaxSize().background(Brand.canvas)) {
        // The map runs under the status bar; the controls stay below it.
        TripMap(
            pins = pins,
            focus = focus,
            modifier = Modifier.fillMaxSize(),
            locateButtonModifier = Modifier
                .align(Alignment.TopEnd)
                .statusBarsPadding()
                .padding(top = if (shift == null) 104.dp else Spacing.l, end = Spacing.l),
        )
        Column(Modifier.statusBarsPadding().padding(horizontal = Spacing.l).padding(top = Spacing.s)) {
            // Pull out / pull in (in the trips panel) take the driver online and offline. Only without shift
            // tracking is a separate online control still needed.
            if (shift == null) OnlineBar(driving, onToggle = ::toggleOnline) else LocationIssueBanner(driving)
        }
        TripsPanel(trips = trips, shift = shift, onPull = { pullSheet = it }, reserveTop = shift == null)
    }

    val type = pullSheet
    if (type != null && shift != null) {
        PullSheet(
            type = type,
            onDismiss = { pullSheet = null },
            onSaved = { saved ->
                pullSheet = null
                // A pull-out takes the driver online; a pull-in is a break (offline).
                when (saved) {
                    PullType.PullOut -> if (driving.mode != DrivingController.Mode.Driving) requestLocation { driving.startDriving() }
                    PullType.PullIn -> driving.goOnBreak()
                }
            },
        )
    }
}
