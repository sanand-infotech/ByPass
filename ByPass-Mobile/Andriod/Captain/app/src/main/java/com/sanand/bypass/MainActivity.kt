package com.sanand.bypass

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import com.sanand.bypass.core.DebugFlags
import com.sanand.bypass.push.PushRouter
import com.sanand.bypass.push.PushTarget
import com.sanand.bypass.ui.RootScreen
import com.sanand.bypass.ui.theme.AppearanceMode
import com.sanand.bypass.ui.theme.CaptainTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)
        DebugFlags.read(intent)
        // Opened from a push notification (cold start): the main screen opens the trip once signed in.
        if (savedInstanceState == null) handlePush(intent)
        // Opened by Apple sign-in returning from the browser.
        if (savedInstanceState == null) ByPassApp.instance.auth.completeBrowserSignIn(intent)
        AppearanceMode.load(this)
        enableEdgeToEdge()
        setContent {
            CaptainTheme { RootScreen() }
        }
    }

    /** A push notification tapped while the app is running (launchMode singleTop). */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handlePush(intent)
        ByPassApp.instance.auth.completeBrowserSignIn(intent)
    }

    private fun handlePush(intent: Intent?) {
        PushTarget.from(intent?.extras)?.let(PushRouter::opened)
    }
}
