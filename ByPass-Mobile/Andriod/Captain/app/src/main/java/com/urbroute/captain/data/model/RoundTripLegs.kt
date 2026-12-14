package com.urbroute.captain.data.model

/**
 * Round trips stored as two rows (numbers ending A and B, or trip_way appt / return). Port of the Flutter
 * `groupTrips`: legs pair up by passenger and trip number without the A/B suffix.
 */
object RoundTripLegs {
    private fun number(t: Trip) = (t.tripNumber ?: "").trim().uppercase()
    private fun base(t: Trip) = number(t).trimEnd('A', 'B', 'C', 'T', 'R')

    fun isLegB(t: Trip): Boolean {
        val n = number(t)
        return n.endsWith("B") || n.endsWith("R") || n.endsWith("C") || (t.tripWay ?: "").lowercase() == "return"
    }

    private fun isLegA(t: Trip): Boolean {
        val n = number(t)
        return n.endsWith("A") || n.endsWith("T") || (t.tripWay ?: "").lowercase() == "appt"
    }

    private fun key(t: Trip): String? =
        if (number(t).isEmpty() || !(isLegA(t) || isLegB(t))) null else "${t.passengers?.id}_${base(t)}"

    /** The other leg of this trip's round trip, if both rows are in the list. */
    fun partner(trip: Trip, all: List<Trip>): Trip? {
        val k = key(trip) ?: return null
        val wantB = !isLegB(trip)
        return all.firstOrNull { it.id != trip.id && key(it) == k && isLegB(it) == wantB }
    }

    /**
     * Leg B waits behind leg A: it is not offered until leg A is finished, and its pickup is leg A's drop-off
     * when the backend left it empty.
     */
    fun waitsForOutbound(trip: Trip, all: List<Trip>): Boolean {
        if (!isLegB(trip)) return false
        val a = partner(trip, all) ?: return false
        return a.tripStatus?.isFinal != true
    }

    /** Fills a leg B pickup from leg A's drop-off (the previous drop-off becomes the new pickup). */
    fun withLinkedAddresses(trips: List<Trip>): List<Trip> = trips.map { t ->
        if (!isLegB(t) || t.pickUpAddress?.singleLine?.isNotBlank() == true) t
        else partner(t, trips)?.dropOffAddress?.let { t.copy(pickUpAddress = it) } ?: t
    }

    /** A round trip's third stop: where the passenger is taken back to (leg B's drop-off, else the pickup address). */
    fun returnDrop(trip: Trip, all: List<Trip>): TripAddress? {
        if (!trip.isRoundTrip || isLegB(trip)) return null
        return partner(trip, all)?.dropOffAddress ?: trip.pickUpAddress
    }
}
