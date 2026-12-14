package com.urbroute.captain.ui.account

import android.graphics.BitmapFactory
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.PhotoLibrary
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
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
import com.urbroute.captain.data.DriverRequirement
import com.urbroute.captain.data.model.DbUser
import com.urbroute.captain.ui.components.PrimaryButton
import com.urbroute.captain.ui.components.SecondaryButton
import com.urbroute.captain.ui.components.SignatureActions
import com.urbroute.captain.ui.components.SignaturePad
import com.urbroute.captain.ui.components.StatusBadge
import com.urbroute.captain.ui.components.appear
import com.urbroute.captain.ui.components.rememberSignatureState
import com.urbroute.captain.ui.nav.LocalNavigator
import com.urbroute.captain.ui.state.DriverSession
import com.urbroute.captain.ui.state.LocalUser
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Spacing
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** Decode the signature byte array stored on the user record into a preview bitmap, or null. */
internal fun signaturePreview(user: DbUser): androidx.compose.ui.graphics.ImageBitmap? {
    if (user.signature.isEmpty()) return null
    return runCatching {
        val bytes = ByteArray(user.signature.size) { user.signature[it].toInt().and(0xFF).toByte() }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
    }.getOrNull()
}

/** [isSetup]: shown by the first-login gate (offers Skip, no navigator) rather than from Account. */
@Composable
fun SignatureSetupScreen(isSetup: Boolean) {
    if (isSetup) {
        val user = rememberAuthUser() ?: return
        GateScaffold { SignatureSetupContent(user, Presentation.Gate, onClose = {}) }
    } else {
        val navigator = LocalNavigator.current
        val user = LocalUser.current
        Box(Modifier.fillMaxSize().background(Brand.canvas)) {
            SignatureSetupContent(user, Presentation.Screen, onClose = { navigator.back() })
        }
    }
}

/**
 * Draw a digital signature, upload one from the gallery, or (setup / sheet) skip with a warning.
 * When the user already has a signature on file it is shown as a preview — they can still replace it
 * by drawing or uploading a new one.
 */
@Composable
internal fun SignatureSetupContent(user: DbUser, presentation: Presentation, onClose: () -> Unit) {
    val haptics = LocalHapticFeedback.current
    val scope = rememberCoroutineScope()
    val pad = rememberSignatureState()

    // Decode the existing on-file signature once at composition time.
    val existingPreview = remember(user.signature) { signaturePreview(user) }
    val hasExisting = existingPreview != null

    // New signature the driver is drawing/uploading to replace the current one.
    var uploaded by remember { mutableStateOf<ByteArray?>(null) }
    var loadingImage by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var showSkipWarning by remember { mutableStateOf(false) }
    // Whether the driver is actively editing (replacing) an existing signature.
    var editing by remember { mutableStateOf(!hasExisting) }

    val showSkip = presentation != Presentation.Screen
    val hasNewDrawing = uploaded != null || !pad.isEmpty

    val openGallery = rememberGalleryPicker(onLoading = { loadingImage = it }) { png ->
        if (png != null) {
            error = null
            uploaded = png
            pad.clear()
        } else {
            error = "That file could not be read. Please choose an image."
        }
    }

    fun save() {
        saving = true
        error = null
        scope.launch {
            try {
                val png = uploaded ?: pad.exportPng()
                    ?: throw IllegalStateException("Nothing drawn — please draw or upload a signature first.")
                DriverSession.saveSignature(png)
                haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                onClose()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                haptics.performHapticFeedback(HapticFeedbackType.Reject)
                error = e.message?.takeIf { it.isNotBlank() } ?: "Could not save your signature. Please try again."
            } finally {
                saving = false
            }
        }
    }

    Column(Modifier.fillMaxWidth()) {
        PresentationTopBar("Signature", presentation, onClose)
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .then(if (presentation == Presentation.Screen) Modifier.navigationBarsPadding() else Modifier)
                .padding(Spacing.l),
            verticalArrangement = Arrangement.spacedBy(Spacing.l),
        ) {
            Column(Modifier.appear(), verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
                Text(
                    if (hasExisting) "Your digital signature" else "Add your digital signature",
                    style = AppFont.bold(24),
                    color = Brand.ink,
                )
                Text(
                    "Your signature is used on trip records.",
                    style = AppFont.regular(14),
                    color = Brand.muted,
                )
            }

            // ── On-file preview ───────────────────────────────────────────
            if (hasExisting && !editing) {
                Column(verticalArrangement = Arrangement.spacedBy(Spacing.m)) {
                    StatusBadge("On file", Brand.success)
                    PhotoPreview(
                        existingPreview,
                        height = 180.dp,
                        modifier = Modifier.testTag("signature-on-file-preview"),
                    )
                    SecondaryButton(
                        "Replace signature",
                        onClick = {
                            editing = true
                            pad.clear()
                            uploaded = null
                            error = null
                        },
                        modifier = Modifier.testTag("signature-replace"),
                    )
                }
            } else {
                // ── Draw / upload new signature ───────────────────────────
                if (hasExisting) {
                    Text(
                        "Draw or upload below to replace your current signature.",
                        style = AppFont.regular(13),
                        color = Brand.muted,
                    )
                }

                val uploadedPreview = rememberPreview(uploaded)
                if (uploadedPreview != null) {
                    PhotoPreview(uploadedPreview, height = 200.dp, modifier = Modifier.testTag("signature-upload-preview"))
                } else {
                    SignaturePad(pad, Modifier.appear(60))
                }

                Row(verticalAlignment = Alignment.CenterVertically) {
                    SignatureActions(
                        canUndo = uploaded == null && pad.canUndo,
                        canRetake = hasNewDrawing,
                        onUndo = { pad.undo() },
                        onRetake = {
                            pad.clear()
                            uploaded = null
                            error = null
                        },
                    )
                    Spacer(Modifier.weight(1f))
                    if (uploaded != null) Text("Uploaded image", style = AppFont.regular(12), color = Brand.muted)
                }

                CapsuleButton(
                    if (uploaded == null) "Upload from gallery" else "Choose a different image",
                    Icons.Filled.PhotoLibrary,
                    Brand.surface,
                    Brand.ink,
                    onClick = { error = null; openGallery() },
                    busy = loadingImage,
                    modifier = Modifier.testTag("signature-gallery"),
                )

                ErrorText(error)

                PrimaryButton(
                    "Save signature",
                    onClick = ::save,
                    enabled = hasNewDrawing,
                    busy = saving,
                    modifier = Modifier.testTag("signature-save"),
                )

                // Cancel back to preview if replacing an existing signature.
                if (hasExisting) {
                    SecondaryButton(
                        "Keep current signature",
                        onClick = {
                            editing = false
                            pad.clear()
                            uploaded = null
                            error = null
                        },
                        modifier = Modifier.testTag("signature-cancel-replace"),
                    )
                }
            }

            if (showSkip) SkipButton(onClick = { showSkipWarning = true })
        }
    }

    if (showSkipWarning) {
        SkipWarningDialog(
            "Skip the signature?",
            "You will not be able to start an assigned trip until all mandatory information is uploaded. You can add your signature later from Account.",
            onDismiss = { showSkipWarning = false },
            onSkip = {
                DriverSession.skip(DriverRequirement.Signature)
                onClose()
            },
        )
    }
}
