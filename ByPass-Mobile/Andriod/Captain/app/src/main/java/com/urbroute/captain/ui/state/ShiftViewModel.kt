package com.urbroute.captain.ui.state

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.urbroute.captain.data.PullDraft
import com.urbroute.captain.data.PullEvent
import com.urbroute.captain.data.PullType
import com.urbroute.captain.data.ShiftBackend
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.Locale

/** Today's shift (pull-out / pull-in cycles) and past shifts. Port of iOS ShiftViewModel. */
class ShiftViewModel(
    private val backend: ShiftBackend,
    /** Where range fetches run. Tests pass their own. */
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate),
) {
    sealed interface Status {
        /** No pull today and no open shift. */
        data object OffShift : Status
        /** Pulled out and not pulled in yet (may have started yesterday, for overnight shifts). */
        data class OnShift(val since: Instant) : Status
        /** Pulled in earlier today: on a break until the next pull-out. [worked] is today's time on shift. */
        data class OnBreak(val since: Instant, val worked: Duration) : Status
    }

    sealed interface LoadState {
        data object Idle : LoadState
        data object Loading : LoadState
        data object Loaded : LoadState
        data class Failed(val message: String) : LoadState
    }

    var events by mutableStateOf<List<PullEvent>>(emptyList())
        private set
    var loadState by mutableStateOf<LoadState>(LoadState.Idle)
        private set

    /** One pull-out and the pull-in that closed it. Either end can be missing in old or partial data. */
    data class Session(val pullOut: PullEvent?, val pullIn: PullEvent?) {
        val id: String get() = "${pullOut?.id ?: 0}-${pullIn?.id ?: 0}"
        val start: Instant get() = pullOut?.time ?: pullIn?.time ?: Instant.MIN

        val duration: Duration?
            get() {
                val out = pullOut?.time ?: return null
                val back = pullIn?.time ?: return null
                return if (back > out) Duration.between(out, back) else null
            }

        val miles: Double?
            get() {
                val start = pullOut?.odometerValue ?: return null
                val end = pullIn?.odometerValue ?: return null
                return if (end >= start) end - start else null
            }
    }

    /** The pull-out of the shift in progress, if any (it may be from yesterday for an overnight shift). */
    val openPullOut: PullEvent? get() = openPullOut(events, Instant.now())

    /** The latest pull-in, for checking the next pull-out's odometer reading. */
    val lastPullIn: PullEvent? get() = events.filter { it.pullType == PullType.PullIn }.maxByOrNull { it.time }

    val status: Status get() = status(events, Instant.now())

    val isOnShift: Boolean get() = status is Status.OnShift

    /** The action the driver can take next. */
    val nextAction: PullType get() = if (isOnShift) PullType.PullIn else PullType.PullOut

    /**
     * The key suffix for a new pull: null for the first of its type that day (the Flutter key), otherwise the
     * time (`HHmmss`), so several online/offline cycles a day are kept instead of overwriting each other.
     */
    fun uniqueSuffix(type: PullType, time: Instant): String? = uniqueSuffix(events, type, time)

    /**
     * One row per day, newest day first. A day holds every shift that started on it (several when the driver
     * took breaks); a shift that runs past midnight stays on the day it started.
     */
    data class Day(val date: LocalDate, /** Oldest first. */ val sessions: List<Session>) {
        /** First pull-out and last pull-in of the day. */
        val pullOut: PullEvent? get() = sessions.firstOrNull()?.pullOut
        val pullIn: PullEvent? get() = sessions.lastOrNull()?.pullIn

        /** Time on shift, breaks excluded. Null until at least one shift is closed. */
        val duration: Duration?
            get() = sessions.mapNotNull { it.duration }.takeIf { it.isNotEmpty() }?.reduce(Duration::plus)

        /** Odometer miles over the day's shifts, when the readings make sense. */
        val miles: Double?
            get() = sessions.mapNotNull { it.miles }.takeIf { it.isNotEmpty() }?.sum()

        /** The last shift has no pull-in yet. */
        val isOpen: Boolean get() = sessions.lastOrNull()?.let { it.pullOut != null && it.pullIn == null } ?: false

        /** Breaks between shifts on this day. */
        val breaks: List<Duration>
            get() = sessions.zipWithNext().mapNotNull { (previous, next) -> breakBetween(previous, next) }

        companion object {
            /** Time from one shift's pull-in to the next shift's pull-out, when both are known. */
            fun breakBetween(previous: Session, next: Session): Duration? {
                val back = previous.pullIn?.time ?: return null
                val out = next.pullOut?.time ?: return null
                return if (out > back) Duration.between(back, out) else null
            }
        }
    }

    val days: List<Day> get() = group(events)

    private val weekStart: LocalDate get() = LocalDate.now().minusDays(6)

    /** Hours on shift over the last 7 days. */
    val weekHours: Double
        get() = days.filter { it.date >= weekStart }.mapNotNull { it.duration?.seconds }.sum() / 3600.0

    val weekShifts: Int get() = days.count { it.date >= weekStart && it.pullOut != null }

    // Date filter

    /** Which shifts the history screen shows. Recent (newest first) is the default. */
    sealed interface HistoryRange {
        data object Recent : HistoryRange
        /** The last [n] days, today included. */
        data class LastDays(val n: Int) : HistoryRange
        data object ThisMonth : HistoryRange
        /** One day or a span of days, both ends included, in either order. */
        data class Custom(val start: LocalDate, val end: LocalDate) : HistoryRange

        /** Days `start <= day < end`, or null for [Recent]. */
        fun interval(today: LocalDate = LocalDate.now()): ClosedOpenDays? = when (this) {
            Recent -> null
            is LastDays -> ClosedOpenDays(today.minusDays(n - 1L), today.plusDays(1))
            ThisMonth -> ClosedOpenDays(today.withDayOfMonth(1), today.plusDays(1))
            is Custom -> ClosedOpenDays(minOf(start, end), maxOf(start, end).plusDays(1))
        }

        /** "Recent", "Last 7 days", "Sat, Dec 5" or "Nov 3 – Nov 9", for the chips and summary. */
        val title: String
            get() = when (this) {
                Recent -> "Recent"
                is LastDays -> if (n == 1) "Today" else "Last $n days"
                ThisMonth -> "This month"
                is Custom -> {
                    val a = minOf(start, end)
                    val b = maxOf(start, end)
                    val short = DateTimeFormatter.ofPattern("MMM d", Locale.getDefault())
                    when {
                        a == b -> a.format(DateTimeFormatter.ofPattern("EEE, MMM d", Locale.getDefault()))
                        a.year == b.year -> "${a.format(short)} – ${b.format(short)}"
                        else -> "${a.format(short)} – ${b.format(DateTimeFormatter.ofPattern("MMM d, yyyy", Locale.getDefault()))}"
                    }
                }
            }
    }

    /** Whole local days, end exclusive. */
    data class ClosedOpenDays(val start: LocalDate, val end: LocalDate) {
        val dayCount: Long get() = ChronoUnit.DAYS.between(start, end)
        fun startInstant(zone: ZoneId = ZoneId.systemDefault()): Instant = start.atStartOfDay(zone).toInstant()
        fun endInstant(zone: ZoneId = ZoneId.systemDefault()): Instant = end.atStartOfDay(zone).toInstant()
        operator fun contains(time: Instant): Boolean {
            val zone = ZoneId.systemDefault()
            return time >= startInstant(zone) && time < endInstant(zone)
        }
    }

    var range by mutableStateOf<HistoryRange>(HistoryRange.Recent)
        private set
    /** Events for a range older than what [events] holds, fetched on demand. */
    var rangeEvents by mutableStateOf<List<PullEvent>?>(null)
        private set
    var isLoadingRange by mutableStateOf(false)
        private set
    var rangeError by mutableStateOf<String?>(null)
        private set
    private var rangeJob: Job? = null

    /** Days shown on the history screen for the selected range, newest first. */
    val historyDays: List<Day>
        get() {
            val interval = range.interval() ?: return days
            val source = rangeEvents ?: events
            return group(source.filter { it.time in interval })
        }

    /** Totals over the shown days: shifts, hours on shift and odometer miles. */
    val rangeShifts: Int get() = historyDays.count { it.pullOut != null }
    val rangeHours: Double get() = historyDays.mapNotNull { it.duration?.seconds }.sum() / 3600.0
    val rangeMiles: Double?
        get() = historyDays.mapNotNull { it.miles }.takeIf { it.isNotEmpty() }?.sum()

    /** Oldest moment [events] is complete from: everything after it is loaded. Null when not loaded. */
    private val loadedFrom: Instant?
        get() = loadedFrom(loadState == LoadState.Loaded, events)

    fun select(newRange: HistoryRange) {
        if (newRange == range) return
        range = newRange
        rangeError = null
        rangeJob?.cancel()
        rangeJob = null
        val interval = newRange.interval()
        // Recent, or the recent list already covers it: filter at once, no network.
        if (interval == null || !needsFetch(interval.startInstant(), loadedFrom)) {
            rangeEvents = null
            isLoadingRange = false
            return
        }
        rangeEvents = null
        isLoadingRange = true
        rangeJob = scope.launch {
            try {
                val fetched = backend.history(interval.startInstant(), interval.endInstant(), RANGE_LIMIT)
                if (range == newRange) rangeEvents = fetched
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (range == newRange) rangeError = "We could not load shifts for ${newRange.title}. Pull down to try again."
            }
            if (range == newRange) isLoadingRange = false
        }
    }

    /** Pull to refresh on the history screen: reloads recent shifts and the selected range. */
    suspend fun reloadHistory() {
        load()
        val current = range
        if (current != HistoryRange.Recent) {
            range = HistoryRange.Recent
            select(current)
            rangeJob?.join()
        }
    }

    /** Fetches the selected range again, after an error. */
    fun retryRange() {
        val current = range
        range = HistoryRange.Recent
        select(current)
    }

    suspend fun load() {
        if (events.isEmpty()) loadState = LoadState.Loading
        try {
            events = backend.history(RECENT_LIMIT)
            loadState = LoadState.Loaded
        } catch (e: Exception) {
            if (com.urbroute.captain.CaptainApp.instance.auth.handleAuthFailure(e)) return
            if (events.isEmpty()) loadState = LoadState.Failed("We could not load your shifts. Pull down to try again.")
        }
    }

    /** Throws on failure. A day's first pull re-recorded replaces the earlier one, like the database upsert does. */
    suspend fun record(draft: PullDraft) {
        // Fresh list first, so the key choice below sees pulls made on another device.
        load()
        val keyed = draft.copy(uniqueSuffix = uniqueSuffix(draft.type, draft.time))
        val saved = backend.record(keyed)
        val day = draft.time.atZone(ZoneId.systemDefault()).toLocalDate()
        var list = events
        if (keyed.uniqueSuffix == null) list = list.filterNot { it.pullType == draft.type && it.day == day }
        events = (list.filterNot { it.id == saved.id } + saved).sortedByDescending { it.time }
    }

    companion object {
        /** How many recent events [load] fetches. */
        const val RECENT_LIMIT = 120
        /** The portal caps GET /api/v1/drivers/runs at 200 rows (no paging); asking for more is silently cut. */
        private const val RANGE_LIMIT = 200

        /** A shift left open longer than this is treated as a forgotten pull-in, not as still on shift. */
        val MAX_SHIFT_LENGTH: Duration = Duration.ofHours(20)

        /** Pairs each pull-out with the next pull-in, oldest first. Works across midnight. */
        fun sessions(events: List<PullEvent>): List<Session> {
            val result = mutableListOf<Session>()
            var open: PullEvent? = null
            for (event in events.sortedBy { it.time }) {
                when (event.pullType) {
                    PullType.PullOut -> {
                        open?.let { result += Session(it, null) }
                        open = event
                    }
                    PullType.PullIn -> {
                        val out = open
                        if (out != null && Duration.between(out.time, event.time) <= MAX_SHIFT_LENGTH) {
                            result += Session(out, event)
                        } else {
                            if (out != null) result += Session(out, null)
                            result += Session(null, event)
                        }
                        open = null
                    }
                }
            }
            open?.let { result += Session(it, null) }
            return result
        }

        /** The newest event when it is a pull-out less than [MAX_SHIFT_LENGTH] old. */
        fun openPullOut(events: List<PullEvent>, now: Instant): PullEvent? {
            val newest = events.maxByOrNull { it.time } ?: return null
            if (newest.pullType != PullType.PullOut) return null
            return if (Duration.between(newest.time, now) <= MAX_SHIFT_LENGTH) newest else null
        }

        fun status(events: List<PullEvent>, now: Instant, zone: ZoneId = ZoneId.systemDefault()): Status {
            openPullOut(events, now)?.let { return Status.OnShift(it.time) }
            val today = now.atZone(zone).toLocalDate()
            fun isToday(t: Instant) = t.atZone(zone).toLocalDate() == today
            val todays = sessions(events).filter { isToday(it.start) || (it.pullIn?.let { p -> isToday(p.time) } ?: false) }
            val lastIn = todays.mapNotNull { it.pullIn }.maxByOrNull { it.time } ?: return Status.OffShift
            val worked = todays.mapNotNull { it.duration }.fold(Duration.ZERO, Duration::plus)
            return Status.OnBreak(lastIn.time, worked)
        }

        fun uniqueSuffix(events: List<PullEvent>, type: PullType, time: Instant, zone: ZoneId = ZoneId.systemDefault()): String? {
            val local = time.atZone(zone)
            val taken = events.any { it.pullType == type && it.time.atZone(zone).toLocalDate() == local.toLocalDate() }
            if (!taken) return null
            return String.format(Locale.US, "%02d%02d%02d", local.hour, local.minute, local.second)
        }

        /** One row per day the shifts started on, newest day first. */
        fun group(events: List<PullEvent>, zone: ZoneId = ZoneId.systemDefault()): List<Day> =
            sessions(events).groupBy { it.start.atZone(zone).toLocalDate() }
                .toSortedMap(compareByDescending { it })
                .map { (day, items) -> Day(day, items.sortedBy { it.start }) }

        /**
         * Oldest moment [events] is complete from. A short list (under [RECENT_LIMIT]) holds everything,
         * so it covers all time; a full one covers back to its oldest event.
         */
        fun loadedFrom(loaded: Boolean, events: List<PullEvent>): Instant? = when {
            !loaded -> null
            events.size < RECENT_LIMIT -> Instant.MIN
            else -> events.minOfOrNull { it.time }
        }

        /** True when a range starting at [start] reaches past what is loaded, so it must be fetched. */
        fun needsFetch(start: Instant, loadedFrom: Instant?): Boolean = loadedFrom == null || start < loadedFrom

        fun duration(duration: Duration): String {
            val minutes = duration.toMinutes().coerceAtLeast(0)
            val hours = minutes / 60
            return if (hours > 0) "${hours}h ${minutes % 60}m" else "${minutes}m"
        }
    }
}
