package com.urbroute.captain.ui.account

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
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
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.filled.PhoneForwarded
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.AirportShuttle
import androidx.compose.material.icons.filled.Bloodtype
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.CreditCard
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.EditNote
import androidx.compose.material.icons.filled.Email
import androidx.compose.material.icons.filled.Folder
import androidx.compose.material.icons.filled.HourglassTop
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material.icons.filled.Verified
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import com.urbroute.captain.data.DriverDocumentKind
import com.urbroute.captain.data.model.DbUser
import com.urbroute.captain.data.model.DbVehicle
import com.urbroute.captain.data.payments.PaymentDates
import com.urbroute.captain.data.support.ProfileChangeRequest
import com.urbroute.captain.data.support.ProfileField
import com.urbroute.captain.ui.components.CaptainTopBar
import com.urbroute.captain.ui.components.Card
import com.urbroute.captain.ui.components.Hairline
import com.urbroute.captain.ui.components.StatusBadge
import com.urbroute.captain.ui.components.appear
import com.urbroute.captain.ui.components.pressable
import com.urbroute.captain.ui.earnings.EarningsDates
import com.urbroute.captain.ui.nav.LocalNavigator
import com.urbroute.captain.ui.state.DriverSession
import com.urbroute.captain.ui.state.LocalSupport
import com.urbroute.captain.ui.state.LocalUser
import com.urbroute.captain.ui.support.CapsLabel
import com.urbroute.captain.ui.support.color
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Radius
import com.urbroute.captain.ui.theme.Spacing
import com.urbroute.captain.ui.trips.copyToClipboard
import java.time.LocalDate
import com.urbroute.captain.ui.components.PullRefresh
import com.urbroute.captain.CaptainApp

/**
 * Driver profile: the details dispatch has on file, the assigned vehicles, and requests to update them.
 * Port of iOS `ProfileView`.
 */
@Composable
fun ProfileScreen() {
    val user = LocalUser.current
    val navigator = LocalNavigator.current
    val support = LocalSupport.current
    val driver = user.drivers.firstOrNull()
    var requestField by rememberSaveable { mutableStateOf<ProfileField?>(null) }

    LaunchedEffect(support) { if (support?.isLoaded == false) support.load() }

    Column(Modifier.fillMaxSize().background(Brand.canvas)) {
        CaptainTopBar("Driver profile", onBack = { navigator.back() })
        PullRefresh(
            onRefresh = {
                CaptainApp.instance.auth.reloadCurrentUser()
                support?.load()
            },
            modifier = Modifier.fillMaxSize(),
        ) {
            Column(
                Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .navigationBarsPadding()
                    .padding(Spacing.l),
                verticalArrangement = Arrangement.spacedBy(Spacing.l),
            ) {
                ProfileHeader(user, Modifier.appear())
                val pending = support?.pendingRequests.orEmpty()
                if (pending.isNotEmpty()) PendingBanner(pending.size)

                val canRequest = support != null
                TitledCard("CONTACT", Modifier.appear(40)) {
                    DetailRow(ProfileField.Mobile, Icons.Filled.Phone, user.mobile, canRequest) { requestField = it }
                    Hairline()
                    DetailRow(
                        ProfileField.AlternatePhone, Icons.AutoMirrored.Filled.PhoneForwarded, driver?.alternatePhone, canRequest,
                        emptyText = "Add a second number",
                    ) { requestField = it }
                    Hairline()
                    DetailRow(ProfileField.Email, Icons.Filled.Email, user.email, canRequest) { requestField = it }
                }

                TitledCard("PERSONAL", Modifier.appear(80)) {
                    DetailRow(ProfileField.Name, Icons.Filled.Person, user.name, canRequest) { requestField = it }
                    Hairline()
                    DetailRow(ProfileField.BloodGroup, Icons.Filled.Bloodtype, driver?.bloodGroup, canRequest) { requestField = it }
                    val licence = driver?.licenseNo?.takeIf { it.isNotEmpty() }
                    if (licence != null) {
                        Hairline()
                        StaticRow(
                            Icons.Filled.CreditCard, "Licence",
                            listOfNotNull(licence, driver.licenseClass?.takeIf { it.isNotEmpty() }?.let { "Class $it" }).joinToString(" · "),
                        )
                        PaymentDates.parseDate(driver.licenseExpiryDate)?.let { expiry ->
                            Hairline()
                            StaticRow(
                                Icons.Filled.CalendarMonth, "Licence expires", EarningsDates.date(expiry),
                                valueColor = if (expiry < LocalDate.now()) Brand.danger else Brand.ink,
                            )
                        }
                    }
                    if (canRequest) {
                        Row(
                            Modifier
                                .fillMaxWidth()
                                .defaultMinSize(minHeight = 40.dp)
                                .pressable({ requestField = ProfileField.Name })
                                .padding(top = Spacing.xs)
                                .testTag("profile-request-update"),
                            horizontalArrangement = Arrangement.spacedBy(Spacing.s, Alignment.CenterHorizontally),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Icon(Icons.Filled.EditNote, null, Modifier.size(18.dp), tint = Brand.info)
                            Text("Request an update", style = AppFont.semibold(14), color = Brand.info)
                        }
                    }
                }

                val vehicles = driver?.vehicles.orEmpty()
                CapsLabel(if (vehicles.size > 1) "ASSIGNED VEHICLES" else "ASSIGNED VEHICLE", Modifier.padding(top = Spacing.xs))
                if (vehicles.isEmpty()) {
                    Card(Modifier.fillMaxWidth()) {
                        Text("No vehicle assigned. Dispatch assigns your vehicle.", style = AppFont.regular(14), color = Brand.muted)
                    }
                } else {
                    vehicles.forEachIndexed { index, vehicle -> VehicleCard(vehicle, Modifier.appear(120 + index * 40)) }
                }

                LinksCard(user, onDocuments = { navigator.openMyDocuments() })

                val requests = support?.requests.orEmpty()
                if (requests.isNotEmpty()) RequestsCard(requests)
            }
        }
    }

    val field = requestField
    if (field != null && support != null) {
        ProfileUpdateRequestSheet(support, user, initialField = field, onDismiss = { requestField = null })
    }
}

@Composable
private fun ProfileHeader(user: DbUser, modifier: Modifier = Modifier) {
    val active = user.isActive ?: true
    Card(modifier.fillMaxWidth()) {
        Row(horizontalArrangement = Arrangement.spacedBy(Spacing.l), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(72.dp).background(Brand.yellow, CircleShape), contentAlignment = Alignment.Center) {
                Text(initials(user.name), style = AppFont.bold(26), color = Brand.onYellow)
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(user.name ?: "Driver", style = AppFont.bold(21), color = Brand.ink, maxLines = 2)
                Row(horizontalArrangement = Arrangement.spacedBy(Spacing.s), verticalAlignment = Alignment.CenterVertically) {
                    StatusBadge(
                        if (active) "Active" else "Inactive",
                        if (active) Brand.success else Brand.danger,
                        Modifier.testTag("profile-status"),
                    )
                    user.driverId?.let { Text("Driver ID $it", style = AppFont.medium(12), color = Brand.muted) }
                }
            }
        }
    }
}

@Composable
private fun PendingBanner(count: Int) {
    Row(
        Modifier
            .fillMaxWidth()
            .background(Brand.warning.copy(alpha = 0.14f), RoundedCornerShape(Radius.control))
            .padding(Spacing.m)
            .testTag("profile-pending-banner"),
        horizontalArrangement = Arrangement.spacedBy(Spacing.s),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Filled.HourglassTop, null, Modifier.size(16.dp), tint = Brand.ink)
        Text(
            "$count update${if (count == 1) "" else "s"} waiting for office approval",
            style = AppFont.semibold(13),
            color = Brand.ink,
        )
    }
}

@Composable
private fun TitledCard(title: String, modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Card(modifier.fillMaxWidth()) {
        Column(verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
            CapsLabel(title)
            content()
        }
    }
}

/** A detail the driver can ask to change: value, a pending request if any, and an edit button. */
@Composable
private fun DetailRow(
    field: ProfileField,
    icon: ImageVector,
    value: String?,
    canRequest: Boolean,
    emptyText: String = "Not on file",
    onEdit: (ProfileField) -> Unit,
) {
    val support = LocalSupport.current
    val pending = support?.pendingRequest(field)
    val hasValue = !value.isNullOrEmpty()
    Row(
        Modifier.fillMaxWidth().padding(vertical = Spacing.xs),
        horizontalArrangement = Arrangement.spacedBy(Spacing.m),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, null, Modifier.width(22.dp).size(18.dp), tint = Brand.muted)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(field.title, style = AppFont.regular(12), color = Brand.muted)
            SelectionContainer {
                Text(if (hasValue) value!! else emptyText, style = AppFont.medium(15), color = if (hasValue) Brand.ink else Brand.muted)
            }
            pending?.let { Text("Pending: ${it.requestedValue}", style = AppFont.semibold(12), color = Brand.warning) }
        }
        if (canRequest) {
            Box(
                Modifier
                    .size(32.dp)
                    .background(Brand.canvas, CircleShape)
                    .pressable({ onEdit(field) })
                    .semantics { contentDescription = if (hasValue) "Request a change to ${field.title}" else "Add ${field.title}" }
                    .testTag("profile-edit-${field.raw}"),
                contentAlignment = Alignment.Center,
            ) {
                Icon(if (hasValue) Icons.Filled.Edit else Icons.Filled.Add, null, Modifier.size(15.dp), tint = Brand.ink)
            }
        }
    }
}

@Composable
private fun StaticRow(icon: ImageVector, title: String, value: String, valueColor: Color = Brand.ink) {
    Row(
        Modifier.fillMaxWidth().padding(vertical = Spacing.xs),
        horizontalArrangement = Arrangement.spacedBy(Spacing.m),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, null, Modifier.width(22.dp).size(18.dp), tint = Brand.muted)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(title, style = AppFont.regular(12), color = Brand.muted)
            Text(value, style = AppFont.medium(15), color = valueColor)
        }
    }
}

/** An assigned vehicle with everything dispatch has on file. Port of iOS `VehicleCard`. */
@Composable
private fun VehicleCard(vehicle: DbVehicle, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val title = listOfNotNull(vehicle.year, vehicle.make, vehicle.model).filter { it.isNotEmpty() }.joinToString(" ")
        .ifEmpty { "Model not on file" }
    val facts = listOf(
        "Colour" to vehicle.color,
        "Capacity" to vehicle.capacityType,
        "Vehicle type" to vehicle.masVehicleType,
        "Group" to vehicle.vehicleGroup,
    ).mapNotNull { (t, v) -> v?.takeIf { it.isNotBlank() }?.let { t to it } }
    val expiry = PaymentDates.parseDate(vehicle.expiration)

    Card(modifier.fillMaxWidth().testTag("vehicle-${vehicle.id}")) {
        Column(verticalArrangement = Arrangement.spacedBy(Spacing.m)) {
            Row(horizontalArrangement = Arrangement.spacedBy(Spacing.m), verticalAlignment = Alignment.Top) {
                Box(Modifier.size(44.dp).background(Brand.yellow, RoundedCornerShape(12.dp)), contentAlignment = Alignment.Center) {
                    Icon(Icons.Filled.AirportShuttle, null, Modifier.size(22.dp), tint = Brand.onYellow)
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(title, style = AppFont.semibold(16), color = Brand.ink)
                    vehicle.name?.takeIf { it.isNotEmpty() }?.let { Text(it, style = AppFont.regular(13), color = Brand.muted) }
                }
                val plateShape = RoundedCornerShape(6.dp)
                Text(
                    vehicle.licensePlate?.takeIf { it.isNotEmpty() } ?: "No plate",
                    style = AppFont.bold(14).copy(fontFamily = FontFamily.Monospace),
                    color = Brand.ink,
                    modifier = Modifier
                        .background(Brand.canvas, plateShape)
                        .border(1.dp, Brand.border, plateShape)
                        .padding(horizontal = Spacing.s, vertical = 5.dp)
                        .semantics { contentDescription = "Plate ${vehicle.licensePlate ?: "not on file"}" },
                )
            }

            if (facts.isNotEmpty()) {
                // Two columns, like the iOS grid.
                facts.chunked(2).forEach { pair ->
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Spacing.m)) {
                        pair.forEach { (t, v) ->
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(t, style = AppFont.regular(12), color = Brand.muted)
                                Text(v, style = AppFont.medium(14), color = Brand.ink)
                            }
                        }
                        if (pair.size == 1) Box(Modifier.weight(1f))
                    }
                }
            }

            if (expiry != null) {
                val expired = expiry < LocalDate.now()
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(if (expired) Icons.Filled.Warning else Icons.Filled.Verified, null, Modifier.size(16.dp), tint = if (expired) Brand.danger else Brand.success)
                    Text(
                        "Registration ${if (expired) "expired" else "valid until"} ${EarningsDates.date(expiry)}",
                        style = AppFont.medium(13),
                        color = if (expired) Brand.danger else Brand.success,
                    )
                }
            }

            vehicle.vin?.takeIf { it.isNotEmpty() }?.let { vin ->
                Row(
                    Modifier
                        .fillMaxWidth()
                        .background(Brand.canvas, RoundedCornerShape(8.dp))
                        .pressable({
                            if (copyToClipboard(context, "VIN", vin)) Toast.makeText(context, "VIN copied", Toast.LENGTH_SHORT).show()
                        })
                        .padding(Spacing.s)
                        .semantics(mergeDescendants = true) { contentDescription = "Copy VIN $vin" }
                        .testTag("vehicle-vin"),
                    horizontalArrangement = Arrangement.spacedBy(Spacing.s),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("VIN", style = AppFont.regular(12), color = Brand.muted)
                    Text(
                        vin,
                        style = AppFont.medium(13).copy(fontFamily = FontFamily.Monospace),
                        color = Brand.ink,
                        maxLines = 1,
                        modifier = Modifier.weight(1f),
                    )
                    Icon(Icons.Filled.ContentCopy, null, Modifier.size(14.dp), tint = Brand.muted)
                }
            }
        }
    }
}

@Composable
private fun LinksCard(user: DbUser, onDocuments: () -> Unit) {
    val documents = DriverSession.documents
    val onFile = (if (user.needsSignature) 0 else 1) + documents.uploaded.size + (if (documents.vehicleReview.isOnFile) 1 else 0)
    Card(Modifier.fillMaxWidth(), padding = 0.dp) {
        Row(
            Modifier
                .fillMaxWidth()
                .clickable(onClick = onDocuments)
                .padding(Spacing.m)
                .testTag("my-documents"),
            horizontalArrangement = Arrangement.spacedBy(Spacing.m),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(Modifier.size(34.dp).background(Brand.yellow, RoundedCornerShape(9.dp)), contentAlignment = Alignment.Center) {
                Icon(Icons.Filled.Folder, null, Modifier.size(18.dp), tint = Brand.onYellow)
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text("My Documents", style = AppFont.semibold(15), color = Brand.ink)
                Text("Signature, licence, ID, registration and insurance", style = AppFont.regular(12), color = Brand.muted, maxLines = 1)
            }
            Text("$onFile/${DriverDocumentKind.entries.size + 2}", style = AppFont.semibold(13), color = Brand.muted)
            Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null, Modifier.size(18.dp), tint = Brand.muted)
        }
    }
}

@Composable
private fun RequestsCard(requests: List<ProfileChangeRequest>) {
    TitledCard("UPDATE REQUESTS", Modifier.testTag("profile-requests")) {
        requests.take(6).forEachIndexed { index, request ->
            if (index > 0) Hairline()
            Column(
                Modifier.fillMaxWidth().padding(vertical = Spacing.xs).semantics(mergeDescendants = true) {},
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(request.field.title, style = AppFont.semibold(14), color = Brand.ink, modifier = Modifier.weight(1f))
                    StatusBadge(request.status.title, request.status.color(Brand))
                }
                Text(
                    "${request.currentValue ?: "Not on file"} → ${request.requestedValue}",
                    style = AppFont.regular(13),
                    color = Brand.slate,
                )
                Text(EarningsDates.dateTime(request.createdAt), style = AppFont.regular(11), color = Brand.muted)
                request.resolutionNote?.takeIf { it.isNotEmpty() }?.let {
                    Text("Office: $it", style = AppFont.regular(12), color = Brand.slate)
                }
            }
        }
    }
}
