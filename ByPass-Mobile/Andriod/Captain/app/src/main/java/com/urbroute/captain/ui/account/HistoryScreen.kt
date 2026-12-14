package com.urbroute.captain.ui.account

import android.util.Log
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material3.Icon
import com.urbroute.captain.ui.state.LocalTrips
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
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
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.urbroute.captain.BuildConfig
import com.urbroute.captain.data.TripRepository
import com.urbroute.captain.data.model.Trip
import com.urbroute.captain.ui.components.CaptainTopBar
import com.urbroute.captain.ui.components.EmptyState
import com.urbroute.captain.ui.components.RouteIllustrationKind
import com.urbroute.captain.ui.components.SkeletonTripCard
import com.urbroute.captain.ui.components.appear
import com.urbroute.captain.ui.nav.LocalNavigator
import com.urbroute.captain.ui.state.LocalUser
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Spacing
import com.urbroute.captain.ui.theme.color
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

private sealed interface HistoryState {
    data object Loading : HistoryState
    data class Loaded(val trips: List<Trip>) : HistoryState
    data class Failed(val message: String) : HistoryState
}

private data class DayGroup(val day: String, val trips: List<Trip>)

/** Groups by trip day, newest day first (iOS groups by `tripDate` and sorts the keys descending). */
private fun grouped(trips: List<Trip>): List<DayGroup> =
    trips.groupBy { it.tripDate?.take(10) ?: "Unknown date" }
        .toSortedMap(compareByDescending { it })
        .map { (day, list) -> DayGroup(day, list) }

private fun dayTitle(day: String): String =
    runCatching { LocalDate.parse(day).format(DateTimeFormatter.ofLocalizedDate(FormatStyle.FULL)) }.getOrDefault(day)

/** Finished and cancelled trips (the latest 200), grouped by day. Port of iOS HistoryView. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HistoryScreen() {
    val user = LocalUser.current
    val navigator = LocalNavigator.current
    val tripsModel = LocalTrips.current
    val repository = remember(user) { TripRepository(user) }
    val scope = rememberCoroutineScope()
    var state by remember { mutableStateOf<HistoryState>(HistoryState.Loading) }
    var refreshing by remember { mutableStateOf(false) }

    suspend fun load() {
        state = try {
            HistoryState.Loaded(repository.history().also(tripsModel::remember))
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (BuildConfig.DEBUG) Log.w("UrbanCaptain", "[history] failed", e)
            com.urbroute.captain.CaptainApp.instance.auth.handleAuthFailure(e)
            HistoryState.Failed("We could not load your trip history. Check your connection and try again.")
        }
    }

    LaunchedEffect(repository) { load() }

    Column(Modifier.fillMaxSize().background(Brand.canvas)) {
        CaptainTopBar("Trip history", onBack = { navigator.back() })
        PullToRefreshBox(
            isRefreshing = refreshing,
            onRefresh = {
                scope.launch {
                    refreshing = true
                    load()
                    refreshing = false
                }
            },
            modifier = Modifier.fillMaxSize().testTag("history-list"),
        ) {
            val bottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
            when (val s = state) {
                HistoryState.Loading -> Column(
                    Modifier.fillMaxSize().padding(horizontal = Spacing.l, vertical = Spacing.s),
                    verticalArrangement = Arrangement.spacedBy(Spacing.m),
                ) {
                    repeat(3) { SkeletonTripCard(Modifier.appear(it * 60)) }
                }
                is HistoryState.Failed -> Box(Modifier.fillMaxSize().verticalScroll(rememberScrollState()), contentAlignment = Alignment.Center) {
                    EmptyState(
                        title = "History unavailable",
                        message = s.message,
                        actionTitle = "Try again",
                        onAction = {
                            state = HistoryState.Loading
                            scope.launch { load() }
                        },
                        modifier = Modifier.padding(top = 80.dp),
                    )
                }
                is HistoryState.Loaded -> if (s.trips.isEmpty()) {
                    Box(Modifier.fillMaxSize().verticalScroll(rememberScrollState()), contentAlignment = Alignment.Center) {
                        EmptyState(
                            title = "No trips yet",
                            message = "Your completed and cancelled trips will show here.",
                            illustration = RouteIllustrationKind.Quiet,
                            modifier = Modifier.padding(top = 80.dp),
                        )
                    }
                } else {
                    val groups = remember(s.trips) { grouped(s.trips) }
                    val position = remember(groups) {
                        groups.flatMap { it.trips }.withIndex().associate { (i, trip) -> trip.id to i }
                    }
                    LazyColumn(
                        Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(start = Spacing.l, end = Spacing.l, bottom = Spacing.l + bottom),
                    ) {
                        groups.forEach { group ->
                            item(key = "day-${group.day}") {
                                Text(
                                    dayTitle(group.day),
                                    style = AppFont.semibold(13),
                                    color = Brand.muted,
                                    modifier = Modifier.fillMaxWidth().padding(top = Spacing.l, bottom = Spacing.xs, start = Spacing.xs),
                                )
                            }
                            items(group.trips, key = { "trip-${it.id}" }) { trip ->
                                val delay = ((position[trip.id] ?: 0) * 30).coerceAtMost(300)
                                // Tap for the full trip: route, times, distance, earnings and settlement.
                                HistoryTripRow(trip, Modifier.padding(vertical = 4.dp).appear(delay)) { navigator.openTrip(trip.id) }
                            }
                        }
                    }
                }
            }
        }
    }
}

/** Port of iOS TripRow (time, passenger, pickup street, status). Opens the trip's details, as on iOS. */
@Composable
private fun HistoryTripRow(trip: Trip, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Row(
        modifier
            .fillMaxWidth()
            .background(Brand.surface, RoundedCornerShape(16.dp))
            .clickable(onClick = onClick)
            .padding(Spacing.m)
            .testTag("history-trip-${trip.id}"),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Spacing.m),
    ) {
        Column(Modifier.width(84.dp)) {
            Text(trip.pickupTimeText, style = AppFont.semibold(14), color = Brand.ink)
            trip.laterDayText?.let { Text(it, style = AppFont.medium(11), color = Brand.info) }
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(trip.passengerName, style = AppFont.semibold(15), color = Brand.ink)
            Text(
                trip.pickUpAddress?.street ?: "Pickup address missing",
                style = AppFont.regular(13),
                color = Brand.muted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        trip.tripStatus?.let { Text(it.title, style = AppFont.medium(12), color = it.color(Brand)) }
        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null, Modifier.size(20.dp), tint = Brand.muted)
    }
}
