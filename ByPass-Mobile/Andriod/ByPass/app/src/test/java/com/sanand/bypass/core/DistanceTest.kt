package com.sanand.bypass.core

import org.junit.Assert.assertEquals
import org.junit.Test

class DistanceTest {
    @Test
    fun `miles are shown as kilometres`() {
        assertEquals("16.1 km", Distance.text(10.0))
        assertEquals("1.61 km", Distance.text(1.0, decimals = 2))
        assertEquals("0.0 km", Distance.text(0.0))
    }

    @Test
    fun `unknown distance is a dash`() {
        assertEquals("—", Distance.text(null))
    }

    @Test
    fun `conversion factor`() {
        assertEquals(160.9344, Distance.km(100.0), 1e-9)
    }
}
