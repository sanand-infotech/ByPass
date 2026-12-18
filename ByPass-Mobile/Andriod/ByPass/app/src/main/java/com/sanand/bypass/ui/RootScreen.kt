package com.sanand.bypass.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import com.sanand.bypass.ByPassApp
import com.sanand.bypass.data.AuthRepository.Phase
import com.sanand.bypass.ui.account.SetupStepScreen
import com.sanand.bypass.ui.auth.BlockedScreen
import com.sanand.bypass.ui.auth.CreatePasswordScreen
import com.sanand.bypass.ui.auth.LoginScreen
import com.sanand.bypass.ui.auth.SplashScreen
import com.sanand.bypass.ui.main.MainGraph
import com.sanand.bypass.ui.mobility.MobilityHomeScreen
import com.sanand.bypass.ui.mobility.OnboardingScreen
import com.sanand.bypass.ui.state.DriverSession
import com.sanand.bypass.ui.theme.AppFont
import com.sanand.bypass.ui.theme.Brand
import com.sanand.bypass.ui.theme.Spacing
import kotlinx.coroutines.launch

/**
 * Launch gate: splash, sign-in, then either the office driver app (mandatory first password, first-login setup,
 * main tabs; port of iOS RootView) or pilot/passenger onboarding and their home. Blocked states in between.
 */
@Composable
fun RootScreen() {
    val auth = ByPassApp.instance.auth
    val phase by auth.phase.collectAsState()

    LaunchedEffect(Unit) {
        if (auth.phase.value is Phase.Loading) {
            launch { auth.expireStartupIfStuck() }
            auth.restore()
        }
    }

    LaunchedEffect(Unit) { auth.watchSession() }

    Box(Modifier.fillMaxSize()) {
        when (val p = phase) {
            Phase.Loading -> SplashScreen()
            is Phase.SignedOut -> LoginScreen(p.message)
            is Phase.MustChangePassword -> CreatePasswordScreen(p.user)
            is Phase.Driver -> {
                val user = p.user
                if (!DriverSession.documentsLoaded) {
                    LaunchedEffect(user.id) { DriverSession.refreshDocuments(user) }
                    Column(
                        Modifier.fillMaxSize(), horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(Spacing.m, Alignment.CenterVertically),
                    ) {
                        CircularProgressIndicator(color = Brand.primary)
                        Text("Loading your profile…", style = AppFont.regular(14), color = Brand.muted)
                    }
                } else {
                    val step = DriverSession.nextSetupStep(user)
                    if (step != null) {
                        // First-login setup in order: signature, profile photo, licence, vehicle. Runs once per driver on this
                        // device; postponed items are then listed under Account, not asked on every launch.
                        SetupStepScreen(step, user)
                    } else {
                        MainGraph(user)
                    }
                }
            }
            is Phase.Onboarding -> OnboardingScreen(p.suggestedName, p.email, p.fromOrganization)
            is Phase.Mobility -> MobilityHomeScreen(p.me, p.mode)
            is Phase.Suspended -> BlockedScreen(
                "Account on hold",
                (p.reason?.let { "$it\n\n" } ?: "") + "Your ByPass account can't be used right now. Contact support for help.",
                "Switch Account",
            )
            Phase.NotDriver -> BlockedScreen(
                "Only for drivers", "This app is only for drivers. Please use the app for your role.", "Switch Account",
            )
            is Phase.NotFound -> BlockedScreen(
                "We could not find your data",
                "No driver record was found for this account. Contact your administrator." +
                    (p.authUserId?.let { "\n\nAccount ID: $it" } ?: ""),
                "Switch Account",
            )
            is Phase.ConfigError -> BlockedScreen("Setup needed", p.message, null)
            is Phase.Failed -> BlockedScreen("Something went wrong", p.message, "Retry", retry = true)
        }
    }
}
