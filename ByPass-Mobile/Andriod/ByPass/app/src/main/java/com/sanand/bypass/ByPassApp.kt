package com.sanand.bypass

import android.app.Application
import com.sanand.bypass.data.AuthRepository
import com.sanand.bypass.push.ByPassMessagingService

/** Holds the app-wide objects. Features reach them through [ByPassApp.container]. */
class ByPassApp : Application() {
    override fun onCreate() {
        super.onCreate()
        instance = this
        // Channel for trip pushes, created up front so background pushes shown by the system use it.
        ByPassMessagingService.ensureChannel(this)
        com.sanand.bypass.push.MobilityPush.ensureChannels(this)
    }

    val auth: AuthRepository by lazy { AuthRepository() }

    companion object {
        lateinit var instance: ByPassApp
            private set
    }
}
