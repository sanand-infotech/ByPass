package com.urbroute.captain

import android.app.Application
import com.urbroute.captain.data.AuthRepository
import com.urbroute.captain.push.CaptainMessagingService

/** Holds the app-wide objects. Features reach them through [CaptainApp.container]. */
class CaptainApp : Application() {
    override fun onCreate() {
        super.onCreate()
        instance = this
        // Channel for trip pushes, created up front so background pushes shown by the system use it.
        CaptainMessagingService.ensureChannel(this)
    }

    val auth: AuthRepository by lazy { AuthRepository() }

    companion object {
        lateinit var instance: CaptainApp
            private set
    }
}
