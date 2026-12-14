import { atLeast, type AccessLevel, type FeatureId } from "@/lib/auth/access"
import type { CurrentUser } from "@/lib/auth/current-user"

// Access checks. Each user has a level per feature (see access.ts): "none" hides it, "view" shows it
// read-only, "edit" allows changes. The owner always has "edit". The four canControl* names are kept
// for the many existing call sites; they mean "has Full access to that feature".

export function accessLevel(user: CurrentUser, feature: FeatureId): AccessLevel {
  return user.access[feature]
}

export function canView(user: CurrentUser, feature: FeatureId) {
  return atLeast(user.access[feature], "view")
}

export function canEdit(user: CurrentUser, feature: FeatureId) {
  return user.access[feature] === "edit"
}

/** Trips: create, edit, assign, cancel, complete, import. */
export function canControlDispatch(user: CurrentUser) {
  return canEdit(user, "dispatch")
}

/** Passengers: add, edit, enable/disable. */
export function canControlPassengers(user: CurrentUser) {
  return canEdit(user, "passengers")
}

/** Drivers: add, edit, shifts, and reviewing documents and change requests. */
export function canControlDrivers(user: CurrentUser) {
  return canEdit(user, "drivers")
}

/** Vehicles: add, edit, assign. */
export function canControlVehicles(user: CurrentUser) {
  return canEdit(user, "vehicles")
}
