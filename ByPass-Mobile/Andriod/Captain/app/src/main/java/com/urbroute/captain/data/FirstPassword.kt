package com.urbroute.captain.data

import com.urbroute.captain.data.api.PortalApiException

/**
 * Rules for the password a driver creates on first sign-in. Must match the portal's
 * src/lib/auth/password-policy.ts, which enforces them again on the server.
 */
object FirstPassword {
    const val MIN = 8
    const val MAX = 72

    data class Rule(val label: String, val met: Boolean)

    /** The checklist shown under the field, ticked as the driver types. */
    fun rules(password: String): List<Rule> = listOf(
        Rule("At least $MIN characters", password.length >= MIN && password.toByteArray().size <= MAX),
        Rule("A letter and a number", password.any { it.isLetter() && it.code < 128 } && password.any { it.isDigit() }),
        Rule("No space at the start or end", password.isNotEmpty() && password.trim() == password),
    )

    /** Why the password can't be saved yet, or null when it can. */
    fun problem(password: String, confirm: String, temporary: String? = null): String? = when {
        password.isEmpty() -> "Enter a new password."
        rules(password).any { !it.met } -> rules(password).first { !it.met }.let { "Password needs: ${it.label.lowercase()}." }
        temporary != null && password == temporary -> "Choose a password different from your temporary one."
        password != confirm -> "The passwords don't match."
        else -> null
    }

    /** What to show when the portal refuses the save. */
    fun saveErrorMessage(error: Throwable): String {
        val api = error as? PortalApiException ?: return "No internet connection. Please try again."
        return when (api.code) {
            "weak_password", "wrong_password", "current_password_required" -> api.message
            else -> "We couldn't save your password. Please try again."
        }
    }
}
