package com.urbroute.captain.ui.trips

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.urbroute.captain.data.model.Trip
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Spacing
import com.urbroute.captain.ui.theme.color

/** One trip in a list: time, passenger, pickup street and status. Port of iOS TripRow. */
@Composable
fun TripRow(trip: Trip, modifier: Modifier = Modifier) {
    Row(
        modifier
            .fillMaxWidth()
            .background(Brand.surface, RoundedCornerShape(16.dp))
            .padding(Spacing.m),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Spacing.m),
    ) {
        Column(Modifier.width(84.dp)) {
            Text(trip.pickupTimeText, style = AppFont.semibold(14), color = Brand.ink)
            trip.laterDayText?.let { Text(it, style = AppFont.medium(11), color = Brand.info) }
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(trip.passengerName, style = AppFont.semibold(15), color = Brand.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(
                trip.pickUpAddress?.street?.takeIf { it.isNotBlank() } ?: "Pickup address missing",
                style = AppFont.regular(13), color = Brand.muted, maxLines = 1, overflow = TextOverflow.Ellipsis,
            )
        }
        trip.tripStatus?.let { Text(it.title, style = AppFont.medium(12), color = it.color(Brand)) }
    }
}

/** Pickup address for display and directions, or null when missing. */
internal val Trip.pickupLine: String? get() = pickUpAddress?.singleLine?.takeIf { it.isNotBlank() }

/** Drop-off address, falling back to the destination name. */
internal val Trip.dropOffLine: String?
    get() = dropOffAddress?.singleLine?.takeIf { it.isNotBlank() } ?: destinationName?.takeIf { it.isNotBlank() }

/** The shared RouteSummary arguments with the iOS fallbacks for missing addresses. */
@Composable
internal fun TripRouteSummary(trip: Trip, modifier: Modifier = Modifier) {
    val hasDropOffAddress = !trip.dropOffAddress?.singleLine.isNullOrBlank()
    com.urbroute.captain.ui.components.RouteSummary(
        pickup = trip.pickupLine ?: "Pickup address missing",
        dropOff = trip.dropOffLine ?: "Drop-off address missing",
        modifier = modifier,
        destinationName = if (hasDropOffAddress) trip.destinationName else null,
    )
}

/** Turn-by-turn directions to [address]: Google Maps navigation, else any maps app, else the browser. */
fun openDirections(context: Context, address: String) {
    val encoded = Uri.encode(address)
    val candidates = listOf(
        Uri.parse("google.navigation:q=$encoded&mode=d"),
        Uri.parse("geo:0,0?q=$encoded"),
        Uri.parse("https://www.google.com/maps/dir/?api=1&destination=$encoded&travelmode=driving"),
    )
    for (uri in candidates) {
        try {
            context.startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            return
        } catch (_: ActivityNotFoundException) {
            continue
        }
    }
}

/** Opens the dialer with the passenger's number (no call permission needed). */
fun dialPassenger(context: Context, digits: String) {
    try {
        context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:$digits")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: ActivityNotFoundException) {
        // No dialer (tablet): nothing to open.
    }
}
