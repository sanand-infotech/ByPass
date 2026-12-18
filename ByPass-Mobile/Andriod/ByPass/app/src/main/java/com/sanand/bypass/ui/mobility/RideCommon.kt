package com.sanand.bypass.ui.mobility

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Remove
import androidx.compose.material.icons.outlined.MyLocation
import androidx.compose.material.icons.outlined.Place
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.sanand.bypass.ByPassApp
import com.sanand.bypass.data.api.PortalApiException
import com.sanand.bypass.data.mobility.Place
import com.sanand.bypass.data.mobility.Ride
import com.sanand.bypass.data.mobility.RideApi
import com.sanand.bypass.data.mobility.RideRules
import com.sanand.bypass.location.Geo
import com.sanand.bypass.ui.account.AccountSheet
import com.sanand.bypass.ui.account.ErrorText
import com.sanand.bypass.ui.components.RouteSummary
import com.sanand.bypass.ui.components.StatusBadge
import com.sanand.bypass.ui.components.rememberLocationPermission
import com.sanand.bypass.ui.theme.AppFont
import com.sanand.bypass.ui.theme.Brand
import com.sanand.bypass.ui.theme.Radius
import com.sanand.bypass.ui.theme.Spacing
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.LocalTime

/** The API's message for a failed call; signs out first when the session is gone. Null when handled. */
internal suspend fun rideError(e: Exception): String? {
    if (e is CancellationException) throw e
    if (ByPassApp.instance.auth.handleAuthFailure(e)) return null
    return (e as? PortalApiException)?.message ?: "Something went wrong. Check your connection and try again."
}

@Composable
internal fun rideStatusColor(status: String) = when (status) {
    "open", "confirmed" -> Brand.info
    "started", "picked_up" -> Brand.success
    "cancelled", "no_show" -> Brand.danger
    else -> Brand.muted
}

/** A ride in a list: when, route, seats and price, with a status badge. */
@Composable
internal fun RideCard(ride: Ride, onClick: () -> Unit, modifier: Modifier = Modifier, forPassenger: Boolean = false) {
    val shape = RoundedCornerShape(Radius.card)
    Column(
        modifier
            .padding(horizontal = Spacing.l)
            .fillMaxWidth()
            .clip(shape)
            .background(Brand.surface)
            .clickable(onClick = onClick)
            .padding(Spacing.l),
        verticalArrangement = Arrangement.spacedBy(Spacing.m),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(RideRules.whenLabel(ride.departAt), style = AppFont.semibold(16), color = Brand.ink, modifier = Modifier.weight(1f))
            val booking = ride.myBooking
            if (forPassenger && booking != null && ride.status != "cancelled") {
                StatusBadge(RideRules.bookingStatusLabel(booking.status), rideStatusColor(booking.status))
            } else {
                StatusBadge(RideRules.rideStatusLabel(ride.status), rideStatusColor(ride.status))
            }
        }
        RouteSummary(ride.from.name, ride.to.name, destinationName = "Drop")
        Row(verticalAlignment = Alignment.CenterVertically) {
            val seats = if (forPassenger) {
                ride.myBooking?.let { RideRules.seatsLabel(it.seats) + " booked" } ?: "${RideRules.seatsLabel(ride.seatsLeft)} left"
            } else {
                "${ride.seatsBooked} of ${ride.seatsTotal} seats booked"
            }
            Text(seats, style = AppFont.regular(14), color = Brand.slate, modifier = Modifier.weight(1f))
            Text("${RideRules.money(ride.pricePerSeatPaise)} / seat", style = AppFont.semibold(15), color = Brand.ink)
        }
        if (forPassenger && ride.pilotName != null) {
            Text(
                listOfNotNull(ride.pilotName, ride.vehicle?.description).joinToString(" · "),
                style = AppFont.regular(13),
                color = Brand.muted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

/** A tappable "From" / "To" row that opens place search. */
@Composable
internal fun PlaceField(label: String, place: Place?, placeholder: String, onPick: (Place) -> Unit, modifier: Modifier = Modifier, near: Place? = null) {
    var open by remember { mutableStateOf(false) }
    PickerRow(Icons.Outlined.Place, label, place?.name, placeholder, onClick = { open = true }, modifier = modifier)
    if (open) PlacePickerSheet(label, near ?: place, onPick = { onPick(it); open = false }, onDismiss = { open = false })
}

@Composable
internal fun PickerRow(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    label: String,
    value: String?,
    placeholder: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(Radius.control))
            .background(Brand.surface)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = Spacing.l, vertical = Spacing.m),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Spacing.m),
    ) {
        Icon(icon, null, tint = Brand.muted, modifier = Modifier.size(20.dp))
        Column(Modifier.weight(1f)) {
            Text(label, style = AppFont.regular(12), color = Brand.muted)
            Text(
                value ?: placeholder,
                style = AppFont.medium(16),
                color = if (value != null) Brand.ink else Brand.muted.copy(alpha = 0.7f),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

/** Search for a place (Ola, through the portal), or use the phone's current position. */
@Composable
private fun PlacePickerSheet(title: String, near: Place?, onPick: (Place) -> Unit, onDismiss: () -> Unit) {
    val scope = rememberCoroutineScope()
    val askLocation = rememberLocationPermission()
    var query by remember { mutableStateOf("") }
    var results by remember { mutableStateOf<List<Place>>(emptyList()) }
    var searching by remember { mutableStateOf(false) }
    var locating by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(query) {
        val q = query.trim()
        if (q.length < 2) {
            results = emptyList()
            return@LaunchedEffect
        }
        delay(350)
        searching = true
        error = null
        try {
            results = RideApi.searchPlaces(q, near)
            if (results.isEmpty()) error = "No places found. Try another name."
        } catch (e: Exception) {
            error = rideError(e)
        } finally {
            searching = false
        }
    }

    AccountSheet(onDismiss = onDismiss) { close ->
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = Spacing.xl).padding(bottom = Spacing.xl),
            verticalArrangement = Arrangement.spacedBy(Spacing.s),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(title, style = AppFont.bold(22), color = Brand.ink, modifier = Modifier.weight(1f).semantics { heading() })
                TextButton(onClick = close) { Text("Cancel", style = AppFont.semibold(15), color = Brand.muted) }
            }
            MobilityField(
                query, { if (it.length <= 120) query = it }, "Search for an area, street or landmark",
                leading = Icons.Outlined.Search, capitalization = KeyboardCapitalization.Words,
                modifier = Modifier.testTag("place-search"),
            )
            Row(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(Radius.control))
                    .clickable(enabled = !locating) {
                        askLocation { granted ->
                            if (!granted) {
                                error = "Allow location to use where you are."
                                return@askLocation
                            }
                            locating = true
                            error = null
                            scope.launch {
                                try {
                                    when (val fix = Geo.fix()) {
                                        is Geo.Fix.Success -> {
                                            val lat = fix.location.latitude
                                            val lng = fix.location.longitude
                                            val p = runCatching { RideApi.placeAt(lat, lng) }.getOrNull()
                                            onPick(p ?: Place("Current location", null, lat, lng))
                                        }
                                        else -> error = "We couldn't find your location. Search for the place instead."
                                    }
                                } finally {
                                    locating = false
                                }
                            }
                        }
                    }
                    .padding(vertical = Spacing.m, horizontal = Spacing.xs)
                    .testTag("place-current"),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(Spacing.m),
            ) {
                if (locating) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp, color = Brand.info)
                else Icon(Icons.Outlined.MyLocation, null, tint = Brand.info, modifier = Modifier.size(20.dp))
                Text("Use my current location", style = AppFont.semibold(15), color = Brand.info)
            }
            if (searching) CircularProgressIndicator(Modifier.padding(Spacing.m).size(24.dp), strokeWidth = 2.dp, color = Brand.primary)
            ErrorText(error)
            results.forEachIndexed { i, p ->
                Row(
                    Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(Radius.control))
                        .background(Brand.surface)
                        .clickable { onPick(p) }
                        .padding(Spacing.l)
                        .testTag("place-result-$i"),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(Spacing.m),
                ) {
                    Icon(Icons.Outlined.Place, null, tint = Brand.muted, modifier = Modifier.size(20.dp))
                    Column(Modifier.weight(1f)) {
                        Text(p.name, style = AppFont.semibold(15), color = Brand.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        p.address?.takeIf { it != p.name }?.let {
                            Text(it, style = AppFont.regular(13), color = Brand.muted, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
        }
    }
}

/** Today, Tomorrow and the next [days] − 2 days as chips. */
@Composable
internal fun DayChips(selected: LocalDate, onSelect: (LocalDate) -> Unit, days: Int = 14, modifier: Modifier = Modifier) {
    val today = LocalDate.now(RideRules.INDIA)
    Row(modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
        for (i in 0 until days) {
            val d = today.plusDays(i.toLong())
            val on = d == selected
            Text(
                RideRules.dayLabel(d, today),
                style = AppFont.semibold(14),
                color = if (on) Brand.onPrimary else Brand.ink,
                modifier = Modifier
                    .clip(RoundedCornerShape(Radius.pill))
                    .background(if (on) Brand.primary else Brand.surface)
                    .border(1.dp, if (on) Brand.primary else Brand.border, RoundedCornerShape(Radius.pill))
                    .clickable(role = Role.RadioButton) { onSelect(d) }
                    .semantics { this.selected = on }
                    .padding(horizontal = Spacing.l, vertical = Spacing.s)
                    .testTag("day-$i"),
            )
        }
    }
}

/** A row showing the time; tapping opens the clock. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun TimeField(time: LocalTime?, onPick: (LocalTime) -> Unit, modifier: Modifier = Modifier) {
    var open by remember { mutableStateOf(false) }
    PickerRow(
        Icons.Outlined.Schedule, "Departure time",
        time?.let { RideRules.timeLabel(java.time.ZonedDateTime.of(LocalDate.now(), it, RideRules.INDIA).toInstant()) },
        "Choose a time", onClick = { open = true }, modifier = modifier.testTag("time-field"),
    )
    if (open) {
        val start = time ?: LocalTime.now(RideRules.INDIA).plusMinutes(30).withMinute(0)
        val state = rememberTimePickerState(start.hour, start.minute, is24Hour = false)
        AlertDialog(
            onDismissRequest = { open = false },
            confirmButton = {
                TextButton(onClick = { onPick(LocalTime.of(state.hour, state.minute)); open = false }, modifier = Modifier.testTag("time-ok")) {
                    Text("OK", style = AppFont.semibold(15), color = Brand.ink)
                }
            },
            dismissButton = { TextButton(onClick = { open = false }) { Text("Cancel", style = AppFont.semibold(15), color = Brand.muted) } },
            text = { TimePicker(state) },
            containerColor = Brand.surface,
        )
    }
}

/** − n + for seats. */
@Composable
internal fun SeatStepper(value: Int, onChange: (Int) -> Unit, min: Int, max: Int, modifier: Modifier = Modifier) {
    Row(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(Radius.control))
            .background(Brand.surface)
            .padding(horizontal = Spacing.s, vertical = Spacing.xs),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text("Seats", style = AppFont.regular(16), color = Brand.ink, modifier = Modifier.padding(start = Spacing.s).weight(1f))
        IconButton(onClick = { if (value > min) onChange(value - 1) }, enabled = value > min, modifier = Modifier.testTag("seats-minus")) {
            Box(Modifier.size(32.dp).clip(CircleShape).background(Brand.canvas), contentAlignment = Alignment.Center) {
                Icon(Icons.Filled.Remove, "Fewer seats", tint = if (value > min) Brand.ink else Brand.border)
            }
        }
        Text("$value", style = AppFont.bold(18), color = Brand.ink, modifier = Modifier.padding(horizontal = Spacing.s).testTag("seats-value"))
        IconButton(onClick = { if (value < max) onChange(value + 1) }, enabled = value < max, modifier = Modifier.testTag("seats-plus")) {
            Box(Modifier.size(32.dp).clip(CircleShape).background(Brand.canvas), contentAlignment = Alignment.Center) {
                Icon(Icons.Filled.Add, "More seats", tint = if (value < max) Brand.ink else Brand.border)
            }
        }
    }
}

/** Asks for a short reason (cancelling a ride or a passenger's booking). */
@Composable
internal fun ReasonDialog(title: String, message: String, confirm: String, onDismiss: () -> Unit, onConfirm: (String) -> Unit, busy: Boolean = false, error: String? = null) {
    var reason by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text(title, style = AppFont.semibold(17)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
                Text(message, style = AppFont.regular(14), color = Brand.slate)
                MobilityField(reason, { if (it.length <= 300) reason = it }, "Reason", capitalization = KeyboardCapitalization.Sentences, modifier = Modifier.testTag("reason-field"))
                ErrorText(error)
            }
        },
        confirmButton = {
            TextButton(onClick = { onConfirm(reason) }, enabled = !busy && reason.trim().length >= 3, modifier = Modifier.testTag("reason-confirm")) {
                Text(confirm, style = AppFont.semibold(15), color = Brand.danger)
            }
        },
        dismissButton = { TextButton(onClick = onDismiss, enabled = !busy) { Text("Keep", style = AppFont.semibold(15), color = Brand.ink) } },
        containerColor = Brand.surface,
    )
}

/** Small label + value pair inside a detail card. */
@Composable
internal fun DetailLine(label: String, value: String, modifier: Modifier = Modifier) {
    Row(modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
        Text(label, style = AppFont.regular(14), color = Brand.muted, modifier = Modifier.weight(0.4f))
        Text(value, style = AppFont.medium(14), color = Brand.ink, modifier = Modifier.weight(0.6f))
    }
}
