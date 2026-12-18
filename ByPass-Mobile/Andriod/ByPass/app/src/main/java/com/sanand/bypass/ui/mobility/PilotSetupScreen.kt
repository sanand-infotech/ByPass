package com.sanand.bypass.ui.mobility

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.outlined.Badge
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.DirectionsCar
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.HourglassTop
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.ReportProblem
import androidx.compose.material.icons.outlined.Shield
import androidx.compose.material.icons.outlined.TwoWheeler
import androidx.compose.material.icons.outlined.ElectricRickshaw
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.sanand.bypass.ByPassApp
import com.sanand.bypass.data.api.PortalApiException
import com.sanand.bypass.data.api.PortalApiFunctions
import com.sanand.bypass.data.mobility.DocumentKind
import com.sanand.bypass.data.mobility.PilotApplication
import com.sanand.bypass.data.mobility.PilotDetailsDraft
import com.sanand.bypass.data.mobility.PilotRules
import com.sanand.bypass.data.mobility.VehicleType
import com.sanand.bypass.ui.account.AccountSheet
import com.sanand.bypass.ui.account.ErrorText
import com.sanand.bypass.ui.account.GroupSection
import com.sanand.bypass.ui.account.ListRow
import com.sanand.bypass.ui.account.PhotoInputSection
import com.sanand.bypass.ui.components.PrimaryButton
import com.sanand.bypass.ui.theme.AppFont
import com.sanand.bypass.ui.theme.Brand
import com.sanand.bypass.ui.theme.Spacing
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import java.time.LocalDate

/**
 * Pilot application: licence and vehicle, the four documents, then Submit. Super Admin reviews it in the root
 * console; a sent-back application shows the reason and each rejected document's note, and can be fixed and sent again.
 */
@Composable
fun PilotSetupScreen(onClose: () -> Unit) {
    val auth = ByPassApp.instance.auth
    val scope = rememberCoroutineScope()
    var app by remember { mutableStateOf<PilotApplication?>(null) }
    var loadError by remember { mutableStateOf<String?>(null) }
    var attempt by remember { mutableIntStateOf(0) }
    var editingDetails by remember { mutableStateOf(false) }
    var uploading by remember { mutableStateOf<DocumentKind?>(null) }
    var submitting by remember { mutableStateOf(false) }
    var submitError by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(attempt) {
        loadError = null
        try {
            app = PortalApiFunctions.getPilotApplication()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (!auth.handleAuthFailure(e)) loadError = (e as? PortalApiException)?.message ?: "We couldn't load your application."
        }
    }

    BackHandler(enabled = !submitting) { if (editingDetails && app?.hasDetails == true) editingDetails = false else onClose() }

    Column(Modifier.fillMaxSize().background(Brand.canvas).systemBarsPadding().imePadding()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = Spacing.s, vertical = Spacing.xs), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onClose, enabled = !submitting, modifier = Modifier.testTag("pilot-setup-back")) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back", tint = Brand.ink)
            }
            Text("Pilot setup", style = AppFont.semibold(17), color = Brand.ink, modifier = Modifier.semantics { heading() })
        }

        val a = app
        when {
            a == null && loadError == null -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = Brand.primary)
            }
            a == null -> Column(Modifier.padding(Spacing.xl), verticalArrangement = Arrangement.spacedBy(Spacing.m)) {
                ErrorText(loadError)
                PrimaryButton("Try again", { attempt += 1 })
            }
            else -> Column(
                Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(bottom = Spacing.xl),
                verticalArrangement = Arrangement.spacedBy(Spacing.xl),
            ) {
                StatusBanner(a)

                if (!a.hasDetails || editingDetails) {
                    DetailsForm(
                        app = a,
                        onSaved = { app = it; editingDetails = false },
                        onCancel = if (a.hasDetails) ({ editingDetails = false }) else null,
                    )
                } else {
                    GroupSection("Licence and vehicle", modifier = Modifier.padding(horizontal = Spacing.l)) {
                        val v = a.vehicle!!
                        ListRow(onClick = if (a.canEdit) ({ editingDetails = true }) else null, modifier = Modifier.testTag("pilot-details")) {
                            RowIcon(vehicleIcon(v.type), Brand.primary)
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(v.registration, style = AppFont.semibold(17), color = Brand.ink)
                                Text("${v.type.label} · ${v.make} ${v.model} · ${v.colour} · ${v.seats} ${if (v.seats == 1) "seat" else "seats"}", style = AppFont.regular(13), color = Brand.muted)
                                Text("Licence ${a.licenceNumber}${a.licenceExpiry?.let { ", valid to ${displayDate(it)}" } ?: ""}", style = AppFont.regular(13), color = Brand.muted)
                            }
                        }
                    }

                    GroupSection(
                        "Documents",
                        footer = if (a.canEdit) "Take clear photos in good light. Every detail must be readable." else null,
                        modifier = Modifier.padding(horizontal = Spacing.l),
                    ) {
                        DocumentKind.entries.forEach { kind ->
                            val doc = a.document(kind)
                            val rejected = doc?.status == "rejected"
                            ListRow(
                                onClick = if (a.canEdit && doc?.status != "approved") ({ uploading = kind }) else null,
                                modifier = Modifier.testTag("pilot-doc-${kind.key}"),
                            ) {
                                RowIcon(
                                    documentIcon(kind),
                                    when {
                                        rejected -> Brand.danger
                                        doc != null -> Brand.success
                                        else -> Brand.muted
                                    },
                                )
                                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(kind.label, style = AppFont.semibold(16), color = Brand.ink)
                                    Text(
                                        when {
                                            doc == null -> "Not added yet"
                                            rejected -> "Upload again: ${doc.reviewNote ?: "not accepted"}"
                                            doc.status == "approved" -> "Approved"
                                            else -> "Added"
                                        },
                                        style = AppFont.regular(13),
                                        color = if (rejected) Brand.danger else Brand.muted,
                                    )
                                }
                                if (doc != null && !rejected) {
                                    Icon(Icons.Filled.CheckCircle, null, tint = Brand.success, modifier = Modifier.size(20.dp))
                                }
                            }
                        }
                    }

                    if (a.canEdit) {
                        Column(Modifier.padding(horizontal = Spacing.xl), verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
                            if (a.missing.isNotEmpty()) {
                                Text(
                                    "Still needed: ${a.missing.joinToString(", ") { it.label }}.",
                                    style = AppFont.regular(13), color = Brand.muted,
                                )
                            }
                            ErrorText(submitError, Modifier.testTag("pilot-submit-error"))
                            PrimaryButton(
                                if (a.verification == "rejected") "Send again for review" else "Send for review",
                                onClick = {
                                    submitting = true
                                    submitError = null
                                    scope.launch {
                                        try {
                                            app = PortalApiFunctions.submitPilotApplication()
                                            auth.refreshMobility()
                                        } catch (e: CancellationException) {
                                            throw e
                                        } catch (e: Exception) {
                                            if (!auth.handleAuthFailure(e)) {
                                                submitError = (e as? PortalApiException)?.message ?: "We couldn't send your application. Please try again."
                                            }
                                        } finally {
                                            submitting = false
                                        }
                                    }
                                },
                                enabled = a.readyToSubmit,
                                busy = submitting,
                                modifier = Modifier.testTag("pilot-submit"),
                            )
                        }
                    }
                }
            }
        }
    }

    val kind = uploading
    val current = app
    if (kind != null && current != null) {
        DocumentSheet(kind, current, onDismiss = { uploading = null }, onUploaded = { app = it })
    }
}

@Composable
private fun StatusBanner(a: PilotApplication) {
    val (icon, tint, title, body) = when (a.verification) {
        "submitted" -> Banner(Icons.Outlined.HourglassTop, Brand.info, "Under review", "ByPass is checking your licence, vehicle and documents. We'll let you know when you're approved.")
        "rejected" -> Banner(Icons.Outlined.ReportProblem, Brand.danger, "Changes needed", a.rejectionReason ?: "Some details or documents need fixing.")
        "approved" -> Banner(Icons.Filled.CheckCircle, Brand.success, "You're approved", "Your licence, vehicle and documents are verified.")
        else -> Banner(Icons.Outlined.Shield, Brand.primary, "Become a ByPass pilot", "Add your licence, vehicle and four documents. Our team checks them, usually within a day.")
    }
    InfoCard(icon, tint, title, body, "pilot-status-${a.verification}")
}

private data class Banner(val icon: ImageVector, val tint: Color, val title: String, val body: String)

@Composable
private fun RowIcon(icon: ImageVector, tint: Color) {
    Box(Modifier.size(40.dp).clip(CircleShape).background(tint.copy(alpha = 0.14f)), contentAlignment = Alignment.Center) {
        Icon(icon, null, tint = tint, modifier = Modifier.size(22.dp))
    }
}

private fun vehicleIcon(type: VehicleType): ImageVector = when (type) {
    VehicleType.Bike -> Icons.Outlined.TwoWheeler
    VehicleType.Auto -> Icons.Outlined.ElectricRickshaw
    VehicleType.Car -> Icons.Outlined.DirectionsCar
}

private fun documentIcon(kind: DocumentKind): ImageVector = when (kind) {
    DocumentKind.DrivingLicence -> Icons.Outlined.Badge
    DocumentKind.Photo -> Icons.Outlined.Person
    DocumentKind.VehicleRc -> Icons.Outlined.Description
    DocumentKind.Insurance -> Icons.Outlined.Shield
}

/** 2030-12-31 → 31/12/2030. */
private fun displayDate(iso: String): String = iso.split("-").takeIf { it.size == 3 }?.let { "${it[2]}/${it[1]}/${it[0]}" } ?: iso

@Composable
private fun DetailsForm(app: PilotApplication, onSaved: (PilotApplication) -> Unit, onCancel: (() -> Unit)?) {
    val auth = ByPassApp.instance.auth
    val scope = rememberCoroutineScope()
    val v = app.vehicle
    var licence by remember { mutableStateOf(app.licenceNumber.orEmpty()) }
    var expiry by remember { mutableStateOf(app.licenceExpiry?.let(::displayDate).orEmpty()) }
    var type by remember { mutableStateOf(v?.type ?: VehicleType.Auto) }
    var make by remember { mutableStateOf(v?.make.orEmpty()) }
    var model by remember { mutableStateOf(v?.model.orEmpty()) }
    var colour by remember { mutableStateOf(v?.colour.orEmpty()) }
    var registration by remember { mutableStateOf(v?.registration.orEmpty()) }
    var seats by remember { mutableStateOf((v?.seats ?: VehicleType.Auto.defaultSeats).toString()) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    Column(Modifier.padding(horizontal = Spacing.xl), verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
        Text("Driving licence", style = AppFont.bold(20), color = Brand.ink, modifier = Modifier.semantics { heading() })
        FieldTitle("Licence number")
        MobilityField(licence, { licence = it.take(24); error = null }, "GJ01 20200012345", capitalization = KeyboardCapitalization.Characters, modifier = Modifier.testTag("pilot-licence"))
        FieldTitle("Valid until")
        MobilityField(expiry, { e -> expiry = e.filter { it.isDigit() || it == '/' || it == '-' }.take(10); error = null }, "DD/MM/YYYY", keyboardType = KeyboardType.Number, modifier = Modifier.testTag("pilot-licence-expiry"))

        Text("Vehicle", style = AppFont.bold(20), color = Brand.ink, modifier = Modifier.padding(top = Spacing.l).semantics { heading() })
        VehicleType.entries.forEach { t ->
            ChoiceCard(
                t.label,
                if (t.maxSeats == 1) "1 passenger" else "Up to ${t.maxSeats} passengers",
                selected = type == t,
                onClick = {
                    type = t
                    seats = t.defaultSeats.toString()
                    error = null
                },
                icon = vehicleIcon(t),
                modifier = Modifier.testTag("pilot-type-${t.key}"),
            )
        }
        FieldTitle("Registration number", Modifier.padding(top = Spacing.s))
        MobilityField(registration, { registration = it.take(16); error = null }, "GJ01 AB 1234", capitalization = KeyboardCapitalization.Characters, modifier = Modifier.testTag("pilot-registration"))
        FieldTitle("Make")
        MobilityField(make, { make = it.take(60); error = null }, "e.g. Bajaj", modifier = Modifier.testTag("pilot-make"))
        FieldTitle("Model")
        MobilityField(model, { model = it.take(60); error = null }, "e.g. RE Compact", modifier = Modifier.testTag("pilot-model"))
        FieldTitle("Colour")
        MobilityField(colour, { colour = it.take(30); error = null }, "e.g. Green and yellow", modifier = Modifier.testTag("pilot-colour"))
        if (type.maxSeats > 1) {
            FieldTitle("Passenger seats")
            MobilityField(seats, { s -> seats = s.filter(Char::isDigit).take(1); error = null }, type.defaultSeats.toString(), keyboardType = KeyboardType.Number, modifier = Modifier.testTag("pilot-seats"))
        }

        ErrorText(error, Modifier.padding(top = Spacing.s).testTag("pilot-details-error"))
        PrimaryButton(
            "Save and continue",
            onClick = {
                val draft = PilotDetailsDraft(licence, expiry, type, make, model, colour, registration, seats.toIntOrNull() ?: 0)
                PilotRules.problem(draft, LocalDate.now())?.let {
                    error = it
                    return@PrimaryButton
                }
                saving = true
                error = null
                scope.launch {
                    try {
                        onSaved(PortalApiFunctions.savePilotDetails(draft))
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: Exception) {
                        if (!auth.handleAuthFailure(e)) error = (e as? PortalApiException)?.message ?: "We couldn't save your details. Please try again."
                    } finally {
                        saving = false
                    }
                }
            },
            busy = saving,
            modifier = Modifier.padding(top = Spacing.s).testTag("pilot-details-save"),
        )
        if (onCancel != null) {
            TextButton(onClick = onCancel, enabled = !saving, modifier = Modifier.fillMaxWidth()) {
                Text("Cancel", style = AppFont.semibold(15), color = Brand.muted)
            }
        }
    }
}

@Composable
private fun DocumentSheet(kind: DocumentKind, app: PilotApplication, onDismiss: () -> Unit, onUploaded: (PilotApplication) -> Unit) {
    val auth = ByPassApp.instance.auth
    val scope = rememberCoroutineScope()
    var png by remember { mutableStateOf<ByteArray?>(null) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val note = app.document(kind)?.takeIf { it.status == "rejected" }?.reviewNote

    AccountSheet(onDismiss = { if (!saving) onDismiss() }) { close ->
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = Spacing.xl).padding(bottom = Spacing.xl),
            verticalArrangement = Arrangement.spacedBy(Spacing.m),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(kind.label, style = AppFont.bold(22), color = Brand.ink, modifier = Modifier.weight(1f).semantics { heading() })
                TextButton(onClick = close, enabled = !saving) { Text("Cancel", style = AppFont.semibold(15), color = Brand.muted) }
            }
            Text(kind.hint, style = AppFont.regular(14), color = Brand.slate)
            if (note != null) {
                Row(horizontalArrangement = Arrangement.spacedBy(Spacing.s), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Outlined.ErrorOutline, null, tint = Brand.danger, modifier = Modifier.size(18.dp))
                    Text("Last time: $note", style = AppFont.medium(14), color = Brand.danger)
                }
            }
            PhotoInputSection(png = png, onPng = { png = it; error = null }, preferFrontCamera = kind == DocumentKind.Photo)
            ErrorText(error, Modifier.testTag("pilot-doc-error"))
            if (png != null) {
                PrimaryButton(
                    "Use this photo",
                    onClick = {
                        val bytes = png ?: return@PrimaryButton
                        saving = true
                        error = null
                        scope.launch {
                            try {
                                onUploaded(PortalApiFunctions.uploadPilotDocument(kind, bytes))
                                close()
                            } catch (e: CancellationException) {
                                throw e
                            } catch (e: Exception) {
                                if (!auth.handleAuthFailure(e)) error = (e as? PortalApiException)?.message ?: "The upload didn't go through. Please try again."
                            } finally {
                                saving = false
                            }
                        }
                    },
                    busy = saving,
                    modifier = Modifier.testTag("pilot-doc-save"),
                )
            }
            Spacer(Modifier.size(Spacing.xs))
        }
    }
}
