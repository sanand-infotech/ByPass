package com.urbroute.captain.data

import com.urbroute.captain.core.AppConfig
import io.github.jan.supabase.SupabaseClient
import io.github.jan.supabase.auth.Auth
import io.github.jan.supabase.auth.FlowType
import io.github.jan.supabase.createSupabaseClient
import kotlinx.serialization.json.Json

/**
 * One Supabase Auth client for the app. The session is saved on the device by the Auth plugin
 * and its JWT is forwarded to the Portal REST API by `PortalApiClient`.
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
                    // Apple sign-in returns to the app through this link; PKCE keeps the code useless to
                    // any other app that registers the same scheme.
                    flowType = FlowType.PKCE
                    scheme = AppConfig.AUTH_CALLBACK_SCHEME
                    host = AppConfig.AUTH_CALLBACK_HOST
                }
            }.also { instance = it }
        }
}
