package com.urbroute.captain.ui.trips

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.unit.dp
import com.urbroute.captain.core.DebugFlags
import com.urbroute.captain.data.model.Trip
import com.urbroute.captain.data.model.TripStatus
import com.urbroute.captain.ui.components.EmptyState
import com.urbroute.captain.ui.components.RouteIllustrationKind
import com.urbroute.captain.ui.components.shimmer
import com.urbroute.captain.ui.nav.LocalNavigator
import com.urbroute.captain.ui.state.LocalTrips
import com.urbroute.captain.ui.state.TripsViewModel
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Spacing
import kotlinx.coroutines.launch

private enum class TripsFilter(val title: String) { All("All"), Upcoming("Upcoming"), Completed("Completed") }

/** Today's trips: summary, All / Upcoming / Completed filter and pull to refresh. Port of iOS TripsView. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TripsScreen() {
    val trips = LocalTrips.current
    val navigator = LocalNavigator.current
    val haptics = LocalHapticFeedback.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val earnings = rememberTripEarnings()
    var filter by rememberSaveable {
        mutableStateOf(TripsFilter.entries.firstOrNull { it.name.equals(DebugFlags.tripsFilter, ignoreCase = true) } ?: TripsFilter.All)
    }
    val snackbar = remember { SnackbarHostState() }

    // Reload once when this composable enters the composition (tab switch / navigate back).
    // The ViewModel's own isRefreshing guards against concurrent loads.
    LaunchedEffect(Unit) { trips.load() }

    fun copy(address: String, label: String) {
        haptics.performHapticFeedback(HapticFeedbackType.Confirm)
        if (copyToClipboard(context, label, address)) {
            scope.launch {
                snackbar.currentSnackbarData?.dismiss()
                snackbar.showSnackbar("$label copied")
            }
        }
    }

    Box(Modifier.fillMaxSize().background(Brand.canvas)) {
        Column(Modifier.fillMaxSize().statusBarsPadding()) {
            Text(
                "Trips",
                style = AppFont.bold(30),
                color = Brand.ink,
                modifier = Modifier.padding(horizontal = Spacing.l).padding(top = Spacing.m, bottom = Spacing.s),
            )
            PullToRefreshBox(
                isRefreshing = trips.isRefreshing,
                onRefresh = {
                    scope.launch {
                        trips.load()
                        earnings.refresh()
                    }
                },
                modifier = Modifier.fillMaxSize(),
            ) {
                when (val state = trips.state) {
                    TripsViewModel.State.Loading -> LoadingList()
                    is TripsViewModel.State.Failed -> ScrollingEmpty {
                        EmptyState(
                            title = "Trips unavailable",
                            message = state.message,
                            actionTitle = "Try again",
                            onAction = { scope.launch { trips.load() } },
                        )
                    }
                    is TripsViewModel.State.Loaded -> if (state.trips.isEmpty()) {
                        ScrollingEmpty {
                            EmptyState(
                                title = "No trips today",
                                message = "Trips dispatch assigns to you will appear here.",
                                illustration = RouteIllustrationKind.Waiting,
                            )
                        }
                    } else {
                        val upcoming = trips.upcoming
                        val done = trips.done
                        val completed = done.filter { it.tripStatus == TripStatus.Completed }
                        LazyColumn(
                            Modifier.fillMaxSize(),
                            contentPadding = PaddingValues(start = Spacing.l, end = Spacing.l, top = Spacing.xs, bottom = Spacing.xl),
                            verticalArrangement = Arrangement.spacedBy(Spacing.m),
                        ) {
                            item(key = "summary") {
                                TripsSummaryHeader(
                                    upcoming = upcoming.size,
                                    completed = completed.size,
                                    milesDriven = completed.mapNotNull { TripDistance.of(it).actualMiles }.sum().takeIf { it > 0 },
                                    earnedText = earnedText(completed, earnings::display),
                                    onOpenEarnings = { navigator.openEarnings() },
                                )
                            }
                            item(key = "filter") {
                                TripsFilterBar(
                                    filters = TripsFilter.entries,
                                    selected = filter,
                                    title = { it.title },
                                    count = {
                                        when (it) {
                                            TripsFilter.All -> trips.trips.size
                                            TripsFilter.Upcoming -> upcoming.size
                                            TripsFilter.Completed -> done.size
                                        }
                                    },
                                    onSelect = {
                                        if (filter != it) haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
                                        filter = it
                                    },
                                )
                            }
                            val showUpcoming = filter != TripsFilter.Completed
                            val showCompleted = filter != TripsFilter.Upcoming
                            val headers = filter == TripsFilter.All
                            if (showUpcoming) {
                                upcomingSection(upcoming, headers) { navigator.openTrip(it.id) }
                            }
                            if (showCompleted) {
                                completedSection(
                                    done, headers, earnings::display,
                                    onOpen = { navigator.openTrip(it.id) },
                                    onOpenEarnings = { navigator.openTripEarnings(it.id) },
                                    onCopy = ::copy,
                                )
                            }
                        }
                    }
                }
            }
        }
        SnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter).padding(bottom = Spacing.l))
    }
}

private fun LazyListScope.upcomingSection(list: List<Trip>, showHeader: Boolean, onOpen: (Trip) -> Unit) {
    if (list.isEmpty()) {
        if (!showHeader) item(key = "empty-upcoming") {
            EmptyState(
                title = "Nothing left to do",
                message = "You're all caught up for today.",
                illustration = RouteIllustrationKind.AllDone,
                modifier = Modifier.animateItem(),
            )
        }
        return
    }
    if (showHeader) item(key = "header-upcoming") { TripsSectionHeader("Upcoming", list.size, Modifier.animateItem()) }
    itemsIndexed(list, key = { _, trip -> "u-${trip.id}" }) { index, trip ->
        UpcomingTripCard(trip, isNext = index == 0, onOpen = { onOpen(trip) }, modifier = Modifier.animateItem())
    }
}

private fun LazyListScope.completedSection(
    list: List<Trip>,
    showHeader: Boolean,
    earnings: (Trip) -> TripEarningsDisplay?,
    onOpen: (Trip) -> Unit,
    onOpenEarnings: (Trip) -> Unit,
    onCopy: (String, String) -> Unit,
) {
    if (list.isEmpty()) {
        if (!showHeader) item(key = "empty-completed") {
            EmptyState(
                title = "Nothing completed yet",
                message = "Trips you complete today show here with their distance and earnings.",
                illustration = RouteIllustrationKind.Quiet,
                modifier = Modifier.animateItem(),
            )
        }
        return
    }
    if (showHeader) item(key = "header-completed") { TripsSectionHeader("Completed", list.size, Modifier.animateItem()) }
    items(list, key = { "c-${it.id}" }) { trip ->
        CompletedTripCard(
            trip, earnings(trip),
            onOpen = { onOpen(trip) },
            onCopy = onCopy,
            modifier = Modifier.animateItem(),
            onOpenEarnings = { onOpenEarnings(trip) },
        )
    }
}

/** Sum of today's earnings, shown once at least one completed trip has a figure. */
private fun earnedText(completed: List<Trip>, earnings: (Trip) -> TripEarningsDisplay?): String? {
    val figures = completed.mapNotNull(earnings).filter { it.amount != null }
    val first = figures.firstOrNull() ?: return null
    return TripEarningsDisplay.money(figures.sumOf { it.amount ?: 0.0 }, first.currency)
}

@Composable
private fun LoadingList() {
    Column(
        Modifier.fillMaxSize().padding(Spacing.l),
        verticalArrangement = Arrangement.spacedBy(Spacing.m),
    ) {
        repeat(4) {
            Box(Modifier.fillMaxWidth().height(104.dp).background(Brand.surface, RoundedCornerShape(20.dp)).shimmer())
        }
    }
}

/** Empty and error states inside a scroll view, so pull to refresh still works. */
@Composable
private fun ScrollingEmpty(content: @Composable () -> Unit) {
    Box(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top = 60.dp)) { content() }
}
