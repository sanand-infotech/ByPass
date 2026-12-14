package com.urbroute.captain.data.api

import com.urbroute.captain.core.AppConfig

/**
 * Single source of truth for all Portal REST API paths.
 *
 * Update any path or [AppConfig.portalApiPrefix] here (or in `env.properties`) without touching
 * repositories or UI code.
 */
object ApiEndpoints {
    private val prefix: String get() = AppConfig.portalApiPrefix

    // Auth & Profile
    val health: String get() = "$prefix/health"
    val me: String get() = "$prefix/me"
    val mePassword: String get() = "$prefix/me/password"

    // Trips
    val trips: String get() = "$prefix/trips"
    fun trip(tripId: Long): String = "$prefix/trips/$tripId"
    fun tripClaim(tripId: Long): String = "$prefix/trips/$tripId/claim"
    fun tripCancel(tripId: Long): String = "$prefix/trips/$tripId/cancel"
    /** Passenger did not show up: the portal cancels the trip and follows the org's return-leg rule. */
    fun tripNoShow(tripId: Long): String = "$prefix/trips/$tripId/no-show"
    val declinedTrips: String get() = "$prefix/declined-trips"

    // Drivers & Shifts
    fun driver(driverId: Long): String = "$prefix/drivers/$driverId"
    val driverRuns: String get() = "$prefix/drivers/runs"
    val driverProfileRequests: String get() = "$prefix/drivers/profile-requests"
    /** Forgot password, step 1: sends a code only to an active driver account (API key only, no session). */
    val driverPasswordReset: String get() = "$prefix/drivers/password-reset"

    // GPS Breadcrumbs
    fun trackRecord(tripId: Long): String = "$prefix/track-record/$tripId"

    // Earnings, Rate Profiles & Settlements
    val paymentProfiles: String get() = "$prefix/payment-profiles"
    val driverEarnings: String get() = "$prefix/driver-earnings"
    val driverEarningsDisputes: String get() = "$prefix/driver-earnings/disputes"
    val driverSettlements: String get() = "$prefix/driver-earnings/settlements"
    /** Per-trip settled ledger line + disputes without downloading the full history. */
    fun tripRunItem(tripId: Long): String = "$prefix/trips/$tripId/run-item"

    // Support Tickets
    val supportTickets: String get() = "$prefix/support/tickets"
    fun supportTicket(ticketId: Long): String = "$prefix/support/tickets/$ticketId"
    fun supportTicketMessages(ticketId: Long): String = "$prefix/support/tickets/$ticketId/messages"

    // Documents
    val driverDocuments: String get() = "$prefix/drivers/documents"
    val driverDocumentChangeRequest: String get() = "$prefix/drivers/documents/change-request"
    val driverVehicleDetails: String get() = "$prefix/drivers/vehicle-details"
    val driverVehicleChangeRequest: String get() = "$prefix/drivers/vehicle-details/change-request"
    val storageDocumentUrl: String get() = "$prefix/storage/document-url"

    // Notifications & Storage
    val tripNotifications: String get() = "$prefix/notifications/trip"
    val storageSignatures: String get() = "$prefix/storage/signatures"

    // Maps (server-side Ola Maps proxy)
    val mapsGeocode: String get() = "$prefix/maps/geocode"
    val mapsReverseGeocode: String get() = "$prefix/maps/reverse-geocode"
    val mapsDirections: String get() = "$prefix/maps/directions"
}
