package com.sanand.bypass.data

import android.content.Context
import android.util.Log
import com.sanand.bypass.BuildConfig
import com.sanand.bypass.core.AppConfig
import com.sanand.bypass.core.DebugFlags
import com.sanand.bypass.data.api.PortalApiException
import com.sanand.bypass.data.api.PortalApiFunctions
import com.sanand.bypass.data.mobility.AppMode
import com.sanand.bypass.data.mobility.MobilityMe
import com.sanand.bypass.data.mobility.MobilityRole
import com.sanand.bypass.data.mobility.ModeStore
import com.sanand.bypass.data.mobility.OnboardingDraft
import com.sanand.bypass.data.mock.MockData
import com.sanand.bypass.data.model.DbUser
import io.github.jan.supabase.auth.OtpType
import io.github.jan.supabase.auth.auth
import io.github.jan.supabase.auth.exception.TokenExpiredException
import io.github.jan.supabase.auth.providers.Google
import io.github.jan.supabase.auth.providers.builtin.Email
import io.github.jan.supabase.auth.providers.builtin.IDToken
import io.github.jan.supabase.auth.status.SessionStatus
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/**
 * Signs people in and decides where they go next.
 * - Office drivers: email/password (or Google with the same email), load the `users` row. Port of the iOS
 *   AuthService.
 * - Pilots and passengers: Google (Android has no Apple sign-in; iOS offers both), then onboarding the first time (the portal's `/api/v1/mobility` routes).
 * A login with several roles opens the last one used on this phone; the role switcher changes it.
 */
class AuthRepository {
    sealed interface Phase {
        data object Loading : Phase
        data class SignedOut(val message: String? = null) : Phase
        data class Driver(val user: DbUser) : Phase
        /** Signed in with the emailed temporary password: must create their own before anything else. */
        data class MustChangePassword(val user: DbUser) : Phase
        data object NotDriver : Phase
        /** Signed in with Google for the first time: asks for mobile, city, emergency contact and roles. */
        data class Onboarding(
            val me: MobilityMe,
            val suggestedName: String?,
            val email: String?,
            /** Started from the office driver app: "Cancel" goes back there instead of signing out. */
            val fromOrganization: Boolean = false,
        ) : Phase
        /** Passenger or Pilot mode. */
        data class Mobility(val me: MobilityMe, val mode: AppMode) : Phase
        /** Every public role on this login is suspended, and it is not an office driver. */
        data class Suspended(val reason: String?) : Phase
        data class NotFound(val authUserId: String?) : Phase
        data class ConfigError(val message: String) : Phase
        data class Failed(val message: String) : Phase
    }

    private val _phase = MutableStateFlow<Phase>(Phase.Loading)
    val phase: StateFlow<Phase> = _phase

    /** The pilot/passenger side of this login; null before it loads, in the demo, or when the server lacks it. */
    private val _mobility = MutableStateFlow<MobilityMe?>(null)
    val mobility: StateFlow<MobilityMe?> = _mobility

    val currentUser: DbUser? get() = when (val p = phase.value) {
        is Phase.Driver -> p.user
        is Phase.MustChangePassword -> p.user
        else -> null
    }

    /**
     * The password typed at sign-in, kept in memory only until the first-login password is saved, so the
     * portal can check the new one differs. Never written to disk or logged.
     */
    private var signInPassword: String? = null

    /** Called once at launch: reuse a saved session if there is one. */
    suspend fun restore() {
        if (DebugFlags.mockData) {
            _phase.value = if (DebugFlags.firstLogin) Phase.MustChangePassword(MockData.user) else Phase.Driver(MockData.user)
            return
        }
        try {
            val client = SupabaseProvider.client
            client.auth.awaitInitialization()
            val session = client.auth.currentSessionOrNull()
            val userId = session?.user?.id
            if (userId == null) {
                _phase.value = Phase.SignedOut()
                return
            }
            loadAccount(userId)
        } catch (e: AppConfig.ConfigError) {
            _phase.value = Phase.ConfigError(e.message ?: "Setup needed")
        } catch (e: Exception) {
            log("restore failed", e)
            _phase.value = Phase.SignedOut()
        }
    }

    suspend fun signIn(email: String, password: String) {
        try {
            val auth = SupabaseProvider.client.auth
            auth.signInWith(Email) {
                this.email = email.trim().lowercase()
                this.password = password.trim()
            }
            val userId = auth.currentUserOrNull()?.id ?: throw IllegalStateException("No session after sign-in")
            signInPassword = password.trim()
            loadAccount(userId)
            if (_phase.value !is Phase.MustChangePassword) signInPassword = null
        } catch (e: Exception) {
            signInPassword = null
            log("sign-in failed", e)
            _phase.value = Phase.SignedOut(friendlyMessage(e))
        }
    }

    // Demo: sample data, no account, nothing sent. Leaving it (Account > Exit demo) returns to sign-in.

    /** "Explore the demo" on the sign-in screen. */
    fun startDemo() {
        if (!AppConfig.demoModeEnabled && !BuildConfig.DEBUG) return
        DebugFlags.startDemo()
        com.sanand.bypass.ui.state.DriverSession.reset()
        _phase.value = Phase.Driver(MockData.user)
    }

    val isDemo: Boolean get() = DebugFlags.isDemo

    // Sign in with Google (system account sheet). Supabase links the account to the driver
    // the office created when the verified emails match; any other account goes to pilot/passenger onboarding.

    /** Shown on the sign-in screen while Google sign-in is in progress. */
    private val _socialBusy = MutableStateFlow<SocialSignIn.Provider?>(null)
    val socialBusy: StateFlow<SocialSignIn.Provider?> = _socialBusy

    /** [activityContext] shows the Google account sheet. */
    suspend fun signInWithGoogle(activityContext: Context) {
        val clientId = AppConfig.googleWebClientId ?: return
        if (_socialBusy.value != null) return
        _socialBusy.value = SocialSignIn.Provider.Google
        try {
            val token = GoogleSignIn.requestIdToken(activityContext, clientId)
            val auth = SupabaseProvider.client.auth
            auth.signInWith(IDToken) {
                idToken = token.idToken
                provider = Google
                nonce = token.rawNonce
            }
            val userId = auth.currentUserOrNull()?.id ?: throw IllegalStateException("No session after Google sign-in")
            loadDriverAfterSocial(userId, SocialSignIn.Provider.Google)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            log("google sign-in failed", e)
            _phase.value = Phase.SignedOut(SocialSignIn.failureMessage(SocialSignIn.Provider.Google, e))
        } finally {
            _socialBusy.value = null
        }
    }

    /**
     * Like [loadAccount]. When the server has no pilot/passenger accounts yet, an account without a driver record
     * is signed out with a clear message, as before.
     */
    private suspend fun loadDriverAfterSocial(userId: String, provider: SocialSignIn.Provider) {
        loadAccount(userId)
        if (_phase.value is Phase.NotFound && _mobility.value == null) {
            runCatching { SupabaseProvider.client.auth.signOut() }
            _phase.value = Phase.SignedOut(SocialSignIn.notLinkedMessage(provider))
        }
    }

    suspend fun signOut() {
        if (DebugFlags.isDemo) {
            DebugFlags.endDemo()
            com.sanand.bypass.ui.state.DriverSession.reset()
            _phase.value = Phase.SignedOut()
            return
        }
        if (!DebugFlags.mockData) {
            // Like Flutter's logoutUser: stop this device's pushes for the driver, while the session still allows the write.
            currentUser?.let { com.sanand.bypass.push.PushTokens.clear(it.id) }
            if (_mobility.value?.account != null) com.sanand.bypass.push.MobilityPush.clear()
            runCatching { SupabaseProvider.client.auth.signOut() }
        }
        signInPassword = null
        _mobility.value = null
        ModeStore.clear()
        com.sanand.bypass.data.mobility.RideCodeStore.clear()
        com.sanand.bypass.location.RidePinger.stop(com.sanand.bypass.ByPassApp.instance)
        com.sanand.bypass.ui.state.DriverSession.reset()
        _phase.value = Phase.SignedOut()
    }

    /**
     * First sign-in: saves the driver's own password through the portal (which also clears the
     * "must change password" flag), then continues into the app. The session stays valid.
     */
    suspend fun createOwnPassword(newPassword: String) {
        val p = _phase.value as? Phase.MustChangePassword ?: return
        if (DebugFlags.mockData) {
            delay(500)
            _phase.value = Phase.Driver(p.user.copy(mustChangePassword = false))
            return
        }
        PortalApiFunctions.setOwnPassword(newPassword, signInPassword)
        signInPassword = null
        loadDriver(p.user.uuid ?: return)
    }

    /**
     * The saved sign-in can no longer be renewed (expired, revoked or the refresh token was rejected): every
     * request would fail and screens would look empty. Send the driver back to sign-in with a clear message.
     */
    suspend fun expireSession() {
        val p = _phase.value
        if (DebugFlags.mockData || (currentUser == null && p !is Phase.Mobility && p !is Phase.Onboarding)) return
        signInPassword = null
        _mobility.value = null
        runCatching { SupabaseProvider.client.auth.clearSession() }
        com.sanand.bypass.ui.state.DriverSession.reset()
        _phase.value = Phase.SignedOut("Your session expired. Please sign in again.")
    }

    /** Call from a failed load: if the cause is an expired sign-in, end the session. Returns true if it was. */
    suspend fun handleAuthFailure(error: Throwable): Boolean {
        var cause: Throwable? = error
        while (cause != null) {
            if (cause is PortalApiException && cause.isAuthFailure) {
                expireSession()
                return true
            }
            val text = (cause.message ?: "").lowercase()
            if (cause is TokenExpiredException || "jwt expired" in text || "token has expired" in text) {
                expireSession()
                return true
            }
            cause = cause.cause.takeIf { it !== cause }
        }
        return false
    }

    /** Watches the session for the life of the app and ends it when it can no longer be renewed. */
    suspend fun watchSession() {
        if (DebugFlags.mockData) return
        try {
            SupabaseProvider.client.auth.sessionStatus.collect { status ->
                if (status is SessionStatus.NotAuthenticated && !status.isSignOut) expireSession()
            }
        } catch (e: AppConfig.ConfigError) {
            // No Supabase settings: nothing to watch.
        }
    }

    // Forgot password: email → code from the email → new password (same flow as the portal).

    /** Step 1: the portal sends a code only when the email belongs to an active driver. */
    suspend fun sendPasswordResetCode(email: String) {
        if (DebugFlags.mockData) {
            delay(500)
            return
        }
        PortalApiFunctions.requestPasswordReset(PasswordReset.normalizeEmail(email))
    }

    /** Step 2: checks the code with Supabase Auth. On success Supabase opens a short recovery session. */
    suspend fun verifyPasswordResetCode(email: String, code: String) {
        if (DebugFlags.mockData) {
            delay(500)
            if (PasswordReset.cleanCode(code) != MOCK_RESET_CODE) throw IllegalArgumentException("Token has expired or is invalid")
            return
        }
        SupabaseProvider.client.auth.verifyEmailOtp(
            type = OtpType.Email.RECOVERY,
            email = PasswordReset.normalizeEmail(email),
            token = PasswordReset.cleanCode(code),
        )
    }

    /** Step 3: saves the new password, then ends the recovery session so the driver signs in with it. */
    suspend fun setNewPassword(password: String) {
        if (DebugFlags.mockData) {
            delay(500)
            return
        }
        val auth = SupabaseProvider.client.auth
        auth.updateUser { this.password = password }
        runCatching { auth.signOut() }
    }

    /** Leaving the reset after the code was accepted: drop the recovery session instead of keeping the driver signed in. */
    suspend fun abandonPasswordReset() {
        if (DebugFlags.mockData || _phase.value is Phase.Driver) return
        runCatching { SupabaseProvider.client.auth.signOut() }
    }

    /** Startup watchdog: stop the splash after [seconds] and offer a retry. */
    suspend fun expireStartupIfStuck(seconds: Long = 15) {
        delay(seconds * 1000)
        if (_phase.value is Phase.Loading) {
            _phase.value = Phase.Failed("We could not reach the server. Check your internet connection and try again.")
        }
    }

    suspend fun retryStartup() {
        _phase.value = Phase.Loading
        restore()
    }

    /** Re-reads the signed-in user's row, e.g. after saving a signature. */
    suspend fun reloadCurrentUser() {
        val uuid = currentUser?.uuid ?: return
        if (DebugFlags.mockData) return
        loadDriver(uuid)
    }

    // Pilot and passenger accounts ------------------------------------------------------------------------------

    /**
     * Where a signed-in login goes: the office driver app, Passenger or Pilot mode, or onboarding.
     * If the server can't answer for pilot/passenger accounts (an older portal, or it failed), the office flow
     * runs exactly as before, so office drivers are never blocked by it.
     */
    private suspend fun loadAccount(userId: String) {
        val me = try {
            PortalApiFunctions.getMobilityMe()
        } catch (e: CancellationException) {
            throw e
        } catch (e: PortalApiException) {
            if (e.isAuthFailure) {
                _phase.value = Phase.SignedOut("Your session expired. Please sign in again.")
                return
            }
            log("mobility lookup failed (${e.statusCode}/${e.code})", e)
            null
        } catch (e: Exception) {
            log("mobility lookup failed", e)
            null
        }
        _mobility.value = me
        if (me == null) {
            loadDriver(userId)
            return
        }
        route(me, userId)
    }

    private suspend fun route(me: MobilityMe, userId: String) {
        val mode = me.startMode(ModeStore.load())
        when {
            mode == AppMode.Organization -> loadDriver(userId)
            mode != null -> _phase.value = Phase.Mobility(me, mode)
            me.onboardingRequired -> {
                val user = runCatching { SupabaseProvider.client.auth.currentUserOrNull() }.getOrNull()
                val meta = user?.userMetadata
                val name = listOf("full_name", "name").firstNotNullOfOrNull { key -> meta?.str(key)?.takeIf { it.isNotBlank() } }
                _phase.value = Phase.Onboarding(me, name, user?.email)
            }
            else -> _phase.value = Phase.Suspended(me.suspendedReason)
        }
    }

    /** An office driver adding Passenger or Pilot for the first time: the account is created by onboarding. */
    fun startOnboarding() {
        val me = _mobility.value ?: return
        if (!me.onboardingRequired) return
        val user = currentUser
        val authUser = runCatching { SupabaseProvider.client.auth.currentUserOrNull() }.getOrNull()
        _phase.value = Phase.Onboarding(me, user?.name, user?.email ?: authUser?.email, fromOrganization = true)
    }

    /** Sends the onboarding form; on success opens the first chosen role. Errors are thrown for the form to show. */
    suspend fun completeOnboarding(draft: OnboardingDraft) {
        val me = PortalApiFunctions.mobilityOnboard(draft)
        _mobility.value = me
        val first = draft.roles.minByOrNull { it.ordinal }?.mode
        if (first != null && first in me.modes) ModeStore.save(first)
        route(me, me.account?.id ?: return)
    }

    /** Adds Passenger or Pilot to this login and switches to it. */
    suspend fun addRole(role: MobilityRole) {
        val me = PortalApiFunctions.mobilityAddRole(role)
        _mobility.value = me
        if (role.mode in me.modes) {
            ModeStore.save(role.mode)
            com.sanand.bypass.ui.state.DriverSession.reset()
            _phase.value = Phase.Mobility(me, role.mode)
        }
    }

    /** Saves profile changes and keeps the current mode. */
    suspend fun updateProfile(
        name: String? = null,
        mobile: String? = null,
        cityId: Long? = null,
        emergencyName: String? = null,
        emergencyPhone: String? = null,
    ) {
        val me = PortalApiFunctions.mobilityUpdateProfile(name, mobile, cityId, emergencyName, emergencyPhone)
        applyMe(me)
    }

    /** Re-reads the account, e.g. on pull to refresh (a pilot may have been approved meanwhile). */
    suspend fun refreshMobility() {
        if (_mobility.value == null) return
        applyMe(PortalApiFunctions.getMobilityMe())
    }

    /** Keeps the current mode if it is still allowed (a role can be suspended meanwhile), else re-routes. */
    private suspend fun applyMe(me: MobilityMe) {
        _mobility.value = me
        val p = _phase.value as? Phase.Mobility ?: return
        if (p.mode in me.modes) {
            _phase.value = Phase.Mobility(me, p.mode)
        } else {
            ModeStore.clear()
            route(me, me.account?.id ?: return)
        }
    }

    /** Role switcher. Office mode reloads the driver record; the others open straight away. */
    suspend fun switchMode(mode: AppMode) {
        val me = _mobility.value ?: return
        if (mode !in me.modes) return
        ModeStore.save(mode)
        if (mode == AppMode.Organization) {
            val userId = me.account?.id
                ?: runCatching { SupabaseProvider.client.auth.currentUserOrNull()?.id }.getOrNull()
                ?: return
            _phase.value = Phase.Loading
            loadDriver(userId)
        } else {
            com.sanand.bypass.ui.state.DriverSession.reset()
            _phase.value = Phase.Mobility(me, mode)
        }
    }

    private suspend fun loadDriver(userId: String) {
        try {
            val user = PortalApiFunctions.getMe()
            if (BuildConfig.DEBUG) Log.d(TAG, "[driver-lookup] uuid=${userId.lowercase()} userId=${user.id} driverId=${user.driverId}")
            _phase.value = when {
                user.isDriver && user.mustChangePassword -> Phase.MustChangePassword(user)
                user.isDriver -> Phase.Driver(user)
                else -> Phase.NotDriver
            }
        } catch (e: PortalApiException) {
            log("driver lookup failed (${e.statusCode}/${e.code})", e)
            _phase.value = when {
                e.statusCode == 403 && e.code == "user_inactive" -> Phase.NotFound(userId.lowercase())
                e.isAuthFailure -> Phase.SignedOut("Your session expired. Please sign in again.")
                else -> Phase.Failed(friendlyMessage(e))
            }
        } catch (e: Exception) {
            log("driver lookup failed", e)
            _phase.value = Phase.Failed(friendlyMessage(e))
        }
    }

    private fun friendlyMessage(error: Exception): String {
        if (error is AppConfig.ConfigError) return error.message ?: "Setup needed"
        if (error is PortalApiException) return error.message
        val text = (error.message ?: "").lowercase()
        return when {
            "invalid login credentials" in text || "invalid_credentials" in text -> "Incorrect email or password."
            "email not confirmed" in text -> "Please verify your email address, then sign in."
            "unable to resolve host" in text || "network" in text || "timeout" in text || "failed to connect" in text ->
                "No internet connection. Please try again."
            else -> "Something went wrong. Please try again."
        }
    }

    private fun log(message: String, error: Throwable) {
        if (BuildConfig.DEBUG) Log.w(TAG, message, error)
    }

    companion object {
        private const val TAG = "ByPass"
        /** Design mode (`mockData`): the code that "arrives" by email. */
        const val MOCK_RESET_CODE = "123456"
    }
}
