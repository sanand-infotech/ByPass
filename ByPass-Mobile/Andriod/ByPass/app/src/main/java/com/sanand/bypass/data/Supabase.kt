package com.sanand.bypass.data

import com.sanand.bypass.core.AppConfig
import io.github.jan.supabase.SupabaseClient
import io.github.jan.supabase.auth.Auth
import io.github.jan.supabase.auth.FlowType
import io.github.jan.supabase.createSupabaseClient
import io.github.jan.supabase.postgrest.Postgrest
import kotlinx.serialization.json.Json

/**
 * One Supabase client for the app. The session is saved on the device by the Auth plugin
 * and its JWT is forwarded to the Portal REST API by `PortalApiClient`. Postgrest is only used for
 * RPCs the database exposes to drivers directly (`driver_earnings_summary`).
 */
object SupabaseProvider {
    val json = Json {
        ignoreUnknownKeys = true
        explicitNulls = true
        encodeDefaults = true
        isLenient = true
    }

    @Volatile private var instance: SupabaseClient? = null

    /** Throws [AppConfig.ConfigError] when the build has no Supabase settings. */
    val client: SupabaseClient
        get() = instance ?: synchronized(this) {
            instance ?: createSupabaseClient(AppConfig.supabaseUrl, AppConfig.supabaseAnonKey) {
                install(Auth) {
                    flowType = FlowType.PKCE
                }
                install(Postgrest)
            }.also { instance = it }
        }
}
