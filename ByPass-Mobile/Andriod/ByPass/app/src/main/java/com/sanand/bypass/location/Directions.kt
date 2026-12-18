package com.sanand.bypass.location

import com.sanand.bypass.data.model.TripAddress

/**
 * Builds the links that hand a trip stop to an external maps app for turn-by-turn directions.
 *
 * The address text wins over the stored coordinate: many trips carry coordinates from an earlier
 * geocoder that were wrong (US addresses placed in India), "0,0" or empty, while the address the
 * office typed is always what the driver needs. Coordinates are used only when the stop has no street.
 * Pure Kotlin (no android.net.Uri) so it can be unit tested on the JVM. Port of iOS `Directions`.
 */
object Directions {

    /**
     * What to navigate to: "street, city, state, zip" when the stop has a street; otherwise a valid
     * stored "lat,lon"; otherwise whatever part of the address there is; otherwise [fallbackName]
     * (e.g. the destination's name). Null when there is nothing to navigate to.
     */
    fun destination(address: TripAddress?, latLon: String?, fallbackName: String? = null): String? {
        val line = address?.singleLine?.takeIf { it.isNotBlank() }
        val street = address?.street?.trim()?.takeIf { it.isNotEmpty() && it.lowercase() != "null" }
        if (street != null && line != null) return line
        coordinate(latLon)?.let { return it }
        return line ?: fallbackName?.trim()?.takeIf { it.isNotEmpty() && it.lowercase() != "null" }
    }

    /**
     * A stored "lat,lon" as "lat,lon" text, or null when it is empty, "0,0", not two numbers, or
     * out of range (which also catches a "lon,lat" pair for US longitudes, |lon| > 90).
     */
    fun coordinate(latLon: String?): String? {
        val parts = latLon?.split(",") ?: return null
        if (parts.size != 2) return null
        val lat = parts[0].trim().toDoubleOrNull() ?: return null
        val lon = parts[1].trim().toDoubleOrNull() ?: return null
        if (lat == 0.0 && lon == 0.0) return null
        if (lat !in -90.0..90.0 || lon !in -180.0..180.0) return null
        return "${parts[0].trim()},${parts[1].trim()}"
    }

    /**
     * Links to try in order: Google Maps turn-by-turn, then any maps app (Waze, OsmAnd, … via the
     * standard `geo:` intent and the system chooser), then Google Maps on the web.
     */
    fun uris(destination: String): List<String> {
        val q = encode(destination)
        return listOf(
            "google.navigation:q=$q&mode=d",
            "geo:0,0?q=$q",
            "https://www.google.com/maps/dir/?api=1&destination=$q&travelmode=driving",
        )
    }

    /** Percent-encodes everything but RFC 3986 unreserved characters (UTF-8; spaces become %20). */
    fun encode(text: String): String {
        val out = StringBuilder()
        for (byte in text.toByteArray(Charsets.UTF_8)) {
            val c = byte.toInt() and 0xFF
            val ch = c.toChar()
            if (ch in 'A'..'Z' || ch in 'a'..'z' || ch in '0'..'9' || ch == '-' || ch == '.' || ch == '_' || ch == '~') {
                out.append(ch)
            } else {
                out.append('%').append("0123456789ABCDEF"[c shr 4]).append("0123456789ABCDEF"[c and 0xF])
            }
        }
        return out.toString()
    }
}
