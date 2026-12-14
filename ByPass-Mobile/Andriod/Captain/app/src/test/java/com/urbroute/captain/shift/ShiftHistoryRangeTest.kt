package com.urbroute.captain.shift

import com.urbroute.captain.data.PullDraft
import com.urbroute.captain.data.PullEvent
import com.urbroute.captain.data.PullType
import com.urbroute.captain.data.ShiftBackend
import com.urbroute.captain.ui.state.ShiftViewModel
import com.urbroute.captain.ui.state.ShiftViewModel.HistoryRange
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

/** Shift history date filter: range intervals and when a range is filtered locally or fetched (iOS parity). */
class ShiftHistoryRangeTest {
    private val today = LocalDate.of(2026, 12, 7)
    private val zone = ZoneId.systemDefault()

    @Test
    fun recentHasNoInterval() {
        assertNull(HistoryRange.Recent.interval(today))
    }

    @Test
    fun lastDaysIncludesToday() {
        val i = HistoryRange.LastDays(7).interval(today)!!
        assertEquals(LocalDate.of(2026, 12, 1), i.start)
        assertEquals(LocalDate.of(2026, 12, 8), i.end)
        assertEquals(7L, i.dayCount)
        assertEquals(30L, HistoryRange.LastDays(30).interval(today)!!.dayCount)
    }

    @Test
    fun thisMonthStartsOnTheFirstAndEndsTomorrow() {
        val i = HistoryRange.ThisMonth.interval(today)!!
        assertEquals(LocalDate.of(2026, 12, 1), i.start)
        assertEquals(LocalDate.of(2026, 12, 8), i.end)
    }

    @Test
    fun customIncludesBothEndsInEitherOrder() {
        val a = LocalDate.of(2026, 10, 28)
        val b = LocalDate.of(2026, 11, 4)
        val i = HistoryRange.Custom(b, a).interval(today)!!
        assertEquals(a, i.start)
        assertEquals(LocalDate.of(2026, 11, 5), i.end)
        assertEquals(8L, i.dayCount)

        val day = HistoryRange.Custom(a, a).interval(today)!!
        assertEquals(1L, day.dayCount)
        assertTrue(a.atTime(23, 59).atZone(zone).toInstant() in day)
        assertFalse(a.plusDays(1).atStartOfDay(zone).toInstant() in day)
        assertTrue(a.atStartOfDay(zone).toInstant() in day)
    }

    @Test
    fun titles() {
        assertEquals("Recent", HistoryRange.Recent.title)
        assertEquals("Last 7 days", HistoryRange.LastDays(7).title)
        assertEquals("This month", HistoryRange.ThisMonth.title)
        val a = LocalDate.of(2026, 11, 3)
        assertTrue(HistoryRange.Custom(a, a.plusDays(6)).title.contains("–"))
        assertFalse(HistoryRange.Custom(a, a).title.contains("–"))
    }

    @Test
    fun loadedFromCoversEverythingWhenTheListIsShort() {
        assertNull(ShiftViewModel.loadedFrom(false, emptyList()))
        assertEquals(Instant.MIN, ShiftViewModel.loadedFrom(true, events(days = 10)))
        val full = events(days = ShiftViewModel.RECENT_LIMIT / 2)
        assertEquals(full.minOf { it.time }, ShiftViewModel.loadedFrom(true, full))
    }

    @Test
    fun needsFetchOnlyBeyondWhatIsLoaded() {
        val loadedFrom = Instant.parse("2026-11-01T00:00:00Z")
        assertTrue(ShiftViewModel.needsFetch(Instant.parse("2026-10-31T00:00:00Z"), loadedFrom))
        assertFalse(ShiftViewModel.needsFetch(Instant.parse("2026-11-02T00:00:00Z"), loadedFrom))
        assertFalse(ShiftViewModel.needsFetch(Instant.parse("2000-01-01T00:00:00Z"), Instant.MIN))
        assertTrue(ShiftViewModel.needsFetch(Instant.parse("2026-11-02T00:00:00Z"), null))
    }

    @Test
    fun shortHistoryFiltersLocallyWithoutFetching() = runBlocking {
        val backend = FakeBackend(events(days = 20))
        val model = ShiftViewModel(backend, CoroutineScope(Dispatchers.Unconfined))
        model.load()
        model.select(HistoryRange.LastDays(7))
        assertEquals(0, backend.rangeCalls)
        assertFalse(model.isLoadingRange)
        // Seed has one shift per day for the 20 days before today: 6 fall in the last 7 days.
        assertEquals(6, model.historyDays.size)
        assertEquals(6, model.rangeShifts)
        assertEquals(6 * 9.0, model.rangeHours, 0.001)
        assertEquals(6 * 80.0, model.rangeMiles!!, 0.001)
    }

    @Test
    fun fullHistoryFetchesOlderRange() = runBlocking {
        val backend = FakeBackend(events(days = 200))
        val model = ShiftViewModel(backend, CoroutineScope(Dispatchers.Unconfined))
        model.load()
        assertEquals(ShiftViewModel.RECENT_LIMIT, model.events.size)

        // Inside the recent 60 days: local.
        model.select(HistoryRange.LastDays(30))
        assertEquals(0, backend.rangeCalls)

        // 100 days ago is past the loaded 60: fetched.
        val old = LocalDate.now().minusDays(100)
        model.select(HistoryRange.Custom(old, old.plusDays(2)))
        assertEquals(1, backend.rangeCalls)
        assertFalse(model.isLoadingRange)
        assertEquals(3, model.historyDays.size)
        assertEquals(old.plusDays(2), model.historyDays.first().date)

        // Back to recent clears the fetched events.
        model.select(HistoryRange.Recent)
        assertNull(model.rangeEvents)
        assertEquals(60, model.historyDays.size)
    }

    @Test
    fun fetchErrorIsShownAndEmptyRangeIsEmpty() = runBlocking {
        val backend = FakeBackend(events(days = 200), failRange = true)
        val model = ShiftViewModel(backend, CoroutineScope(Dispatchers.Unconfined))
        model.load()
        val old = LocalDate.now().minusDays(150)
        model.select(HistoryRange.Custom(old, old))
        assertTrue(model.rangeError != null)
        assertFalse(model.isLoadingRange)

        val empty = FakeBackend(events(days = 5))
        val m2 = ShiftViewModel(empty, CoroutineScope(Dispatchers.Unconfined))
        m2.load()
        val far = LocalDate.now().minusDays(40)
        m2.select(HistoryRange.Custom(far, far.plusDays(3)))
        assertEquals(0, empty.rangeCalls)
        assertTrue(m2.historyDays.isEmpty())
        assertNull(m2.rangeMiles)
    }

    /** One 07:00–16:00 shift with 80 odometer miles on each of the [days] days before today, newest first. */
    private fun events(days: Int): List<PullEvent> = (1..days).flatMap { ago ->
        val date = LocalDate.now().minusDays(ago.toLong())
        val start = 10_000 + ago * 100
        listOf(
            PullEvent(ago * 2L + 1, PullType.PullIn, date.atTime(16, 0).atZone(zone).toInstant(), "${start + 80}", null, null),
            PullEvent(ago * 2L, PullType.PullOut, date.atTime(7, 0).atZone(zone).toInstant(), "$start", null, null),
        )
    }

    private class FakeBackend(private val all: List<PullEvent>, private val failRange: Boolean = false) : ShiftBackend {
        var rangeCalls = 0

        override suspend fun history(limit: Int) = all.sortedByDescending { it.time }.take(limit)

        override suspend fun history(start: Instant, end: Instant, limit: Int): List<PullEvent> {
            rangeCalls++
            if (failRange) error("offline")
            return all.filter { it.time >= start && it.time < end }.sortedByDescending { it.time }.take(limit)
        }

        override suspend fun record(draft: PullDraft) = error("not used")
    }
}
