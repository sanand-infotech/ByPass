package com.urbroute.captain.api

import com.urbroute.captain.data.api.ApiEndpoints
import com.urbroute.captain.data.api.PortalApiException
import com.urbroute.captain.data.payments.SettlementBackend
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PortalApiTest {
    @Test
    fun endpointsMatchExpectedPaths() {
        assertEquals("/api/v1/me", ApiEndpoints.me)
        assertEquals("/api/v1/trips", ApiEndpoints.trips)
        assertEquals("/api/v1/trips/42", ApiEndpoints.trip(42))
        assertEquals("/api/v1/trips/42/claim", ApiEndpoints.tripClaim(42))
        assertEquals("/api/v1/trips/42/cancel", ApiEndpoints.tripCancel(42))
        assertEquals("/api/v1/drivers/7", ApiEndpoints.driver(7))
        assertEquals("/api/v1/drivers/runs", ApiEndpoints.driverRuns)
        assertEquals("/api/v1/track-record/99", ApiEndpoints.trackRecord(99))
        assertEquals("/api/v1/support/tickets/5/messages", ApiEndpoints.supportTicketMessages(5))
    }

    @Test
    fun apiExceptionFlagsWork() {
        assertTrue(PortalApiException(401, "invalid_supabase_token", "expired").isAuthFailure)
        assertTrue(PortalApiException(401, "missing_supabase_token", "missing").isAuthFailure)
        assertFalse(PortalApiException(401, "invalid_api_key", "bad key").isAuthFailure)
        assertTrue(PortalApiException(501, "not_enabled", "off").isNotEnabled)
        assertTrue(SettlementBackend.isMissingTable(PortalApiException(501, "not_enabled", "off")))
        assertTrue(SettlementBackend.isUniqueViolation(PortalApiException(409, "already_requested", "dup")))
    }
}
