package com.urbroute.captain.ui.account

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.runtime.Composable
import com.urbroute.captain.data.DriverDocumentKind
import com.urbroute.captain.data.DriverRequirement
import com.urbroute.captain.data.model.DbUser

/**
 * One first-login setup step, shown by the launch gate before the tabs (outside MainGraph: no LocalNavigator).
 * Saving or skipping changes DriverSession state, and the gate moves on to the next step by itself.
 */
@Composable
fun SetupStepScreen(requirement: DriverRequirement, user: DbUser) {
    GateScaffold {
        AnimatedContent(
            // Both vehicle steps share one screen: no transition between them.
            targetState = if (requirement == DriverRequirement.VehicleDetails) DriverRequirement.VehicleRegistration else requirement,
            transitionSpec = {
                (slideInHorizontally { it / 4 } + fadeIn()) togetherWith (slideOutHorizontally { -it / 4 } + fadeOut())
            },
            label = "setup-step",
        ) { step ->
            SetupStepContent(step, user, Presentation.Gate, onClose = {})
        }
    }
}

/** The screen for one setup step. Port of iOS SetupStepView; used by the gate and by Account / Documents sheets. */
@Composable
internal fun SetupStepContent(requirement: DriverRequirement, user: DbUser, presentation: Presentation, onClose: () -> Unit) {
    when (requirement) {
        DriverRequirement.Signature -> SignatureSetupContent(user, presentation, onClose)
        DriverRequirement.ProfilePhoto ->
            DocumentCaptureContent(DriverDocumentKind.ProfilePhoto, DriverRequirement.ProfilePhoto, user, presentation, onClose)
        DriverRequirement.DrivingLicence ->
            DocumentCaptureContent(DriverDocumentKind.DrivingLicence, DriverRequirement.DrivingLicence, user, presentation, onClose)
        DriverRequirement.VehicleRegistration, DriverRequirement.VehicleDetails ->
            VehicleDocumentsContent(user, canSkip = true, presentation, onClose)
    }
}
