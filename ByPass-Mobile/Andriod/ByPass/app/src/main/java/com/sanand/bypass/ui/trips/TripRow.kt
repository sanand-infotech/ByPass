package com.sanand.bypass.ui.trips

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
import com.sanand.bypass.data.model.Trip
import com.sanand.bypass.location.Directions
import com.sanand.bypass.ui.theme.AppFont
import com.sanand.bypass.ui.theme.Brand
import com.sanand.bypass.ui.theme.Spacing
import com.sanand.bypass.ui.theme.color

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
    com.sanand.bypass.ui.components.RouteSummary(
        pickup = trip.pickupLine ?: "Pickup address missing",
        dropOff = trip.dropOffLine ?: "Drop-off address missing",
        modifier = modifier,
        destinationName = if (hasDropOffAddress) trip.destinationName else null,
    )
}

/** Where "Directions" on a trip card goes: the pickup address, or its coordinate when there is no street. */
internal val Trip.pickupDirections: String?
    get() = Directions.destination(pickUpAddress, pickupLatLong)

/**
 * Turn-by-turn directions to [destination] (address text or "lat,lon", see [Directions.destination]):
 * Google Maps navigation, else any maps app via `geo:`, else Google Maps in the browser.
 */
fun openDirections(context: Context, destination: String) {
    for (uri in Directions.uris(destination)) {
        try {
            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(uri)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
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
