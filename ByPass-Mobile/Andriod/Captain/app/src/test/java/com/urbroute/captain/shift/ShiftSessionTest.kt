package com.urbroute.captain.shift

import com.urbroute.captain.data.PullDraft
import com.urbroute.captain.data.PullEvent
import com.urbroute.captain.data.PullType
import com.urbroute.captain.data.pullUniqueIdentifier
import com.urbroute.captain.ui.state.ShiftViewModel
import com.urbroute.captain.ui.state.ShiftViewModel.Status
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

/**
 * Shift sessions: several pull-out / pull-in cycles a day (Go online / Go offline), overnight shifts,
 * and the break status the online bar is kept in step with. Mirrors iOS ShiftSessionTests.
 */
class ShiftSessionTest {
    private val zone: ZoneId = ZoneId.of("America/Los_Angeles")
    private val today = LocalDate.of(2026, 12, 7)

    private fun event(id: Long, type: PullType, time: Instant, odometer: Int? = null) =
        PullEvent(id, type, time, odometer?.toString(), null, null)

    private fun at(day: LocalDate, hour: Int, minute: Int = 0): Instant =
        day.atTime(hour, minute).atZone(zone).toInstant()

    @Test
    fun twoCyclesOneDayAddUpWithoutTheBreak() {
        val day = today.minusDays(3)
        val days = ShiftViewModel.group(
            listOf(
                event(1, PullType.PullOut, at(day, 7), 1000),
                event(2, PullType.PullIn, at(day, 11), 1040),
                event(3, PullType.PullOut, at(day, 12), 1040),
                event(4, PullType.PullIn, at(day, 16), 1100),
            ),
            zone,
        )
        assertEquals(1, days.size)
        val d = days[0]
        assertEquals(2, d.sessions.size)
        assertEquals(Duration.ofHours(8), d.duration)
        assertEquals(100.0, d.miles!!, 0.0)
        assertEquals(listOf(Duration.ofHours(1)), d.breaks)
        assertEquals(1L, d.pullOut?.id)
        assertEquals(4L, d.pullIn?.id)
        assertFalse(d.isOpen)
    }

    @Test
    fun overnightShiftStaysOnTheDayItStarted() {
        val days = ShiftViewModel.group(
            listOf(
                event(1, PullType.PullOut, at(today.minusDays(1), 22)),
                event(2, PullType.PullIn, at(today, 3)),
            ),
            zone,
        )
        assertEquals(1, days.size)
        assertEquals(today.minusDays(1), days[0].date)
        assertEquals(Duration.ofHours(5), days[0].duration)
    }

    @Test
    fun pullInWithoutPullOutIsKeptAlone() {
        val sessions = ShiftViewModel.sessions(listOf(event(1, PullType.PullIn, at(today, 9))))
        assertEquals(1, sessions.size)
        assertNull(sessions[0].pullOut)
        assertNull(sessions[0].duration)
    }

    @Test
    fun pullInAfterMoreThan20HoursDoesNotCloseTheShift() {
        val sessions = ShiftViewModel.sessions(
            listOf(event(1, PullType.PullOut, at(today.minusDays(1), 6)), event(2, PullType.PullIn, at(today, 6))),
        )
        assertEquals(2, sessions.size)
        assertEquals(1L, sessions[0].pullOut?.id)
        assertNull(sessions[0].pullIn)
        assertNull(sessions[1].pullOut)
        assertEquals(2L, sessions[1].pullIn?.id)
    }

    @Test
    fun pullOutAfterPullOutLeavesTheFirstOpen() {
        val sessions = ShiftViewModel.sessions(
            listOf(
                event(1, PullType.PullOut, at(today, 7)),
                event(2, PullType.PullOut, at(today, 9)),
                event(3, PullType.PullIn, at(today, 12)),
            ),
        )
        assertEquals(2, sessions.size)
        assertNull(sessions[0].pullIn)
        assertEquals(2L, sessions[1].pullOut?.id)
        assertEquals(3L, sessions[1].pullIn?.id)
        val day = ShiftViewModel.group(listOf(event(1, PullType.PullOut, at(today, 7))), zone).single()
        assertTrue(day.isOpen)
    }

    @Test
    fun openPullOutIsOnShift() {
        val out = at(today, 8)
        val events = listOf(event(1, PullType.PullOut, out))
        assertEquals(Status.OnShift(out), ShiftViewModel.status(events, at(today, 10), zone))
        assertEquals(1L, ShiftViewModel.openPullOut(events, at(today, 10))?.id)
    }

    @Test
    fun overnightOpenShiftIsStillOnShiftAfterMidnight() {
        val out = at(today.minusDays(1), 22)
        val events = listOf(event(1, PullType.PullOut, out))
        assertEquals(Status.OnShift(out), ShiftViewModel.status(events, at(today, 2), zone))
    }

    @Test
    fun forgottenPullInIsNotOnShift() {
        val events = listOf(event(1, PullType.PullOut, at(today.minusDays(2), 8)))
        val now = at(today, 10)
        assertNull(ShiftViewModel.openPullOut(events, now))
        assertEquals(Status.OffShift, ShiftViewModel.status(events, now, zone))
    }

    @Test
    fun pullInTodayIsABreak() {
        val events = listOf(
            event(2, PullType.PullIn, at(today, 11)),
            event(1, PullType.PullOut, at(today, 7)),
            event(3, PullType.PullOut, at(today, 12)),
            event(4, PullType.PullIn, at(today, 14)),
        )
        assertEquals(Status.OnBreak(at(today, 14), Duration.ofHours(6)), ShiftViewModel.status(events, at(today, 15), zone))
    }

    @Test
    fun yesterdaysClosedShiftIsOffShiftToday() {
        val events = listOf(
            event(1, PullType.PullOut, at(today.minusDays(1), 7)),
            event(2, PullType.PullIn, at(today.minusDays(1), 15)),
        )
        assertEquals(Status.OffShift, ShiftViewModel.status(events, at(today, 9), zone))
    }

    @Test
    fun noPullsIsOffShift() {
        assertEquals(Status.OffShift, ShiftViewModel.status(emptyList(), at(today, 9), zone))
    }

    @Test
    fun firstPullOfTheDayKeepsTheFlutterKey() {
        val events = listOf(event(1, PullType.PullOut, at(today, 7)))
        assertNull(ShiftViewModel.uniqueSuffix(events, PullType.PullIn, at(today, 11), zone))
        assertNull(ShiftViewModel.uniqueSuffix(events, PullType.PullOut, at(today.plusDays(1), 7), zone))
        val later = today.atTime(12, 5, 9).atZone(zone).toInstant()
        assertEquals("120509", ShiftViewModel.uniqueSuffix(events, PullType.PullOut, later, zone))
    }

    @Test
    fun uniqueIdentifierIsUnpaddedAndSuffixedLater() {
        val time = LocalDate.of(2026, 3, 4).atTime(9, 5, 1).atZone(zone).toInstant()
        val first = PullDraft(PullType.PullOut, time, "1000", null, null)
        assertEquals("42_2026_3_4_out", pullUniqueIdentifier(42, first, zone))
        assertEquals("42_2026_3_4_in_090501", pullUniqueIdentifier(42, first.copy(type = PullType.PullIn, uniqueSuffix = "090501"), zone))
    }

    @Test
    fun dayTotalsAreNullWithoutClosedShifts() {
        val day = ShiftViewModel.group(listOf(event(1, PullType.PullOut, at(today, 7), 1000)), zone).single()
        assertNull(day.duration)
        assertNull(day.miles)
        assertTrue(day.breaks.isEmpty())
    }
}
