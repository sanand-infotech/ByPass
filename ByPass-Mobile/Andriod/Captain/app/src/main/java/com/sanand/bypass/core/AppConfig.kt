package com.sanand.bypass.core

import com.sanand.bypass.BuildConfig

/**
 * Runtime environment configuration injected at build time from `env.properties`
 * (with `local.properties` overrides).
 */
object AppConfig {
    class ConfigError(message: String) : Exception(message)

    val portalBaseUrl: String
        get() = BuildConfig.PORTAL_BASE_URL.trim().trimEnd('/').also {
            if (!it.startsWith("http://") && !it.startsWith("https://")) {
                throw ConfigError("PORTAL_BASE_URL is missing. Add portal.baseUrl to env.properties and rebuild.")
            }
        }

    val portalApiKey: String
        get() = BuildConfig.PORTAL_API_KEY.trim().also {
            if (it.isEmpty()) {
                throw ConfigError("PORTAL_API_KEY is missing. Add portal.apiKey to env.properties and rebuild.")
            }
        }

    val portalApiPrefix: String
        get() = BuildConfig.PORTAL_API_PREFIX.trim().ifEmpty { "/api/v1" }.let { prefix ->
            val withLeading = if (prefix.startsWith("/")) prefix else "/$prefix"
            withLeading.trimEnd('/')
        }

    val supabaseUrl: String
        get() = BuildConfig.SUPABASE_URL.trim().also {
            if (!it.startsWith("https://")) {
                throw ConfigError("SUPABASE_URL is missing. Add supabase.url to env.properties and rebuild.")
            }
        }

    val supabaseAnonKey: String
        get() = BuildConfig.SUPABASE_ANON_KEY.trim().also {
            if (it.isEmpty()) {
                throw ConfigError("SUPABASE_ANON_KEY is missing. Add supabase.anonKey to env.properties and rebuild.")
            }
        }

    val backendApiUrl: String?
        get() = BuildConfig.BACKEND_API_URL.trim().takeIf { it.isNotEmpty() }?.also {
            if (!it.startsWith("https://")) {
                throw ConfigError("BACKEND_API_URL must use HTTPS.")
            }
        }?.trimEnd('/')

    val notificationsUrl: String
        get() = backendApiUrl?.plus("/api/v1/notifications")
            ?: supabaseUrl.trimEnd('/') + "/functions/v1/trips_notifications"

    // Store-review features --------------------------------------------------------------------------------

    /** Google "Web application" OAuth client id. Null hides "Continue with Google". */
    val googleWebClientId: String?
        get() = BuildConfig.GOOGLE_WEB_CLIENT_ID.trim().takeIf { it.endsWith(".apps.googleusercontent.com") }

    /** "Continue with Apple" (browser sign-in). Needs the Apple provider enabled in Supabase. */
    val appleSignInEnabled: Boolean get() = BuildConfig.APPLE_SIGN_IN

    /** "Explore the demo" on the sign-in screen: sample data, nothing sent. */
    val demoModeEnabled: Boolean get() = BuildConfig.DEMO_MODE

    /** links.privacyUrl, or the portal's /privacy page when not set. */
    val privacyUrl: String get() = BuildConfig.PRIVACY_URL.trim().ifEmpty { portalPage("/privacy") }

    /** links.termsUrl, or the portal's /terms page when not set. */
    val termsUrl: String get() = BuildConfig.TERMS_URL.trim().ifEmpty { portalPage("/terms") }

    /** links.helpUrl, or the portal's home page when not set. */
    val helpUrl: String get() = BuildConfig.HELP_URL.trim().ifEmpty { portalPage("") }

    private fun portalPage(path: String): String = runCatching { portalBaseUrl + path }.getOrDefault("")

    /** Support inbox for "Email support". Null hides that row. */
    val supportEmail: String? get() = BuildConfig.SUPPORT_EMAIL.trim().takeIf { "@" in it }

    /** Where Supabase sends the browser back after Apple sign-in. Must be in Supabase's redirect allow list. */
    const val AUTH_CALLBACK_SCHEME = "bypass"
    const val AUTH_CALLBACK_HOST = "login-callback"
}
