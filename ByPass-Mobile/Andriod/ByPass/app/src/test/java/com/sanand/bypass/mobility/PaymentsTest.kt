package com.sanand.bypass.mobility

import com.sanand.bypass.data.mobility.EarningsTotals
import com.sanand.bypass.data.mobility.Payment
import com.sanand.bypass.data.mobility.PaymentRules
import com.sanand.bypass.push.MobilityPushEvent
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PaymentsTest {
    private fun json(s: String) = Json.parseToJsonElement(s).jsonObject

    // GET /payments/{id} as the pilot: commission and net included.
    @Test fun parsesPilotReceipt() {
        val p = Payment.from(
            json(
                """{"id":42,"receiptNo":"BP-000042","role":"pilot","kind":"parcel","requestId":7,"bookingId":null,"rideId":null,
                "amountPaise":14200,"commissionPaise":1420,"netPaise":12780,"method":"upi_qr","status":"due","note":null,
                "createdAt":"2026-12-19T10:00:00Z","collectedAt":null,"from":"Sanand bus stand","to":"GIDC gate 2",
                "tripAt":"2026-12-19T09:40:00Z","pilotName":"Vikram Patel","payerName":"Asha Shah",
                "vehicle":{"description":"Green Bajaj RE","registration":"GJ01AB1234"}}""",
            ),
        )!!
        assertEquals(42L, p.id)
        assertEquals("BP-000042", p.receiptNo)
        assertEquals("pilot", p.role)
        assertEquals(7L, p.requestId)
        assertNull(p.bookingId)
        assertEquals(14200, p.amountPaise)
        assertEquals(1420, p.commissionPaise)
        assertEquals(12780, p.netPaise)
        assertTrue(p.isDue)
        assertNull(p.collectedAt)
        assertEquals("Green Bajaj RE", p.vehicle!!.description)
        assertEquals("GJ01AB1234", p.vehicle!!.registration)
    }

    // As the payer the server leaves commission and net out; a refund carries its reason.
    @Test fun parsesPassengerRefund() {
        val p = Payment.from(
            json(
                """{"id":5,"receiptNo":"BP-000005","role":"payer","kind":"ride","requestId":3,"amountPaise":9000,
                "method":"cash","status":"refunded","note":"Pilot took a longer route","createdAt":"2026-12-18T08:00:00Z",
                "collectedAt":"2026-12-18T08:30:00Z","vehicle":null}""",
            ),
        )!!
        assertNull(p.commissionPaise)
        assertNull(p.netPaise)
        assertFalse(p.isDue)
        assertEquals("Pilot took a longer route", p.note)
        assertEquals(java.time.Instant.parse("2026-12-18T08:30:00Z"), p.collectedAt)
        assertNull(p.vehicle)
        assertNull(Payment.from(json("""{"receiptNo":"BP-000001"}"""))) // no id: dropped
    }

    @Test fun earningsDefaultToZero() {
        val t = EarningsTotals.from(
            json("""{"trips":3,"grossPaise":30000,"commissionPaise":3000,"netPaise":27000,"cashPaise":20000,"upiPaise":10000,"dueCount":1,"duePaise":9000,"refundedPaise":0}"""),
        )
        assertEquals(3, t.trips)
        assertEquals(27000, t.netPaise)
        assertEquals(9000, t.duePaise)
        val empty = EarningsTotals.from(null)
        assertEquals(0, empty.trips)
        assertEquals(0, empty.netPaise)
    }

    @Test fun labels() {
        assertEquals("To pay", PaymentRules.statusLabel("due"))
        assertEquals("To collect", PaymentRules.pilotStatusLabel("due"))
        assertEquals("Paid", PaymentRules.pilotStatusLabel("collected"))
        assertEquals("Refunded", PaymentRules.statusLabel("refunded"))
        assertEquals("Being checked", PaymentRules.statusLabel("disputed"))
        assertEquals("UPI", PaymentRules.methodLabel("upi_qr"))
        assertEquals("Cash", PaymentRules.methodLabel("cash"))
        assertEquals("Parcel", PaymentRules.kindLabel("parcel"))
        assertEquals("Shared ride", PaymentRules.kindLabel("shared"))
    }

    // The payments_notify trigger sends type "payment" with the request id: the trip screen refreshes.
    @Test fun paymentPushIsKept() {
        val e = MobilityPushEvent.from(mapOf("type" to "payment", "payment_id" to "42", "request_id" to "7"))!!
        assertEquals("payment", e.type)
        assertEquals(7L, e.requestId)
    }
}
