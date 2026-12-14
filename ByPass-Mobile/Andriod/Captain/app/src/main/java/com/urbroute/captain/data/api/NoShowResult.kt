package com.urbroute.captain.data.api

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull

/** Reading the answer of POST /api/v1/trips/:id/no-show, and turning its errors into driver-facing text. */
object NoShowResult {
    /** `returnCancelled` from `{ tripId, tripStatus, noShow, returnCancelled }`; false when missing. */
    fun returnCancelled(response: JsonElement?): Boolean =
        ((response as? JsonObject)?.get("returnCancelled") as? JsonPrimitive)?.booleanOrNull ?: false

    /** What to tell the driver when the portal refused the no-show. */
    fun errorMessage(error: Throwable): String {
        val api = error as? PortalApiException
        return when {
            api == null -> "Could not mark the no-show. Check your connection and try again."
            api.statusCode == 409 || api.code == "invalid_state" ->
                "This trip is already cancelled or completed, so it can't be marked as a no-show."
            api.statusCode == 403 -> "This trip is no longer assigned to you."
            api.statusCode == 404 -> "This trip could not be found. It may have been removed by dispatch."
            else -> "Could not mark the no-show. Check your connection and try again."
        }
    }
}
