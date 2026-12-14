package com.urbroute.captain.ui.account

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import com.urbroute.captain.data.DocumentReview
import com.urbroute.captain.data.DriverDocumentKind
import com.urbroute.captain.data.DriverRequirement
import com.urbroute.captain.ui.components.CaptainTopBar
import com.urbroute.captain.ui.components.StatusBadge
import com.urbroute.captain.ui.components.appear
import com.urbroute.captain.ui.nav.LocalNavigator
import com.urbroute.captain.ui.state.DriverSession
import com.urbroute.captain.ui.state.LocalUser
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.BrandColors
import com.urbroute.captain.ui.theme.Spacing
import com.urbroute.captain.ui.components.PullRefresh
import com.urbroute.captain.CaptainApp

/** Which sheet Documents shows (iOS uses one `.sheet` per kind). */
private sealed interface DocumentsSheet {
    data class Setup(val requirement: DriverRequirement) : DocumentsSheet
    data class Capture(val kind: DriverDocumentKind) : DocumentsSheet
    data class Change(val target: ChangeTarget) : DocumentsSheet
    data object Vehicle : DocumentsSheet
}

internal fun badge(review: DocumentReview, optional: Boolean, brand: BrandColors): Pair<String, Color> = when (review) {
    DocumentReview.Missing -> if (optional) "Not added" to brand.muted else "Missing" to brand.danger
    DocumentReview.Submitted -> "Under review" to brand.info
    DocumentReview.Verified -> "Verified" to brand.success
    DocumentReview.Rejected -> "Rejected" to brand.danger
    DocumentReview.ChangeRequested -> "Change requested" to brand.warning
    DocumentReview.ChangeApproved -> "Change approved" to brand.info
}

/**
 * Account > Documents: what the driver must or may submit, and where each item is in backend review.
 * Verified items are read-only; changing one needs a change request. Port of iOS DocumentsView.
 */
@Composable
fun DocumentsScreen() {
    val user = LocalUser.current
    val navigator = LocalNavigator.current
    val brand = Brand
    var sheet by remember { mutableStateOf<DocumentsSheet?>(null) }
    val documents = DriverSession.documents

    @Composable
    fun photoRow(kind: DriverDocumentKind, optional: Boolean) {
        val review = documents.review(kind)
        val hint = if (review == DocumentReview.Rejected) "Rejected. Tap to see why and upload again." else null
        StatusRow(kind.title, optional, badge(review, optional, brand), review.isLocked, "documents-${kind.name}", hint = hint) {
            sheet = if (review.isLocked) DocumentsSheet.Change(ChangeTarget.Document(kind)) else DocumentsSheet.Capture(kind)
        }
    }

    Column(Modifier.fillMaxSize().background(Brand.canvas)) {
        CaptainTopBar("Documents", onBack = { navigator.back() })
        PullRefresh(
            onRefresh = {
                CaptainApp.instance.auth.reloadCurrentUser()
                DriverSession.refreshDocuments(user)
            },
            modifier = Modifier.fillMaxSize(),
        ) {
            Column(
                Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .navigationBarsPadding()
                    .padding(top = Spacing.s, bottom = Spacing.xl),
                verticalArrangement = Arrangement.spacedBy(Spacing.xl),
            ) {
                GroupSection(
                    "Required",
                    footer = "Trips cannot be started until every required item is on file and verified.",
                    modifier = Modifier.appear(),
                ) {
                    // The signature is saved on the user record and is not part of the backend review yet.
                    val signatureOnFile = !user.needsSignature
                    StatusRow(
                        "Digital signature", false,
                        if (signatureOnFile) "On file" to Brand.success else "Missing" to Brand.danger,
                        locked = false, tag = "documents-signature",
                    ) { sheet = DocumentsSheet.Setup(DriverRequirement.Signature) }
                    RowDivider()
                    photoRow(DriverDocumentKind.ProfilePhoto, false)
                    RowDivider()
                    photoRow(DriverDocumentKind.DrivingLicence, false)
                    RowDivider()
                    photoRow(DriverDocumentKind.VehicleRegistration, false)
                    RowDivider()
                    val vehicleReview = documents.vehicleReview
                    StatusRow(
                        "Vehicle & insurance details", false, badge(vehicleReview, false, brand),
                        vehicleReview.isLocked, "documents-vehicle",
                        hint = if (vehicleReview == DocumentReview.Rejected) "Rejected. Tap to see why and update." else null,
                    ) {
                        sheet = if (vehicleReview.isLocked) DocumentsSheet.Change(ChangeTarget.Vehicle) else DocumentsSheet.Vehicle
                    }
                }

                GroupSection("Optional", modifier = Modifier.appear(80)) {
                    photoRow(DriverDocumentKind.NationalId, true)
                }
            }
        }
    }

    sheet?.let { current ->
        AccountSheet(onDismiss = { sheet = null }) { close ->
            when (current) {
                is DocumentsSheet.Setup -> SetupStepContent(current.requirement, user, Presentation.Sheet, close)
                is DocumentsSheet.Capture -> DocumentCaptureContent(current.kind, null, user, Presentation.Sheet, close)
                is DocumentsSheet.Change -> ChangeRequestContent(current.target, user, close)
                DocumentsSheet.Vehicle -> VehicleDocumentsContent(user, canSkip = false, Presentation.Sheet, close)
            }
        }
    }
}

@Composable
private fun StatusRow(
    title: String,
    optional: Boolean,
    badge: Pair<String, Color>,
    locked: Boolean,
    tag: String,
    hint: String? = null,
    onClick: () -> Unit,
) {
    ListRow(onClick = onClick, modifier = Modifier.testTag(tag)) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(title, style = AppFont.semibold(15), color = Brand.ink)
            Text(
                hint ?: if (optional) "Optional" else if (locked) "Read-only. Tap to request a change." else "Required",
                style = AppFont.regular(12),
                color = Brand.muted,
            )
        }
        if (locked) Icon(Icons.Filled.Lock, null, Modifier.size(14.dp), tint = Brand.muted)
        StatusBadge(badge.first, badge.second)
    }
}
