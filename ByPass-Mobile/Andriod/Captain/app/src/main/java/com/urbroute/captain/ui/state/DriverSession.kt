package com.urbroute.captain.ui.state

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.urbroute.captain.CaptainApp
import com.urbroute.captain.core.DebugFlags
import com.urbroute.captain.data.DocumentReview
import com.urbroute.captain.data.DocumentsApiError
import com.urbroute.captain.data.DriverDocumentKind
import com.urbroute.captain.data.DriverDocumentsApi
import com.urbroute.captain.data.DriverDocumentsSnapshot
import com.urbroute.captain.data.DriverRequirement
import com.urbroute.captain.data.MockDocumentsApi
import com.urbroute.captain.data.SetupGate
import com.urbroute.captain.data.PortalDocumentsApi
import com.urbroute.captain.data.SupabaseProvider
import com.urbroute.captain.data.VehicleDetails
import com.urbroute.captain.data.api.PortalApiException
import com.urbroute.captain.data.api.PortalApiFunctions
import com.urbroute.captain.data.model.DbUser
import io.github.jan.supabase.auth.auth
import io.github.jan.supabase.auth.providers.builtin.Email

class WrongCurrentPassword : Exception("Your current password is not correct.")

/**
 * Documents, first-login setup steps, signature and password for the signed-in driver.
 * Port of the iOS AuthService extensions in DriverProfileService.swift. One instance per app run.
 */
object DriverSession {
    // Chosen on every use, not once: the sign-in screen's demo switches between sample and live data.
    private val api: DriverDocumentsApi get() = if (DebugFlags.mockData) mockApi else liveApi
    private val mockApi: DriverDocumentsApi by lazy { MockDocumentsApi() }
    private val liveApi: DriverDocumentsApi by lazy { PortalDocumentsApi() }

    var documents by mutableStateOf(DriverDocumentsSnapshot())
        private set
    var documentsLoaded by mutableStateOf(false)
        private set
    /**
     * True once the documents were actually read from the server. A failed read leaves this false, so the app
     * never mistakes "couldn't load" for "nothing uploaded".
     */
    var documentsKnown by mutableStateOf(false)
        private set
    /** Whether the guided setup runs this session: only on a driver's first sign-in on this device (SetupGate). */
    var setupThisSession by mutableStateOf(false)
        private set
    /** Steps the driver postponed during the guided setup. */
    var skippedSteps by mutableStateOf(setOf<DriverRequirement>())
        private set

    fun missingRequirements(user: DbUser): List<DriverRequirement> = buildList {
        if (user.needsSignature) add(DriverRequirement.Signature)
        // Until the documents have been read, don't claim any are missing.
        if (!documentsKnown) return@buildList
        if (DriverDocumentKind.ProfilePhoto !in documents.uploaded) add(DriverRequirement.ProfilePhoto)
        if (DriverDocumentKind.DrivingLicence !in documents.uploaded) add(DriverRequirement.DrivingLicence)
        if (DriverDocumentKind.VehicleRegistration !in documents.uploaded) add(DriverRequirement.VehicleRegistration)
        // Only ask for vehicle details if no vehicle is attached by dispatch, OR a vehicle is
        // attached but it is missing the information the app needs (plate + model).
        val attachedVehicle = user.drivers.firstOrNull()?.vehicles?.firstOrNull()
        val vehicleDetailsNeeded = when {
            // The office rejected the paperwork: ask again whatever dispatch has on file.
            documents.vehicleReview == DocumentReview.Rejected -> true
            // Vehicle attached with enough dispatch info — treat details as not required during setup.
            attachedVehicle != null &&
                !attachedVehicle.licensePlate.isNullOrBlank() &&
                (!attachedVehicle.make.isNullOrBlank() || !attachedVehicle.model.isNullOrBlank()) -> false
            // No vehicle attached at all, or vehicle missing key info — driver must fill it in.
            else -> documents.vehicle?.isComplete != true
        }
        if (vehicleDetailsNeeded) add(DriverRequirement.VehicleDetails)
    }

    /**
     * The next step of the guided setup, or null. The guided setup only runs on a driver's first sign-in on this
     * device; afterwards missing items are listed under Account and never block the app on launch.
     */
    fun nextSetupStep(user: DbUser): DriverRequirement? {
        if (DebugFlags.skipSetup) return null
        if (!setupThisSession) return null
        return missingRequirements(user).firstOrNull { it !in skippedSteps }
    }

    /** Forget everything about the previous driver (on sign-out). */
    fun reset() {
        documents = DriverDocumentsSnapshot()
        documentsLoaded = false
        documentsKnown = false
        setupThisSession = false
        skippedSteps = emptySet()
    }

    fun skip(requirement: DriverRequirement) {
        skippedSteps = skippedSteps + requirement
    }

    /**
     * Loads what the driver has already submitted. A failed read keeps what was known before (and, on launch,
     * leaves the documents "unknown") instead of treating everything as missing. The first load of a session
     * decides whether the guided setup runs (first sign-in only, see [SetupGate]).
     */
    suspend fun refreshDocuments(user: DbUser) {
        val firstLoad = !documentsLoaded
        val driverId = user.driverId
        if (driverId == null) {
            documentsKnown = true
        } else {
            try {
                documents = api.fetch(driverId)
                documentsKnown = true
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (error: Exception) {
                // Auth failures are propagated so the session watchdog can handle them.
                if (error is PortalApiException && error.isAuthFailure) throw error
                // 501 not_enabled: the documents feature isn't on for this org: nothing can be on file.
                if (error is PortalApiException && error.isNotEnabled) {
                    documents = DriverDocumentsSnapshot()
                    documentsKnown = true
                }
                // Anything else (offline, timeout): keep what we had; don't claim documents are missing.
            }
        }
        if (firstLoad) {
            val prefs = CaptainApp.instance.getSharedPreferences(SetupGate.PREFS, android.content.Context.MODE_PRIVATE)
            val key = SetupGate.sessionKey(user.id, sample = DebugFlags.mockData)
            val run = SetupGate.shouldRun(
                alreadyShown = SetupGate.wasShown(prefs, key),
                documentsKnown = documentsKnown,
                hasMissing = missingRequirements(user).isNotEmpty(),
            )
            if (run) SetupGate.markShown(prefs, key)
            setupThisSession = run
        }
        documentsLoaded = true
    }

    suspend fun uploadDocument(kind: DriverDocumentKind, png: ByteArray, user: DbUser) {
        val driverId = user.driverId ?: throw DocumentsApiError.notConnected()
        if (documents.review(kind).isLocked) throw DocumentsApiError.locked()
        try {
            api.upload(kind, png, driverId)
        } catch (e: PortalApiException) {
            if (e.isNotEnabled) throw DocumentsApiError.notConnected()
            throw e
        }
        refreshDocuments(user)
    }

    suspend fun saveVehicle(details: VehicleDetails, user: DbUser) {
        val driverId = user.driverId ?: throw DocumentsApiError.notConnected()
        if (documents.vehicleReview.isLocked) throw DocumentsApiError.locked()
        try {
            api.saveVehicle(details, driverId)
        } catch (e: PortalApiException) {
            if (e.isNotEnabled) throw DocumentsApiError.notConnected()
            throw e
        }
        refreshDocuments(user)
    }

    suspend fun requestChange(kind: DriverDocumentKind, reason: String, user: DbUser) {
        val driverId = user.driverId ?: throw DocumentsApiError.notConnected()
        try {
            api.requestChange(kind, reason, driverId)
        } catch (e: PortalApiException) {
            if (e.isNotEnabled) throw DocumentsApiError.notConnected()
            throw e
        }
        refreshDocuments(user)
    }

    suspend fun requestVehicleChange(reason: String, user: DbUser) {
        val driverId = user.driverId ?: throw DocumentsApiError.notConnected()
        try {
            api.requestVehicleChange(reason, driverId)
        } catch (e: PortalApiException) {
            if (e.isNotEnabled) throw DocumentsApiError.notConnected()
            throw e
        }
        refreshDocuments(user)
    }

    /** Saves the signature via Portal `/api/v1/me` and reloads the driver. */
    suspend fun saveSignature(png: ByteArray) {
        if (DebugFlags.mockData) {
            skip(DriverRequirement.Signature)
            return
        }
        PortalApiFunctions.saveUserSignature(png)
        CaptainApp.instance.auth.reloadCurrentUser()
    }

    /** Re-checks the current password with Supabase Auth, then sets the new one. */
    suspend fun changePassword(current: String, new: String) {
        if (DebugFlags.mockData) return
        val auth = SupabaseProvider.client.auth
        val email = auth.currentUserOrNull()?.email ?: throw IllegalStateException("No email on this account.")
        try {
            auth.signInWith(Email) {
                this.email = email
                this.password = current
            }
        } catch (e: Exception) {
            throw WrongCurrentPassword()
        }
        auth.updateUser { password = new }
    }
}
