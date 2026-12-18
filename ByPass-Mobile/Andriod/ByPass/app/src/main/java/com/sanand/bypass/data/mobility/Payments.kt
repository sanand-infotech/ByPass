package com.sanand.bypass.data.mobility

import android.graphics.Bitmap
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import com.sanand.bypass.data.api.ApiEndpoints
import com.sanand.bypass.data.api.PortalApiClient
import com.sanand.bypass.data.api.PortalApiException
import com.sanand.bypass.data.array
import com.sanand.bypass.data.bool
import com.sanand.bypass.data.int
import com.sanand.bypass.data.long
import com.sanand.bypass.data.obj
import com.sanand.bypass.data.str
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.time.Instant

/** A payment as a receipt (`/payments`, `/payments/{id}`). Commission and net only for the pilot. */
data class Payment(
    val id: Long,
    val receiptNo: String,
    /** payer or pilot. */
    val role: String,
    /** ride, parcel or shared. */
    val kind: String,
    val requestId: Long?,
    val bookingId: Long?,
    val amountPaise: Int,
    val commissionPaise: Int?,
    val netPaise: Int?,
    /** cash or upi_qr. */
    val method: String,
    /** due, collected, disputed, refunded or waived. */
    val status: String,
    val note: String?,
    val createdAt: Instant?,
    val collectedAt: Instant?,
    val from: String?,
    val to: String?,
    val tripAt: Instant?,
    val pilotName: String?,
    val payerName: String?,
    val vehicle: RideVehicle?,
) {
    val isDue: Boolean get() = status == "due"

    companion object {
        fun from(o: JsonObject): Payment? = Payment(
            id = o.long("id") ?: return null,
            receiptNo = o.str("receiptNo").orEmpty(),
            role = o.str("role") ?: "payer",
            kind = o.str("kind") ?: "ride",
            requestId = o.long("requestId"),
            bookingId = o.long("bookingId"),
            amountPaise = o.int("amountPaise") ?: 0,
            commissionPaise = o.int("commissionPaise"),
            netPaise = o.int("netPaise"),
            method = o.str("method") ?: "cash",
            status = o.str("status") ?: "due",
            note = o.str("note"),
            createdAt = RideRules.instant(o.str("createdAt")),
            collectedAt = RideRules.instant(o.str("collectedAt")),
            from = o.str("from"),
            to = o.str("to"),
            tripAt = RideRules.instant(o.str("tripAt")),
            pilotName = o.str("pilotName"),
            payerName = o.str("payerName"),
            vehicle = o.obj("vehicle")?.let { v ->
                // The receipt's vehicle is "Green Bajaj RE" plus the plate.
                RideVehicle("", v.str("description").orEmpty(), "", "", v.str("registration").orEmpty())
            },
        )
    }
}

/** What the pilot's Collect screen shows for UPI. [sample] = true: not a real account yet. */
data class UpiQr(val uri: String, val upiId: String, val payeeName: String, val amountPaise: Int, val sample: Boolean)

/** Earnings for one period (fares collected in it). */
data class EarningsTotals(
    val trips: Int,
    val grossPaise: Int,
    val commissionPaise: Int,
    val netPaise: Int,
    val cashPaise: Int,
    val upiPaise: Int,
    val dueCount: Int,
    val duePaise: Int,
    val refundedPaise: Int,
) {
    companion object {
        fun from(o: JsonObject?) = EarningsTotals(
            trips = o?.int("trips") ?: 0,
            grossPaise = o?.int("grossPaise") ?: 0,
            commissionPaise = o?.int("commissionPaise") ?: 0,
            netPaise = o?.int("netPaise") ?: 0,
            cashPaise = o?.int("cashPaise") ?: 0,
            upiPaise = o?.int("upiPaise") ?: 0,
            dueCount = o?.int("dueCount") ?: 0,
            duePaise = o?.int("duePaise") ?: 0,
            refundedPaise = o?.int("refundedPaise") ?: 0,
        )
    }
}

data class Earnings(val today: EarningsTotals, val week: EarningsTotals, val month: EarningsTotals)

object PaymentRules {
    fun statusLabel(status: String): String = when (status) {
        "due" -> "To pay"
        "collected" -> "Paid"
        "disputed" -> "Being checked"
        "refunded" -> "Refunded"
        "waived" -> "Waived"
        else -> status
    }

    fun pilotStatusLabel(status: String): String = if (status == "due") "To collect" else statusLabel(status)

    fun kindLabel(kind: String): String = when (kind) {
        "parcel" -> "Parcel"
        "shared" -> "Shared ride"
        else -> "Quick ride"
    }

    fun methodLabel(method: String): String = if (method == "upi_qr") "UPI" else "Cash"
}

object PaymentApi {
    private fun obj(data: JsonElement?): JsonObject = data as? JsonObject ?: throw PortalApiException(500, "invalid_response", "Something went wrong. Try again.")
    private fun payment(data: JsonElement?): Payment = Payment.from(obj(data)) ?: throw PortalApiException(500, "invalid_response", "Something went wrong. Try again.")

    /** History: what I paid ([asPilot] false) or what I collected. Returns the page and the id for the next one. */
    suspend fun history(asPilot: Boolean, before: Long? = null): Pair<List<Payment>, Long?> {
        val o = obj(PortalApiClient.get(ApiEndpoints.mobilityPayments, mapOf("as" to if (asPilot) "pilot" else "payer", "before" to before?.toString())))
        return o.array("payments").orEmpty().mapNotNull { (it as? JsonObject)?.let(Payment::from) } to o.long("nextBefore")
    }

    suspend fun get(id: Long): Payment = payment(PortalApiClient.get(ApiEndpoints.mobilityPayment(id)))

    suspend fun qr(id: Long): UpiQr {
        val o = obj(PortalApiClient.get(ApiEndpoints.mobilityPayment(id, "qr")))
        return UpiQr(o.str("uri").orEmpty(), o.str("upiId").orEmpty(), o.str("payeeName").orEmpty(), o.int("amountPaise") ?: 0, o.bool("sample") != false)
    }

    /** The pilot got the money (cash in hand, or the UPI payment showed on their phone). */
    suspend fun collect(id: Long, method: String): Payment =
        payment(PortalApiClient.post(ApiEndpoints.mobilityPayment(id, "collect"), buildJsonObject { put("method", method) }))

    suspend fun earnings(): Earnings {
        val o = obj(PortalApiClient.get(ApiEndpoints.mobilityEarnings))
        return Earnings(EarningsTotals.from(o.obj("today")), EarningsTotals.from(o.obj("week")), EarningsTotals.from(o.obj("month")))
    }
}

/** QR codes, drawn on the phone (ZXing): black on white with a quiet zone, medium error correction. */
object QrCode {
    fun bitmap(text: String, sizePx: Int = 720): Bitmap {
        val matrix = QRCodeWriter().encode(
            text, BarcodeFormat.QR_CODE, sizePx, sizePx,
            mapOf(EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.M, EncodeHintType.MARGIN to 2, EncodeHintType.CHARACTER_SET to "UTF-8"),
        )
        val pixels = IntArray(matrix.width * matrix.height) { i ->
            if (matrix.get(i % matrix.width, i / matrix.width)) 0xFF000000.toInt() else 0xFFFFFFFF.toInt()
        }
        return Bitmap.createBitmap(pixels, matrix.width, matrix.height, Bitmap.Config.ARGB_8888)
    }
}
