package com.urbroute.captain.data

import com.urbroute.captain.core.DebugFlags
import com.urbroute.captain.data.api.PortalApiFunctions
import com.urbroute.captain.data.model.DbUser
import com.urbroute.captain.data.model.LatLon
import com.urbroute.captain.data.model.Trip
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.JsonObject
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

/** Pull-out starts a shift (vehicle leaves the base), pull-in ends it. Stored in `pull_in_out_history`. */
enum class PullType(val raw: String) {
    PullOut("pullOut"), PullIn("pullIn");

    val title: String get() = if (this == PullOut) "Pull out" else "Pull in"
    val actionTitle: String get() = if (this == PullOut) "Start shift" else "End shift"
    /** Suffix in `unique_identifier`, as Flutter writes it. */
    val key: String get() = if (this == PullOut) "out" else "in"

    companion object {
        fun from(raw: String?) = entries.firstOrNull { it.raw == raw }
    }
}

data class PullEvent(
    val id: Long,
    val pullType: PullType,
    val time: Instant,
    val odometer: String?,
    val latLon: String?,
    val address: String?,
) {
    val coordinate: LatLon? get() = Trip.coordinate(latLon)
    val odometerValue: Double? get() = odometer?.trim()?.toDoubleOrNull()
    val day: LocalDate get() = time.atZone(ZoneId.systemDefault()).toLocalDate()

    companion object {
        fun from(json: JsonObject): PullEvent? {
            val type = PullType.from(json.str("pull_type")) ?: return null
            val time = BackendDate.parse(json.str("time")) ?: return null
            return PullEvent(json.long("id") ?: 0, type, time, json.str("odometer_reading"), json.str("lat_lon"), json.str("address"))
        }
    }
}

/** What the driver confirms in the pull sheet. */
data class PullDraft(
    val type: PullType,
    val time: Instant,
    val odometer: String,
    val coordinate: LatLon?,
    val address: String?,
    /**
     * Null for the day's first pull of this type, which keeps the Flutter key (`<driver>_<y>_<m>_<d>_out`).
     * Later pulls the same day (going online/offline again) add a `_HHmmss` suffix so they never overwrite it.
     */
    val uniqueSuffix: String? = null,
)

/** `unique_identifier` for a pull: the unpadded Flutter key, plus [PullDraft.uniqueSuffix] when set. */
fun pullUniqueIdentifier(driverId: Long, draft: PullDraft, zone: ZoneId = ZoneId.systemDefault()): String {
    val day = draft.time.atZone(zone)
    val base = "${driverId}_${day.year}_${day.monthValue}_${day.dayOfMonth}_${draft.type.key}"
    return draft.uniqueSuffix?.let { "${base}_$it" } ?: base
}

interface ShiftBackend {
    /** Most recent first. */
    suspend fun history(limit: Int): List<PullEvent>
    /** Events with `start <= time < end`, most recent first. */
    suspend fun history(start: Instant, end: Instant, limit: Int): List<PullEvent>
    suspend fun record(draft: PullDraft): PullEvent

    companion object {
        fun forUser(user: DbUser): ShiftBackend? {
            if (DebugFlags.mockData) return MockShiftBackend
            val driverId = user.driverId ?: return null
            val orgId = user.orgId ?: return null
            return LiveShiftBackend(driverId, orgId)
        }
    }
}

class LiveShiftBackend(private val driverId: Long, @Suppress("unused") private val orgId: Long) : ShiftBackend {
    override suspend fun history(limit: Int): List<PullEvent> =
        PortalApiFunctions.getDriverRuns(limit = limit)

    override suspend fun history(start: Instant, end: Instant, limit: Int): List<PullEvent> =
        PortalApiFunctions.getDriverRuns(limit = limit, start = start, end = end)

    override suspend fun record(draft: PullDraft): PullEvent =
        PortalApiFunctions.recordDriverRun(driverId, draft)
}

object MockShiftBackend : ShiftBackend {
    private val lock = Mutex()
    private val events = seed()
    private var nextId = 0L

    override suspend fun history(limit: Int): List<PullEvent> {
        delay(300)
        return lock.withLock { events.sortedByDescending { it.time }.take(limit) }
    }

    override suspend fun history(start: Instant, end: Instant, limit: Int): List<PullEvent> {
        delay(300)
        return lock.withLock { events.filter { it.time >= start && it.time < end }.sortedByDescending { it.time }.take(limit) }
    }

    override suspend fun record(draft: PullDraft): PullEvent {
        delay(500)
        return lock.withLock {
            if (draft.uniqueSuffix == null) {
                val day = draft.time.atZone(ZoneId.systemDefault()).toLocalDate()
                events.removeAll { it.pullType == draft.type && it.day == day }
            }
            // Unique even after removals (the seed uses small ids).
            nextId = maxOf(nextId + 1, System.currentTimeMillis())
            val event = PullEvent(nextId, draft.type, draft.time, draft.odometer, draft.coordinate?.asText(), draft.address)
            events.add(event)
            event
        }
    }

    /** About six weeks of past shifts (no Sundays), so history and its date filter have something to show. */
    private fun seed(): MutableList<PullEvent> {
        val zone = ZoneId.systemDefault()
        val result = mutableListOf<PullEvent>()
        var odometer = 48_210.0
        for (daysAgo in 45 downTo 1) {
            val date = LocalDate.now().minusDays(daysAgo.toLong())
            if (date.dayOfWeek == java.time.DayOfWeek.SUNDAY) continue
            val start = date.atStartOfDay(zone).toInstant()
            val out = start.plusSeconds(7L * 3600 + daysAgo % 5 * 7L * 60)
            val back = start.plusSeconds(16L * 3600 + daysAgo % 4 * 11L * 60)
            result += PullEvent(daysAgo * 2L, PullType.PullOut, out, odometer.toInt().toString(), "37.7749,-122.4194", "1 Dr Carlton B Goodlett Pl, San Francisco")
            odometer += 60 + daysAgo % 6 * 9
            result += PullEvent(daysAgo * 2L + 1, PullType.PullIn, back, odometer.toInt().toString(), "37.7765,-122.4172", "100 Van Ness Ave, San Francisco")
            odometer += 4
        }
        return result
    }
}
