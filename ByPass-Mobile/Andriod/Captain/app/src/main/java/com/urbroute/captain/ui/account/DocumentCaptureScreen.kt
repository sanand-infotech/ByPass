package com.urbroute.captain.ui.account

import android.graphics.BitmapFactory
import androidx.compose.foundation.background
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
import androidx.compose.material.icons.filled.Error
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material3.CircularProgressIndicator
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
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import com.urbroute.captain.data.DocumentReview
import com.urbroute.captain.data.DriverDocumentKind
import com.urbroute.captain.data.DriverRequirement
import com.urbroute.captain.data.model.DbUser
import com.urbroute.captain.data.api.PortalApiFunctions
import com.urbroute.captain.ui.components.PrimaryButton
import com.urbroute.captain.ui.components.SecondaryButton
import com.urbroute.captain.ui.components.StatusBadge
import com.urbroute.captain.ui.components.appear
import com.urbroute.captain.ui.nav.LocalNavigator
import com.urbroute.captain.ui.state.DriverSession
import com.urbroute.captain.ui.state.LocalUser
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Radius
import com.urbroute.captain.ui.theme.Spacing
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.net.URL

/**
 * Photo capture for one document. With [skipRequirement] (first-login setup) it offers "Skip for now" and
 * needs no navigator; without, it is pushed from Account and closes with back.
 */
@Composable
fun DocumentCaptureScreen(kind: DriverDocumentKind, skipRequirement: DriverRequirement?) {
    if (skipRequirement != null) {
        val user = rememberAuthUser() ?: return
        GateScaffold { DocumentCaptureContent(kind, skipRequirement, user, Presentation.Gate, onClose = {}) }
    } else {
        val navigator = LocalNavigator.current
        val user = LocalUser.current
        Box(Modifier.fillMaxSize().background(Brand.canvas)) {
            DocumentCaptureContent(kind, null, user, Presentation.Screen, onClose = { navigator.back() })
        }
    }
}

/** Port of iOS DocumentCaptureView. */
@Composable
internal fun DocumentCaptureContent(
    kind: DriverDocumentKind,
    skipRequirement: DriverRequirement?,
    user: DbUser,
    presentation: Presentation,
    onClose: () -> Unit,
) {
    val haptics = LocalHapticFeedback.current
    val scope = rememberCoroutineScope()
    var png by remember(kind) { mutableStateOf<ByteArray?>(null) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var showSkipWarning by remember { mutableStateOf(false) }
    var showChange by remember { mutableStateOf(false) }

    // Signed URL and downloaded preview for the already-on-file document image.
    var onFilePreview by remember(kind) { mutableStateOf<androidx.compose.ui.graphics.ImageBitmap?>(null) }
    var onFilePreviewLoading by remember(kind) { mutableStateOf(false) }

    val review = DriverSession.documents.review(kind)
    val storagePath = DriverSession.documents.storagePath(kind)
    val alreadyOnFile = kind in DriverSession.documents.uploaded
    val subtitle = if (kind.isMandatory) "Required. Make sure every detail is clear and readable."
    else "Optional. Make sure every detail is clear and readable."

    // Fetch a signed URL and download the image whenever there's a path on file.
    LaunchedEffect(storagePath) {
        if (storagePath.isNullOrBlank()) return@LaunchedEffect
        onFilePreviewLoading = true
        onFilePreview = null
        val result = runCatching {
            val signedUrl = PortalApiFunctions.getDocumentSignedUrl(storagePath) ?: return@runCatching null
            val bitmap = withContext(Dispatchers.IO) {
                val bytes = URL(signedUrl).readBytes()
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
            }
            bitmap?.asImageBitmap()
        }
        onFilePreview = result.getOrNull()
        onFilePreviewLoading = false
    }

    fun save() {
        val bytes = png ?: return
        saving = true
        error = null
        scope.launch {
            try {
                DriverSession.uploadDocument(kind, bytes, user)
                haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                onClose()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                haptics.performHapticFeedback(HapticFeedbackType.Reject)
                error = e.message?.takeIf { it.isNotBlank() } ?: "Could not upload. Please try again."
            } finally {
                saving = false
            }
        }
    }

    Column(Modifier.fillMaxWidth()) {
        PresentationTopBar(kind.title, presentation, onClose)
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .then(if (presentation == Presentation.Screen) Modifier.navigationBarsPadding() else Modifier)
                .padding(Spacing.l),
            verticalArrangement = Arrangement.spacedBy(Spacing.l),
        ) {
            Column(Modifier.appear(), verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
                Text("Upload your ${kind.title.lowercase()}", style = AppFont.bold(24), color = Brand.ink)
                Text(subtitle, style = AppFont.regular(14), color = Brand.muted)
            }

            // ── On-file preview (submitted or verified) ──────────────────────
            if (alreadyOnFile || review == DocumentReview.Rejected) {
                Column(verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
                    // Status badge
                    val (badgeText, badgeColor) = when (review) {
                        DocumentReview.Submitted -> "Under review" to Brand.info
                        DocumentReview.Verified -> "Verified" to Brand.success
                        DocumentReview.Rejected -> "Rejected" to Brand.danger
                        DocumentReview.ChangeApproved -> "Change approved — upload a new version" to Brand.info
                        DocumentReview.ChangeRequested -> "Change requested" to Brand.warning
                        else -> "On file" to Brand.success
                    }
                    StatusBadge(badgeText, badgeColor)
                    if (review == DocumentReview.Rejected) {
                        RejectedNotice(DriverSession.documents.note(kind))
                    }

                    // Preview of the on-file image
                    when {
                        onFilePreviewLoading -> Box(
                            Modifier.fillMaxWidth().padding(vertical = Spacing.m),
                            contentAlignment = Alignment.Center,
                        ) {
                            CircularProgressIndicator(Modifier.size(28.dp), color = Brand.muted, strokeWidth = 2.dp)
                        }
                        onFilePreview != null -> PhotoPreview(
                            onFilePreview!!,
                            height = 220.dp,
                            modifier = Modifier.testTag("document-on-file-preview"),
                        )
                    }
                }
            }

            // ── Locked notice (verified / change_requested) ───────────────────
            if (review.isLocked) {
                LockedNotice(review)
                if (review == DocumentReview.Verified) {
                    SecondaryButton(
                        "Request a change",
                        onClick = { showChange = true },
                        modifier = Modifier.testTag("document-request-change"),
                    )
                }
            } else {
                // ── Upload section ────────────────────────────────────────────
                if (alreadyOnFile && png == null) {
                    // Show hint that uploading again replaces the current version.
                    Text(
                        "Upload a new photo to replace the current one.",
                        style = AppFont.regular(13),
                        color = Brand.muted,
                    )
                }
                PhotoInputSection(
                    png = png,
                    onPng = { png = it; error = null },
                    modifier = Modifier.appear(60),
                    preferFrontCamera = kind == DriverDocumentKind.ProfilePhoto,
                )
                ErrorText(error)
                PrimaryButton(
                    "Save",
                    onClick = ::save,
                    enabled = png != null,
                    busy = saving,
                    modifier = Modifier.testTag("document-save"),
                )
            }

            if (skipRequirement != null) {
                SkipButton(onClick = { showSkipWarning = true })
            }
        }
    }

    if (showSkipWarning && skipRequirement != null) {
        SkipWarningDialog(
            "Skip for now?", SKIP_WARNING,
            onDismiss = { showSkipWarning = false },
            onSkip = {
                DriverSession.skip(skipRequirement)
                onClose()
            },
        )
    }

    if (showChange) {
        AccountSheet(onDismiss = { showChange = false }) { close ->
            ChangeRequestContent(ChangeTarget.Document(kind), user, onClose = close)
        }
    }
}

/** Why the office rejected an upload, so the driver knows what to fix before uploading again. */
@Composable
internal fun RejectedNotice(note: String?, modifier: Modifier = Modifier) {
    Column(
        modifier
            .fillMaxWidth()
            .background(Brand.danger.copy(alpha = 0.1f), RoundedCornerShape(Radius.card))
            .padding(Spacing.l)
            .testTag("rejected-notice"),
        verticalArrangement = Arrangement.spacedBy(Spacing.xs),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
            Icon(Icons.Filled.Error, null, Modifier.size(18.dp), tint = Brand.danger)
            Text("Rejected by the office", style = AppFont.semibold(15), color = Brand.danger)
        }
        Text(note ?: "Please upload a new, clear photo.", style = AppFont.regular(13), color = Brand.slate)
    }
}

/** Card explaining that an item is verified (or a change is pending) and therefore read-only. */
@Composable
internal fun LockedNotice(review: DocumentReview, modifier: Modifier = Modifier) {
    val requested = review == DocumentReview.ChangeRequested
    val tint = if (requested) Brand.warning else Brand.success
    Column(
        modifier
            .fillMaxWidth()
            .background(tint.copy(alpha = 0.1f), RoundedCornerShape(Radius.card))
            .padding(Spacing.l),
        verticalArrangement = Arrangement.spacedBy(Spacing.xs),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
            Icon(if (requested) Icons.Filled.Schedule else Icons.Filled.Lock, null, Modifier.size(18.dp), tint = tint)
            Text(if (requested) "Change requested" else "Verified and locked", style = AppFont.semibold(15), color = tint)
        }
        Text(
            if (requested) "Your request is with the backend team. You will be able to upload a new version once it is approved."
            else "This item was verified by the backend team, so it is read-only. Request a change to replace it.",
            style = AppFont.regular(13),
            color = Brand.muted,
        )
    }
}
