package com.urbroute.captain.auth

import com.urbroute.captain.data.SocialSignIn
import com.urbroute.captain.data.SocialSignIn.Provider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SocialSignInTest {
    @Test
    fun nonceHashIsSha256Hex() {
        // FIPS 180-2 test vector.
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", SocialSignIn.hash("abc"))
    }

    @Test
    fun noncesAreRandomHex() {
        val a = SocialSignIn.newNonce()
        val b = SocialSignIn.newNonce()
        assertEquals(64, a.length)
        assertTrue(a.all { it in "0123456789abcdef" })
        assertNotEquals(a, b)
    }

    private class GetCredentialCancellationException : Exception("activity is cancelled by the user.")
    private class NoCredentialException : Exception("No credentials available")

    @Test
    fun closingTheSheetSaysNothing() {
        assertNull(SocialSignIn.failureMessage(Provider.Google, GetCredentialCancellationException()))
        assertNull(SocialSignIn.failureMessage(Provider.Apple, IllegalStateException("access_denied")))
    }

    @Test
    fun failuresAreExplained() {
        assertTrue(SocialSignIn.failureMessage(Provider.Google, NoCredentialException())!!.startsWith("No Google account"))
        assertEquals(
            "No internet connection. Please try again.",
            SocialSignIn.failureMessage(Provider.Google, RuntimeException("Unable to resolve host \"example.supabase.co\"")),
        )
        assertEquals(
            "Apple sign-in isn't available yet. Sign in with your email and password.",
            SocialSignIn.failureMessage(Provider.Apple, RuntimeException("Unsupported provider: provider is not enabled")),
        )
        assertEquals(
            "Google sign-in didn't work. Please try again, or sign in with email.",
            SocialSignIn.failureMessage(Provider.Google, RuntimeException("boom")),
        )
    }

    @Test
    fun unlinkedAccountNamesTheProvider() {
        assertTrue(SocialSignIn.notLinkedMessage(Provider.Apple).startsWith("This Apple account isn't linked to a driver."))
    }
}
