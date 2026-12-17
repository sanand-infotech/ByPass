package com.sanand.bypass.ui.state

import androidx.compose.runtime.staticCompositionLocalOf
import com.sanand.bypass.data.model.DbUser

/** Shared state for the signed-in driver, provided by MainGraph. */
val LocalUser = staticCompositionLocalOf<DbUser> { error("No user") }
val LocalTrips = staticCompositionLocalOf<TripsViewModel> { error("No trips") }
val LocalDriving = staticCompositionLocalOf<DrivingController> { error("No driving controller") }
/** Null when the driver profile is incomplete (no driver or org id). */
val LocalOpenTrips = staticCompositionLocalOf<OpenTripsViewModel?> { null }
/** Null when the driver profile is incomplete. */
val LocalShift = staticCompositionLocalOf<ShiftViewModel?> { null }
/**
 * Support tickets and profile update requests. Null when the signed-in user has no driver or org row.
 * Loaded at startup so the Account tab can show the "new replies" badge.
 */
val LocalSupport = staticCompositionLocalOf<SupportViewModel?> { null }
