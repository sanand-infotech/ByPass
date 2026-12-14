package com.sanand.bypass.ui.trips

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.Build
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Accessible
import androidx.compose.material.icons.filled.AttachMoney
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Route
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.Sync
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.sanand.bypass.data.BackendDate
import com.sanand.bypass.data.model.RoundTripLegs
import com.sanand.bypass.ui.state.LocalTrips
import com.sanand.bypass.data.model.Trip
import com.sanand.bypass.data.model.TripStatus
import com.sanand.bypass.ui.components.TripStatusBadge
import com.sanand.bypass.ui.components.pressable
import com.sanand.bypass.ui.theme.AppFont
import com.sanand.bypass.ui.theme.Brand
import com.sanand.bypass.ui.theme.Radius
import com.sanand.bypass.ui.theme.Spacing
import java.text.NumberFormat
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Currency
import java.util.Locale
import kotlin.math.abs

// Building blocks of the Trips tab, matching the iOS TripCards: summary header, filter bar,
// upcoming and completed cards, copyable addresses and the distance / earnings strip.

private val CardShape = RoundedCornerShape(20.dp)

// region Trip figures

/** Distance figures of a trip, summed over the legs that were planned or driven. */
data class TripDistance(
    /** Measured from the GPS route recorded between pickup and drop-off. Null when nothing was recorded. */
    val actualMiles: Double?,
    /** Planned distance stored on the trip by dispatch. Null when not set. */
    val plannedMiles: Double?,
) {
    val difference: Double? get() = if (actualMiles != null && plannedMiles != null) actualMiles - plannedMiles else null

    companion object {
        fun of(trip: Trip): TripDistance {
            val legs = buildList {
                add(trip.mileage.pickup)
                if (trip.isRoundTrip) add(trip.mileage.returnLeg)
            }
            val actual = legs.sumOf { it.milesCovered }
            val planned = legs.sumOf { it.miles }
            return TripDistance(actual.takeIf { it > 0 }, planned.takeIf { it > 0 })
        }

        fun text(miles: Double?): String = miles?.let { String.format(Locale.US, "%.1f mi", it) } ?: "—"
    }
}

/** What the earnings column shows for one trip. Built from the earnings engine by the screen. */
data class TripEarningsDisplay(
    /** Null when it cannot be worked out (no pay rate set up for this trip). */
    val amount: Double?,
    val currency: String,
    /** "Paid", "Pending", "Estimate", "No pay rate", … */
    val caption: String,
    /** The office has settled or confirmed the figure. */
    val isConfirmed: Boolean,
) {
    val amountText: String get() = amount?.let { money(it, currency) } ?: "—"

    companion object {
        fun money(amount: Double, currency: String): String {
            val format = NumberFormat.getCurrencyInstance(if (currency.ifBlank { "INR" } == "INR") Locale.forLanguageTag("en-IN") else Locale.US)
            runCatching { format.currency = Currency.getInstance(currency.ifBlank { "INR" }) }
            return format.format(amount)
        }
    }
}

private val clockFormat: DateTimeFormatter = DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT)

/** When the passenger was dropped off, for the completed card ("Dropped off 9:12 AM"). */
internal val Trip.droppedOffAt: Instant?
    get() {
        val raw = if (isRoundTrip) actualTime.returnLeg.drop ?: actualTime.pickup.drop else actualTime.pickup.drop
        return BackendDate.parse(raw)
    }

internal fun Instant.clockText(): String = clockFormat.format(atZone(ZoneId.systemDefault()))

// endregion

// region Summary header

@Composable
fun TripsSummaryHeader(
    upcoming: Int,
    completed: Int,
    milesDriven: Double?,
    earnedText: String?,
    onOpenEarnings: (() -> Unit)? = null,
) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
        SummaryTile("Upcoming", "$upcoming", Icons.Filled.Schedule, Brand.warning, Modifier.weight(1f))
        SummaryTile("Completed", "$completed", Icons.Filled.CheckCircle, Brand.success, Modifier.weight(1f))
        if (earnedText != null) {
            SummaryTile(
                "Earned", earnedText, Icons.Filled.AttachMoney, Brand.info,
                Modifier.weight(1f).testTag("trips-earned-header"), onClick = onOpenEarnings,
            )
        } else {
            SummaryTile("Driven", TripDistance.text(milesDriven), Icons.Filled.Route, Brand.info, Modifier.weight(1f))
        }
    }
}

@Composable
private fun SummaryTile(
    label: String,
    value: String,
    icon: ImageVector,
    tint: Color,
    modifier: Modifier,
    onClick: (() -> Unit)? = null,
) {
    val shape = RoundedCornerShape(Radius.card)
    Column(
        modifier
            .clip(shape)
            .background(Brand.surface, shape)
            .then(if (onClick != null) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier)
            .padding(horizontal = Spacing.m, vertical = 10.dp)
            .semantics(mergeDescendants = true) {},
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Icon(icon, null, Modifier.size(14.dp), tint = tint)
            Text(label, style = AppFont.medium(12), color = Brand.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Text(value, style = AppFont.bold(20), color = Brand.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

// endregion

// region Filter bar

@Composable
fun <F> TripsFilterBar(filters: List<F>, selected: F, title: (F) -> String, count: (F) -> Int, onSelect: (F) -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .background(Brand.surface, CircleShape)
            .padding(4.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        filters.forEach { filter ->
            val isSelected = filter == selected
            val container by animateColorAsState(if (isSelected) Brand.yellow else Color.Transparent, label = "filter")
            val content = if (isSelected) Brand.onYellow else Brand.muted
            Row(
                Modifier
                    .weight(1f)
                    .heightIn(min = 40.dp)
                    .background(container, CircleShape)
                    .selectable(selected = isSelected, role = Role.Tab, onClick = { onSelect(filter) })
                    .testTag("filter-${title(filter)}"),
                horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(title(filter), style = AppFont.semibold(14), color = content, maxLines = 1)
                Text(
                    "${count(filter)}",
                    style = AppFont.semibold(12),
                    color = content,
                    modifier = Modifier
                        .background(if (isSelected) Brand.onYellow.copy(alpha = 0.12f) else Brand.border, CircleShape)
                        .padding(horizontal = 7.dp, vertical = 1.dp),
                )
            }
        }
    }
}

@Composable
fun TripsSectionHeader(title: String, count: Int, modifier: Modifier = Modifier) {
    Row(
        modifier.fillMaxWidth().padding(top = Spacing.s).semantics(mergeDescendants = true) { heading() },
        horizontalArrangement = Arrangement.spacedBy(Spacing.s),
    ) {
        Text(title.uppercase(), style = AppFont.semibold(12), color = Brand.muted, letterSpacing = androidx.compose.ui.unit.TextUnit(0.8f, androidx.compose.ui.unit.TextUnitType.Sp))
        Text("$count", style = AppFont.semibold(12), color = Brand.muted)
    }
}

// endregion

// region Upcoming card

@Composable
fun UpcomingTripCard(trip: Trip, isNext: Boolean, onOpen: () -> Unit, modifier: Modifier = Modifier) {
    Box(modifier.padding(top = if (isNext) 8.dp else 0.dp)) {
        Row(
            Modifier
                .fillMaxWidth()
                .background(Brand.surface, CardShape)
                .border(if (isNext) 1.5.dp else 1.dp, if (isNext) Brand.yellow else Brand.border, CardShape)
                .pressable(onClick = onOpen)
                .padding(Spacing.l)
                .testTag("trip-${trip.id}"),
            horizontalArrangement = Arrangement.spacedBy(Spacing.m),
        ) {
            Column(Modifier.width(80.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(trip.pickupTimeText, style = AppFont.bold(16), color = Brand.ink, maxLines = 1)
                trip.laterDayText?.let { Text(it, style = AppFont.medium(12), color = Brand.info) }
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
                if (trip.isRoundTrip) RoundTripBadge(trip)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        trip.passengerName, style = AppFont.semibold(16), color = Brand.ink,
                        maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
                    )
                    Spacer(Modifier.width(Spacing.s))
                    TripStatusBadge(trip.tripStatus)
                }
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    StopLine(Brand.success, trip.pickUpAddress?.street?.takeIf { it.isNotBlank() } ?: "Pickup address missing")
                    StopLine(Brand.danger, dropOffShort(trip))
                    RoundTripLegs.returnDrop(trip, LocalTrips.current.trips)?.let { back ->
                        StopLine(Brand.info, "Return · " + (back.street?.takeIf { it.isNotBlank() } ?: back.singleLine.ifBlank { "address missing" }))
                    }
                }
                if (trip.wheelChair == true) {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) { Tag("Wheelchair", Icons.AutoMirrored.Filled.Accessible) }
                }
            }
        }
        if (isNext) {
            Text(
                "NEXT UP",
                style = AppFont.bold(10),
                color = Brand.onYellow,
                modifier = Modifier
                    .offset(x = Spacing.l, y = (-9).dp)
                    .background(Brand.yellow, CircleShape)
                    .padding(horizontal = 8.dp, vertical = 3.dp),
            )
        }
    }
}

private fun dropOffShort(trip: Trip): String {
    val name = trip.destinationName?.takeIf { it.isNotBlank() }
    val street = trip.dropOffAddress?.street?.trim()?.takeIf { it.isNotEmpty() }
    return when {
        name != null && street != null -> "$name · $street"
        name != null -> name
        street != null -> street
        else -> "Drop-off address missing"
    }
}

@Composable
private fun StopLine(color: Color, text: String) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
        Box(Modifier.size(7.dp).background(color, CircleShape))
        Text(text, style = AppFont.regular(13), color = Brand.slate, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** Stands out in the list: round trips are the ones with a return leg. */
@Composable
fun RoundTripBadge(trip: Trip) {
    val leg = if (RoundTripLegs.isLegB(trip)) "RETURN LEG" else "ROUND TRIP"
    Row(
        Modifier.background(Brand.info.copy(alpha = 0.16f), CircleShape).padding(horizontal = 9.dp, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Icon(Icons.Filled.Sync, null, Modifier.size(13.dp), tint = Brand.info)
        Text(leg, style = AppFont.bold(10), color = Brand.info)
    }
}

@Composable
private fun Tag(text: String, icon: ImageVector) {
    Row(
        Modifier.background(Brand.canvas, CircleShape).padding(horizontal = 8.dp, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Icon(icon, null, Modifier.size(13.dp), tint = Brand.slate)
        Text(text, style = AppFont.medium(11), color = Brand.slate)
    }
}

// endregion

// region Completed card

@Composable
fun CompletedTripCard(
    trip: Trip,
    earnings: TripEarningsDisplay?,
    onOpen: () -> Unit,
    onCopy: (address: String, label: String) -> Unit,
    modifier: Modifier = Modifier,
    onOpenEarnings: (() -> Unit)? = null,
) {
    val cancelled = trip.tripStatus == TripStatus.Cancelled
    Column(
        modifier
            .fillMaxWidth()
            .background(Brand.surface, CardShape)
            .border(1.dp, Brand.border, CardShape)
            .pressable(onClick = onOpen, scale = 0.99f)
            .padding(Spacing.l)
            .testTag("trip-${trip.id}"),
        verticalArrangement = Arrangement.spacedBy(Spacing.m),
    ) {
        Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(Spacing.m)) {
            Box(
                Modifier.size(30.dp).background(if (cancelled) Brand.danger else Brand.success, CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                Icon(if (cancelled) Icons.Filled.Close else Icons.Filled.Check, null, Modifier.size(16.dp), tint = Color.White)
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(trip.passengerName, style = AppFont.semibold(16), color = Brand.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(completedSubtitle(trip, cancelled), style = AppFont.regular(12), color = Brand.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (trip.isRoundTrip) RoundTripBadge(trip)
            }
            TripStatusBadge(trip.tripStatus)
        }
        HorizontalDivider(color = Brand.border)
        CopyableRoute(trip, onCopy)
        TripFiguresStrip(
            TripDistance.of(trip), earnings, cancelled,
            // Like the trip screen's earnings link: only completed trips have pay to open.
            onOpenEarnings = onOpenEarnings.takeIf { trip.tripStatus == TripStatus.Completed },
            earningsTag = "trip-earnings-${trip.id}",
        )
    }
}

private fun completedSubtitle(trip: Trip, cancelled: Boolean): String = buildList {
    trip.uniqueTripNumber?.takeIf { it.isNotBlank() }?.let(::add)
    val dropped = trip.droppedOffAt
    if (dropped != null && !cancelled) add("Dropped off ${dropped.clockText()}") else add("Pickup ${trip.pickupTimeText}")
}.joinToString(" · ")

/** Pickup and drop-off, each with its own copy button. */
@Composable
fun CopyableRoute(trip: Trip, onCopy: (address: String, label: String) -> Unit) {
    Column {
        CopyableStop(isPickup = true, title = null, address = trip.pickupLine, onCopy = onCopy)
        Box(Modifier.padding(start = 11.dp).width(2.dp).height(12.dp).background(Brand.border))
        val hasAddress = !trip.dropOffAddress?.singleLine.isNullOrBlank()
        CopyableStop(isPickup = false, title = if (hasAddress) trip.destinationName else null, address = trip.dropOffLine, onCopy = onCopy)
        RoundTripLegs.returnDrop(trip, LocalTrips.current.trips)?.let { back ->
            Box(Modifier.padding(start = 11.dp).width(2.dp).height(12.dp).background(Brand.border))
            CopyableStop(isPickup = false, title = "Back to pickup", address = back.singleLine.takeIf { it.isNotBlank() }, onCopy = onCopy, label = "Return drop-off", color = Brand.info)
        }
    }
}

@Composable
private fun CopyableStop(
    isPickup: Boolean, title: String?, address: String?, onCopy: (String, String) -> Unit,
    label: String = if (isPickup) "Pickup" else "Drop-off",
    color: Color = if (isPickup) Brand.success else Brand.danger,
) {
    Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(Spacing.m)) {
        Box(Modifier.size(24.dp).background(color.copy(alpha = 0.15f), CircleShape), contentAlignment = Alignment.Center) {
            Box(Modifier.size(9.dp).background(color, if (isPickup) CircleShape else RoundedCornerShape(2.dp)))
        }
        Column(Modifier.weight(1f).semantics(mergeDescendants = true) {}, verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(label.uppercase(), style = AppFont.semibold(11), color = Brand.muted)
                if (!title.isNullOrBlank() && title != address) {
                    Text("· $title", style = AppFont.medium(11), color = Brand.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
            Text(
                address ?: "$label address missing",
                style = AppFont.medium(14),
                color = if (address == null) Brand.muted else Brand.ink,
            )
        }
        if (address != null) {
            Box(
                Modifier
                    .size(40.dp)
                    .background(Brand.canvas, RoundedCornerShape(10.dp))
                    .pressable(onClick = { onCopy(address, "$label address") })
                    .semantics { contentDescription = "Copy ${label.lowercase()} address" }
                    .testTag(if (isPickup) "copy-pickup" else "copy-dropoff"),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Filled.ContentCopy, null, Modifier.size(17.dp), tint = Brand.ink)
            }
        }
    }
}

/** Actual (GPS) distance, planned distance and earnings, side by side. */
@Composable
fun TripFiguresStrip(
    distance: TripDistance,
    earnings: TripEarningsDisplay?,
    cancelled: Boolean,
    onOpenEarnings: (() -> Unit)? = null,
    earningsTag: String? = null,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .height(IntrinsicSize.Min)
            .background(Brand.canvas, RoundedCornerShape(14.dp))
            .padding(vertical = Spacing.m),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        val difference = distance.difference
        val actualCaption = when {
            cancelled && distance.actualMiles == null -> "Not driven"
            difference == null -> if (distance.actualMiles == null) "No GPS route" else "GPS route"
            abs(difference) < 0.05 -> "As planned"
            else -> (if (difference > 0) "+" else "−") + String.format(Locale.US, "%.1f mi", abs(difference))
        }
        val actualColor = when {
            difference == null || abs(difference) < 0.05 -> Brand.muted
            difference > 0 -> Brand.warning
            else -> Brand.success
        }
        Figure("Actual", TripDistance.text(distance.actualMiles), actualCaption, actualColor, Modifier.weight(1f))
        FigureDivider()
        Figure("Planned", TripDistance.text(distance.plannedMiles), "Dispatch", Brand.muted, Modifier.weight(1f))
        FigureDivider()
        Figure(
            "Earnings",
            earnings?.amountText ?: "—",
            earnings?.caption ?: "Loading…",
            if (earnings?.isConfirmed == true) Brand.success else Brand.muted,
            Modifier
                .weight(1f)
                .then(if (earningsTag != null) Modifier.testTag(earningsTag) else Modifier)
                // Its own tap target: opens the trip's earnings, not the card's trip.
                .then(
                    if (onOpenEarnings != null) {
                        Modifier.padding(horizontal = 2.dp).clip(RoundedCornerShape(10.dp))
                            .clickable(role = Role.Button, onClickLabel = "Open earnings", onClick = onOpenEarnings)
                    } else Modifier,
                ),
            emphasised = true,
        )
    }
}

@Composable
private fun FigureDivider() {
    Box(Modifier.width(1.dp).fillMaxHeight().padding(vertical = 4.dp).background(Brand.border))
}

@Composable
private fun Figure(title: String, value: String, caption: String, captionColor: Color, modifier: Modifier, emphasised: Boolean = false) {
    Column(
        modifier.padding(horizontal = 4.dp).semantics(mergeDescendants = true) {},
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Text(title, style = AppFont.medium(11), color = Brand.muted)
        Text(value, style = AppFont.bold(if (emphasised) 17 else 16), color = Brand.ink, maxLines = 1)
        Text(caption, style = AppFont.medium(11), color = captionColor, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

// endregion

/**
 * Copies [text] to the clipboard. Android 13+ shows its own confirmation, so ours is only needed on
 * older versions: returns true when the caller should show a "copied" message.
 */
fun copyToClipboard(context: Context, label: String, text: String): Boolean {
    val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
    clipboard.setPrimaryClip(ClipData.newPlainText(label, text))
    return Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
}
