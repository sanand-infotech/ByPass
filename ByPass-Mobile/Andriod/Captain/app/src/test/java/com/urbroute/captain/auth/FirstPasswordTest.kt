package com.urbroute.captain.auth

import com.urbroute.captain.data.FirstPassword
import com.urbroute.captain.data.api.PortalApiException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class FirstPasswordTest {
    @Test fun acceptsAGoodPassword() {
        assertNull(FirstPassword.problem("Captain2026", "Captain2026"))
    }

    @Test fun rejectsWeakOrPaddedPasswords() {
        assertNotNull(FirstPassword.problem("abc12", "abc12"))
        assertNotNull(FirstPassword.problem("abcdefghij", "abcdefghij"))
        assertNotNull(FirstPassword.problem("1234567890", "1234567890"))
        assertNotNull(FirstPassword.problem(" Captain2026", " Captain2026"))
        assertNotNull(FirstPassword.problem("a1" + "x".repeat(71), "a1" + "x".repeat(71)))
    }

    @Test fun rejectsMismatchAndReuse() {
        assertEquals("The passwords don't match.", FirstPassword.problem("Captain2026", "Captain2027"))
        assertNotNull(FirstPassword.problem("Temp12345", "Temp12345", temporary = "Temp12345"))
    }

    @Test fun checklistTicksAsRulesAreMet() {
        assertEquals(listOf(false, false, false), FirstPassword.rules("").map { it.met })
        assertEquals(listOf(true, true, true), FirstPassword.rules("Captain2026").map { it.met })
    }

    @Test fun showsPortalPolicyMessagesOnly() {
        assertEquals("Too short", FirstPassword.saveErrorMessage(PortalApiException(400, "weak_password", "Too short")))
        assertEquals(
            "We couldn't save your password. Please try again.",
            FirstPassword.saveErrorMessage(PortalApiException(500, "update_failed", "boom")),
        )
    }
}
