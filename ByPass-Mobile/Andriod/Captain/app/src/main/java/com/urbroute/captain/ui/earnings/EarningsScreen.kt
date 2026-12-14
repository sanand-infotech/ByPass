package com.urbroute.captain.ui.earnings

import android.util.Log
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Bolt
import androidx.compose.material.icons.filled.EventRepeat
import androidx.compose.material.icons.filled.UnfoldMore
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import com.urbroute.captain.BuildConfig
import com.urbroute.captain.data.TripRepository
import com.urbroute.captain.data.model.Trip
import com.urbroute.captain.data.payments.EarlySettlementRequest
import com.urbroute.captain.data.payments.EarlySettlementStatus
import com.urbroute.captain.data.payments.SettlementSchedule
import com.urbroute.captain.data.payments.moneyText
import com.urbroute.captain.ui.components.CaptainTopBar
import com.urbroute.captain.ui.components.EmptyState
import com.urbroute.captain.ui.components.Hairline
import com.urbroute.captain.ui.components.RouteIllustrationKind
import com.urbroute.captain.ui.components.StatusBadge
import com.urbroute.captain.ui.nav.LocalNavigator
import com.urbroute.captain.ui.state.LocalSettlements
import com.urbroute.captain.ui.state.LocalTripEarnings
import com.urbroute.captain.ui.state.LocalTrips
import com.urbroute.captain.ui.state.LocalUser
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Spacing
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

private sealed interface EarningsLoad {
    data object Loading : EarningsLoad
    data class Loaded(val trips: List<Trip>) : EarningsLoad
    data class Failed(val message: String) : EarningsLoad
}

private val CardShape = RoundedCornerShape(18.dp)

/** Totals, settlement schedule, early requests and every finished trip's pay. Port of iOS `EarningsView`. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun EarningsScreen() {
    val user = LocalUser.current
    val navigator = LocalNavigator.current
    val earnings = LocalTripEarnings.current
    val settlements = LocalSettlements.current
    val tripsModel = LocalTrips.current
    val repository = remember(user) { TripRepository(user) }
    val scope = rememberCoroutineScope()

    var state by remember { mutableStateOf<EarningsLoad>(EarningsLoad.Loading) }
    var refreshing by remember { mutableStateOf(false) }
    var period by rememberSaveable { mutableStateOf(EarningsPeriod.AllTime) }
    var selectedTripId by rememberSaveable { mutableStateOf<Long?>(null) }
    var showEarly by remember { mutableStateOf(false) }

    suspend fun load() {
        state = try {
            val loaded = repository.earningsHistory()
            tripsModel.remember(loaded)
            settlements?.allTrips = loaded
            if (selectedTripId == null || loaded.none { it.id == selectedTripId }) selectedTripId = loaded.firstOrNull()?.id
            EarningsLoad.Loaded(loaded)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (BuildConfig.DEBUG) Log.w("UrbanCaptain", "[earnings] failed", e)
            EarningsLoad.Failed("We could not load your earnings. Check your connection and try again.")
        }
    }

    LaunchedEffect(repository) {
        load()
        earnings?.syncIfStale()
        settlements?.load()
    }

    val trips = (state as? EarningsLoad.Loaded)?.trips ?: emptyList()
    val filtered = trips.filter { period.includes(it, selectedTripId) }

    Column(Modifier.fillMaxSize().background(Brand.canvas)) {
        CaptainTopBar("Earnings", onBack = { navigator.back() })
        PullToRefreshBox(
            isRefreshing = refreshing,
            onRefresh = {
                scope.launch {
                    refreshing = true
                    load()
                    earnings?.sync()
                    settlements?.load()
                    refreshing = false
                }
            },
            modifier = Modifier.fillMaxSize().testTag("earnings-list"),
        ) {
            when (val s = state) {
                EarningsLoad.Loading -> Column(
                    Modifier.fillMaxSize(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(Spacing.m, Alignment.CenterVertically),
                ) {
                    CircularProgressIndicator(color = Brand.yellow)
                    Text("Loading earnings…", style = AppFont.regular(14), color = Brand.muted)
                }
                is EarningsLoad.Failed -> Box(Modifier.fillMaxSize().verticalScroll(rememberScrollState()), contentAlignment = Alignment.Center) {
                    EmptyState(
                        title = "Earnings unavailable",
                        message = s.message,
                        actionTitle = "Try again",
                        onAction = {
                            state = EarningsLoad.Loading
                            scope.launch { load() }
                        },
                        modifier = Modifier.padding(top = 80.dp),
                    )
                }
                is EarningsLoad.Loaded -> if (s.trips.isEmpty()) {
                    Box(Modifier.fillMaxSize().verticalScroll(rememberScrollState()), contentAlignment = Alignment.Center) {
                        EmptyState(
                            title = "No earnings yet",
                            message = "Completed trips and their settlement status will appear here.",
                            illustration = RouteIllustrationKind.Quiet,
                            modifier = Modifier.padding(top = 80.dp),
                        )
                    }
                } else {
                    val bottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
                    LazyColumn(
                        Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(start = Spacing.l, end = Spacing.l, top = Spacing.xs, bottom = Spacing.l + bottom),
                        verticalArrangement = Arrangement.spacedBy(Spacing.m),
                    ) {
                        item("total") { TotalCard(filtered, period) }
                        item("schedule") {
                            ScheduleCard(
                                trips = trips,
                                onInfo = { navigator.openSettlementInfo() },
                                onEarly = { showEarly = true },
                            )
                        }
                        item("period") { PeriodPicker(period) { period = it } }
                        if (period == EarningsPeriod.IndividualTrip) {
                            item("trip-picker") { TripPicker(trips, selectedTripId) { selectedTripId = it } }
                        }
                        val requests = settlements?.requests.orEmpty()
                        if (requests.isNotEmpty()) {
                            item("requests-header") { ListHeader("Early settlement requests") }
                            item("requests") {
                                Column(
                                    Modifier.fillMaxWidth().background(Brand.surface, RoundedCornerShape(16.dp))
                                        .padding(horizontal = Spacing.l, vertical = Spacing.xs),
                                ) {
                                    requests.take(5).forEachIndexed { i, request ->
                                        if (i > 0) Hairline()
                                        RequestRow(request)
                                    }
                                }
                            }
                        }
                        item("trips-header") { ListHeader("Trips") }
                        if (filtered.isEmpty()) {
                            item("trips-empty") {
                                Text(
                                    if (period == EarningsPeriod.IndividualTrip) "Select a trip to view its earnings." else "No trips in this period.",
                                    style = AppFont.regular(14),
                                    color = Brand.muted,
                                )
                            }
                        } else {
                            items(filtered, key = { "trip-${it.id}" }) { trip ->
                                EarningsTripRow(trip) { navigator.openTripEarnings(trip.id) }
                            }
                        }
                    }
                }
            }
        }
    }

    if (showEarly) {
        EarlySettlementSheet(trips = trips, preselected = emptySet(), onDismiss = { showEarly = false })
    }
}

@Composable
private fun ListHeader(text: String) {
    Text(text, style = AppFont.semibold(15), color = Brand.ink, modifier = Modifier.padding(top = Spacing.s, start = Spacing.xs))
}

@Composable
private fun TotalCard(filtered: List<Trip>, period: EarningsPeriod) {
    val earnings = LocalTripEarnings.current
    val payable = filtered.filter { trip ->
        val model = earnings ?: return@filter false
        val result = model.earnings(trip)
        result.confirmed != null || (result.hasProfiles && !result.isSkipped && result.isBillable)
    }
    val total = payable.sumOf { earnings?.earnings(it)?.headlineAmount ?: 0.0 }
    val hasEstimates = payable.any { earnings?.confirmed(it.id) == null }
    Column(
        Modifier.fillMaxWidth().background(Brand.surface, CardShape).border(1.dp, Brand.border, CardShape)
            .padding(Spacing.l).testTag("earnings-total"),
        verticalArrangement = Arrangement.spacedBy(Spacing.s),
    ) {
        SectionTitle(if (period == EarningsPeriod.IndividualTrip) "TRIP EARNINGS" else "TOTAL EARNINGS")
        Text(moneyText(total), style = AppFont.bold(30), color = Brand.ink)
        Text(
            if (hasEstimates) "Includes estimated trips; final amount may change." else "Based on confirmed settlement records.",
            style = AppFont.regular(12),
            color = Brand.muted,
        )
    }
}

@Composable
private fun ScheduleCard(trips: List<Trip>, onInfo: () -> Unit, onEarly: () -> Unit) {
    val settlements = LocalSettlements.current
    val earnings = LocalTripEarnings.current
    val schedule = settlements?.schedule ?: SettlementSchedule()
    val next = schedule.runDate(schedule.today())
    val eligibleCount = settlements?.eligible(trips, earnings)?.size ?: 0
    val unsettledTotal = if (settlements == null) 0.0 else trips.sumOf { trip ->
        val status = settlements.settlement(trip, earnings)
        if (status.isEligibleForEarly) status.amount ?: 0.0 else 0.0
    }
    Column(
        Modifier.fillMaxWidth().background(Brand.surface, CardShape).border(1.dp, Brand.border, CardShape).padding(Spacing.l),
        verticalArrangement = Arrangement.spacedBy(Spacing.s),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
            Icon(Icons.Filled.EventRepeat, null, Modifier.size(20.dp), tint = Brand.info)
            Text("${schedule.cadenceTitle} settlement", style = AppFont.semibold(15), color = Brand.ink, modifier = Modifier.weight(1f))
            Text(
                "How it works",
                style = AppFont.semibold(13),
                color = Brand.info,
                modifier = Modifier.clickable(onClick = onInfo).padding(vertical = Spacing.xs).testTag("settlement-info"),
            )
        }
        Text(schedule.summary, style = AppFont.regular(13), color = Brand.slate, modifier = Modifier.testTag("settlement-schedule"))
        Text(
            "This week's trips: settlement prepared ${EarningsDates.weekdayMonthDay(next)}.",
            style = AppFont.medium(13),
            color = Brand.ink,
        )
        if (eligibleCount > 0) {
            Hairline()
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text("Unsettled", style = AppFont.regular(12), color = Brand.muted)
                    Text(
                        "${moneyText(unsettledTotal)} · $eligibleCount trip${if (eligibleCount == 1) "" else "s"}",
                        style = AppFont.semibold(15),
                        color = Brand.ink,
                    )
                }
                if (settlements?.earlyEnabled == true) {
                    Row(
                        Modifier
                            .background(Brand.yellow, CircleShape)
                            .clickable(onClick = onEarly)
                            .padding(horizontal = Spacing.m, vertical = Spacing.s)
                            .testTag("settle-early"),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(Spacing.xs),
                    ) {
                        Icon(Icons.Filled.Bolt, null, Modifier.size(16.dp), tint = Brand.onYellow)
                        Text("Settle early", style = AppFont.semibold(14), color = Brand.onYellow)
                    }
                }
            }
            if (settlements?.earlyEnabled == false) {
                Text("Early settlement isn't enabled for your organisation yet.", style = AppFont.regular(12), color = Brand.muted)
            }
        }
    }
}

@Composable
private fun PeriodPicker(period: EarningsPeriod, onSelect: (EarningsPeriod) -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    Box {
        MenuField(period.title, Modifier.testTag("earnings-period")) { expanded = true }
        DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }, containerColor = Brand.surface) {
            EarningsPeriod.entries.forEach { option ->
                DropdownMenuItem(
                    text = { Text(option.title, style = AppFont.regular(15), color = Brand.ink) },
                    onClick = {
                        expanded = false
                        onSelect(option)
                    },
                )
            }
        }
    }
}

@Composable
private fun TripPicker(trips: List<Trip>, selected: Long?, onSelect: (Long?) -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    val title = trips.firstOrNull { it.id == selected }?.let(::tripLabel) ?: "Choose a trip"
    Box {
        MenuField(title, Modifier.testTag("earnings-trip-picker")) { expanded = true }
        DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }, containerColor = Brand.surface) {
            DropdownMenuItem(
                text = { Text("Choose a trip", style = AppFont.regular(15), color = Brand.muted) },
                onClick = { expanded = false; onSelect(null) },
            )
            trips.forEach { trip ->
                DropdownMenuItem(
                    text = { Text(tripLabel(trip), style = AppFont.regular(15), color = Brand.ink) },
                    onClick = { expanded = false; onSelect(trip.id) },
                )
            }
        }
    }
}

@Composable
private fun MenuField(title: String, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Row(
        modifier.clickable(onClick = onClick).padding(vertical = Spacing.xs, horizontal = Spacing.xs),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Spacing.xs),
    ) {
        Text(title, style = AppFont.medium(15), color = Brand.ink)
        Icon(Icons.Filled.UnfoldMore, null, Modifier.size(16.dp), tint = Brand.ink)
    }
}

@Composable
private fun RequestRow(request: EarlySettlementRequest) {
    val color = when (request.status) {
        EarlySettlementStatus.Paid -> Brand.success
        EarlySettlementStatus.Rejected, EarlySettlementStatus.Cancelled -> Brand.muted
        else -> Brand.warning
    }
    Column(
        Modifier.fillMaxWidth().padding(vertical = Spacing.s).testTag("early-request-${request.id}"),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Request #${request.id} · ${request.scope.title}", style = AppFont.semibold(14), color = Brand.ink, modifier = Modifier.weight(1f))
            Text(moneyText(request.requestedAmount, request.currency), style = AppFont.semibold(14).tabular(), color = Brand.ink)
        }
        Text(
            "${request.tripIds.size} trip${if (request.tripIds.size == 1) "" else "s"} · ${EarningsDates.dateTime(request.createdAt)}",
            style = AppFont.regular(12),
            color = Brand.muted,
        )
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
            StatusBadge(request.status.title, color)
            request.paymentReference?.let { Text("Ref $it", style = AppFont.regular(12), color = Brand.slate) }
        }
        request.resolutionNote?.let { Text("Office: $it", style = AppFont.regular(12), color = Brand.slate) }
    }
}

@Composable
private fun EarningsTripRow(trip: Trip, onClick: () -> Unit) {
    val earnings = LocalTripEarnings.current
    val settlements = LocalSettlements.current
    val result = earnings?.earnings(trip)
    val status: String
    val amount: String
    val color: androidx.compose.ui.graphics.Color
    if (settlements != null) {
        val settlement = settlements.settlement(trip, earnings)
        status = settlement.title
        color = settlement.color(Brand)
        amount = settlement.amount?.let { moneyText(it, result?.currency ?: "USD") } ?: "—"
    } else if (result != null && result.confirmed != null) {
        status = result.paymentStatus
        amount = moneyText(result.headlineAmount, result.currency)
        color = if (result.isPaid) Brand.success else Brand.warning
    } else if (result != null && result.hasProfiles && !result.isSkipped && result.isBillable) {
        status = "Not finalised yet"
        amount = moneyText(result.headlineAmount, result.currency)
        color = Brand.info
    } else if (earnings?.lastSynced == null) {
        status = "Loading settlement"; amount = "—"; color = Brand.muted
    } else if (result?.isSkipped == true || result?.isBillable == false) {
        status = "Not payable"; amount = "—"; color = Brand.muted
    } else {
        status = "No pay rate"; amount = "—"; color = Brand.muted
    }
    Row(
        Modifier
            .fillMaxWidth()
            .background(Brand.surface, RoundedCornerShape(16.dp))
            .clickable(onClick = onClick)
            .padding(Spacing.m)
            .testTag("earnings-trip-${trip.id}"),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Spacing.m),
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(tripLabel(trip), style = AppFont.semibold(15), color = Brand.ink)
            Text(listOfNotNull(trip.tripDate, trip.pickupTimeText).joinToString(" · "), style = AppFont.regular(12), color = Brand.muted)
            StatusBadge(status, color)
        }
        Text(amount, style = AppFont.semibold(15).tabular(), color = Brand.ink)
        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null, Modifier.size(20.dp), tint = Brand.muted)
    }
}

/** Monospaced digits (iOS `.monospacedDigit()`). */
internal fun androidx.compose.ui.text.TextStyle.tabular() = copy(fontFeatureSettings = "tnum")
