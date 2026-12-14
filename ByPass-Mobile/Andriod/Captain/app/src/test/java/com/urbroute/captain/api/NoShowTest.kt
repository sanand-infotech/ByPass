package com.urbroute.captain.api

import com.urbroute.captain.data.api.ApiEndpoints
import com.urbroute.captain.data.api.NoShowResult
import com.urbroute.captain.data.api.PortalApiException
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class NoShowTest {
    @Test
    fun endpointPath() {
        assertEquals("/api/v1/trips/42/no-show", ApiEndpoints.tripNoShow(42))
    }

    @Test
    fun readsWhetherTheReturnLegWasCancelled() {
        val cancelled = Json.parseToJsonElement("""{"tripId":42,"tripStatus":"cancelled","noShow":true,"returnCancelled":true}""")
        val kept = Json.parseToJsonElement("""{"tripId":42,"tripStatus":"cancelled","noShow":true,"returnCancelled":false}""")
        assertTrue(NoShowResult.returnCancelled(cancelled))
        assertFalse(NoShowResult.returnCancelled(kept))
        assertFalse(NoShowResult.returnCancelled(null))
        assertFalse(NoShowResult.returnCancelled(Json.parseToJsonElement("""{"tripId":42}""")))
    }

    @Test
    fun errorMessagesForTheDriver() {
        val alreadyDone = NoShowResult.errorMessage(PortalApiException(409, "invalid_state", "This trip is already cancelled."))
        assertTrue(alreadyDone.contains("already cancelled or completed"))
        assertTrue(NoShowResult.errorMessage(PortalApiException(403, "forbidden", "x")).contains("no longer assigned"))
        assertTrue(NoShowResult.errorMessage(PortalApiException(404, "not_found", "x")).contains("could not be found"))
        assertTrue(NoShowResult.errorMessage(RuntimeException("offline")).contains("Check your connection"))
        assertTrue(NoShowResult.errorMessage(PortalApiException(500, null, "boom")).contains("Check your connection"))
    }
}
