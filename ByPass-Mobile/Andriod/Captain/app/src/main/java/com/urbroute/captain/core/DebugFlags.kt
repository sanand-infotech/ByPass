package com.urbroute.captain.core

import android.content.Intent
import com.urbroute.captain.BuildConfig

/**
 * Design and test switches, read from launch extras in debug builds only. Same names as the iOS
 * launch arguments, e.g. `adb shell am start -n com.urbroute.captain/.MainActivity --ez mockData true`.
 *
 * - mockData: sample data, no network, no account
 * - skipSetup: skip the first-login setup steps
 * - firstLogin: with mockData, show the mandatory "Create your password" screen first
 * - mockEmpty / mockAllDone: empty-state screenshots
 * - startTab: home | trips | open | account
 * - tripsFilter: all | upcoming | completed
 * - panel: collapsed | medium | expanded
 * - openPull: out | in
 * - runTrip: trip id to open the run screen for
 * - openShiftHistory: open Shift history on launch
 * - openEarnings: open Earnings on launch
 * - openSupport / openProfile: open Support or the Driver profile on launch
 * - openTrip <id>: open that trip's detail screen on launch
 * - shiftRange: 7 | 30 | month | day | span, preselects a Shift history date filter
 * - shiftPicker: open the Shift history date picker
 */
object DebugFlags {
    var mockData = false; private set
    var skipSetup = false; private set
    var firstLogin = false; private set
    var mockEmpty = false; private set
    var mockAllDone = false; private set
    var startTab: String? = null; private set
    var tripsFilter: String? = null; private set
    var panel: String? = null; private set
    var openPull: String? = null; private set
    var runTrip: Long? = null; private set
    var openTrip: Long? = null; private set
    var openShiftHistory = false; private set
    var openEarnings = false; private set
    var openSupport = false; private set
    var openProfile = false; private set
    var shiftRange: String? = null; private set
    var shiftPicker = false; private set

    /**
     * Demo started from the sign-in screen ("Explore the demo", also in release builds when
     * [AppConfig.demoModeEnabled]): the same sample data as [mockData], until the driver leaves it.
     */
    var isDemo = false; private set

    fun startDemo() {
        isDemo = true
        mockData = true
    }

    fun endDemo() {
        if (!isDemo) return
        isDemo = false
        mockData = false
    }

    fun read(intent: Intent?) {
        if (!BuildConfig.DEBUG || intent == null) return
        mockData = intent.getBooleanExtra("mockData", false)
        skipSetup = intent.getBooleanExtra("skipSetup", false)
        firstLogin = intent.getBooleanExtra("firstLogin", false)
        mockEmpty = intent.getBooleanExtra("mockEmpty", false)
        mockAllDone = intent.getBooleanExtra("mockAllDone", false)
        startTab = intent.getStringExtra("startTab")
        tripsFilter = intent.getStringExtra("tripsFilter")
        panel = intent.getStringExtra("panel")
        openPull = intent.getStringExtra("openPull")
        runTrip = intent.getStringExtra("runTrip")?.toLongOrNull()
            ?: intent.getLongExtra("runTrip", -1L).takeIf { it > 0 }
        openTrip = intent.getStringExtra("openTrip")?.toLongOrNull()
        openShiftHistory = intent.getBooleanExtra("openShiftHistory", false)
        openEarnings = intent.getBooleanExtra("openEarnings", false)
        openSupport = intent.getBooleanExtra("openSupport", false)
        openProfile = intent.getBooleanExtra("openProfile", false)
        shiftRange = intent.getStringExtra("shiftRange")
        shiftPicker = intent.getBooleanExtra("shiftPicker", false)
    }
}
