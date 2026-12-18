package com.sanand.bypass.ui.mobility

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import com.sanand.bypass.data.mobility.Place
import com.sanand.bypass.data.mobility.Ride
import com.sanand.bypass.data.mobility.RideApi
import com.sanand.bypass.data.mobility.RideRules
import com.sanand.bypass.ui.account.ErrorText
import com.sanand.bypass.ui.components.ByPassTopBar
import com.sanand.bypass.ui.components.PrimaryButton
import com.sanand.bypass.ui.theme.AppFont
import com.sanand.bypass.ui.theme.Brand
import com.sanand.bypass.ui.theme.Spacing
import kotlinx.coroutines.launch
import java.time.LocalDate

/** Search kept while the passenger opens a ride and comes back. */
class RideSearchState {
    var from by mutableStateOf<Place?>(null)
    var to by mutableStateOf<Place?>(null)
    var date by mutableStateOf(LocalDate.now(RideRules.INDIA))
    var seats by mutableStateOf(1)
    var results by mutableStateOf<List<Ride>?>(null)
}

/** "today", "tomorrow" or "on Sun 20 Dec". */
private fun onDay(date: LocalDate): String = when (val label = RideRules.dayLabel(date)) {
    "Today", "Tomorrow" -> label.lowercase()
    else -> "on $label"
}

/** Shared rides that start near the passenger's start and end near their destination, on one day. */
@Composable
fun FindRideScreen(state: RideSearchState, onClose: () -> Unit, onOpen: (Ride) -> Unit) {
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var error by rememberSaveable { mutableStateOf<String?>(null) }
    BackHandler { onClose() }

    fun search() {
        val from = state.from
        val to = state.to
        error = when {
            from == null -> "Choose where you're starting from."
            to == null -> "Choose where you're going."
            else -> null
        }
        if (from == null || to == null) return
        busy = true
        scope.launch {
            try {
                state.results = RideApi.search(from, to, state.date, state.seats)
            } catch (e: Exception) {
                error = rideError(e)
            } finally {
                busy = false
            }
        }
    }

    Column(Modifier.fillMaxSize().background(Brand.canvas).statusBarsPadding()) {
        ByPassTopBar("Find a ride", onBack = onClose)
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(bottom = Spacing.xl),
            verticalArrangement = Arrangement.spacedBy(Spacing.s),
        ) {
            Column(Modifier.padding(horizontal = Spacing.l), verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
                PlaceField("From", state.from, "Where you're starting", onPick = { state.from = it; state.results = null }, modifier = Modifier.testTag("find-from"))
                PlaceField("To", state.to, "Where you're going", onPick = { state.to = it; state.results = null }, near = state.from, modifier = Modifier.testTag("find-to"))
                FieldTitle("Day", Modifier.padding(top = Spacing.s))
                DayChips(state.date, { state.date = it; state.results = null })
                SeatStepper(state.seats, { state.seats = it; state.results = null }, min = 1, max = 4, modifier = Modifier.padding(top = Spacing.s))
                ErrorText(error, Modifier.testTag("find-error"))
                PrimaryButton("Search", ::search, busy = busy, modifier = Modifier.padding(top = Spacing.s).testTag("find-search"))
            }

            state.results?.let { rides ->
                Text(
                    if (rides.isEmpty()) "No rides yet" else "${rides.size} ${if (rides.size == 1) "ride" else "rides"} ${onDay(state.date)}",
                    style = AppFont.semibold(17), color = Brand.ink,
                    modifier = Modifier.padding(horizontal = Spacing.l + Spacing.xs).padding(top = Spacing.l).testTag("find-count"),
                )
                if (rides.isEmpty()) {
                    Text(
                        "No pilot is going from near your start to near your destination that day. Try another day.",
                        style = AppFont.regular(14), color = Brand.muted, modifier = Modifier.padding(horizontal = Spacing.l + Spacing.xs),
                    )
                }
                rides.forEachIndexed { i, r ->
                    RideCard(r, onClick = { onOpen(r) }, forPassenger = true, modifier = Modifier.padding(top = Spacing.xs).testTag("find-result-$i"))
                }
            }
        }
    }
}
