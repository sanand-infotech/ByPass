package com.urbroute.captain.data

import android.content.SharedPreferences

/**
 * The guided setup (signature, photo, licence, vehicle) runs once per driver on this device: the first time they
 * sign in. After that, anything still missing is listed under Account instead of blocking every launch.
 * Same rules as iOS SetupGate.
 */
object SetupGate {
    /**
     * Run the guided setup only when it hasn't run before for this driver, we actually know what is on file
     * (a failed load must never look like "nothing uploaded"), and something is missing.
     */
    fun shouldRun(alreadyShown: Boolean, documentsKnown: Boolean, hasMissing: Boolean): Boolean =
        !alreadyShown && documentsKnown && hasMissing

    /** "live-42" / "sample-1", so the demo driver never marks a real driver's setup as seen. */
    fun sessionKey(userId: Long, sample: Boolean): String = "${if (sample) "sample" else "live"}-$userId"

    private fun key(sessionKey: String) = "setup.shown.$sessionKey"

    fun wasShown(prefs: SharedPreferences, sessionKey: String): Boolean = prefs.getBoolean(key(sessionKey), false)

    fun markShown(prefs: SharedPreferences, sessionKey: String) {
        prefs.edit().putBoolean(key(sessionKey), true).apply()
    }

    const val PREFS = "captain_setup"
}
