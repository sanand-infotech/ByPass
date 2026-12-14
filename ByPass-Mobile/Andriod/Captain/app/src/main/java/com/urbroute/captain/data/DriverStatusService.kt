package com.urbroute.captain.data

import com.urbroute.captain.data.api.PortalApiFunctions

/** Reports live driver telemetry (`lastLocation`, `onBreak`, `speed`) through `/api/v1/drivers/:id`. */
class DriverStatusService(private val driverId: Long) {
    suspend fun report(latitude: Double, longitude: Double, speed: Double, onBreak: Boolean) {
        PortalApiFunctions.updateDriverTelemetry(driverId, latitude, longitude, speed, onBreak)
    }

    suspend fun setOnBreak(onBreak: Boolean) {
        PortalApiFunctions.setDriverOnBreak(driverId, onBreak)
    }
}
