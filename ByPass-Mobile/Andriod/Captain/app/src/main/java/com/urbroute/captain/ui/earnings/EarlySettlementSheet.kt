package com.urbroute.captain.ui.earnings

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.HelpCenter
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Bolt
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.outlined.Circle
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.urbroute.captain.data.model.Trip
import com.urbroute.captain.data.payments.EarlySettlementScope
import com.urbroute.captain.data.payments.SettlementError
import com.urbroute.captain.data.payments.SettlementSchedule
import com.urbroute.captain.data.payments.moneyText
import com.urbroute.captain.ui.components.CaptainTopBar
import com.urbroute.captain.ui.components.Hairline
import com.urbroute.captain.ui.components.PrimaryButton
import com.urbroute.captain.ui.components.StatusBadge
import com.urbroute.captain.ui.nav.LocalNavigator
import com.urbroute.captain.ui.state.LocalSettlements
import com.urbroute.captain.ui.state.LocalTripEarnings
import com.urbroute.captain.ui.state.TripSettlement
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Spacing
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/**
 * Ask the office to settle unsettled trips before the weekly run: pick trips one by one, or take every eligible
 * trip of the current week. Writes `early_settlement_requests`. Port of iOS `EarlySettlementSheet`.
 */
@Composable
fun EarlySettlementSheet(trips: List<Trip>, preselected: Set<Long>, onDismiss: () -> Unit) {
    val earnings = LocalTripEarnings.current
    val settlements = LocalSettlements.current
    val scope = rememberCoroutineScope()

    var mode by remember { mutableStateOf(EarlySettlementScope.SelectedTrips) }
    var selected by remember { mutableStateOf<Set<Long>>(emptySet()) }
    var note by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var errorText by remember { mutableStateOf<String?>(null) }
    var sent by remember { mutableStateOf(false) }

    val eligible = settlements?.eligible(trips, earnings).orEmpty()
    val weekTrips = settlements?.weekToDate(trips, earnings).orEmpty()
    val chosen = if (mode == EarlySettlementScope.WeekToDate) weekTrips else eligible.filter { it.id in selected }
    val total = chosen.sumOf { settlements?.requestAmount(it, earnings) ?: 0.0 }

    LaunchedEffect(Unit) { selected = preselected intersect eligible.map { it.id }.toSet() }

    fun amountText(trip: Trip): String = when (val status = settlements?.settlement(trip, earnings)) {
        is TripSettlement.SettledPending -> moneyText(status.line.outstanding, status.line.currency)
        else -> status?.amount?.let { moneyText(it, "USD") } ?: "—"
    }

    SettlementSheet(title = if (sent) "Request sent" else "Early settlement", closeTitle = if (sent) "Done" else "Cancel", onDismiss = onDismiss) {
        if (sent) {
            Column(
                Modifier.fillMaxSize().padding(Spacing.xl),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(Spacing.m, Alignment.CenterVertically),
            ) {
                Icon(Icons.AutoMirrored.Filled.Send, null, Modifier.size(56.dp), tint = Brand.success)
                Text("Early settlement requested", style = AppFont.bold(20), color = Brand.ink, textAlign = TextAlign.Center)
                Text(
                    "The office will review it. You can follow it in Earnings: Requested → Approved → Paid. If it's declined, the trips stay in the regular weekly settlement.",
                    style = AppFont.regular(14),
                    color = Brand.muted,
                    textAlign = TextAlign.Center,
                )
            }
            return@SettlementSheet
        }
        Column(Modifier.fillMaxSize()) {
            Column(
                Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(Spacing.l),
                verticalArrangement = Arrangement.spacedBy(Spacing.l),
            ) {
                SettlementCard(spacing = Spacing.xs) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
                        Icon(Icons.Filled.Bolt, null, Modifier.size(18.dp), tint = Brand.ink)
                        Text("Settled ahead of the weekly run", style = AppFont.semibold(15), color = Brand.ink)
                    }
                    Text(
                        "Trips are normally settled automatically each week. An early request asks the office to settle the trips you choose now. They review it first; if they decline, the trips simply stay in the regular weekly settlement.",
                        style = AppFont.regular(13),
                        color = Brand.slate,
                    )
                }
                ScopePicker(mode) { mode = it }

                if (mode == EarlySettlementScope.WeekToDate) {
                    val schedule = settlements?.schedule ?: SettlementSchedule()
                    val week = schedule.week(schedule.today())
                    SettlementCard(Modifier.testTag("early-week-summary")) {
                        Text(
                            "${EarningsDates.monthDay(week.start)} – ${EarningsDates.monthDay(week.last)}",
                            style = AppFont.semibold(13),
                            color = Brand.muted,
                        )
                        if (weekTrips.isEmpty()) {
                            Text("No unsettled trips this week yet.", style = AppFont.regular(14), color = Brand.muted)
                        } else {
                            weekTrips.forEach { trip ->
                                Row(Modifier.fillMaxWidth()) {
                                    Text(tripTitle(trip), style = AppFont.medium(14), color = Brand.ink, modifier = Modifier.weight(1f))
                                    Text(amountText(trip), style = AppFont.semibold(14).tabular(), color = Brand.ink)
                                }
                            }
                            Text("Every unsettled trip you've completed this week so far is included.", style = AppFont.regular(12), color = Brand.muted)
                        }
                    }
                } else if (eligible.isEmpty()) {
                    Text(
                        "No unsettled trips to request. Trips that are already requested, paid or not payable can't be added.",
                        style = AppFont.regular(14),
                        color = Brand.muted,
                    )
                } else {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            "${eligible.size} unsettled trip${if (eligible.size == 1) "" else "s"}",
                            style = AppFont.semibold(14),
                            color = Brand.ink,
                            modifier = Modifier.weight(1f),
                        )
                        val all = selected.size == eligible.size
                        Text(
                            if (all) "Clear" else "Select all",
                            style = AppFont.semibold(14),
                            color = Brand.info,
                            modifier = Modifier
                                .clickable { selected = if (all) emptySet() else eligible.map { it.id }.toSet() }
                                .padding(Spacing.xs)
                                .testTag("early-select-all"),
                        )
                    }
                    Column(verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
                        eligible.forEach { trip ->
                            val on = trip.id in selected
                            val shape = RoundedCornerShape(14.dp)
                            Row(
                                Modifier
                                    .fillMaxWidth()
                                    .background(Brand.surface, shape)
                                    .border(1.dp, if (on) Brand.success else Brand.border, shape)
                                    .clickable { selected = if (on) selected - trip.id else selected + trip.id }
                                    .padding(Spacing.m)
                                    .testTag("early-trip-${trip.id}")
                                    .semantics { stateDescription = if (on) "Selected" else "Not selected" },
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(Spacing.m),
                            ) {
                                Icon(
                                    if (on) Icons.Filled.CheckCircle else Icons.Outlined.Circle,
                                    null,
                                    Modifier.size(22.dp),
                                    tint = if (on) Brand.success else Brand.muted,
                                )
                                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(tripTitle(trip), style = AppFont.semibold(14), color = Brand.ink)
                                    Text(trip.passengerName, style = AppFont.regular(12), color = Brand.muted)
                                }
                                Text(amountText(trip), style = AppFont.semibold(14).tabular(), color = Brand.ink)
                            }
                        }
                    }
                }

                Column(verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
                    Text("Note for the office (optional)", style = AppFont.semibold(14), color = Brand.ink)
                    NoteField(note, { note = it }, "e.g. reason for the early request", minLines = 2, maxLines = 4, modifier = Modifier.testTag("early-note"))
                }
                errorText?.let { ErrorLabel(it) }
            }

            // Bottom bar: count, total and submit (iOS safeAreaInset).
            Column(Modifier.fillMaxWidth().background(Brand.surface)) {
                Hairline()
                Column(
                    Modifier.fillMaxWidth().navigationBarsPadding().padding(Spacing.l),
                    verticalArrangement = Arrangement.spacedBy(Spacing.xs),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Text("${chosen.size} trip${if (chosen.size == 1) "" else "s"}", style = AppFont.regular(14), color = Brand.muted, modifier = Modifier.weight(1f))
                        Text(
                            moneyText(total, settlements?.schedule?.currency ?: "USD"),
                            style = AppFont.bold(18),
                            color = Brand.ink,
                            modifier = Modifier.testTag("early-total"),
                        )
                    }
                    PrimaryButton(
                        "Request early settlement",
                        onClick = {
                            scope.launch {
                                sending = true
                                errorText = null
                                try {
                                    settlements?.requestEarly(chosen, mode, note, earnings)
                                    sent = true
                                } catch (e: CancellationException) {
                                    throw e
                                } catch (e: SettlementError) {
                                    errorText = e.message
                                } catch (e: Exception) {
                                    errorText = "Could not send your request. Check your connection and try again."
                                } finally {
                                    sending = false
                                }
                            }
                        },
                        enabled = chosen.isNotEmpty(),
                        busy = sending,
                        modifier = Modifier.testTag("early-submit"),
                    )
                    Text("Amounts are estimates until the office settles the trips.", style = AppFont.regular(11), color = Brand.muted)
                }
            }
        }
    }
}

/** Two-segment control (iOS segmented Picker). */
@Composable
private fun ScopePicker(current: EarlySettlementScope, onSelect: (EarlySettlementScope) -> Unit) {
    val outer = RoundedCornerShape(10.dp)
    Row(
        Modifier.fillMaxWidth().background(Brand.border, outer).padding(2.dp).testTag("early-scope"),
        horizontalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        EarlySettlementScope.entries.forEach { option ->
            val on = option == current
            Box(
                Modifier
                    .weight(1f)
                    .background(if (on) Brand.surface else Color.Transparent, RoundedCornerShape(8.dp))
                    .clickable { onSelect(option) }
                    .padding(vertical = Spacing.s)
                    .semantics { role = Role.Tab; stateDescription = if (on) "Selected" else "Not selected" }
                    .testTag("early-scope-${option.raw}"),
                contentAlignment = Alignment.Center,
            ) {
                Text(option.title, style = if (on) AppFont.semibold(13) else AppFont.medium(13), color = Brand.ink)
            }
        }
    }
}

/** Explains regular weekly settlements vs early requests, and what each status means. Port of iOS `SettlementInfoView`. */
@Composable
fun SettlementInfoScreen(schedule: SettlementSchedule) {
    val navigator = LocalNavigator.current
    Column(Modifier.fillMaxSize().background(Brand.canvas)) {
        CaptainTopBar("How settlements work", onBack = { navigator.back() })
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(Spacing.l).navigationBarsPadding(),
            verticalArrangement = Arrangement.spacedBy(Spacing.l),
        ) {
            InfoBlock(
                Icons.Filled.CalendarMonth, "Regular weekly settlement",
                listOf(
                    schedule.summary,
                    "Every completed, payable trip of the week is included automatically. You don't need to do anything.",
                    "The office checks the settlement and marks it paid. Paid trips show the transaction ID.",
                ),
            )
            InfoBlock(
                Icons.Filled.Bolt, "Early settlement request",
                listOf(
                    "Need money before the weekly run? Request early settlement for the trips you choose, or for every unsettled trip this week so far.",
                    "The office reviews each request. It isn't automatic and can be declined.",
                    "If it's declined, the trips stay in the next regular weekly settlement, so you never lose a payment.",
                ),
            )
            SettlementCard {
                SectionTitle("WHAT THE STATUSES MEAN")
                Legend("Unsettled", Brand.info, "Completed and waiting for the next weekly settlement. The amount is an estimate.")
                Legend("Early settlement requested", Brand.warning, "Waiting for the office to review your early request.")
                Legend("Settled · payment pending", Brand.warning, "The office has settled the trip; the payment hasn't been sent yet.")
                Legend("Paid", Brand.success, "Payment sent. Tap the trip to see the transaction ID.")
                Legend("Not payable", Brand.muted, "Cancelled or not billable under your pay rate.")
            }
            InfoBlock(
                Icons.AutoMirrored.Filled.HelpCenter, "Payment not received?",
                listOf(
                    "Open the trip in Earnings and tap \"Payment not received?\". Your query goes to the office with the transaction ID so they can trace it.",
                ),
            )
        }
    }
}

@Composable
private fun InfoBlock(icon: ImageVector, title: String, lines: List<String>) {
    SettlementCard {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
            Icon(icon, null, Modifier.size(20.dp), tint = Brand.ink)
            Text(title, style = AppFont.semibold(16), color = Brand.ink)
        }
        lines.forEach { line ->
            Row(horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
                Text("•", style = AppFont.regular(14), color = Brand.muted)
                Text(line, style = AppFont.regular(14), color = Brand.slate)
            }
        }
    }
}

@Composable
private fun Legend(title: String, color: Color, text: String) {
    Column(Modifier.padding(vertical = 2.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        StatusBadge(title, color)
        Text(text, style = AppFont.regular(13), color = Brand.slate)
    }
}
