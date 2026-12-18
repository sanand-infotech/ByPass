package com.sanand.bypass.data.mobility

import android.content.Context
import com.sanand.bypass.ByPassApp

/** Remembers the last role used on this phone, so the app reopens in it. Cleared on sign-out. */
object ModeStore {
    private const val PREFS = "settings"
    private const val KEY = "app_mode"

    private val prefs get() = ByPassApp.instance.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun load(): AppMode? = AppMode.fromKey(prefs.getString(KEY, null))

    fun save(mode: AppMode) = prefs.edit().putString(KEY, mode.key).apply()

    fun clear() = prefs.edit().remove(KEY).apply()
}
