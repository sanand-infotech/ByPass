package com.urbroute.captain.documents

import com.urbroute.captain.data.SetupGate
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SetupGateTest {
    @Test
    fun runsOnlyOnFirstSignInWhenSomethingIsMissing() {
        assertTrue(SetupGate.shouldRun(alreadyShown = false, documentsKnown = true, hasMissing = true))
        assertFalse(SetupGate.shouldRun(alreadyShown = true, documentsKnown = true, hasMissing = true))
        assertFalse(SetupGate.shouldRun(alreadyShown = false, documentsKnown = true, hasMissing = false))
    }

    @Test
    fun failedDocumentLoadNeverStartsSetup() {
        assertFalse(SetupGate.shouldRun(alreadyShown = false, documentsKnown = false, hasMissing = true))
    }

    @Test
    fun demoAndLiveDriversHaveSeparateKeys() {
        assertEquals("live-42", SetupGate.sessionKey(42, sample = false))
        assertEquals("sample-42", SetupGate.sessionKey(42, sample = true))
    }
}
