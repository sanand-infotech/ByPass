package com.urbroute.captain.data

import android.content.Context
import android.content.Intent
import android.util.Log
import com.urbroute.captain.BuildConfig
import com.urbroute.captain.core.AppConfig
import com.urbroute.captain.core.DebugFlags
import com.urbroute.captain.data.api.PortalApiException
import com.urbroute.captain.data.api.PortalApiFunctions
import com.urbroute.captain.data.mock.MockData
import com.urbroute.captain.data.model.DbUser
import io.github.jan.supabase.auth.OtpType
import io.github.jan.supabase.auth.auth
import io.github.jan.supabase.auth.exception.TokenExpiredException
import io.github.jan.supabase.auth.handleDeeplinks
import io.github.jan.supabase.auth.providers.Apple
import io.github.jan.supabase.auth.providers.Google
import io.github.jan.supabase.auth.providers.builtin.Email
import io.github.jan.supabase.auth.providers.builtin.IDToken
import io.github.jan.supabase.auth.status.SessionStatus
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/**
 * Signs drivers in and decides where they go next. Port of the iOS AuthService (and the Flutter flow):
 * email/password sign-in, load the `users` row, allow only drivers.
 */
class AuthRepository {
    sealed interface Phase {
        data object Loading : Phase
        data class SignedOut(val message: String? = null) : Phase
        data class Driver(val user: DbUser) : Phase
        /** Signed in with the emailed temporary password: must create their own before anything else. */
        data class MustChangePassword(val user: DbUser) : Phase
        data object NotDriver : Phase
        data class NotFound(val authUserId: String?) : Phase
        data class ConfigError(val message: String) : Phase
        data class Failed(val message: String) : Phase
    }

    private val _phase = MutableStateFlow<Phase>(Phase.Loading)
    val phase: StateFlow<Phase> = _phase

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
            loadDriver(userId)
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
            loadDriver(userId)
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
        com.urbroute.captain.ui.state.DriverSession.reset()
        _phase.value = Phase.Driver(MockData.user)
    }

    val isDemo: Boolean get() = DebugFlags.isDemo

    // Sign in with Google (system account sheet) or Apple (browser). Supabase links the account to the driver
    // the office created when the verified emails match; any other account is signed straight back out.

    /** Shown on the sign-in screen while Google or Apple is in progress. */
    private val _socialBusy = MutableStateFlow<SocialSignIn.Provider?>(null)
    val socialBusy: StateFlow<SocialSignIn.Provider?> = _socialBusy

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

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

    /** Opens Apple's sign-in page in the browser; [completeBrowserSignIn] finishes when it sends the driver back. */
    suspend fun signInWithApple() {
        if (!AppConfig.appleSignInEnabled || _socialBusy.value != null) return
        _socialBusy.value = SocialSignIn.Provider.Apple
        try {
            SupabaseProvider.client.auth.signInWith(Apple)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            log("apple sign-in failed", e)
            _phase.value = Phase.SignedOut(SocialSignIn.failureMessage(SocialSignIn.Provider.Apple, e))
        } finally {
            // The browser is open now; the busy state ends here so coming back without signing in is not stuck.
            _socialBusy.value = null
        }
    }

    /** The app was opened by `urbancaptain://login-callback` (Apple sign-in finished in the browser). */
    fun completeBrowserSignIn(intent: Intent) {
        val data = intent.data ?: return
        if (data.scheme != AppConfig.AUTH_CALLBACK_SCHEME || data.host != AppConfig.AUTH_CALLBACK_HOST) return
        val error = data.getQueryParameter("error_description") ?: data.getQueryParameter("error")
        if (error != null) {
            val message = SocialSignIn.failureMessage(SocialSignIn.Provider.Apple, IllegalStateException(error))
            if (message != null) _phase.value = Phase.SignedOut(message)
            return
        }
        try {
            SupabaseProvider.client.handleDeeplinks(
                intent = intent,
                onSessionSuccess = { session ->
                    scope.launch { loadDriverAfterSocial(session.user?.id ?: return@launch, SocialSignIn.Provider.Apple) }
                },
                onError = { e ->
                    log("apple callback failed", e)
                    _phase.value = Phase.SignedOut(SocialSignIn.failureMessage(SocialSignIn.Provider.Apple, e))
                },
            )
        } catch (e: Exception) {
            log("apple callback failed", e)
            _phase.value = Phase.SignedOut(SocialSignIn.failureMessage(SocialSignIn.Provider.Apple, e))
        }
    }

    /** Like [loadDriver], but an account without a driver record is signed out with a clear message. */
    private suspend fun loadDriverAfterSocial(userId: String, provider: SocialSignIn.Provider) {
        loadDriver(userId)
        if (_phase.value is Phase.NotFound) {
            runCatching { SupabaseProvider.client.auth.signOut() }
            _phase.value = Phase.SignedOut(SocialSignIn.notLinkedMessage(provider))
        }
    }

    suspend fun signOut() {
        if (DebugFlags.isDemo) {
            DebugFlags.endDemo()
            com.urbroute.captain.ui.state.DriverSession.reset()
            _phase.value = Phase.SignedOut()
            return
        }
        if (!DebugFlags.mockData) {
            // Like Flutter's logoutUser: stop this device's pushes for the driver, while the session still allows the write.
            currentUser?.let { com.urbroute.captain.push.PushTokens.clear(it.id) }
            runCatching { SupabaseProvider.client.auth.signOut() }
        }
        signInPassword = null
        com.urbroute.captain.ui.state.DriverSession.reset()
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
        if (DebugFlags.mockData || currentUser == null) return
        signInPassword = null
        runCatching { SupabaseProvider.client.auth.clearSession() }
        com.urbroute.captain.ui.state.DriverSession.reset()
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
        private const val TAG = "UrbanCaptain"
        /** Design mode (`mockData`): the code that "arrives" by email. */
        const val MOCK_RESET_CODE = "123456"
    }
}
