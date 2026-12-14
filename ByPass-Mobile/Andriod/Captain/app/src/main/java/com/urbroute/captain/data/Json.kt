package com.urbroute.captain.data

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.longOrNull

/*
 * Tolerant readers for PostgREST rows. One unexpected value (a number stored as text, a malformed
 * JSON column) must not drop a whole list, so every read returns null instead of throwing.
 */

fun JsonObject.str(key: String): String? = when (val v = this[key]) {
    null, JsonNull -> null
    is JsonPrimitive -> v.contentOrNull?.takeIf { it != "null" }
    else -> v.toString()
}

fun JsonObject.long(key: String): Long? = (this[key] as? JsonPrimitive)?.let { it.longOrNull ?: it.contentOrNull?.toLongOrNull() }

fun JsonObject.int(key: String): Int? = long(key)?.toInt()

fun JsonObject.double(key: String): Double? =
    (this[key] as? JsonPrimitive)?.let { it.doubleOrNull ?: it.contentOrNull?.toDoubleOrNull() }

fun JsonObject.bool(key: String): Boolean? = (this[key] as? JsonPrimitive)?.let {
    it.booleanOrNull ?: when (it.contentOrNull?.lowercase()) { "true", "1" -> true; "false", "0" -> false; else -> null }
}

fun JsonObject.obj(key: String): JsonObject? = when (val v = this[key]) {
    is JsonObject -> v
    // Some JSON columns arrive as a JSON string.
    is JsonPrimitive -> v.contentOrNull?.let { runCatching { SupabaseProvider.json.parseToJsonElement(it) as? JsonObject }.getOrNull() }
    else -> null
}

fun JsonObject.array(key: String): JsonArray? = this[key] as? JsonArray

fun JsonElement?.asObject(): JsonObject? = this as? JsonObject
