package com.urbroute.captain.ui.account

import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.rememberTransformableState
import androidx.compose.foundation.gestures.transformable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Description
import androidx.compose.material.icons.filled.Draw
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.NoteAdd
import androidx.compose.material.icons.filled.SwapHoriz
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.urbroute.captain.CaptainApp
import com.urbroute.captain.data.DocumentReview
import com.urbroute.captain.data.DriverDocumentKind
import com.urbroute.captain.data.api.PortalApiFunctions
import com.urbroute.captain.data.support.UrgentTickets
import com.urbroute.captain.ui.components.CaptainTopBar
import com.urbroute.captain.ui.components.PrimaryButton
import com.urbroute.captain.ui.components.PullRefresh
import com.urbroute.captain.ui.components.SecondaryButton
import com.urbroute.captain.ui.components.StatusBadge
import com.urbroute.captain.ui.nav.LocalNavigator
import com.urbroute.captain.ui.state.DriverSession
import com.urbroute.captain.ui.state.LocalSupport
import com.urbroute.captain.ui.state.LocalUser
import com.urbroute.captain.ui.support.VehicleChangeSheet
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.core.DebugFlags
import com.urbroute.captain.ui.theme.Spacing
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.net.URL
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

/**
 * Account > My Documents: read-only review of everything the driver submitted (signature, photo documents,
 * vehicle and insurance) with each item's review status and a full-screen preview. Changes go through
 * Documents (Update documents). Also where the driver asks for a different vehicle. Port of iOS MyDocumentsView.
 */
@Composable
fun MyDocumentsScreen() {
    val user = LocalUser.current
    val navigator = LocalNavigator.current
    val support = LocalSupport.current
    val documents = DriverSession.documents
    val brand = Brand

    var images by remember { mutableStateOf<Map<DriverDocumentKind, ImageBitmap>>(emptyMap()) }
    var loading by remember { mutableStateOf(true) }
    var preview by remember { mutableStateOf<Pair<String, ImageBitmap>?>(null) }
    var showVehicleChange by remember { mutableStateOf(false) }
    var vehicleRequestSent by remember { mutableStateOf<Long?>(null) }
    val signature = remember(user.signature) { signaturePreview(user) }

    suspend fun load() {
        DriverSession.refreshDocuments(user)
        if (DebugFlags.mockData) { loading = false; return }
        val next = mutableMapOf<DriverDocumentKind, ImageBitmap>()
        for (kind in DriverDocumentKind.entries) {
            val path = DriverSession.documents.storagePath(kind) ?: continue
            if (!DriverSession.documents.review(kind).isOnFile) continue
            runCatching {
                val url = PortalApiFunctions.getDocumentSignedUrl(path) ?: return@runCatching null
                withContext(Dispatchers.IO) {
                    val bytes = URL(url).readBytes()
                    BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
                }
            }.getOrNull()?.let { next[kind] = it }
        }
        images = next
        loading = false
    }

    LaunchedEffect(user.id) { runCatching { load() }.onFailure { loading = false } }

    val assigned = user.drivers.firstOrNull()?.vehicles?.firstOrNull()
    val vehicleLabel = UrgentTickets.vehicleLabel(assigned?.licensePlate, assigned?.make, assigned?.model)

    val reviews = DriverDocumentKind.entries.map { documents.review(it) } + documents.vehicleReview
    val verified = reviews.count { it == DocumentReview.Verified }
    val underReview = reviews.count {
        it == DocumentReview.Submitted || it == DocumentReview.ChangeRequested || it == DocumentReview.ChangeApproved
    }
    val total = DriverDocumentKind.entries.size + 2
    val onFile = (if (user.needsSignature) 0 else 1) +
        DriverDocumentKind.entries.count { documents.review(it).isOnFile } +
        (if (documents.vehicleReview.isOnFile) 1 else 0)

    Column(Modifier.fillMaxSize().background(Brand.canvas)) {
        CaptainTopBar("My Documents", onBack = { navigator.back() })
        PullRefresh(onRefresh = { CaptainApp.instance.auth.reloadCurrentUser(); load() }, modifier = Modifier.fillMaxSize()) {
            Column(
                Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .navigationBarsPadding()
                    .padding(Spacing.l),
                verticalArrangement = Arrangement.spacedBy(Spacing.l),
            ) {
                // Summary ring
                Row(
                    Modifier.fillMaxWidth().background(Brand.surface, RoundedCornerShape(18.dp))
                        .border(1.dp, Brand.border, RoundedCornerShape(18.dp)).padding(Spacing.m)
                        .testTag("my-documents-summary"),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(Spacing.m),
                ) {
                    Box(Modifier.size(56.dp), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator(
                            progress = { onFile.toFloat() / total },
                            modifier = Modifier.size(56.dp),
                            color = Brand.success,
                            trackColor = Brand.border,
                            strokeWidth = 6.dp,
                        )
                        Text("$onFile/$total", style = AppFont.bold(14), color = Brand.ink)
                    }
                    Column(Modifier.weight(1f)) {
                        Text(
                            if (onFile == total) "Everything is on file" else "${total - onFile} still to add",
                            style = AppFont.semibold(16), color = Brand.ink,
                        )
                        Text("$verified verified · $underReview under review", style = AppFont.regular(13), color = Brand.muted)
                    }
                }

                Section("Signature") {
                    Column(
                        Modifier.fillMaxWidth().background(Brand.surface, RoundedCornerShape(18.dp))
                            .border(1.dp, Brand.border, RoundedCornerShape(18.dp))
                            .clickable(enabled = signature != null) { signature?.let { preview = "Digital signature" to it } }
                            .padding(Spacing.m)
                            .testTag("doc-signature"),
                        verticalArrangement = Arrangement.spacedBy(Spacing.s),
                    ) {
                        Box(
                            Modifier.fillMaxWidth().height(130.dp).clip(RoundedCornerShape(12.dp)).background(Color.White)
                                .border(1.dp, Brand.border, RoundedCornerShape(12.dp)),
                            contentAlignment = Alignment.Center,
                        ) {
                            if (signature != null) {
                                Image(signature, null, Modifier.fillMaxSize().padding(Spacing.s), contentScale = ContentScale.Fit)
                            } else {
                                Placeholder(Icons.Filled.Draw, if (user.needsSignature) "No signature on file" else "Saved signature can't be displayed", dark = true)
                            }
                        }
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text("Digital signature", style = AppFont.semibold(15), color = Brand.ink, modifier = Modifier.weight(1f))
                            StatusBadge(
                                if (user.needsSignature) "Missing" else "On file",
                                if (user.needsSignature) Brand.danger else Brand.success,
                            )
                        }
                    }
                }

                Section("Photo documents") {
                    DriverDocumentKind.entries.chunked(2).forEach { pair ->
                        Row(horizontalArrangement = Arrangement.spacedBy(Spacing.m)) {
                            pair.forEach { kind ->
                                val review = documents.review(kind)
                                val image = images[kind]
                                DocumentTile(
                                    title = kind.title,
                                    image = image,
                                    loading = loading && review.isOnFile,
                                    onFile = review.isOnFile,
                                    optional = !kind.isMandatory,
                                    badge = badge(review, !kind.isMandatory, brand),
                                    locked = review.isLocked,
                                    note = documents.note(kind)?.takeIf { review == DocumentReview.Rejected },
                                    modifier = Modifier.weight(1f).testTag("doc-${kind.name}"),
                                    onClick = { image?.let { preview = kind.title to it } },
                                )
                            }
                            if (pair.size == 1) Spacer(Modifier.weight(1f))
                        }
                    }
                }

                Section("Vehicle & insurance") {
                    val details = documents.vehicle
                    val vehicleBadge = badge(documents.vehicleReview, false, brand)
                    Column(
                        Modifier.fillMaxWidth().background(Brand.surface, RoundedCornerShape(18.dp))
                            .border(1.dp, Brand.border, RoundedCornerShape(18.dp)).padding(Spacing.m)
                            .testTag("doc-vehicle"),
                        verticalArrangement = Arrangement.spacedBy(Spacing.s),
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text("Vehicle & insurance details", style = AppFont.semibold(15), color = Brand.ink, modifier = Modifier.weight(1f))
                            StatusBadge(vehicleBadge.first, vehicleBadge.second)
                        }
                        ValueRow("Registration number", details?.registrationNumber?.ifBlank { null } ?: assigned?.licensePlate)
                        ValueRow(
                            "Model",
                            details?.model?.ifBlank { null }
                                ?: listOfNotNull(assigned?.make, assigned?.model).joinToString(" ").ifBlank { null },
                        )
                        ValueRow("Engine number", details?.engineNumber)
                        ValueRow("VIN", assigned?.vin)
                        ValueRow("Insurance policy", details?.insurancePolicyNumber)
                        ValueRow("Insurer", details?.insurer)
                        ValueRow(
                            "Insurance expiry",
                            details?.insuranceExpiry?.format(DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM)),
                        )
                        documents.vehicleNote?.takeIf { documents.vehicleReview == DocumentReview.Rejected }?.let {
                            Text("Office note: $it", style = AppFont.regular(13), color = Brand.danger)
                        }
                    }
                    if (support != null) {
                        SecondaryButton(
                            text = "Request a different vehicle",
                            onClick = { showVehicleChange = true },
                            icon = Icons.Filled.SwapHoriz,
                            modifier = Modifier.fillMaxWidth().testTag("request-vehicle-change"),
                        )
                    }
                }

                PrimaryButton(
                    text = "Update documents",
                    onClick = { navigator.openDocuments() },
                    icon = Icons.Filled.Edit,
                    modifier = Modifier.fillMaxWidth().testTag("update-documents"),
                )
                Text(
                    "Verified documents are locked. To replace one, open Update documents and request a change.",
                    style = AppFont.regular(12), color = Brand.muted,
                )
            }
        }
    }

    preview?.let { (title, image) -> ImagePreview(title, image) { preview = null } }

    if (showVehicleChange && support != null) {
        VehicleChangeSheet(
            support = support,
            currentVehicle = vehicleLabel,
            onDismiss = { showVehicleChange = false },
            onSent = { ticket -> showVehicleChange = false; vehicleRequestSent = ticket.id },
        )
    }

    vehicleRequestSent?.let { id ->
        AlertDialog(
            onDismissRequest = { vehicleRequestSent = null },
            confirmButton = { TextButton(onClick = { vehicleRequestSent = null }) { Text("OK") } },
            dismissButton = { TextButton(onClick = { vehicleRequestSent = null; navigator.openTicket(id) }) { Text("Open ticket") } },
            title = { Text("Request sent", style = AppFont.semibold(17)) },
            text = { Text("The office has your vehicle change request (#$id). Their reply will appear in Support.", style = AppFont.regular(14)) },
        )
    }
}

@Composable
private fun Section(title: String, content: @Composable () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
        Text(title.uppercase(), style = AppFont.semibold(12), color = Brand.muted)
        content()
    }
}

@Composable
private fun DocumentTile(
    title: String,
    image: ImageBitmap?,
    loading: Boolean,
    onFile: Boolean,
    optional: Boolean,
    badge: Pair<String, Color>,
    locked: Boolean,
    note: String?,
    modifier: Modifier,
    onClick: () -> Unit,
) {
    Column(
        modifier.background(Brand.surface, RoundedCornerShape(16.dp)).border(1.dp, Brand.border, RoundedCornerShape(16.dp))
            .clickable(enabled = image != null, onClick = onClick).padding(Spacing.s),
        verticalArrangement = Arrangement.spacedBy(Spacing.s),
    ) {
        Box(
            Modifier.fillMaxWidth().height(110.dp).clip(RoundedCornerShape(12.dp)).background(Brand.canvas),
            contentAlignment = Alignment.Center,
        ) {
            when {
                image != null -> Image(image, title, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
                loading -> CircularProgressIndicator(Modifier.size(24.dp), color = Brand.yellow, strokeWidth = 2.dp)
                else -> Placeholder(
                    if (onFile) Icons.Filled.Description else Icons.Filled.NoteAdd,
                    if (onFile) "Preview not available" else if (optional) "Optional" else "Not uploaded",
                )
            }
        }
        Text(title, style = AppFont.semibold(14), color = Brand.ink, minLines = 2, maxLines = 2)
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            if (locked) Icon(Icons.Filled.Lock, null, Modifier.size(12.dp), tint = Brand.muted)
            StatusBadge(badge.first, badge.second)
        }
        note?.let { Text(it, style = AppFont.regular(11), color = Brand.danger, maxLines = 3) }
    }
}

@Composable
private fun ValueRow(title: String, value: String?) {
    val text = value?.trim().orEmpty()
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
        Text(title, style = AppFont.regular(14), color = Brand.muted, modifier = Modifier.weight(1f))
        Text(
            text.ifEmpty { "Not on file" },
            style = AppFont.medium(14),
            color = if (text.isEmpty()) Brand.muted else Brand.ink,
            textAlign = TextAlign.End,
            modifier = Modifier.weight(1f),
        )
    }
}

@Composable
private fun Placeholder(icon: ImageVector, text: String, dark: Boolean = false) {
    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.padding(Spacing.s)) {
        Icon(icon, null, Modifier.size(26.dp), tint = if (dark) Color.Gray else Brand.muted)
        Text(text, style = AppFont.regular(12), color = if (dark) Color.Gray else Brand.muted, textAlign = TextAlign.Center)
    }
}

/** Full-screen, pinch-to-zoom preview; double-tap toggles zoom. */
@Composable
private fun ImagePreview(title: String, image: ImageBitmap, onClose: () -> Unit) {
    Dialog(onDismissRequest = onClose, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        var scale by remember { mutableFloatStateOf(1f) }
        var offset by remember { mutableStateOf(Offset.Zero) }
        val state = rememberTransformableState { zoom, pan, _ ->
            scale = (scale * zoom).coerceIn(1f, 5f)
            offset = if (scale == 1f) Offset.Zero else offset + pan
        }
        Box(Modifier.fillMaxSize().background(Color.Black)) {
            Image(
                image, title,
                Modifier.fillMaxSize()
                    .pointerInput(Unit) {
                        detectTapGestures(onDoubleTap = {
                            scale = if (scale > 1f) 1f else 2.5f
                            if (scale == 1f) offset = Offset.Zero
                        })
                    }
                    .transformable(state)
                    .graphicsLayer(scaleX = scale, scaleY = scale, translationX = offset.x, translationY = offset.y)
                    .background(Color.White),
                contentScale = ContentScale.Fit,
            )
            Row(
                Modifier.fillMaxWidth().statusBarsPadding().padding(Spacing.s),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                IconButton(onClick = onClose, modifier = Modifier.testTag("preview-close")) {
                    Icon(Icons.Filled.Close, "Close", tint = Color.White)
                }
                Text(title, style = AppFont.semibold(16), color = Color.White)
            }
        }
    }
}
