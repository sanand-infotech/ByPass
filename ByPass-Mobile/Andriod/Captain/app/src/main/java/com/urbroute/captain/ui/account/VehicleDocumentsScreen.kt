package com.urbroute.captain.ui.account

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import com.urbroute.captain.data.DocumentReview
import com.urbroute.captain.data.DriverDocumentKind
import com.urbroute.captain.data.DriverRequirement
import com.urbroute.captain.data.VehicleDetails
import com.urbroute.captain.data.VehiclePaperworkContext
import com.urbroute.captain.data.model.DbUser
import com.urbroute.captain.ui.components.StatusBadge
import com.urbroute.captain.ui.nav.LocalNavigator
import com.urbroute.captain.ui.state.DriverSession
import com.urbroute.captain.ui.state.LocalUser
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Spacing
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

/** Vehicle paperwork. [canSkip] is true during first-login setup (then no navigator is needed). */
@Composable
fun VehicleDocumentsScreen(canSkip: Boolean) {
    if (canSkip) {
        val user = rememberAuthUser() ?: return
        GateScaffold { VehicleDocumentsContent(user, canSkip = true, Presentation.Gate, onClose = {}) }
    } else {
        val navigator = LocalNavigator.current
        val user = LocalUser.current
        Box(Modifier.fillMaxSize().background(Brand.canvas)) {
            VehicleDocumentsContent(user, canSkip = false, Presentation.Screen, onClose = { navigator.back() })
        }
    }
}

/** Shows what is already on file; falls back to the plate and model from dispatch's vehicle record. */
private fun prefill(user: DbUser): VehicleDetails {
    // Prefer already-submitted driver vehicle details.
    DriverSession.documents.vehicle?.let { return it }
    // Fall back to the vehicle dispatch assigned — pre-populate plate and model so the driver
    // doesn't have to retype what dispatch already has.
    val vehicle = user.drivers.firstOrNull()?.vehicles?.firstOrNull() ?: return VehicleDetails()
    return VehicleDetails(
        registrationNumber = vehicle.licensePlate.orEmpty(),
        model = listOfNotNull(vehicle.make, vehicle.model)
            .filter { it.isNotEmpty() }
            .joinToString(" "),
    )
}

private fun LocalDate.toUtcMillis(): Long = atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()
private fun Long.toUtcDate(): LocalDate = Instant.ofEpochMilli(this).atZone(ZoneOffset.UTC).toLocalDate()

/** Port of iOS VehicleDocumentsView: registration, engine, model, insurance policy and the RC photo. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun VehicleDocumentsContent(user: DbUser, canSkip: Boolean, presentation: Presentation, onClose: () -> Unit) {
    val haptics = LocalHapticFeedback.current
    val scope = rememberCoroutineScope()
    var details by remember { mutableStateOf(prefill(user)) }
    var hasExpiry by remember { mutableStateOf(details.insuranceExpiry != null) }
    var rcPng by remember { mutableStateOf<ByteArray?>(null) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var showSkipWarning by remember { mutableStateOf(false) }
    var showDatePicker by remember { mutableStateOf(false) }
    var showChange by remember { mutableStateOf(false) }

    val review = DriverSession.documents.vehicleReview
    val locked = review.isLocked
    val rcOnFile = DriverDocumentKind.VehicleRegistration in DriverSession.documents.uploaded
    val rcLocked = DriverSession.documents.review(DriverDocumentKind.VehicleRegistration).isLocked
    val vehicleContext = VehiclePaperworkContext.of(
        user.drivers.firstOrNull()?.vehicles.orEmpty(), DriverSession.documents, user.driverId,
    )

    fun save() {
        saving = true
        error = null
        scope.launch {
            try {
                rcPng?.let { DriverSession.uploadDocument(DriverDocumentKind.VehicleRegistration, it, user) }
                val toSave = details.copy(insuranceExpiry = if (hasExpiry) details.insuranceExpiry ?: LocalDate.now() else null)
                DriverSession.saveVehicle(toSave, user)
                haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                onClose()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                haptics.performHapticFeedback(HapticFeedbackType.Reject)
                error = e.message ?: "Could not save. Please try again."
            } finally {
                saving = false
            }
        }
    }

    Column(Modifier.fillMaxWidth().imePadding()) {
        PresentationTopBar("Vehicle documents", presentation, onClose)
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .then(if (presentation == Presentation.Screen) Modifier.navigationBarsPadding() else Modifier)
                .padding(top = Spacing.s, bottom = Spacing.xl),
            verticalArrangement = Arrangement.spacedBy(Spacing.xl),
        ) {
            if (locked) {
                Column(Modifier.padding(horizontal = Spacing.l), verticalArrangement = Arrangement.spacedBy(Spacing.m)) {
                    LockedNotice(review)
                    if (review == DocumentReview.Verified) {
                        com.urbroute.captain.ui.components.SecondaryButton(
                            "Request a change", onClick = { showChange = true },
                            modifier = Modifier.testTag("vehicle-request-change"),
                        )
                    }
                }
            }

            if (review == DocumentReview.Rejected) {
                Column(Modifier.padding(horizontal = Spacing.l)) { RejectedNotice(DriverSession.documents.vehicleNote) }
            }

            // Paperwork belongs to the vehicle, not the driver: say which vehicle this is for.
            GroupSection("Assigned vehicle") {
                Column(Modifier.padding(Spacing.l).testTag("vehicle-assigned"), verticalArrangement = Arrangement.spacedBy(Spacing.xs)) {
                    Text(
                        vehicleContext.vehicleLabel ?: "No vehicle assigned",
                        style = AppFont.semibold(15), color = Brand.ink,
                    )
                    Text(
                        when {
                            vehicleContext.noVehicleAssigned ->
                                "Dispatch hasn't assigned you a vehicle yet. Vehicle papers belong to the vehicle, so check with dispatch before filling these in."
                            vehicleContext.fromEarlierDriver ->
                                "These papers are on file for this vehicle from an earlier driver. Check they are still correct, and request a change if anything is out of date."
                            else -> "These papers are kept with the vehicle, so they stay on file when another driver takes it over."
                        },
                        style = AppFont.regular(13), color = Brand.muted,
                    )
                }
            }

            GroupSection("Vehicle", footer = "Required before you can start an assigned trip.") {
                FormField(
                    details.registrationNumber, { details = details.copy(registrationNumber = it) }, "Registration number",
                    Modifier.testTag("vehicle-registration"), capitalization = KeyboardCapitalization.Characters, enabled = !locked,
                )
                RowDivider()
                FormField(
                    details.model, { details = details.copy(model = it) }, "Vehicle model",
                    Modifier.testTag("vehicle-model"), capitalization = KeyboardCapitalization.Words, enabled = !locked,
                )
                RowDivider()
                FormField(
                    details.engineNumber, { details = details.copy(engineNumber = it) }, "Engine number",
                    Modifier.testTag("vehicle-engine"), capitalization = KeyboardCapitalization.Characters, enabled = !locked,
                )
            }

            GroupSection("Insurance policy") {
                FormField(
                    details.insurancePolicyNumber, { details = details.copy(insurancePolicyNumber = it) }, "Insurance policy number",
                    Modifier.testTag("vehicle-policy"), capitalization = KeyboardCapitalization.Characters, enabled = !locked,
                )
                RowDivider()
                FormField(
                    details.insurer, { details = details.copy(insurer = it) }, "Insurer",
                    Modifier.testTag("vehicle-insurer"), capitalization = KeyboardCapitalization.Words, enabled = !locked,
                )
                RowDivider()
                LabeledRow("Has an expiry date") {
                    Switch(
                        checked = hasExpiry,
                        onCheckedChange = {
                            haptics.performHapticFeedback(HapticFeedbackType.ToggleOn)
                            hasExpiry = it
                            if (it && details.insuranceExpiry == null) details = details.copy(insuranceExpiry = LocalDate.now())
                        },
                        enabled = !locked,
                        colors = SwitchDefaults.colors(checkedTrackColor = Brand.success, checkedThumbColor = androidx.compose.ui.graphics.Color.White),
                        modifier = Modifier.testTag("vehicle-has-expiry"),
                    )
                }
                if (hasExpiry) {
                    RowDivider()
                    ListRow(
                        onClick = if (locked) null else ({ showDatePicker = true }),
                        chevron = false,
                        modifier = Modifier.testTag("vehicle-expiry"),
                    ) {
                        Text("Policy expiry", style = AppFont.regular(15), color = Brand.ink, modifier = Modifier.weight(1f))
                        Text(
                            (details.insuranceExpiry ?: LocalDate.now()).format(DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM)),
                            style = AppFont.medium(15),
                            color = Brand.ink,
                            modifier = Modifier
                                .background(Brand.border, androidx.compose.foundation.shape.RoundedCornerShape(8.dp))
                                .padding(horizontal = Spacing.s, vertical = Spacing.xs),
                        )
                    }
                }
            }

            GroupSection("Registration certificate (RC)") {
                Column(Modifier.padding(Spacing.m), verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
                    if (rcOnFile) StatusBadge("RC on file. Upload again to replace it.", Brand.success)
                    if (DriverSession.documents.review(DriverDocumentKind.VehicleRegistration) == DocumentReview.Rejected) {
                        RejectedNotice(DriverSession.documents.note(DriverDocumentKind.VehicleRegistration))
                    }
                    if (rcLocked) {
                        Text("The RC is verified and locked. Request a change from Documents to replace it.", style = AppFont.regular(13), color = Brand.muted)
                    } else if (!locked) {
                        PhotoInputSection(png = rcPng, onPng = { rcPng = it })
                    }
                }
            }

            if (error != null) {
                GroupSection { Text(error!!, style = AppFont.regular(15), color = Brand.danger, modifier = Modifier.padding(Spacing.l)) }
            }

            GroupSection {
                if (!locked) {
                    SectionButtonRow(
                        "Save vehicle details",
                        onClick = ::save,
                        enabled = details.isComplete,
                        busy = saving,
                        modifier = Modifier.testTag("vehicle-save"),
                    )
                }
                if (canSkip) {
                    if (!locked) RowDivider()
                    SectionButtonRow("Skip for now", onClick = { showSkipWarning = true }, color = Brand.muted, modifier = Modifier.testTag("skip-for-now"))
                }
            }
        }
    }

    if (showDatePicker) {
        val pickerState = rememberDatePickerState(initialSelectedDateMillis = (details.insuranceExpiry ?: LocalDate.now()).toUtcMillis())
        DatePickerDialog(
            onDismissRequest = { showDatePicker = false },
            confirmButton = {
                TextButton(onClick = {
                    pickerState.selectedDateMillis?.let { details = details.copy(insuranceExpiry = it.toUtcDate()) }
                    showDatePicker = false
                }) { Text("Done", style = AppFont.semibold(15), color = Brand.info) }
            },
            dismissButton = {
                TextButton(onClick = { showDatePicker = false }) { Text("Cancel", style = AppFont.semibold(15), color = Brand.ink) }
            },
        ) { DatePicker(pickerState) }
    }

    if (showSkipWarning) {
        SkipWarningDialog(
            "Skip for now?", SKIP_WARNING,
            onDismiss = { showSkipWarning = false },
            onSkip = {
                DriverSession.skip(DriverRequirement.VehicleRegistration)
                DriverSession.skip(DriverRequirement.VehicleDetails)
                onClose()
            },
        )
    }

    if (showChange) {
        AccountSheet(onDismiss = { showChange = false }) { close ->
            ChangeRequestContent(ChangeTarget.Vehicle, user, onClose = close)
        }
    }
}
