package com.urbroute.captain.documents

import com.urbroute.captain.data.DocumentReview
import com.urbroute.captain.data.DriverDocumentKind
import com.urbroute.captain.data.DriverDocumentsSnapshot
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DocumentReviewTest {
    @Test
    fun rejectedIsNotLockedAndNotOnFile() {
        // The driver must be able to upload again, and onboarding must ask for it again.
        assertFalse(DocumentReview.Rejected.isLocked)
        assertFalse(DocumentReview.Rejected.isOnFile)
    }

    @Test
    fun verifiedAndChangeRequestedAreLocked() {
        assertTrue(DocumentReview.Verified.isLocked)
        assertTrue(DocumentReview.ChangeRequested.isLocked)
        assertFalse(DocumentReview.Submitted.isLocked)
        assertFalse(DocumentReview.ChangeApproved.isLocked)
    }

    @Test
    fun everyStatusExceptMissingAndRejectedCountsAsOnFile() {
        val onFile = DocumentReview.entries.filter { it.isOnFile }
        assertEquals(
            listOf(
                DocumentReview.Submitted,
                DocumentReview.Verified,
                DocumentReview.ChangeRequested,
                DocumentReview.ChangeApproved,
            ),
            onFile,
        )
    }

    @Test
    fun uploadedSetLeavesOutRejectedDocuments() {
        val snapshot = DriverDocumentsSnapshot(
            reviews = mapOf(
                DriverDocumentKind.ProfilePhoto to DocumentReview.Verified,
                DriverDocumentKind.DrivingLicence to DocumentReview.Rejected,
                DriverDocumentKind.VehicleRegistration to DocumentReview.Submitted,
            ),
        )
        assertEquals(
            setOf(DriverDocumentKind.ProfilePhoto, DriverDocumentKind.VehicleRegistration),
            snapshot.uploaded,
        )
        assertEquals(DocumentReview.Rejected, snapshot.review(DriverDocumentKind.DrivingLicence))
    }

    @Test
    fun noteIsOnlyReturnedWhenNotBlank() {
        val snapshot = DriverDocumentsSnapshot(
            notes = mapOf(
                DriverDocumentKind.DrivingLicence to "Photo is blurry",
                DriverDocumentKind.NationalId to "   ",
            ),
        )
        assertEquals("Photo is blurry", snapshot.note(DriverDocumentKind.DrivingLicence))
        assertNull(snapshot.note(DriverDocumentKind.NationalId))
        assertNull(snapshot.note(DriverDocumentKind.ProfilePhoto))
    }
}
