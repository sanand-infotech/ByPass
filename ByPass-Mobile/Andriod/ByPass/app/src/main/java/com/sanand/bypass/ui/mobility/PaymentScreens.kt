package com.sanand.bypass.ui.mobility

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Payments
import androidx.compose.material.icons.outlined.QrCode2
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.sanand.bypass.data.mobility.Earnings
import com.sanand.bypass.data.mobility.EarningsTotals
import com.sanand.bypass.data.mobility.Payment
import com.sanand.bypass.data.mobility.PaymentApi
import com.sanand.bypass.data.mobility.PaymentRules
import com.sanand.bypass.data.mobility.QrCode
import com.sanand.bypass.data.mobility.RideRules
import com.sanand.bypass.data.mobility.UpiQr
import com.sanand.bypass.ui.account.ErrorText
import com.sanand.bypass.ui.account.ListRow
import com.sanand.bypass.ui.components.ByPassTopBar
import com.sanand.bypass.ui.components.PrimaryButton
import com.sanand.bypass.ui.components.SecondaryButton
import com.sanand.bypass.ui.components.StatusBadge
import com.sanand.bypass.ui.theme.AppFont
import com.sanand.bypass.ui.theme.Brand
import com.sanand.bypass.ui.theme.Radius
import com.sanand.bypass.ui.theme.Spacing
import com.sanand.bypass.push.MobilityPush
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

private val WHEN = DateTimeFormatter.ofPattern("d MMM yyyy, h:mm a")

private fun whenLabel(at: Instant?): String = at?.atZone(ZoneId.systemDefault())?.format(WHEN) ?: "—"

@Composable
private fun statusColor(status: String) = when (status) {
    "collected" -> Brand.success
    "due" -> Brand.warning
    "disputed" -> Brand.danger
    else -> Brand.muted
}

/**
 * The pilot collects the fare: cash, or UPI from the QR. The QR is a SAMPLE until pilots add their UPI ID (it can't
 * receive money), so the pilot always confirms by hand. Marking it paid tells the passenger at once.
 */
@Composable
fun CollectScreen(paymentId: Long, onClose: () -> Unit) {
    val scope = rememberCoroutineScope()
    var payment by remember { mutableStateOf<Payment?>(null) }
    var method by remember { mutableStateOf<String?>(null) }
    var qr by remember { mutableStateOf<UpiQr?>(null) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    BackHandler { onClose() }

    LaunchedEffect(paymentId) {
        try {
            val p = PaymentApi.get(paymentId)
            payment = p
            method = p.method
        } catch (e: Exception) {
            error = rideError(e)
        }
    }
    LaunchedEffect(method, payment?.isDue) {
        if (method == "upi_qr" && payment?.isDue == true && qr == null) {
            try {
                qr = PaymentApi.qr(paymentId)
            } catch (e: Exception) {
                error = rideError(e)
            }
        }
    }

    Column(Modifier.fillMaxSize().background(Brand.canvas).statusBarsPadding()) {
        ByPassTopBar("Collect payment", onBack = onClose)
        val p = payment
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding()
                .padding(horizontal = Spacing.l).padding(bottom = Spacing.xl),
            verticalArrangement = Arrangement.spacedBy(Spacing.m),
        ) {
            if (p == null) {
                if (error == null) CircularProgressIndicator(Modifier.size(28.dp), strokeWidth = 2.dp, color = Brand.primary)
                ErrorText(error)
                return@Column
            }
            Text(
                RideRules.money(p.amountPaise), style = AppFont.bold(48), color = Brand.ink,
                modifier = Modifier.fillMaxWidth().testTag("collect-amount").semantics { heading() }, textAlign = TextAlign.Center,
            )
            Text(
                "${p.payerName?.substringBefore(' ') ?: "Passenger"} · ${PaymentRules.kindLabel(p.kind)} · ${p.receiptNo}",
                style = AppFont.medium(14), color = Brand.slate, modifier = Modifier.fillMaxWidth(), textAlign = TextAlign.Center,
            )

            if (!p.isDue) {
                Column(
                    Modifier.fillMaxWidth().background(Brand.surface, RoundedCornerShape(Radius.card)).padding(Spacing.l),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(Spacing.s),
                ) {
                    Icon(Icons.Outlined.CheckCircle, null, tint = Brand.success, modifier = Modifier.size(48.dp))
                    Text(
                        "${PaymentRules.statusLabel(p.status)} · ${PaymentRules.methodLabel(p.method)}",
                        style = AppFont.semibold(18), color = Brand.ink,
                        modifier = Modifier.testTag("collect-done").semantics { liveRegion = LiveRegionMode.Polite },
                    )
                    Text(whenLabel(p.collectedAt), style = AppFont.regular(13), color = Brand.muted)
                    p.netPaise?.let { Text("You keep ${RideRules.money(it)} after ByPass's commission.", style = AppFont.regular(13), color = Brand.muted) }
                }
                PrimaryButton("Done", onClose, modifier = Modifier.testTag("collect-close"))
                return@Column
            }

            FieldTitle("How is the passenger paying?")
            ChoiceCard("Cash", "Take ${RideRules.money(p.amountPaise)} in cash", method == "cash", { method = "cash" }, Modifier.testTag("collect-cash"), icon = Icons.Outlined.Payments)
            ChoiceCard("UPI", "The passenger scans your QR", method == "upi_qr", { method = "upi_qr" }, Modifier.testTag("collect-upi"), icon = Icons.Outlined.QrCode2)

            if (method == "upi_qr") {
                val q = qr
                Column(
                    Modifier.fillMaxWidth().background(Brand.surface, RoundedCornerShape(Radius.card)).padding(Spacing.l),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(Spacing.s),
                ) {
                    if (q == null) {
                        CircularProgressIndicator(Modifier.size(28.dp), strokeWidth = 2.dp, color = Brand.primary)
                    } else {
                        if (q.sample) {
                            Text(
                                "SAMPLE QR · NOT A REAL ACCOUNT",
                                style = AppFont.bold(13), color = Brand.danger,
                                modifier = Modifier.background(Brand.danger.copy(alpha = 0.1f), RoundedCornerShape(8.dp)).padding(horizontal = Spacing.s, vertical = 4.dp)
                                    .testTag("collect-sample"),
                            )
                        }
                        val image = remember(q.uri) { QrCode.bitmap(q.uri).asImageBitmap() }
                        Image(
                            image, contentDescription = "UPI QR code for ${RideRules.money(q.amountPaise)}",
                            modifier = Modifier.size(240.dp).clip(RoundedCornerShape(12.dp)).background(Color.White).border(1.dp, Brand.border, RoundedCornerShape(12.dp))
                                .testTag("collect-qr"),
                        )
                        Text("${q.payeeName} · ${q.upiId}", style = AppFont.medium(14), color = Brand.slate)
                        if (q.sample) {
                            Text(
                                "UPI payments aren't live yet: this QR can't receive money. Take cash, or your own UPI, and mark it paid below.",
                                style = AppFont.regular(13), color = Brand.muted, textAlign = TextAlign.Center,
                            )
                        }
                    }
                }
            }

            ErrorText(error, Modifier.testTag("collect-error"))
            PrimaryButton(
                "I've received ${RideRules.money(p.amountPaise)}",
                onClick = {
                    val m = method ?: return@PrimaryButton
                    busy = true
                    error = null
                    scope.launch {
                        try {
                            payment = PaymentApi.collect(p.id, m)
                        } catch (e: Exception) {
                            error = rideError(e)
                        } finally {
                            busy = false
                        }
                    }
                },
                enabled = method != null,
                busy = busy,
                modifier = Modifier.testTag("collect-confirm"),
            )
            Text(
                "Only tap this once the money is with you. The passenger sees it as paid.",
                style = AppFont.regular(13), color = Brand.muted, modifier = Modifier.fillMaxWidth(), textAlign = TextAlign.Center,
            )
        }
    }
}

/** Payment history: what a passenger paid, or what a pilot collected. Opens a receipt. */
@Composable
fun PaymentsScreen(asPilot: Boolean, onClose: () -> Unit, onOpen: (Payment) -> Unit) {
    val scope = rememberCoroutineScope()
    var items by remember { mutableStateOf<List<Payment>?>(null) }
    var next by remember { mutableStateOf<Long?>(null) }
    var loadingMore by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    BackHandler { onClose() }
    LaunchedEffect(asPilot) {
        try {
            val (list, n) = PaymentApi.history(asPilot)
            items = list
            next = n
        } catch (e: Exception) {
            error = rideError(e)
        }
    }

    Column(Modifier.fillMaxSize().background(Brand.canvas).statusBarsPadding()) {
        ByPassTopBar(if (asPilot) "Collected" else "Payments", onBack = onClose)
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding()
                .padding(horizontal = Spacing.l).padding(bottom = Spacing.xl),
            verticalArrangement = Arrangement.spacedBy(Spacing.s),
        ) {
            ErrorText(error)
            val list = items
            when {
                list == null && error == null -> CircularProgressIndicator(Modifier.size(28.dp), strokeWidth = 2.dp, color = Brand.primary)
                list != null && list.isEmpty() -> Text(
                    if (asPilot) "Fares you collect appear here." else "Your trip payments and receipts appear here.",
                    style = AppFont.regular(15), color = Brand.muted, modifier = Modifier.padding(top = Spacing.l),
                )
                list != null -> list.forEach { p -> PaymentRow(p, asPilot) { onOpen(p) } }
            }
            next?.let { before ->
                SecondaryButton(
                    if (loadingMore) "Loading…" else "Show older",
                    {
                        loadingMore = true
                        scope.launch {
                            try {
                                val (more, n) = PaymentApi.history(asPilot, before)
                                items = items.orEmpty() + more
                                next = n
                            } catch (e: Exception) {
                                error = rideError(e)
                            } finally {
                                loadingMore = false
                            }
                        }
                    },
                    enabled = !loadingMore,
                    modifier = Modifier.testTag("payments-more"),
                )
            }
        }
    }
}

@Composable
private fun PaymentRow(p: Payment, asPilot: Boolean, onClick: () -> Unit) {
    ListRow(onClick = onClick, modifier = Modifier.clip(RoundedCornerShape(Radius.card)).background(Brand.surface).testTag("payment-${p.id}")) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                "${RideRules.money(p.amountPaise)} · ${PaymentRules.kindLabel(p.kind)}",
                style = AppFont.semibold(16), color = Brand.ink,
            )
            // The pilot collects the full fare; once it's in, show what they keep.
            if (asPilot && p.status == "collected") p.netPaise?.let {
                Text("You keep ${RideRules.money(it)}", style = AppFont.medium(13), color = Brand.success)
            }
            Text(listOfNotNull(p.from, p.to).joinToString(" → ").ifBlank { p.receiptNo }, style = AppFont.regular(13), color = Brand.muted, maxLines = 1)
            Text(whenLabel(p.collectedAt ?: p.createdAt), style = AppFont.regular(12), color = Brand.muted)
        }
        StatusBadge(if (asPilot) PaymentRules.pilotStatusLabel(p.status) else PaymentRules.statusLabel(p.status), statusColor(p.status))
    }
}

/** One receipt. A pilot can collect from here if it's still due. */
@Composable
fun ReceiptScreen(paymentId: Long, initial: Payment?, onClose: () -> Unit, onCollect: (Payment) -> Unit) {
    var payment by remember { mutableStateOf(initial) }
    var error by remember { mutableStateOf<String?>(null) }
    BackHandler { onClose() }
    LaunchedEffect(paymentId) {
        try {
            payment = PaymentApi.get(paymentId)
        } catch (e: Exception) {
            if (payment == null) error = rideError(e)
        }
    }
    // Still due: the pilot may mark it paid while this is open.
    LaunchedEffect(paymentId, payment?.isDue) {
        if (payment?.isDue != true) return@LaunchedEffect
        launch { MobilityPush.events.filter { it.type == "payment" }.collect { runCatching { PaymentApi.get(paymentId) }.getOrNull()?.let { payment = it } } }
        while (true) {
            delay(5_000)
            runCatching { PaymentApi.get(paymentId) }.getOrNull()?.let { payment = it }
        }
    }

    Column(Modifier.fillMaxSize().background(Brand.canvas).statusBarsPadding()) {
        ByPassTopBar("Receipt", onBack = onClose)
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding()
                .padding(horizontal = Spacing.l).padding(bottom = Spacing.xl),
            verticalArrangement = Arrangement.spacedBy(Spacing.m),
        ) {
            val p = payment
            if (p == null) {
                if (error == null) CircularProgressIndicator(Modifier.size(28.dp), strokeWidth = 2.dp, color = Brand.primary)
                ErrorText(error)
                return@Column
            }
            Column(
                Modifier.fillMaxWidth().background(Brand.surface, RoundedCornerShape(Radius.card)).padding(Spacing.l),
                verticalArrangement = Arrangement.spacedBy(Spacing.m),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(RideRules.money(p.amountPaise), style = AppFont.bold(32), color = Brand.ink, modifier = Modifier.weight(1f).testTag("receipt-amount"))
                    StatusBadge(
                        if (p.role == "pilot") PaymentRules.pilotStatusLabel(p.status) else PaymentRules.statusLabel(p.status),
                        statusColor(p.status), Modifier.testTag("receipt-status"),
                    )
                }
                DetailLine("Receipt", p.receiptNo)
                DetailLine("Trip", "${PaymentRules.kindLabel(p.kind)}\n${listOfNotNull(p.from, p.to).joinToString(" → ")}")
                DetailLine("Date", whenLabel(p.tripAt ?: p.createdAt))
                DetailLine(if (p.isDue) "Pay by" else "Paid by", PaymentRules.methodLabel(p.method) + (p.collectedAt?.let { " · ${whenLabel(it)}" } ?: ""))
                if (p.role == "pilot") {
                    p.payerName?.let { DetailLine("Passenger", it) }
                    // Refunded or waived: the pilot keeps nothing from it, so no split to show.
                    if (p.status == "due" || p.status == "collected") {
                        p.commissionPaise?.let { DetailLine("ByPass commission", RideRules.money(it)) }
                        p.netPaise?.let { DetailLine(if (p.isDue) "You'll keep" else "You keep", RideRules.money(it)) }
                    }
                } else {
                    p.pilotName?.let { DetailLine("Pilot", it) }
                    p.vehicle?.let { DetailLine("Vehicle", "${it.description}\n${it.registration}") }
                }
                p.note?.let { DetailLine(if (p.status == "refunded") "Refund" else "Note", it) }
            }
            if (p.role == "pilot" && p.isDue) PrimaryButton("Collect ${RideRules.money(p.amountPaise)}", { onCollect(p) }, modifier = Modifier.testTag("receipt-collect"))
            if (p.role == "payer" && p.isDue) {
                Text("Pay the pilot in cash or by UPI. They mark it paid in their app.", style = AppFont.regular(14), color = Brand.muted)
            }
        }
    }
}

/** The pilot's earnings: today, this week, this month; fares still to collect; all collected fares. */
@Composable
fun EarningsScreen(onClose: () -> Unit, onCollect: (Payment) -> Unit, onHistory: () -> Unit) {
    var earnings by remember { mutableStateOf<Earnings?>(null) }
    var due by remember { mutableStateOf<List<Payment>>(emptyList()) }
    var tab by remember { mutableIntStateOf(0) }
    var error by remember { mutableStateOf<String?>(null) }
    BackHandler { onClose() }
    LaunchedEffect(Unit) {
        try {
            earnings = PaymentApi.earnings()
            due = PaymentApi.history(asPilot = true).first.filter { it.isDue }
        } catch (e: Exception) {
            error = rideError(e)
        }
    }

    Column(Modifier.fillMaxSize().background(Brand.canvas).statusBarsPadding()) {
        ByPassTopBar("Earnings", onBack = onClose)
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding()
                .padding(horizontal = Spacing.l).padding(bottom = Spacing.xl),
            verticalArrangement = Arrangement.spacedBy(Spacing.m),
        ) {
            ErrorText(error)
            val e = earnings
            if (e == null) {
                if (error == null) CircularProgressIndicator(Modifier.size(28.dp), strokeWidth = 2.dp, color = Brand.primary)
                return@Column
            }
            Row(horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
                listOf("Today", "This week", "This month").forEachIndexed { i, label ->
                    val selected = tab == i
                    Text(
                        label, style = AppFont.medium(14), color = if (selected) Brand.onPrimary else Brand.ink,
                        modifier = Modifier.clip(RoundedCornerShape(Radius.pill)).background(if (selected) Brand.primary else Brand.surface)
                            .border(1.dp, if (selected) Brand.primary else Brand.border, RoundedCornerShape(Radius.pill))
                            .clickable(role = Role.Tab) { tab = i }
                            .semantics { this.selected = selected }
                            .padding(horizontal = Spacing.m, vertical = Spacing.s)
                            .testTag("earnings-tab-$i"),
                    )
                }
            }
            val t: EarningsTotals = when (tab) { 0 -> e.today; 1 -> e.week; else -> e.month }
            Column(
                Modifier.fillMaxWidth().background(Brand.surface, RoundedCornerShape(Radius.card)).padding(Spacing.l),
                verticalArrangement = Arrangement.spacedBy(Spacing.m),
            ) {
                Text("You earned", style = AppFont.medium(14), color = Brand.muted)
                Text(RideRules.money(t.netPaise), style = AppFont.bold(40), color = Brand.ink, modifier = Modifier.testTag("earnings-net"))
                DetailLine("Trips paid", "${t.trips}")
                DetailLine("Fares", RideRules.money(t.grossPaise))
                DetailLine("ByPass commission", "− ${RideRules.money(t.commissionPaise)}")
                DetailLine("Cash · UPI", "${RideRules.money(t.cashPaise)} · ${RideRules.money(t.upiPaise)}")
                if (t.refundedPaise > 0) DetailLine("Refunded", RideRules.money(t.refundedPaise))
            }
            if (due.isNotEmpty()) {
                FieldTitle("Still to collect")
                due.forEach { p -> PaymentRow(p, asPilot = true) { onCollect(p) } }
            }
            SecondaryButton("All collected fares", onHistory, modifier = Modifier.testTag("earnings-history"))
        }
    }
}
