package com.sanand.bypass.data.api

import com.sanand.bypass.core.AppConfig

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

    // Pilot and passenger accounts (mobility schema)
    val mobilityMe: String get() = "$prefix/mobility/me"
    val mobilityOnboarding: String get() = "$prefix/mobility/onboarding"
    val mobilityRoles: String get() = "$prefix/mobility/roles"
    val mobilityProfile: String get() = "$prefix/mobility/profile"
    val mobilityCities: String get() = "$prefix/mobility/cities"
    val mobilityPilot: String get() = "$prefix/mobility/pilot"
    val mobilityPilotOnboarding: String get() = "$prefix/mobility/pilot/onboarding"
    val mobilityPilotUpload: String get() = "$prefix/mobility/pilot/documents/upload"
    val mobilityPilotDocuments: String get() = "$prefix/mobility/pilot/documents"
    val mobilityPilotSubmit: String get() = "$prefix/mobility/pilot/submit"

    // Shared rides
    val mobilityRideQuote: String get() = "$prefix/mobility/rides/quote"
    val mobilityRides: String get() = "$prefix/mobility/rides"
    val mobilityRideSearch: String get() = "$prefix/mobility/rides/search"
    val mobilityMyRides: String get() = "$prefix/mobility/rides/mine"
    val mobilityMyBookings: String get() = "$prefix/mobility/bookings/mine"
    val mobilityPlaceSearch: String get() = "$prefix/mobility/places/search"
    val mobilityPlaceReverse: String get() = "$prefix/mobility/places/reverse"
    fun mobilityRide(id: Long, action: String? = null): String = "$prefix/mobility/rides/$id" + (action?.let { "/$it" } ?: "")
    fun mobilityBooking(id: Long, action: String): String = "$prefix/mobility/bookings/$id/$action"

    // Quick rides
    val mobilityEstimate: String get() = "$prefix/mobility/estimate"
    val mobilityRequests: String get() = "$prefix/mobility/requests"
    val mobilityActiveRequest: String get() = "$prefix/mobility/requests/active"
    fun mobilityRequest(id: Long, action: String? = null): String = "$prefix/mobility/requests/$id" + (action?.let { "/$it" } ?: "")
    val mobilityOffers: String get() = "$prefix/mobility/pilot/offers"
    val mobilityAvailability: String get() = "$prefix/mobility/pilot/availability"
    val mobilityPushToken: String get() = "$prefix/mobility/push-token"
    val mobilityPayments: String get() = "$prefix/mobility/payments"
    fun mobilityPayment(id: Long, action: String? = null): String = "$prefix/mobility/payments/$id" + (action?.let { "/$it" } ?: "")
    val mobilityEarnings: String get() = "$prefix/mobility/pilot/earnings"

    // Maps (server-side Ola Maps proxy)
    val mapsGeocode: String get() = "$prefix/maps/geocode"
    val mapsReverseGeocode: String get() = "$prefix/maps/reverse-geocode"
    val mapsDirections: String get() = "$prefix/maps/directions"
}
