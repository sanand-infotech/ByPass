package com.sanand.bypass.mobility

import com.sanand.bypass.data.mobility.Chat
import com.sanand.bypass.data.mobility.ChatMessage
import com.sanand.bypass.data.mobility.ChatRules
import com.sanand.bypass.data.mobility.ParcelRules
import com.sanand.bypass.data.mobility.ParcelSize
import com.sanand.bypass.data.mobility.QuickRequest
import com.sanand.bypass.push.MobilityPushEvent
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ParcelChatTest {
    private fun json(s: String) = Json.parseToJsonElement(s).jsonObject

    @Test fun receiverPhoneIsNormalisedLikeThePortal() {
        assertEquals("+919876543210", ParcelRules.normalizePhone("98765 43210"))
        assertEquals("+919876543210", ParcelRules.normalizePhone("+91 98765-43210"))
        assertEquals("+919876543210", ParcelRules.normalizePhone("098765 43210"))
        assertNull(ParcelRules.normalizePhone("12345 67890")) // must start 6-9
        assertNull(ParcelRules.normalizePhone("98765"))
    }

    @Test fun weightAndReceiverChecks() {
        assertEquals(1.5, ParcelRules.weight("1,5")!!, 0.0)
        assertNull(ParcelRules.weight("0"))
        assertNull(ParcelRules.weight("51"))
        assertNull(ParcelRules.weight("abc"))
        assertEquals("3 kg", ParcelRules.kgLabel(3.0))
        assertEquals("1.5 kg", ParcelRules.kgLabel(1.5))
        assertEquals("Add the receiver's name.", ParcelRules.receiverProblem(" ", "9876543210", "Docs"))
        assertEquals("Add the receiver's 10-digit mobile number.", ParcelRules.receiverProblem("Ravi", "123", "Docs"))
        assertEquals("Say what's in the parcel.", ParcelRules.receiverProblem("Ravi", "9876543210", ""))
        assertNull(ParcelRules.receiverProblem("Ravi", "9876543210", "Docs"))
    }

    // GET /requests/{id} for a delivered parcel.
    @Test fun parsesParcelAndPayment() {
        val r = QuickRequest.from(
            json(
                """{"id":34,"kind":"parcel","status":"completed","pickup":{"name":"A","lat":23.0,"lng":72.5},"drop":{"name":"B"},
                "vehicleType":"auto","farePaise":14200,"totalPaise":14200,"paymentMethod":"cash","isRequester":true,
                "parcel":{"receiverName":"Ravi Desai","receiverPhone":"+919876543210","receiverEmail":null,"size":"medium","weightKg":3,
                  "contents":"Documents","notes":null,"pickupPhoto":true,"deliveryPhoto":true},
                "payment":{"id":9,"amountPaise":14200,"method":"cash","status":"collected","collectedAt":"2026-12-18T10:00:00Z"}}""",
            ),
        )
        assertTrue(r.isParcel)
        assertEquals(ParcelSize.Medium, r.parcel!!.size)
        assertEquals(3.0, r.parcel!!.weightKg!!, 0.0)
        assertTrue(r.parcel!!.deliveryPhoto)
        assertTrue(r.payment!!.paid)
        assertEquals("Delivered", ParcelRules.senderStatus(r))
        assertEquals("Delivered", ParcelRules.pilotStatus(r))
        val ride = QuickRequest.from(json("""{"id":1,"status":"in_progress","pickup":{},"drop":{}}"""))
        assertFalse(ride.isParcel)
        assertNull(ride.parcel)
        assertNull(ride.payment)
    }

    @Test fun shareTextHasTheCodeAndTheLink() {
        val t = ParcelRules.shareText("Ravi Desai", "https://x.test/track/parcel/abc#code=1234", "1234")
        assertTrue(t.startsWith("Hi Ravi,"))
        assertTrue(t.contains("delivery code when it arrives: 1234"))
        assertTrue(t.endsWith("https://x.test/track/parcel/abc#code=1234"))
    }

    // GET /requests/{id}/chat.
    @Test fun parsesChat() {
        val c = Chat.from(
            json(
                """{"threadId":5,"closedAt":null,"open":true,
                "participants":[{"name":"Meera","role":"sender","me":true},{"name":"Vikram","role":"pilot","me":false}],
                "messages":[{"id":11,"mine":true,"senderName":"Meera","kind":"text","body":"Gate 2","lat":null,"lng":null,"createdAt":"2026-12-18T10:00:00Z"},
                  {"id":12,"mine":false,"senderName":"Vikram","kind":"location","body":null,"lat":23.02,"lng":72.57,"createdAt":"2026-12-18T10:01:00Z"}]}""",
            ),
        )
        assertEquals("Vikram", c.title)
        assertTrue(c.open)
        assertEquals(2, c.messages.size)
        assertEquals(23.02, c.messages[1].lat!!, 0.0)
        assertFalse(c.messages[1].mine)
    }

    @Test fun mergeKeepsOrderWithoutDuplicates() {
        fun m(id: Long) = ChatMessage(id, false, "A", "text", "$id", null, null, null)
        val merged = ChatRules.merge(listOf(m(1), m(2)), listOf(m(2), m(4), m(3)))
        assertEquals(listOf(1L, 2L, 3L, 4L), merged.map { it.id })
        assertEquals(6, ChatRules.QUICK_REPLIES.size)
    }

    @Test fun chatPushCarriesRideOrThread() {
        val e = MobilityPushEvent.from(mapOf("type" to "message", "thread_id" to "5", "ride_id" to "77"))!!
        assertEquals(77L, e.rideId)
        assertEquals(5L, e.threadId)
        assertNull(e.requestId)
    }
}
