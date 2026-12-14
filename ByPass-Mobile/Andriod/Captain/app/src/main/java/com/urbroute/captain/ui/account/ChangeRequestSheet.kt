package com.urbroute.captain.ui.account

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material3.Icon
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
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import com.urbroute.captain.data.DocumentReview
import com.urbroute.captain.data.DriverDocumentKind
import com.urbroute.captain.data.model.DbUser
import com.urbroute.captain.ui.state.DriverSession
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Spacing
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** A verified item the driver wants to change. Locked items can only be changed after a backend approval. */
internal sealed interface ChangeTarget {
    val title: String

    data class Document(val kind: DriverDocumentKind) : ChangeTarget {
        override val title: String get() = kind.title
    }

    data object Vehicle : ChangeTarget {
        override val title: String get() = "Vehicle & insurance details"
    }
}

/**
 * Sends a change request for a locked document or vehicle record. Nothing is unlocked on the device; the
 * backend team reviews the request. Port of iOS ChangeRequestView (shown in a sheet).
 */
@Composable
internal fun ChangeRequestContent(target: ChangeTarget, user: DbUser, onClose: () -> Unit) {
    val haptics = LocalHapticFeedback.current
    val scope = rememberCoroutineScope()
    var reason by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    val review = when (target) {
        is ChangeTarget.Document -> DriverSession.documents.review(target.kind)
        ChangeTarget.Vehicle -> DriverSession.documents.vehicleReview
    }
    val requested = review == DocumentReview.ChangeRequested
    val canSend = reason.isNotBlank() && !sending
    val explanation = if (requested) {
        "Your request is with the backend team. You will be able to upload a new version once it is approved."
    } else {
        "This item was verified by the backend team, so it is read-only. Send a request with the reason. Once approved, you can upload a replacement."
    }

    fun send() {
        sending = true
        error = null
        val trimmed = reason.trim()
        scope.launch {
            try {
                when (target) {
                    is ChangeTarget.Document -> DriverSession.requestChange(target.kind, trimmed, user)
                    ChangeTarget.Vehicle -> DriverSession.requestVehicleChange(trimmed, user)
                }
                haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                onClose()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                haptics.performHapticFeedback(HapticFeedbackType.Reject)
                error = e.message ?: "Could not send the request. Please try again."
            } finally {
                sending = false
            }
        }
    }

    Column(Modifier.fillMaxWidth().imePadding()) {
        PresentationTopBar("Change request", Presentation.Sheet, onClose)
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(top = Spacing.s, bottom = Spacing.xl),
            verticalArrangement = Arrangement.spacedBy(Spacing.xl),
        ) {
            GroupSection(target.title) {
                Column(
                    Modifier.padding(horizontal = Spacing.l, vertical = Spacing.m),
                    verticalArrangement = Arrangement.spacedBy(Spacing.s),
                ) {
                    val tint = if (requested) Brand.warning else Brand.success
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
                        Icon(if (requested) Icons.Filled.Schedule else Icons.Filled.Lock, null, Modifier.size(18.dp), tint = tint)
                        Text(if (requested) "Change requested" else "Verified and locked", style = AppFont.semibold(16), color = tint)
                    }
                    Text(explanation, style = AppFont.regular(14), color = Brand.muted)
                }
            }

            if (!requested) {
                GroupSection("Reason", footer = "Be specific, for example: the licence was renewed and has a new number.") {
                    FormField(
                        reason, { reason = it }, "Why does this need to change?",
                        Modifier.testTag("change-reason"),
                        singleLine = false, minLines = 3, maxLines = 6,
                    )
                }
                if (error != null) {
                    GroupSection { Text(error!!, style = AppFont.regular(15), color = Brand.danger, modifier = Modifier.padding(Spacing.l)) }
                }
                GroupSection {
                    SectionButtonRow(
                        "Send change request", onClick = ::send, enabled = canSend, busy = sending,
                        modifier = Modifier.testTag("change-send"),
                    )
                }
            }
        }
    }
}
