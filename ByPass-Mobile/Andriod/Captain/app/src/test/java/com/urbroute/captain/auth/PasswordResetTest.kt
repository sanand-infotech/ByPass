package com.urbroute.captain.auth

import com.urbroute.captain.data.PasswordReset
import com.urbroute.captain.data.api.ApiEndpoints
import com.urbroute.captain.data.api.PortalApiException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PasswordResetTest {
    @Test
    fun endpointPath() {
        assertEquals("/api/v1/drivers/password-reset", ApiEndpoints.driverPasswordReset)
    }

    @Test
    fun emailIsNormalisedAndChecked() {
        assertEquals("driver@example.com", PasswordReset.normalizeEmail("  Driver@Example.COM "))
        assertTrue(PasswordReset.isValidEmail(" driver@example.com "))
        assertFalse(PasswordReset.isValidEmail("driver@"))
        assertFalse(PasswordReset.isValidEmail("not an email"))
        assertFalse(PasswordReset.isValidEmail(""))
    }

    @Test
    fun codeKeepsDigitsOnly() {
        assertEquals("123456", PasswordReset.cleanCode("123 456"))
        assertEquals("123456", PasswordReset.cleanCode("12-34-56"))
        assertTrue(PasswordReset.isValidCode("123456"))
        assertTrue(PasswordReset.isValidCode("1234567890"))
        assertFalse(PasswordReset.isValidCode("12345"))
        assertEquals(10, PasswordReset.cleanCode("123456789012").length)
    }

    @Test
    fun newPasswordRules() {
        assertNull(PasswordReset.passwordProblem("new-pass-1", "new-pass-1"))
        assertEquals("Use at least 6 characters.", PasswordReset.passwordProblem("abc", "abc"))
        assertEquals("Use 30 characters or fewer.", PasswordReset.passwordProblem("x".repeat(31), "x".repeat(31)))
        assertEquals("The passwords don't match.", PasswordReset.passwordProblem("new-pass-1", "new-pass-2"))
    }

    @Test
    fun sendErrorsForTheDriver() {
        assertTrue(PasswordReset.sendErrorMessage(PortalApiException(404, "no_account", "x")).contains("no driver account"))
        assertTrue(PasswordReset.sendErrorMessage(PortalApiException(429, "rate_limited", "x")).contains("Wait a minute"))
        assertTrue(PasswordReset.sendErrorMessage(RuntimeException("offline")).contains("No internet"))
        assertTrue(PasswordReset.sendErrorMessage(PortalApiException(502, "failed", "x")).contains("couldn't send"))
    }

    @Test
    fun verifyAndUpdateErrors() {
        assertTrue(PasswordReset.verifyErrorMessage(RuntimeException("Token has expired or is invalid")).contains("isn't right"))
        assertTrue(PasswordReset.verifyErrorMessage(RuntimeException("Unable to resolve host")).contains("No internet"))
        assertTrue(PasswordReset.updateErrorMessage(RuntimeException("New password should be different from the old password.")).contains("different"))
        assertTrue(PasswordReset.updateErrorMessage(RuntimeException("boom")).contains("couldn't save"))
    }
}
