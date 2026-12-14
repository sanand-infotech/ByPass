package com.urbroute.captain.data.payments

import com.urbroute.captain.core.DebugFlags
import com.urbroute.captain.data.api.PortalApiException
import com.urbroute.captain.data.api.PortalApiFunctions
import com.urbroute.captain.data.model.DbUser
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject
import java.time.Duration
import java.time.Instant

/**
 * Settlement schedule, early settlement requests and payment queries. Port of iOS `SettlementBackend`.
 * Writes `early_settlement_requests` and `trip_payout_disputes`; reads `payment_settings`.
 */
interface SettlementBackend {
    suspend fun fetchSchedule(): SettlementSchedule?

    /** Throws [SettlementError.NotEnabled] when the requests table does not exist yet. */
    suspend fun fetchEarlyRequests(): List<EarlySettlementRequest>

    suspend fun requestEarlySettlement(
        scope: EarlySettlementScope,
        lines: List<EarlySettlementLine>,
        currency: String,
        note: String?,
    ): EarlySettlementRequest

    suspend fun fetchQueries(): List<PayoutQuery>

    suspend fun raiseQuery(draft: PayoutQueryDraft): PayoutQuery

    companion object {
        /** Null when the signed-in user has no driver or org (the settlement UI then shows nothing). */
        fun forUser(user: DbUser): SettlementBackend? {
            if (DebugFlags.mockData) return MockSettlementBackend()
            val orgId = user.orgId ?: return null
            val driverId = user.driverId ?: return null
            return LiveSettlementBackend(orgId, driverId)
        }

        /** Missing table check kept for unit tests and compatibility. */
        fun isMissingTable(code: String?, message: String?): Boolean {
            if (code == "42P01" || code == "PGRST205" || code == "not_enabled") return true
            val text = message ?: return false
            return text.contains("does not exist") || text.contains("Could not find the table")
        }

        fun isMissingTable(error: Throwable): Boolean = when (error) {
            is PortalApiException -> error.isNotEnabled || isMissingTable(error.code, error.message)
            else -> false
        }

        fun isUniqueViolation(error: Throwable): Boolean =
            error is PortalApiException && (error.statusCode == 409 || error.code in setOf("already_requested", "already_queried", "23505"))

        /** The `early_settlement_requests.snapshot` jsonb, same shape as iOS. */
        fun earlySnapshot(lines: List<EarlySettlementLine>): JsonObject = buildJsonObject {
            putJsonArray("trips") {
                lines.forEach { line ->
                    add(
                        buildJsonObject {
                            put("trip_id", line.tripId)
                            put("amount", PaymentMath.toMoney(line.amount))
                            put("confirmed", line.isConfirmed)
                        },
                    )
                }
            }
            put("requested_from", "android")
        }

        /** The `trip_payout_disputes.snapshot` jsonb, same shape as iOS. */
        fun querySnapshot(draft: PayoutQueryDraft): JsonObject = buildJsonObject {
            put("reported_from", "android")
            putJsonObject("reported_at_display") { put("net_amount", PaymentMath.toMoney(draft.reportedAmount)) }
            draft.confirmed?.let { line ->
                putJsonObject("settlement") {
                    put("run_item_id", line.id)
                    put("net_amount", line.netAmount)
                    put("paid_amount", line.paidAmount)
                    put("is_paid", line.isPaid)
                    put("paid_at", line.paidAt?.let { JsonPrimitive(it.toString()) } ?: JsonNull)
                    put("payment_reference", line.paymentReference?.let(::JsonPrimitive) ?: JsonNull)
                }
            }
        }
    }
}

class LiveSettlementBackend(@Suppress("unused") private val orgId: Long, @Suppress("unused") private val driverId: Long) : SettlementBackend {
    /**
     * GET /driver-earnings/settlements returns both the schedule and the early requests. The screen asks for
     * both at once, so the first response is shared for a few seconds instead of fetching it twice.
     */
    private val bundleLock = Mutex()
    private var cached: Pair<Long, PortalApiFunctions.SettlementsBundle>? = null

    private suspend fun settlements(): PortalApiFunctions.SettlementsBundle = bundleLock.withLock {
        val now = System.currentTimeMillis()
        cached?.takeIf { now - it.first < 5_000 }?.second
            ?: PortalApiFunctions.getSettlements().also { cached = now to it }
    }

    override suspend fun fetchSchedule(): SettlementSchedule? = settlements().schedule

    override suspend fun fetchEarlyRequests(): List<EarlySettlementRequest> {
        val bundle = settlements()
        if (!bundle.earlySettlementEnabled) throw SettlementError.NotEnabled
        return bundle.earlyRequests
    }

    override suspend fun requestEarlySettlement(
        scope: EarlySettlementScope,
        lines: List<EarlySettlementLine>,
        currency: String,
        note: String?,
    ): EarlySettlementRequest = try {
        PortalApiFunctions.requestEarlySettlement(scope, lines, currency, note)
    } catch (e: PortalApiException) {
        when {
            e.isNotEnabled -> throw SettlementError.NotEnabled
            e.statusCode == 409 || e.code == "already_requested" -> throw SettlementError.AlreadyRequested
            else -> throw e
        }
    }

    override suspend fun fetchQueries(): List<PayoutQuery> = try {
        PortalApiFunctions.getPayoutDisputes()
    } catch (e: PortalApiException) {
        if (e.isNotEnabled) emptyList() else throw e
    }

    override suspend fun raiseQuery(draft: PayoutQueryDraft): PayoutQuery = try {
        PortalApiFunctions.createPayoutDispute(draft)
    } catch (e: PortalApiException) {
        if (e.statusCode == 409 || e.code == "already_queried") throw SettlementError.AlreadyQueried
        throw e
    }
}

/** Design-mode settlements: weekly on Mondays, one open early request (trip 33), nothing queried yet. Same as iOS. */
class MockSettlementBackend(private val latency: Boolean = true) : SettlementBackend {
    private val lock = Mutex()
    private var requests = listOf(
        EarlySettlementRequest(
            id = 71, createdAt = Instant.now().minus(Duration.ofHours(26)), scope = EarlySettlementScope.SelectedTrips,
            tripIds = listOf(33), requestedAmount = 31.30, status = EarlySettlementStatus.Requested,
            note = "Car repair this week",
        ),
    )
    private var queries = emptyList<PayoutQuery>()

    private suspend fun pause(ms: Long) { if (latency) delay(ms) }

    override suspend fun fetchSchedule(): SettlementSchedule =
        SettlementSchedule(autoGenerate = true, runWeekday = 1, fromOrg = true)

    override suspend fun fetchEarlyRequests(): List<EarlySettlementRequest> {
        pause(300)
        return lock.withLock { requests }
    }

    override suspend fun requestEarlySettlement(
        scope: EarlySettlementScope,
        lines: List<EarlySettlementLine>,
        currency: String,
        note: String?,
    ): EarlySettlementRequest {
        pause(500)
        return lock.withLock {
            val ids = lines.map { it.tripId }.toSet()
            if (requests.any { it.status.isOpen && it.tripIds.any(ids::contains) }) throw SettlementError.AlreadyRequested
            val request = EarlySettlementRequest(
                id = 100L + requests.size, createdAt = Instant.now(), scope = scope, tripIds = lines.map { it.tripId },
                requestedAmount = lines.sumOf { it.amount }, currency = currency,
                status = EarlySettlementStatus.Requested, note = note,
            )
            requests = listOf(request) + requests
            request
        }
    }

    override suspend fun fetchQueries(): List<PayoutQuery> = lock.withLock { queries }

    override suspend fun raiseQuery(draft: PayoutQueryDraft): PayoutQuery {
        pause(400)
        return lock.withLock {
            if (queries.any { it.tripId == draft.tripId && it.isOpen }) throw SettlementError.AlreadyQueried
            val query = PayoutQuery(id = 300L + queries.size, tripId = draft.tripId, reason = draft.reason.raw, details = draft.details)
            queries = listOf(query) + queries
            query
        }
    }
}
