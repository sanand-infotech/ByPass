package com.sanand.bypass.location

import com.sanand.bypass.data.model.TripAddress
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class DirectionsTest {
    private val clinic = TripAddress("1450 Market St Apt #4B", "San Francisco", "CA", "94103")

    @Test fun addressWithStreetWinsOverStoredCoordinate() {
        // A US address that an old geocoder put in India: the address must win.
        assertEquals(
            "1450 Market St Apt #4B, San Francisco, CA, 94103",
            Directions.destination(clinic, "28.6139,77.2090"),
        )
    }

    @Test fun suiteAndSpecialCharactersAreEncoded() {
        val address = TripAddress("12 Oak & Pine Ave, Suite #200", "St. Louis", "MO", "63101")
        val destination = Directions.destination(address, null)!!
        val uris = Directions.uris(destination)
        val q = "12%20Oak%20%26%20Pine%20Ave%2C%20Suite%20%23200%2C%20St.%20Louis%2C%20MO%2C%2063101"
        assertEquals("google.navigation:q=$q&mode=d", uris[0])
        assertEquals("geo:0,0?q=$q", uris[1])
        assertEquals("https://www.google.com/maps/dir/?api=1&destination=$q&travelmode=driving", uris[2])
    }

    @Test fun missingStreetUsesCoordinate() {
        val noStreet = TripAddress(null, "Oakland", "CA", "94607")
        assertEquals("37.8044,-122.2712", Directions.destination(noStreet, " 37.8044 , -122.2712 "))
        assertEquals("37.8044,-122.2712", Directions.destination(null, "37.8044,-122.2712"))
        assertEquals("37.8044,-122.2712", Directions.destination(TripAddress("null", " ", null, null), "37.8044,-122.2712"))
    }

    @Test fun zeroEmptyOrInvalidCoordinatesFallBackToAddressText() {
        val noStreet = TripAddress("", "Oakland", "CA", "94607")
        for (bad in listOf("0,0", "0.0,0.0", "", "0.0", "abc,def", "-122.2712,37.8044", "95,10", null)) {
            assertEquals(bad.toString(), "Oakland, CA, 94607", Directions.destination(noStreet, bad))
        }
        assertEquals(clinic.singleLine, Directions.destination(clinic, "0,0"))
        assertEquals(clinic.singleLine, Directions.destination(clinic, ""))
    }

    @Test fun nameIsTheLastResort() {
        assertEquals("Kaiser Clinic", Directions.destination(null, "0,0", "Kaiser Clinic"))
        assertNull(Directions.destination(null, null, " "))
        assertNull(Directions.destination(TripAddress(null, null, null, null), "0,0"))
    }

    @Test fun coordinateLinks() {
        assertEquals("google.navigation:q=37.8044%2C-122.2712&mode=d", Directions.uris("37.8044,-122.2712")[0])
    }

    @Test fun encodesUnicodeAsUtf8() {
        assertEquals("Caf%C3%A9%20Ave", Directions.encode("Café Ave"))
        assertEquals("a%2Bb", Directions.encode("a+b"))
    }
}
