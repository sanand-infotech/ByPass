package com.sanand.bypass.data.api

import android.util.Log
import com.sanand.bypass.BuildConfig
import com.sanand.bypass.core.AppConfig
import com.sanand.bypass.data.SupabaseProvider
import com.sanand.bypass.data.obj
import com.sanand.bypass.data.str
import io.github.jan.supabase.auth.auth
import io.ktor.client.HttpClient
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.request.headers
import io.ktor.client.request.parameter
import io.ktor.client.request.request
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpMethod
import io.ktor.http.contentType
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.jsonPrimitive
import java.util.concurrent.TimeUnit

/**
 * Error returned by the Portal `/api/v1` envelope (`{ ok: false, error: { message, code } }`)
 * or transport layer.
 */
class PortalApiException(
    val statusCode: Int,
    val code: String?,
    override val message: String,
    /** The rest of the error object (e.g. `attemptsLeft` for a wrong code). */
    val details: JsonObject? = null,
) : Exception(message) {
    val isAuthFailure: Boolean
        get() = statusCode == 401 && code in AUTH_FAILURE_CODES

    val isNotEnabled: Boolean
        get() = statusCode == 501 || code == "not_enabled"

    companion object {
        private val AUTH_FAILURE_CODES = setOf("invalid_supabase_token", "missing_supabase_token")
    }
}

/**
 * Shared HTTP client for all Portal `/api/v1` requests.
 *
 * Automatically injects:
 * - `x-api-key` from [AppConfig.portalApiKey]
 * - `Authorization: Bearer <access_token>` from Supabase Auth
 * and unwraps the standard `{ ok: true, data: ... }` response envelope.
 */
object PortalApiClient {
    private const val TAG = "PortalApiClient"

    private val http: HttpClient by lazy {
        HttpClient(OkHttp) {
            engine {
                config {
                    connectTimeout(15, TimeUnit.SECONDS)
                    readTimeout(30, TimeUnit.SECONDS)
                    writeTimeout(30, TimeUnit.SECONDS)
                }
            }
        }
    }

    suspend fun get(
        path: String,
        query: Map<String, String?> = emptyMap(),
        requireAuth: Boolean = true,
    ): JsonElement? = execute(HttpMethod.Get, path, query, body = null, requireAuth = requireAuth)

    suspend fun post(
        path: String,
        body: JsonObject? = null,
        query: Map<String, String?> = emptyMap(),
        requireAuth: Boolean = true,
    ): JsonElement? = execute(HttpMethod.Post, path, query, body = body, requireAuth = requireAuth)

    suspend fun patch(
        path: String,
        body: JsonObject,
        query: Map<String, String?> = emptyMap(),
        requireAuth: Boolean = true,
    ): JsonElement? = execute(HttpMethod.Patch, path, query, body = body, requireAuth = requireAuth)

    suspend fun delete(
        path: String,
        body: JsonObject? = null,
        query: Map<String, String?> = emptyMap(),
        requireAuth: Boolean = true,
    ): JsonElement? = execute(HttpMethod.Delete, path, query, body = body, requireAuth = requireAuth)

    /**
     * PUTs a file to a one-time signed storage upload URL from the portal. No API key or session is sent: the
     * URL itself carries the permission, for one path only.
     */
    suspend fun uploadToSignedUrl(url: String, bytes: ByteArray, contentType: String) {
        val response = http.request(url) {
            this.method = HttpMethod.Put
            contentType(ContentType.parse(contentType))
            setBody(bytes)
        }
        val status = response.status.value
        if (BuildConfig.DEBUG) Log.d(TAG, "PUT signed upload -> $status")
        if (status >= 400) {
            throw PortalApiException(status, "upload_failed", if (status == 413) "That file is too large." else "The upload didn't go through. Try again.")
        }
    }

    private suspend fun execute(
        method: HttpMethod,
        path: String,
        query: Map<String, String?>,
        body: JsonObject?,
        requireAuth: Boolean,
    ): JsonElement? = try {
        send(method, path, query, body, if (requireAuth) resolveAccessToken() else null)
    } catch (e: PortalApiException) {
        // An expired access token is normal after the app sat in the background. Refresh the session once
        // and retry before treating it as a sign-out (a still-valid refresh token must not log the driver out).
        if (!requireAuth || !e.isAuthFailure) throw e
        val refreshed = refreshAccessToken() ?: throw e
        send(method, path, query, body, refreshed)
    }

    private suspend fun send(
        method: HttpMethod,
        path: String,
        query: Map<String, String?>,
        body: JsonObject?,
        token: String?,
    ): JsonElement? {
        val url = buildUrl(path)
        val apiKey = AppConfig.portalApiKey

        val response = http.request(url) {
            this.method = method
            headers {
                append("x-api-key", apiKey)
                if (!token.isNullOrBlank()) {
                    append("Authorization", "Bearer $token")
                }
            }
            query.forEach { (key, value) ->
                if (!value.isNullOrBlank()) parameter(key, value)
            }
            if (body != null) {
                contentType(ContentType.Application.Json)
                setBody(body.toString())
            }
        }

        val status = response.status.value
        val rawText = response.bodyAsText()
        if (BuildConfig.DEBUG) {
            Log.d(TAG, "${method.value} $path -> $status")
        }

        val root = runCatching {
            SupabaseProvider.json.parseToJsonElement(rawText) as? JsonObject
        }.getOrNull()

        if (root == null) {
            if (status >= 400) {
                throw PortalApiException(status, null, "Server error (HTTP $status)")
            }
            return null
        }

        val ok = root["ok"]?.jsonPrimitive?.booleanOrNull == true
        if (status >= 400 || !ok) {
            val errObj = root.obj("error")
            val errCode = errObj?.str("code")
            val errMsg = errObj?.str("message") ?: "API request failed (HTTP $status)"
            throw PortalApiException(status, errCode, errMsg, errObj)
        }

        return root["data"]
    }

    private fun buildUrl(path: String): String {
        val base = AppConfig.portalBaseUrl.trimEnd('/')
        val cleanPath = if (path.startsWith("/")) path else "/$path"
        return "$base$cleanPath"
    }

    private suspend fun resolveAccessToken(): String {
        val auth = SupabaseProvider.client.auth
        auth.awaitInitialization()
        val current = auth.currentSessionOrNull()?.accessToken
        if (!current.isNullOrBlank()) return current
        runCatching { auth.refreshCurrentSession() }
        return auth.currentSessionOrNull()?.accessToken
            ?.takeIf { it.isNotBlank() }
            ?: throw PortalApiException(401, "missing_supabase_token", "No active Supabase session.")
    }

    /** Forces a session refresh; null when there is no session or the refresh token is no longer valid. */
    private suspend fun refreshAccessToken(): String? {
        val auth = SupabaseProvider.client.auth
        return runCatching { auth.refreshCurrentSession() }.getOrNull()
            ?.let { auth.currentSessionOrNull()?.accessToken?.takeIf(String::isNotBlank) }
    }
}
