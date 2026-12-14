package com.urbroute.captain.ui.trips

import android.util.Log
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.Crossfade
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.RadioButtonUnchecked
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import com.urbroute.captain.BuildConfig
import com.urbroute.captain.data.DeclineReason
import com.urbroute.captain.data.model.Trip
import com.urbroute.captain.data.model.TripStatus
import com.urbroute.captain.ui.components.Hairline
import com.urbroute.captain.ui.components.pressable
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Radius
import com.urbroute.captain.ui.theme.Spacing
import kotlinx.coroutines.launch

/**
 * Pick a reason and decline a trip. The trip is cancelled for this driver and posted to Open trips, where any
 * driver can take it. Port of iOS DeclineTripSheet. [onDecline] throws on failure; [onDeclined] runs once the
 * sheet has closed after a successful decline.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DeclineTripSheet(
    trip: Trip,
    onDismiss: () -> Unit,
    onDecline: suspend (String) -> Unit,
    onDeclined: () -> Unit,
) {
    var reason by remember { mutableStateOf<DeclineReason?>(null) }
    var otherText by remember { mutableStateOf("") }
    var isSending by remember { mutableStateOf(false) }
    var errorText by remember { mutableStateOf<String?>(null) }
    val haptics = LocalHapticFeedback.current
    val scope = rememberCoroutineScope()
    val focus = remember { FocusRequester() }
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true, confirmValueChange = { !isSending })

    val finalReason: String? = when (val r = reason) {
        null -> null
        DeclineReason.Other -> otherText.trim().takeIf { it.length >= 3 }?.let { "Other: $it" }
        else -> r.title
    }

    fun close(after: () -> Unit) {
        scope.launch { sheetState.hide() }.invokeOnCompletion { after() }
    }

    fun send() {
        val text = finalReason ?: return
        isSending = true
        errorText = null
        scope.launch {
            try {
                onDecline(text)
                haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                isSending = false
                close(onDeclined)
            } catch (e: Exception) {
                if (BuildConfig.DEBUG) Log.w("decline", "failed", e)
                errorText = "We could not decline this trip. Check your connection and try again."
                haptics.performHapticFeedback(HapticFeedbackType.Reject)
                isSending = false
            }
        }
    }

    LaunchedEffect(reason) {
        if (reason == DeclineReason.Other) focus.requestFocus()
    }

    ModalBottomSheet(
        onDismissRequest = { if (!isSending) onDismiss() },
        sheetState = sheetState,
        containerColor = Brand.canvas,
        shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp),
    ) {
        // Title bar: Close on the left, centred title.
        Box(Modifier.fillMaxWidth().padding(horizontal = Spacing.s)) {
            TextButton(onClick = { close(onDismiss) }, enabled = !isSending, modifier = Modifier.align(Alignment.CenterStart)) {
                Text("Close", style = AppFont.medium(16), color = if (isSending) Brand.muted else Brand.ink)
            }
            Text("Decline trip", style = AppFont.semibold(17), color = Brand.ink, modifier = Modifier.align(Alignment.Center))
        }

        Column(
            Modifier
                .weight(1f, fill = false)
                .verticalScroll(rememberScrollState())
                .padding(Spacing.l),
            verticalArrangement = Arrangement.spacedBy(Spacing.l),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(Spacing.xs)) {
                Text("Why can't you take this trip?", style = AppFont.bold(20), color = Brand.ink)
                Text(
                    "${trip.passengerName}'s trip will be removed from your list and offered to other drivers. Dispatch and the passenger will be told.",
                    style = AppFont.regular(14), color = Brand.muted,
                )
                if (trip.tripStatus != TripStatus.Pending) {
                    Row(
                        Modifier.padding(top = Spacing.xs),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Icon(Icons.Filled.Warning, null, Modifier.size(16.dp).padding(top = 2.dp), tint = Brand.warning)
                        Text("This trip is already under way. Only decline if you cannot finish it.", style = AppFont.medium(13), color = Brand.warning)
                    }
                }
            }

            Column(Modifier.fillMaxWidth().background(Brand.surface, RoundedCornerShape(Radius.card))) {
                DeclineReason.entries.forEachIndexed { index, option ->
                    val selected = reason == option
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .heightIn(min = 52.dp)
                            .clickable(enabled = !isSending, role = Role.RadioButton) {
                                if (reason != option) haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
                                reason = option
                            }
                            .padding(horizontal = Spacing.l),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(option.title, style = AppFont.medium(15), color = Brand.ink, modifier = Modifier.weight(1f))
                        Crossfade(selected, label = "radio") { on ->
                            Icon(
                                if (on) Icons.Filled.CheckCircle else Icons.Filled.RadioButtonUnchecked,
                                null, Modifier.size(22.dp), tint = if (on) Brand.danger else Brand.border,
                            )
                        }
                    }
                    if (index != DeclineReason.entries.lastIndex) Hairline(Modifier.padding(start = Spacing.l))
                }
            }

            AnimatedVisibility(
                visible = reason == DeclineReason.Other,
                enter = expandVertically() + fadeIn(),
                exit = shrinkVertically() + fadeOut(),
            ) {
                OutlinedTextField(
                    value = otherText,
                    onValueChange = { otherText = it },
                    placeholder = { Text("Tell dispatch what happened", style = AppFont.regular(15), color = Brand.muted) },
                    textStyle = AppFont.regular(15).copy(color = Brand.ink),
                    minLines = 2,
                    maxLines = 4,
                    enabled = !isSending,
                    shape = RoundedCornerShape(Radius.control),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedContainerColor = Brand.surface, unfocusedContainerColor = Brand.surface,
                        disabledContainerColor = Brand.surface,
                        focusedBorderColor = Brand.border, unfocusedBorderColor = Brand.border,
                        cursorColor = Brand.ink,
                    ),
                    modifier = Modifier.fillMaxWidth().focusRequester(focus),
                )
            }

            AnimatedVisibility(visible = errorText != null) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Icon(Icons.Filled.Warning, null, Modifier.size(16.dp).padding(top = 2.dp), tint = Brand.danger)
                    Text(errorText.orEmpty(), style = AppFont.regular(13), color = Brand.danger)
                }
            }
        }

        // Confirm bar, pinned under the content.
        Column(Modifier.fillMaxWidth().background(Brand.surface.copy(alpha = 0.96f))) {
            Hairline()
            val enabled = finalReason != null && !isSending
            Row(
                Modifier
                    .padding(horizontal = Spacing.l, vertical = Spacing.m)
                    .navigationBarsPadding()
                    .fillMaxWidth()
                    .heightIn(min = 52.dp)
                    .alpha(if (finalReason == null) 0.45f else 1f)
                    .background(Brand.danger, RoundedCornerShape(Radius.control))
                    .pressable(onClick = ::send, enabled = enabled)
                    .testTag("decline-confirm"),
                horizontalArrangement = Arrangement.spacedBy(Spacing.s, Alignment.CenterHorizontally),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (isSending) CircularProgressIndicator(Modifier.size(18.dp), color = Color.White, strokeWidth = 2.dp)
                Text(if (isSending) "Declining…" else "Decline trip", style = AppFont.semibold(16), color = Color.White)
            }
        }
    }
}
