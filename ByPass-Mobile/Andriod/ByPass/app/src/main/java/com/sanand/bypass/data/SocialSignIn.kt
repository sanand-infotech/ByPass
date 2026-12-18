package com.sanand.bypass.data

import java.security.MessageDigest
import java.security.SecureRandom

/**
 * Rules for "Continue with Google" (Android has no Apple sign-in), kept free of Android types so they can be
 * unit-tested. An office driver's Google account opens the office app when its email is the one the office
 * registered (Supabase links the two by verified email); any other account goes to pilot/passenger onboarding.
 */
object SocialSignIn {
    enum class Provider(val title: String) { Google("Google") }

    /** A fresh random nonce. Google gets [hash] of it inside the ID token; Supabase gets the raw value to compare. */
    fun newNonce(): String {
        val bytes = ByteArray(32).also { SecureRandom().nextBytes(it) }
        return bytes.joinToString("") { "%02x".format(it) }
    }

    /** SHA-256 of [raw] as lowercase hex, the form Google expects for `nonce`. */
    fun hash(raw: String): String =
        MessageDigest.getInstance("SHA-256").digest(raw.toByteArray()).joinToString("") { "%02x".format(it) }

    /** Signed in, but the account has no active driver record (403 `user_inactive` from the portal). */
    fun notLinkedMessage(provider: Provider): String =
        "This ${provider.title} account isn't linked to a driver. Sign in with the email your office registered, " +
            "or ask your dispatcher to add it."

    /** What to tell the driver when the sign-in failed. Null means the driver closed it: say nothing. */
    fun failureMessage(provider: Provider, error: Throwable): String? {
        val type = error::class.java.simpleName
        val text = (error.message ?: "").lowercase()
        return when {
            "cancel" in type.lowercase() || "cancel" in text || "access_denied" in text -> null
            type == "NoCredentialException" || "no credentials" in text ->
                "No Google account is signed in on this phone. Add one in Settings, or sign in with email."
            "unable to resolve host" in text || "failed to connect" in text || "timeout" in text || "network" in text ->
                "No internet connection. Please try again."
            "provider is not enabled" in text || "unsupported provider" in text ->
                "${provider.title} sign-in isn't available yet. Sign in with your email and password."
            else -> "${provider.title} sign-in didn't work. Please try again, or sign in with email."
        }
    }
}
