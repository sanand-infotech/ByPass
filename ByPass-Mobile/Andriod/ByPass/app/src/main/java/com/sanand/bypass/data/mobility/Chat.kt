package com.sanand.bypass.data.mobility

import com.sanand.bypass.data.api.ApiEndpoints
import com.sanand.bypass.data.api.PortalApiClient
import com.sanand.bypass.data.api.PortalApiException
import com.sanand.bypass.data.array
import com.sanand.bypass.data.bool
import com.sanand.bypass.data.double
import com.sanand.bypass.data.long
import com.sanand.bypass.data.str
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.time.Instant

/**
 * Trip chat (`/requests/{id}/chat`, `/rides/{id}/chat`): the pilot and the passenger or sender, from booking until
 * 24 hours after the trip. Phone numbers typed in a message are masked by the server.
 */
data class ChatMessage(
    val id: Long,
    val mine: Boolean,
    val senderName: String,
    /** text, quick_reply or location. */
    val kind: String,
    val body: String?,
    val lat: Double?,
    val lng: Double?,
    val createdAt: Instant?,
)

data class ChatPerson(val name: String, val role: String, val me: Boolean)

data class Chat(val threadId: Long, val open: Boolean, val participants: List<ChatPerson>, val messages: List<ChatMessage>) {
    /** The others in the chat, for the title: "Ravi" or "Ravi, Asha". */
    val title: String get() = participants.filterNot { it.me }.joinToString(", ") { it.name }.ifBlank { "Chat" }

    companion object {
        fun from(o: JsonObject): Chat = Chat(
            threadId = o.long("threadId") ?: 0,
            open = o.bool("open") != false,
            participants = o.array("participants").orEmpty().mapNotNull { el ->
                val p = el as? JsonObject ?: return@mapNotNull null
                ChatPerson(p.str("name").orEmpty(), p.str("role").orEmpty(), p.bool("me") == true)
            },
            messages = o.array("messages").orEmpty().mapNotNull { el ->
                val m = el as? JsonObject ?: return@mapNotNull null
                ChatMessage(
                    id = m.long("id") ?: return@mapNotNull null,
                    mine = m.bool("mine") == true,
                    senderName = m.str("senderName").orEmpty(),
                    kind = m.str("kind") ?: "text",
                    body = m.str("body"),
                    lat = m.double("lat"),
                    lng = m.double("lng"),
                    createdAt = RideRules.instant(m.str("createdAt")),
                )
            },
        )
    }
}

/** Which chat: a quick trip or parcel ([quick] = true) or a shared ride. */
data class ChatTarget(val quick: Boolean, val id: Long) {
    val path: String get() = if (quick) ApiEndpoints.mobilityRequest(id, "chat") else ApiEndpoints.mobilityRide(id, "chat")
}

object ChatRules {
    /** Same list as the portal: anything else is refused. */
    val QUICK_REPLIES = listOf("I'm here", "On my way", "Coming in 2 minutes", "Where are you?", "Please wait", "OK")

    const val MAX_LENGTH = 500

    /** Adds newly fetched messages to what's on screen, in order, without duplicates. */
    fun merge(old: List<ChatMessage>, new: List<ChatMessage>): List<ChatMessage> =
        if (new.isEmpty()) old else (old + new).associateBy { it.id }.values.sortedBy { it.id }
}

object ChatApi {
    /** Messages after [after] (0 for all). Null if the chat doesn't exist yet or the caller isn't in it. */
    suspend fun load(target: ChatTarget, after: Long = 0): Chat? = try {
        (PortalApiClient.get(target.path, mapOf("after" to after.takeIf { it > 0 }?.toString())) as? JsonObject)?.let(Chat::from)
    } catch (e: PortalApiException) {
        if (e.statusCode == 404) null else throw e
    }

    suspend fun send(target: ChatTarget, body: String) {
        PortalApiClient.post(target.path, buildJsonObject { put("body", body.trim().take(ChatRules.MAX_LENGTH)) })
    }

    suspend fun quickReply(target: ChatTarget, reply: String) {
        PortalApiClient.post(target.path, buildJsonObject { put("kind", "quick_reply"); put("body", reply) })
    }

    suspend fun location(target: ChatTarget, lat: Double, lng: Double) {
        PortalApiClient.post(target.path, buildJsonObject { put("kind", "location"); put("lat", lat); put("lng", lng) })
    }
}
