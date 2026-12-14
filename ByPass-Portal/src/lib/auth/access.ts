// Per-feature access for staff (team) users: what each person can see and change in the console.
// Pure and import-free so node:test can load it.
//
// Levels:  "none" = No access (hidden from them) · "view" = View only · "edit" = Full access.
// The owner (org.admin) always has Full access to everything. Stored on desktop.access as JSON; when
// that is missing (older users, or before the migration) the level is derived from the four legacy
// desktop.full_* switches, so nobody's access changes until the owner edits it.

export type AccessLevel = "none" | "view" | "edit"

export type FeatureId = "dispatch" | "passengers" | "drivers" | "vehicles" | "support" | "billing" | "pay" | "rules"

export type Feature = {
  id: FeatureId
  label: string
  /** What the feature covers, shown next to the level picker. */
  description: string
  /** Highest level a non-owner can be given. Driver pay writes are owner-only in the database. */
  maxForStaff: AccessLevel
  /** Console paths (and their sub-paths) that belong to this feature. */
  paths: string[]
}

export const FEATURES: Feature[] = [
  {
    id: "dispatch",
    label: "Dispatch & trips",
    description: "Schedule, trips, live map, Track Record, declined trips, trip history and imports.",
    maxForStaff: "edit",
    paths: ["/schedule", "/trips", "/map-overview", "/track-record", "/declined-trips", "/past-trips", "/import"],
  },
  {
    id: "passengers",
    label: "Passengers",
    description: "Passenger records, addresses and booking for them.",
    maxForStaff: "edit",
    paths: ["/passengers"],
  },
  {
    id: "drivers",
    label: "Drivers",
    description: "Driver records, shifts, and reviewing documents and change requests.",
    maxForStaff: "edit",
    paths: ["/drivers", "/driver-verification"],
  },
  {
    id: "vehicles",
    label: "Vehicles",
    description: "Fleet records, paperwork and who drives what.",
    maxForStaff: "edit",
    paths: ["/vehicles"],
  },
  {
    id: "support",
    label: "Support tickets",
    description: "Reading and answering questions drivers raise from the app.",
    maxForStaff: "edit",
    paths: ["/support-tickets"],
  },
  {
    id: "billing",
    label: "Billing & revenue",
    description: "Reports, invoices, revenue and profit, contractor sources and their billing profiles.",
    maxForStaff: "edit",
    paths: ["/reports", "/revenue", "/contractor-sources"],
  },
  {
    id: "pay",
    label: "Driver pay",
    description: "Pay runs, pay reports, driver earnings and pay profiles. Only the owner can change pay.",
    maxForStaff: "view",
    paths: ["/payment-reports", "/payment-run", "/driver-earnings", "/payment-settings"],
  },
  {
    id: "rules",
    label: "Rules & notifications",
    description: "Dispatch rules and the texts and emails passengers receive.",
    maxForStaff: "edit",
    paths: ["/dispatch-rules", "/notifications"],
  },
]

export const FEATURE_IDS = FEATURES.map((f) => f.id)

export const LEVEL_LABEL: Record<AccessLevel, string> = {
  none: "No access",
  view: "View only",
  edit: "Full access",
}

export const LEVEL_HINT: Record<AccessLevel, string> = {
  none: "Hidden from them",
  view: "Can see, can't change",
  edit: "Can see and change",
}

export type AccessMap = Record<FeatureId, AccessLevel>

export type LegacyFlags = {
  fullDispatch: boolean
  fullDriver: boolean
  fullVehicle: boolean
  fullPassenger: boolean
}

const RANK: Record<AccessLevel, number> = { none: 0, view: 1, edit: 2 }

export function isAccessLevel(v: unknown): v is AccessLevel {
  return v === "none" || v === "view" || v === "edit"
}

export function atLeast(level: AccessLevel, needed: AccessLevel): boolean {
  return RANK[level] >= RANK[needed]
}

function clamp(feature: FeatureId, level: AccessLevel): AccessLevel {
  const max = FEATURES.find((f) => f.id === feature)?.maxForStaff ?? "edit"
  return RANK[level] > RANK[max] ? max : level
}

/** Levels the legacy switches imply (today's behaviour for users nobody has edited yet). */
export function accessFromLegacy(flags: LegacyFlags | null): AccessMap {
  const f = flags ?? { fullDispatch: false, fullDriver: false, fullVehicle: false, fullPassenger: false }
  const lvl = (on: boolean): AccessLevel => (on ? "edit" : "view")
  return {
    dispatch: lvl(f.fullDispatch),
    passengers: lvl(f.fullPassenger),
    drivers: lvl(f.fullDriver),
    vehicles: lvl(f.fullVehicle),
    support: "edit",
    billing: lvl(f.fullDispatch),
    pay: "view",
    rules: lvl(f.fullDispatch),
  }
}

/**
 * The effective access for a user. Owner → Full access everywhere. Otherwise stored levels win per
 * feature, legacy switches fill the gaps, and every level is capped at what staff may be given.
 */
export function resolveAccess(input: { isOwner: boolean; stored: unknown; legacy: LegacyFlags | null }): AccessMap {
  if (input.isOwner) {
    return Object.fromEntries(FEATURE_IDS.map((id) => [id, "edit"])) as AccessMap
  }
  const base = accessFromLegacy(input.legacy)
  const stored = parseStoredAccess(input.stored)
  const out = { ...base }
  for (const id of FEATURE_IDS) {
    if (stored[id]) out[id] = stored[id]
    out[id] = clamp(id, out[id])
  }
  return out
}

/** Reads desktop.access JSON, keeping only known features with valid levels. */
export function parseStoredAccess(raw: unknown): Partial<AccessMap> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {}
  const out: Partial<AccessMap> = {}
  for (const id of FEATURE_IDS) {
    const v = (raw as Record<string, unknown>)[id]
    if (isAccessLevel(v)) out[id] = clamp(id, v)
  }
  return out
}

/** Normalises a full map from a form (missing → "none"), capped for staff. */
export function normalizeAccess(raw: unknown): AccessMap {
  const parsed = parseStoredAccess(raw)
  return Object.fromEntries(FEATURE_IDS.map((id) => [id, parsed[id] ?? "none"])) as AccessMap
}

/** The legacy switches to store alongside a map, for the mobile/API paths that still read them. */
export function legacyFlagsFor(access: AccessMap): LegacyFlags {
  return {
    fullDispatch: access.dispatch === "edit",
    fullDriver: access.drivers === "edit",
    fullVehicle: access.vehicles === "edit",
    fullPassenger: access.passengers === "edit",
  }
}

/** The feature a console path belongs to, or null for pages everyone may open (Home, Settings). */
export function featureForPath(pathname: string): FeatureId | null {
  for (const f of FEATURES) {
    if (f.paths.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return f.id
  }
  return null
}

// --- Role presets: one click sets every level -------------------------------------------------------

export type AccessPreset = { id: string; label: string; description: string; access: AccessMap }

export const ACCESS_PRESETS: AccessPreset[] = [
  {
    id: "dispatcher",
    label: "Dispatcher",
    description: "Books, assigns and changes trips and passengers; sees drivers, vehicles and billing.",
    access: { dispatch: "edit", passengers: "edit", drivers: "view", vehicles: "view", support: "edit", billing: "view", pay: "none", rules: "view" },
  },
  {
    id: "fleet",
    label: "Fleet manager",
    description: "Manages drivers, vehicles and their paperwork; sees trips and driver pay.",
    access: { dispatch: "view", passengers: "view", drivers: "edit", vehicles: "edit", support: "edit", billing: "none", pay: "view", rules: "view" },
  },
  {
    id: "intake",
    label: "Intake coordinator",
    description: "Adds and edits passengers; sees trips without changing them.",
    access: { dispatch: "view", passengers: "edit", drivers: "view", vehicles: "view", support: "view", billing: "none", pay: "none", rules: "none" },
  },
  {
    id: "billing",
    label: "Billing & payroll",
    description: "Invoices, revenue, contractor sources and billing profiles; sees driver pay.",
    access: { dispatch: "view", passengers: "view", drivers: "view", vehicles: "view", support: "view", billing: "edit", pay: "view", rules: "view" },
  },
  {
    id: "operations",
    label: "Operations lead",
    description: "Full access to every feature staff can have.",
    access: { dispatch: "edit", passengers: "edit", drivers: "edit", vehicles: "edit", support: "edit", billing: "edit", pay: "view", rules: "edit" },
  },
  {
    id: "viewer",
    label: "Viewer",
    description: "Sees everything, changes nothing.",
    access: { dispatch: "view", passengers: "view", drivers: "view", vehicles: "view", support: "view", billing: "view", pay: "view", rules: "view" },
  },
]

export function presetForAccess(access: AccessMap): AccessPreset | null {
  return ACCESS_PRESETS.find((p) => FEATURE_IDS.every((id) => p.access[id] === access[id])) ?? null
}

export function accessRoleLabel(access: AccessMap): string {
  return presetForAccess(access)?.label ?? "Custom"
}

/** "3 full · 4 view · 1 none" style summary for tables. */
export function accessSummary(access: AccessMap): { edit: number; view: number; none: number } {
  const out = { edit: 0, view: 0, none: 0 }
  for (const id of FEATURE_IDS) out[access[id]] += 1
  return out
}
