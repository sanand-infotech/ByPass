package com.urbroute.captain.data

import com.urbroute.captain.data.api.PortalApiException

/**
 * Rules for Forgot password (email → code from the email → new password), shared by the screen and tests.
 * Same rules as the portal: a code goes only to an active driver account, and passwords are 6–30 characters.
 */
object PasswordReset {
    const val MIN_PASSWORD = 6
    const val MAX_PASSWORD = 30
    /** Supabase allows one code per address every 60 seconds. */
    const val RESEND_AFTER_SECONDS = 60

    private val emailPattern = Regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")

    fun normalizeEmail(raw: String): String = raw.trim().lowercase()

    fun isValidEmail(raw: String): Boolean = emailPattern.matches(normalizeEmail(raw))

    /** Digits only, so a pasted "123 456" works. */
    fun cleanCode(raw: String): String = raw.filter { it.isDigit() }.take(10)

    /** Supabase sends 6 digits by default; projects can use up to 10. */
    fun isValidCode(raw: String): Boolean = cleanCode(raw).length in 6..10

    /** Why the new password can't be used yet, or null when it can. */
    fun passwordProblem(password: String, confirm: String): String? = when {
        password.length < MIN_PASSWORD -> "Use at least $MIN_PASSWORD characters."
        password.length > MAX_PASSWORD -> "Use $MAX_PASSWORD characters or fewer."
        password != confirm -> "The passwords don't match."
        else -> null
    }

    /** What to tell the driver when the code could not be sent. */
    fun sendErrorMessage(error: Throwable): String {
        val api = error as? PortalApiException
        return when {
            api == null -> "No internet connection. Please try again."
            api.code == "no_account" || api.statusCode == 404 ->
                "There's no driver account for this email. Check the address, or ask your dispatcher."
            api.code == "rate_limited" || api.statusCode == 429 -> "A code was sent a moment ago. Wait a minute, then try again."
            api.code == "invalid_payload" -> "Enter a valid email address."
            else -> "We couldn't send the code right now. Please try again."
        }
    }

    /** What to tell the driver when Supabase rejects the code. */
    fun verifyErrorMessage(error: Throwable): String {
        val text = (error.message ?: "").lowercase()
        return when {
            "unable to resolve host" in text || "failed to connect" in text || "timeout" in text ->
                "No internet connection. Please try again."
            "rate limit" in text || "security purposes" in text -> "Too many attempts. Wait a minute, then try again."
            else -> "That code isn't right or has expired. Check the latest email, or send a new code."
        }
    }

    /** What to tell the driver when the new password could not be saved. */
    fun updateErrorMessage(error: Throwable): String {
        val text = (error.message ?: "").lowercase()
        return when {
            "different from the old password" in text || "same_password" in text ->
                "Choose a password that's different from your current one."
            "weak" in text -> "Choose a stronger password."
            "unable to resolve host" in text || "failed to connect" in text || "timeout" in text ->
                "No internet connection. Please try again."
            else -> "We couldn't save the new password. Please try again."
        }
    }
}
