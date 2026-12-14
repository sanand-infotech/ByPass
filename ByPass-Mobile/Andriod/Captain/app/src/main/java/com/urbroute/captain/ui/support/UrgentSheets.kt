package com.urbroute.captain.ui.support

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.RadioButtonUnchecked
import androidx.compose.material3.Icon
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import com.urbroute.captain.data.support.SupportTicket
import com.urbroute.captain.data.support.TripEmergency
import com.urbroute.captain.data.support.UrgentTickets
import com.urbroute.captain.data.support.VehicleChangeReason
import com.urbroute.captain.ui.account.AccountSheet
import com.urbroute.captain.ui.components.PrimaryButton
import com.urbroute.captain.ui.earnings.ErrorLabel
import com.urbroute.captain.ui.earnings.NoteField
import com.urbroute.captain.ui.state.SupportViewModel
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Radius
import com.urbroute.captain.ui.theme.Spacing
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/**
 * Mid-trip help: call 911, or tell the office right away (breakdown, flat tyre, accident, medical, safety).
 * Sent as an urgent support ticket tied to the trip, with the driver's location and whether the passenger is on
 * board, so dispatch can send a replacement vehicle.
 */
@Composable
fun TripEmergencySheet(
    support: SupportViewModel,
    tripId: Long,
    tripLabel: String,
    passengerOnBoard: Boolean,
    /** Current position (lat, lon), or null when there is no fix. */
    locate: suspend () -> Pair<Double, Double>?,
    onDismiss: () -> Unit,
    onSent: (SupportTicket) -> Unit,
) {
    val context = LocalContext.current
    val haptics = LocalHapticFeedback.current
    val scope = rememberCoroutineScope()
    var kind by remember { mutableStateOf<TripEmergency?>(null) }
    var needsReplacement by remember { mutableStateOf(true) }
    var note by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    AccountSheet(onDismiss = { if (!sending) onDismiss() }) { close ->
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .imePadding()
                .navigationBarsPadding()
                .padding(Spacing.l),
            verticalArrangement = Arrangement.spacedBy(Spacing.l),
        ) {
            Text("Need help?", style = AppFont.bold(24), color = Brand.ink)

            // 911 first: dials, the driver presses call (no accidental calls).
            Row(
                Modifier
                    .fillMaxWidth()
                    .background(Brand.danger.copy(alpha = 0.12f), RoundedCornerShape(Radius.control))
                    .border(1.dp, Brand.danger.copy(alpha = 0.4f), RoundedCornerShape(Radius.control))
                    .clickable {
                        runCatching {
                            context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:911")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                        }
                    }
                    .padding(Spacing.m)
                    .testTag("emergency-call-911"),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(Spacing.m),
            ) {
                Box(Modifier.size(40.dp).background(Brand.danger, CircleShape), contentAlignment = Alignment.Center) {
                    Icon(Icons.Filled.Call, null, Modifier.size(20.dp), tint = androidx.compose.ui.graphics.Color.White)
                }
                Column(Modifier.weight(1f)) {
                    Text("Call 911", style = AppFont.semibold(16), color = Brand.danger)
                    Text("Anyone hurt or in danger? Call first, then tell the office.", style = AppFont.regular(13), color = Brand.ink)
                }
            }

            Text("Tell the office", style = AppFont.semibold(17), color = Brand.ink)
            Column(
                Modifier.fillMaxWidth().background(Brand.surface, RoundedCornerShape(Radius.control)),
            ) {
                TripEmergency.entries.forEach { option ->
                    ChoiceRow(option.title, selected = kind == option, tag = "emergency-${option.raw}") {
                        kind = option
                        needsReplacement = option.category == com.urbroute.captain.data.support.SupportCategory.Vehicle
                        error = null
                    }
                }
            }

            Row(
                Modifier.fillMaxWidth().background(Brand.surface, RoundedCornerShape(Radius.control)).padding(horizontal = Spacing.l, vertical = Spacing.s),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f)) {
                    Text("I need a replacement vehicle", style = AppFont.regular(15), color = Brand.ink)
                    Text(
                        if (passengerOnBoard) "Passenger is on board" else "No passenger on board yet",
                        style = AppFont.regular(12), color = Brand.muted,
                    )
                }
                Switch(
                    checked = needsReplacement,
                    onCheckedChange = { needsReplacement = it },
                    colors = SwitchDefaults.colors(checkedTrackColor = Brand.yellow, checkedThumbColor = Brand.onYellow),
                    modifier = Modifier.testTag("emergency-replacement"),
                )
            }

            NoteField(note, { note = it }, "What happened? Anything the office should know (optional)", minLines = 2, maxLines = 5)

            error?.let { ErrorLabel(it) }

            PrimaryButton(
                text = "Send to the office now",
                onClick = {
                    val chosen = kind ?: run { error = "Choose what happened."; return@PrimaryButton }
                    sending = true
                    error = null
                    scope.launch {
                        try {
                            val here = runCatching { locate() }.getOrNull()
                            val draft = UrgentTickets.tripEmergency(
                                chosen, note, tripId, tripLabel, passengerOnBoard, needsReplacement,
                                here?.first, here?.second,
                            )
                            val ticket = support.create(draft)
                            haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                            onSent(ticket)
                            close()
                        } catch (e: CancellationException) {
                            throw e
                        } catch (e: Exception) {
                            haptics.performHapticFeedback(HapticFeedbackType.Reject)
                            error = "Couldn't send. Check your signal and try again, or call your office."
                        } finally {
                            sending = false
                        }
                    }
                },
                busy = sending,
                destructive = true,
                modifier = Modifier.fillMaxWidth().testTag("emergency-send"),
            )
            Text(
                "Your location and this trip are attached so dispatch can reach you and send help.",
                style = AppFont.regular(12), color = Brand.muted,
            )
        }
    }
}

/**
 * Ask the office for a different vehicle. Sent as a Vehicle support ticket; the office replies in Support and
 * re-assigns the vehicle in the portal.
 */
@Composable
fun VehicleChangeSheet(
    support: SupportViewModel,
    currentVehicle: String?,
    onDismiss: () -> Unit,
    onSent: (SupportTicket) -> Unit,
) {
    val haptics = LocalHapticFeedback.current
    val scope = rememberCoroutineScope()
    var reason by remember { mutableStateOf<VehicleChangeReason?>(null) }
    var note by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    AccountSheet(onDismiss = { if (!sending) onDismiss() }) { close ->
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .imePadding()
                .navigationBarsPadding()
                .padding(Spacing.l),
            verticalArrangement = Arrangement.spacedBy(Spacing.l),
        ) {
            Text("Request a different vehicle", style = AppFont.bold(24), color = Brand.ink)
            Text(
                (currentVehicle?.let { "Current vehicle: $it. " } ?: "") +
                    "The office reviews your request and assigns a vehicle. You'll get their reply in Support.",
                style = AppFont.regular(14), color = Brand.muted,
            )
            Column(Modifier.fillMaxWidth().background(Brand.surface, RoundedCornerShape(Radius.control))) {
                VehicleChangeReason.entries.forEach { option ->
                    ChoiceRow(option.title, selected = reason == option, tag = "vehicle-change-${option.raw}") {
                        reason = option
                        error = null
                    }
                }
            }
            NoteField(note, { note = it }, "Details for the office (optional)", minLines = 3, maxLines = 6)
            error?.let { ErrorLabel(it) }
            PrimaryButton(
                text = "Send request",
                onClick = {
                    val chosen = reason ?: run { error = "Choose a reason."; return@PrimaryButton }
                    sending = true
                    error = null
                    scope.launch {
                        try {
                            val ticket = support.create(UrgentTickets.vehicleChange(chosen, note, currentVehicle))
                            haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                            onSent(ticket)
                            close()
                        } catch (e: CancellationException) {
                            throw e
                        } catch (e: Exception) {
                            haptics.performHapticFeedback(HapticFeedbackType.Reject)
                            error = "Couldn't send the request. Check your connection and try again."
                        } finally {
                            sending = false
                        }
                    }
                },
                busy = sending,
                modifier = Modifier.fillMaxWidth().testTag("vehicle-change-send"),
            )
        }
    }
}

@Composable
private fun ChoiceRow(title: String, selected: Boolean, tag: String, onClick: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = Spacing.l, vertical = 12.dp)
            .testTag(tag),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Spacing.m),
    ) {
        Icon(
            if (selected) Icons.Filled.CheckCircle else Icons.Filled.RadioButtonUnchecked,
            null,
            Modifier.size(22.dp),
            tint = if (selected) Brand.yellow else Brand.muted,
        )
        Text(title, style = AppFont.regular(15), color = Brand.ink, modifier = Modifier.weight(1f))
    }
}
