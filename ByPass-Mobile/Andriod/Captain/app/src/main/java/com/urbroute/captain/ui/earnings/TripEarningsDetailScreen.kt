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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.HelpCenter
import androidx.compose.material.icons.filled.Bolt
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.DirectionsCar
import androidx.compose.material.icons.filled.RadioButtonChecked
import androidx.compose.material.icons.filled.RadioButtonUnchecked
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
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
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.urbroute.captain.data.model.Trip
import com.urbroute.captain.data.model.TripStatus
import com.urbroute.captain.data.payments.EarlySettlementStatus
import com.urbroute.captain.data.payments.PayoutQuery
import com.urbroute.captain.data.payments.PayoutQueryReason
import com.urbroute.captain.data.payments.SettlementError
import com.urbroute.captain.data.payments.SettlementSchedule
import com.urbroute.captain.data.payments.TripEarnings
import com.urbroute.captain.data.payments.moneyText
import com.urbroute.captain.ui.components.CaptainTopBar
import com.urbroute.captain.ui.components.EmptyState
import com.urbroute.captain.ui.components.Hairline
import com.urbroute.captain.ui.components.PrimaryButton
import com.urbroute.captain.ui.components.StatusBadge
import com.urbroute.captain.ui.nav.LocalNavigator
import com.urbroute.captain.ui.state.LocalSettlements
import com.urbroute.captain.ui.state.LocalTripEarnings
import com.urbroute.captain.ui.state.LocalTrips
import com.urbroute.captain.ui.state.TripSettlement
import com.urbroute.captain.ui.trips.copyToClipboard
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Radius
import com.urbroute.captain.ui.theme.Spacing
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import java.util.Locale
import kotlin.math.abs
import com.urbroute.captain.ui.components.PullRefresh

private enum class StepState { Done, Current, Pending }

/**
 * Everything about one trip's pay: amount, settlement progress, transaction reference, the breakdown, and the
 * actions (early settlement, payment query). Opened from Earnings and from a trip's details.
 * Port of iOS `TripEarningsDetailView`.
 */
@Composable
fun TripEarningsDetailScreen(tripId: Long) {
    val navigator = LocalNavigator.current
    val trips = LocalTrips.current
    val earnings = LocalTripEarnings.current
    val settlements = LocalSettlements.current
    val trip = trips.trip(tripId)

    Column(Modifier.fillMaxSize().background(Brand.canvas)) {
        CaptainTopBar("Trip earnings", onBack = { navigator.back() })
        if (trip == null) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                EmptyState(
                    title = "Trip unavailable",
                    message = "This trip is no longer on your list.",
                    actionTitle = "Back",
                    onAction = { navigator.back() },
                )
            }
            return@Column
        }
        LaunchedEffect(settlements) { if (settlements?.isLoaded == false) settlements.load() }

        val result = earnings?.earnings(trip)
        val status = settlements?.settlement(trip, earnings) ?: TripSettlement.NotPayable("No pay rate")
        val currency = result?.currency ?: "USD"
        val context = LocalContext.current
        val haptics = LocalHapticFeedback.current
        val scope = rememberCoroutineScope()
        val snackbar = remember { SnackbarHostState() }
        var querySheet by remember { mutableStateOf<PayoutQueryReason?>(null) }
        var showEarly by remember { mutableStateOf(false) }

        fun copy(text: String, label: String) {
            haptics.performHapticFeedback(HapticFeedbackType.Confirm)
            if (copyToClipboard(context, label, text)) {
                scope.launch {
                    snackbar.currentSnackbarData?.dismiss()
                    snackbar.showSnackbar("$label copied")
                }
            }
        }

        Box(Modifier.fillMaxSize()) {
            PullRefresh(
                onRefresh = {
                    trips.load()
                    earnings?.sync()
                    settlements?.load()
                },
                modifier = Modifier.fillMaxSize(),
            ) {
                Column(
                    Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(Spacing.l).navigationBarsPadding(),
                    verticalArrangement = Arrangement.spacedBy(Spacing.l),
                ) {
                    Header(trip, status, result, currency)
                    ProgressCard(trip, status, settlements?.schedule ?: SettlementSchedule(), settlements?.tripDay(trip))
                    SettlementDetailsCard(status, settlements?.schedule) { copy(it, "Transaction ID") }
                    settlements?.latestQuery(trip.id)?.let { QueryCard(it) }
                    BreakdownCard(result, currency)
                    Actions(
                        trip = trip,
                        status = status,
                        earlyEnabled = settlements?.earlyEnabled == true,
                        hasOpenQuery = settlements?.openQuery(trip.id) != null,
                        onEarly = { showEarly = true },
                        onQuery = { querySheet = it },
                    )
                    OutlinedPill("View trip details", Icons.Filled.DirectionsCar, Modifier.testTag("earnings-open-trip")) {
                        navigator.openTrip(trip.id)
                    }
                }
            }
            SnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter).padding(bottom = 32.dp))
        }

        querySheet?.let { reason ->
            PayoutQuerySheet(trip, reason, status, onDismiss = { querySheet = null })
        }
        if (showEarly) {
            val all = settlements?.allTrips.orEmpty()
            EarlySettlementSheet(
                trips = if (all.isEmpty()) listOf(trip) else all,
                preselected = setOf(trip.id),
                onDismiss = { showEarly = false },
            )
        }
    }
}

// region Header

@Composable
private fun Header(trip: Trip, status: TripSettlement, result: TripEarnings?, currency: String) {
    SettlementCard {
        Text(tripTitle(trip), style = AppFont.semibold(13), color = Brand.muted)
        Text(trip.passengerName, style = AppFont.bold(20), color = Brand.ink)
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                status.amount?.let { moneyText(it, currency) } ?: "—",
                style = AppFont.bold(34),
                color = Brand.ink,
                modifier = Modifier.weight(1f).testTag("earnings-detail-amount"),
            )
            StatusBadge(status.title, status.color(Brand))
        }
        val note = when (status) {
            is TripSettlement.AwaitingWeekly -> "Estimate from your pay rate. The final figure is set when the trip is settled."
            is TripSettlement.EarlyRequested -> "Estimate. The final figure is set when the office settles the trip."
            is TripSettlement.SettledPending, is TripSettlement.Paid ->
                "Settled by your office" + if (result?.diverges == true) " (includes an adjustment)." else "."
            is TripSettlement.PaidEarly -> "Paid through an early settlement."
            TripSettlement.Loading -> "Loading your pay rate and settlements…"
            is TripSettlement.NotPayable -> "This trip has no payout."
        }
        Text(note, style = AppFont.regular(13), color = Brand.muted)
    }
}

// endregion

// region Progress

@Composable
private fun ProgressCard(trip: Trip, status: TripSettlement, schedule: SettlementSchedule, tripDay: java.time.LocalDate?) {
    val middleTitle = when (status) {
        is TripSettlement.EarlyRequested ->
            if (status.request.status == EarlySettlementStatus.Approved) "Early settlement approved" else "Early settlement requested"
        is TripSettlement.PaidEarly -> "Settled early"
        else -> "Weekly settlement"
    }
    val middleDetail = when (status) {
        is TripSettlement.AwaitingWeekly -> {
            val base = "Expected in the settlement prepared on ${EarningsDates.weekdayMonthDay(status.runDate)}."
            val declined = status.declined
            if (declined != null) base + " Early request declined" + (declined.resolutionNote?.let { ": $it" } ?: ".") else base
        }
        is TripSettlement.EarlyRequested -> "Requested ${EarningsDates.monthDayTime(status.request.createdAt)}. Waiting for the office."
        is TripSettlement.SettledPending -> "Settled by the office. Payment is on its way."
        is TripSettlement.Paid, is TripSettlement.PaidEarly -> "Settled."
        is TripSettlement.NotPayable, TripSettlement.Loading -> schedule.summary
    }
    val middleState = when (status) {
        is TripSettlement.SettledPending, is TripSettlement.Paid, is TripSettlement.PaidEarly -> StepState.Done
        is TripSettlement.EarlyRequested, is TripSettlement.AwaitingWeekly -> StepState.Current
        else -> StepState.Pending
    }
    val paidAt = status.paidAt
    val paidDetail = when {
        paidAt != null -> "Paid ${EarningsDates.date(paidAt)}"
        status.isPaid -> "Paid"
        else -> "After the office marks the settlement paid."
    }
    val tripDate = tripDay?.let(EarningsDates::date) ?: (trip.tripDate ?: "")
    SettlementCard(Modifier.testTag("settlement-progress"), spacing = 0.dp) {
        SectionTitle("SETTLEMENT PROGRESS")
        Step("Trip completed", tripDate, if (trip.tripStatus == TripStatus.Completed) StepState.Done else StepState.Pending, isLast = false)
        Step(middleTitle, middleDetail, middleState, isLast = false)
        Step("Payment sent", paidDetail, if (status.isPaid) StepState.Done else StepState.Pending, isLast = true)
    }
}

@Composable
private fun Step(title: String, detail: String, state: StepState, isLast: Boolean) {
    val circle = when (state) {
        StepState.Done -> Brand.success
        StepState.Current -> Brand.yellow
        StepState.Pending -> Brand.border
    }
    Row(
        Modifier.fillMaxWidth().semantics(mergeDescendants = true) {
            stateDescription = when (state) {
                StepState.Done -> "Done"
                StepState.Current -> "Current step"
                StepState.Pending -> "Not yet"
            }
        },
        horizontalArrangement = Arrangement.spacedBy(Spacing.m),
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Box(Modifier.size(22.dp).background(circle, CircleShape), contentAlignment = Alignment.Center) {
                if (state == StepState.Done) Icon(Icons.Filled.Check, null, Modifier.size(13.dp), tint = Color.White)
            }
            if (!isLast) {
                Box(Modifier.width(2.dp).heightIn(min = 40.dp).background(if (state == StepState.Done) Brand.success else Brand.border))
            }
        }
        Column(Modifier.weight(1f).padding(bottom = if (isLast) 0.dp else Spacing.m), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(title, style = AppFont.semibold(15), color = if (state == StepState.Pending) Brand.muted else Brand.ink)
            Text(detail, style = AppFont.regular(12), color = Brand.muted)
        }
    }
}

// endregion

// region Settlement details

@Composable
private fun SettlementDetailsCard(status: TripSettlement, schedule: SettlementSchedule?, onCopy: (String) -> Unit) {
    val type = when (status) {
        is TripSettlement.EarlyRequested, is TripSettlement.PaidEarly -> "Early settlement"
        is TripSettlement.NotPayable, TripSettlement.Loading -> "—"
        else -> schedule?.cadenceTitle?.let { "$it settlement" } ?: "Weekly settlement"
    }
    SettlementCard {
        SectionTitle("SETTLEMENT DETAILS")
        ValueRow("Settlement type", type)
        when (status) {
            is TripSettlement.AwaitingWeekly -> ValueRow("Expected settlement", EarningsDates.fullDate(status.runDate))
            is TripSettlement.EarlyRequested -> {
                ValueRow("Early request", "#${status.request.id} · ${status.request.status.title}")
                ValueRow("Requested on", EarningsDates.dateTime(status.request.createdAt))
            }
            is TripSettlement.SettledPending -> {
                ValueRow("Settled amount", moneyText(status.line.netAmount, status.line.currency))
                ValueRow("Still to be paid", moneyText(status.line.outstanding, status.line.currency))
            }
            is TripSettlement.Paid -> {
                val line = status.line
                ValueRow("Amount paid", moneyText(if (line.paidAmount > 0) line.paidAmount else line.netAmount, line.currency))
                ValueRow("Paid on", line.paidAt?.let(EarningsDates::dateTime) ?: "Not recorded")
                ReferenceRow(line.paymentReference, onCopy)
            }
            is TripSettlement.PaidEarly -> {
                ValueRow("Early request", "#${status.request.id}")
                ValueRow("Paid on", status.request.paidAt?.let(EarningsDates::dateTime) ?: "Not recorded")
                ReferenceRow(status.request.paymentReference, onCopy)
            }
            is TripSettlement.NotPayable -> ValueRow("Status", status.reason)
            TripSettlement.Loading -> ValueRow("Status", "Loading…")
        }
    }
}

@Composable
private fun ReferenceRow(reference: String?, onCopy: (String) -> Unit) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text("Transaction ID", style = AppFont.regular(14), color = Brand.muted, modifier = Modifier.weight(1f))
        if (!reference.isNullOrEmpty()) {
            SelectionContainer {
                Text(reference, style = AppFont.semibold(14), color = Brand.ink, modifier = Modifier.testTag("payment-reference"))
            }
            IconButton(onClick = { onCopy(reference) }, modifier = Modifier.size(36.dp).testTag("copy-payment-reference")) {
                Icon(Icons.Filled.ContentCopy, "Copy transaction ID", Modifier.size(16.dp), tint = Brand.ink)
            }
        } else {
            Text("Not provided by the office", style = AppFont.regular(14), color = Brand.muted)
        }
    }
}

// endregion

// region Query card

@Composable
private fun QueryCard(query: PayoutQuery) {
    SettlementCard(Modifier.testTag("payout-query-card")) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            SectionTitle("YOUR QUERY", Modifier.weight(1f))
            StatusBadge(query.statusTitle, if (query.isOpen) Brand.warning else Brand.success)
        }
        Text(query.reasonTitle, style = AppFont.semibold(15), color = Brand.ink)
        query.details?.let { Text(it, style = AppFont.regular(13), color = Brand.slate) }
        Text("Raised ${EarningsDates.dateTime(query.createdAt)}", style = AppFont.regular(12), color = Brand.muted)
        query.resolutionNote?.let { Text("Office reply: $it", style = AppFont.regular(13), color = Brand.ink) }
    }
}

// endregion

// region Breakdown

@Composable
private fun BreakdownCard(result: TripEarnings?, currency: String) {
    @Composable
    fun money(title: String, value: Double) {
        if (abs(value) >= 0.005) ValueRow(title, moneyText(value, currency))
    }

    @Composable
    fun total(value: Double, code: String) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("Net pay", style = AppFont.semibold(15), color = Brand.ink, modifier = Modifier.weight(1f))
            Text(moneyText(value, code), style = AppFont.bold(17), color = Brand.ink)
        }
    }

    val line = result?.confirmed
    SettlementCard {
        SectionTitle(if (line != null) "BREAKDOWN (AS SETTLED)" else "BREAKDOWN (ESTIMATE)")
        val calc = result?.calculation
        if (line != null) {
            line.profileName?.let { ValueRow("Pay rate", it) }
            money("Base fare", line.baseAmount)
            money("Distance (${String.format(Locale.US, "%.1f", line.distanceBilled)} ${line.distanceUnit?.dbValue ?: "mi"})", line.distanceAmount)
            money("Time", line.timeAmount)
            money("Waiting", line.waitAmount)
            money("Delay", line.delayAmount)
            money("Deadhead", line.deadheadAmount)
            money("Surcharges", line.surchargeAmount)
            if (line.multiplier != 1.0) ValueRow("Multiplier", String.format(Locale.US, "× %.2f", line.multiplier))
            money("Adjustments", line.adjustmentAmount)
            money("Deductions", -line.deductionAmount)
            Hairline()
            total(line.netAmount, line.currency)
        } else if (calc != null && !calc.skipped && result.hasProfiles) {
            calc.profile?.name?.let { ValueRow("Pay rate", it) }
            money("Base fare", calc.baseAmount)
            money("Distance (${String.format(Locale.US, "%.1f", calc.distanceBilled)} ${calc.distanceUnit.dbValue})", calc.distanceAmount)
            money("Time", calc.timeAmount)
            money("Waiting", calc.waitAmount)
            money("Delay", calc.delayAmount)
            money("Deadhead", calc.deadheadAmount)
            money("Surcharges", calc.surchargeAmount)
            if (calc.multiplier != 1.0) ValueRow("Multiplier", String.format(Locale.US, "× %.2f", calc.multiplier))
            if (calc.minimumFareApplied) ValueRow("Minimum fare", "Applied")
            Hairline()
            total(calc.netAmount, currency)
        } else {
            Text(result?.skipReason ?: "No breakdown: this trip has no payout.", style = AppFont.regular(14), color = Brand.muted)
        }
    }
}

// endregion

// region Actions

@Composable
private fun Actions(
    trip: Trip,
    status: TripSettlement,
    earlyEnabled: Boolean,
    hasOpenQuery: Boolean,
    onEarly: () -> Unit,
    onQuery: (PayoutQueryReason) -> Unit,
) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Spacing.s), horizontalAlignment = Alignment.CenterHorizontally) {
        if (status.isEligibleForEarly && earlyEnabled) {
            PrimaryButton("Request early settlement", onEarly, Modifier.testTag("request-early-settlement"), icon = Icons.Filled.Bolt)
        }
        if (status.isPaid && !hasOpenQuery) {
            OutlinedPill("Payment not received?", Icons.AutoMirrored.Filled.HelpCenter, Modifier.testTag("payment-not-received")) {
                onQuery(PayoutQueryReason.PaymentNotReceived)
            }
        }
        val hidden = status is TripSettlement.NotPayable && trip.tripStatus != TripStatus.Completed
        if (!hidden && !hasOpenQuery) {
            Text(
                "Report a problem with this payout",
                style = AppFont.semibold(14),
                color = Brand.info,
                modifier = Modifier
                    .clickable { onQuery(if (status.isPaid) PayoutQueryReason.Other else PayoutQueryReason.AmountTooLow) }
                    .padding(vertical = Spacing.s, horizontal = Spacing.m)
                    .testTag("report-payout-problem"),
            )
        }
    }
}

/** Capsule outlined button (iOS `Label` in a stroked Capsule). */
@Composable
internal fun OutlinedPill(text: String, icon: androidx.compose.ui.graphics.vector.ImageVector, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Row(
        modifier
            .fillMaxWidth()
            .background(Brand.surface, CircleShape)
            .border(1.dp, Brand.border, CircleShape)
            .clickable(onClick = onClick)
            .padding(vertical = Spacing.m),
        horizontalArrangement = Arrangement.spacedBy(Spacing.s, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, null, Modifier.size(18.dp), tint = Brand.ink)
        Text(text, style = AppFont.semibold(15), color = Brand.ink)
    }
}

// endregion

// region Query sheet

/** Raise a payment query for one trip: pick a reason, add a note, send. Writes `trip_payout_disputes`. Port of iOS `PayoutQuerySheet`. */
@Composable
fun PayoutQuerySheet(trip: Trip, initialReason: PayoutQueryReason, status: TripSettlement, onDismiss: () -> Unit) {
    val earnings = LocalTripEarnings.current
    val settlements = LocalSettlements.current
    val scope = rememberCoroutineScope()
    var reason by remember { mutableStateOf(initialReason) }
    var details by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var errorText by remember { mutableStateOf<String?>(null) }
    var sent by remember { mutableStateOf(false) }

    val reasons = if (status.isPaid) PayoutQueryReason.entries else PayoutQueryReason.entries.filter { it != PayoutQueryReason.PaymentNotReceived }
    val needsDetails = reason == PayoutQueryReason.Other || reason == PayoutQueryReason.PaymentNotReceived

    SettlementSheet(title = if (sent) "Query sent" else "Raise a query", closeTitle = if (sent) "Done" else "Cancel", onDismiss = onDismiss) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(Spacing.l).navigationBarsPadding(),
            verticalArrangement = Arrangement.spacedBy(Spacing.l),
        ) {
            if (sent) {
                Column(
                    Modifier.fillMaxWidth().padding(top = Spacing.xl),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(Spacing.m),
                ) {
                    Icon(Icons.Filled.CheckCircle, null, Modifier.size(54.dp), tint = Brand.success)
                    Text("Your query was sent", style = AppFont.bold(20), color = Brand.ink)
                    Text(
                        "The office will look into it. You'll see its status on this trip's earnings.",
                        style = AppFont.regular(14),
                        color = Brand.muted,
                        textAlign = TextAlign.Center,
                    )
                }
                return@Column
            }
            Text(tripTitle(trip), style = AppFont.semibold(13), color = Brand.muted)
            if (status.isPaid) {
                SettlementCard(spacing = Spacing.xs) {
                    Text("PAYMENT ON RECORD", style = AppFont.semibold(12), color = Brand.muted)
                    Text(status.amount?.let { moneyText(it, "USD") } ?: "—", style = AppFont.bold(22), color = Brand.ink)
                    Text(
                        "Paid ${status.paidAt?.let(EarningsDates::date) ?: "—"} · Transaction ID ${status.reference ?: "not provided"}",
                        style = AppFont.regular(13),
                        color = Brand.slate,
                    )
                    Text(
                        "If this payment hasn't reached your bank account, send a query. The office traces it using the transaction ID.",
                        style = AppFont.regular(12),
                        color = Brand.muted,
                    )
                }
            }
            Text("What's wrong?", style = AppFont.semibold(16), color = Brand.ink)
            Column(verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
                reasons.forEach { option ->
                    val selected = reason == option
                    val shape = RoundedCornerShape(12.dp)
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .background(Brand.surface, shape)
                            .border(1.dp, if (selected) Brand.yellow else Brand.border, shape)
                            .clickable { reason = option }
                            .padding(Spacing.m)
                            .testTag("query-reason-${option.raw}")
                            .semantics { stateDescription = if (selected) "Selected" else "Not selected" },
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(option.title, style = AppFont.medium(14), color = Brand.ink, modifier = Modifier.weight(1f))
                        Icon(
                            if (selected) Icons.Filled.RadioButtonChecked else Icons.Filled.RadioButtonUnchecked,
                            null,
                            tint = if (selected) Brand.yellow else Brand.muted,
                        )
                    }
                }
            }
            Text(if (needsDetails) "Details (required)" else "Details (optional)", style = AppFont.semibold(14), color = Brand.ink)
            NoteField(
                value = details,
                onValueChange = { details = it },
                placeholder = if (reason == PayoutQueryReason.PaymentNotReceived) "e.g. bank account ending, date you checked" else "Anything the office should know",
                minLines = 3,
                maxLines = 6,
                modifier = Modifier.testTag("query-details"),
            )
            errorText?.let { ErrorLabel(it) }
            PrimaryButton(
                "Send query",
                onClick = {
                    scope.launch {
                        sending = true
                        errorText = null
                        try {
                            settlements?.raiseQuery(trip, reason, details, earnings)
                            sent = true
                        } catch (e: CancellationException) {
                            throw e
                        } catch (e: SettlementError) {
                            errorText = e.message
                        } catch (e: Exception) {
                            errorText = "Could not send your query. Check your connection and try again."
                        } finally {
                            sending = false
                        }
                    }
                },
                enabled = !(needsDetails && details.isBlank()),
                busy = sending,
                modifier = Modifier.testTag("query-send"),
            )
            Text(
                "Your trip and payout are not changed. The office sees what you were shown and replies here.",
                style = AppFont.regular(12),
                color = Brand.muted,
            )
        }
    }
}

/** Rounded multi-line text field on the surface colour (iOS `TextField(axis: .vertical)`). */
@Composable
internal fun NoteField(
    value: String,
    onValueChange: (String) -> Unit,
    placeholder: String,
    minLines: Int,
    maxLines: Int,
    modifier: Modifier = Modifier,
) {
    TextField(
        value = value,
        onValueChange = onValueChange,
        placeholder = { Text(placeholder, style = AppFont.regular(15), color = Brand.muted) },
        textStyle = AppFont.regular(15).copy(color = Brand.ink),
        minLines = minLines,
        maxLines = maxLines,
        shape = RoundedCornerShape(Radius.control),
        colors = TextFieldDefaults.colors(
            focusedContainerColor = Brand.surface,
            unfocusedContainerColor = Brand.surface,
            focusedIndicatorColor = Color.Transparent,
            unfocusedIndicatorColor = Color.Transparent,
            cursorColor = Brand.yellow,
        ),
        modifier = modifier.fillMaxWidth(),
    )
}

@Composable
internal fun ErrorLabel(text: String) {
    Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(Spacing.xs)) {
        Icon(Icons.Filled.Warning, null, Modifier.size(16.dp), tint = Brand.danger)
        Text(text, style = AppFont.regular(13), color = Brand.danger)
    }
}

// endregion
