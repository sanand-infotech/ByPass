package com.urbroute.captain.documents

import com.urbroute.captain.data.DocumentReview
import com.urbroute.captain.data.DriverDocumentsSnapshot
import com.urbroute.captain.data.VehicleDetails
import com.urbroute.captain.data.VehiclePaperworkContext
import com.urbroute.captain.data.model.DbVehicle
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class VehiclePaperworkContextTest {
    private val van = DbVehicle(id = 1, licensePlate = "VAN-1", make = "Ford", model = "Transit", vin = null, year = "2022")
    private val sedan = DbVehicle(id = 2, licensePlate = "CAR-2", make = "Toyota", model = "Camry", vin = null, name = "Unit 2")
    private val papers = VehicleDetails(registrationNumber = "VAN-1", engineNumber = "E1", model = "Transit", insurancePolicyNumber = "P1")

    @Test
    fun labelUsesNameElseYearMakeModelThenPlate() {
        assertEquals("2022 Ford Transit · VAN-1", VehiclePaperworkContext.label(van))
        assertEquals("Unit 2 · CAR-2", VehiclePaperworkContext.label(sedan))
        assertEquals("Vehicle #9", VehiclePaperworkContext.label(DbVehicle(9, null, null, "null", null)))
    }

    @Test
    fun noVehicleAssigned() {
        val context = VehiclePaperworkContext.of(emptyList(), DriverDocumentsSnapshot(), myDriverId = 11)
        assertTrue(context.noVehicleAssigned)
        assertNull(context.vehicleLabel)
        assertFalse(context.fromEarlierDriver)
    }

    @Test
    fun picksTheVehicleThePaperworkBelongsTo() {
        val snapshot = DriverDocumentsSnapshot(vehicle = papers, vehicleReview = DocumentReview.Submitted, vehicleId = 2, vehicleProvidedByDriverId = 11)
        val context = VehiclePaperworkContext.of(listOf(van, sedan), snapshot, myDriverId = 11)
        assertEquals("Unit 2 · CAR-2", context.vehicleLabel)
        assertFalse(context.fromEarlierDriver)
    }

    @Test
    fun paperworkFromAnEarlierDriverOfTheVehicle() {
        val snapshot = DriverDocumentsSnapshot(vehicle = papers, vehicleReview = DocumentReview.Verified, vehicleId = 1, vehicleProvidedByDriverId = 12)
        val context = VehiclePaperworkContext.of(listOf(van), snapshot, myDriverId = 11)
        assertEquals("2022 Ford Transit · VAN-1", context.vehicleLabel)
        assertTrue(context.fromEarlierDriver)
    }

    @Test
    fun rejectedPapersFromAnotherDriverDoNotCountAsOnFile() {
        val snapshot = DriverDocumentsSnapshot(vehicle = papers, vehicleReview = DocumentReview.Rejected, vehicleId = 1, vehicleProvidedByDriverId = 12)
        assertFalse(VehiclePaperworkContext.of(listOf(van), snapshot, myDriverId = 11).fromEarlierDriver)
    }
}
