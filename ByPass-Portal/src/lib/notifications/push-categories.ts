// Push notification categories, shared by the portal settings page, the send path and the apps' preference API.
// Keys are stored in the database (org_push_settings, user_push_preferences) and sent to the apps as
// `data.type`, so never rename one. Pure module: unit tested.

export type PushAudience = "driver" | "passenger" | "desktop"

export const PUSH_CATEGORIES = [
  {
    key: "trip_assigned",
    label: "Trip assigned",
    description: "A trip is assigned or reassigned to the driver.",
    audiences: ["driver"],
  },
  {
    key: "trip_changes",
    label: "Trip changes & cancellations",
    description: "A trip's time, addresses or status changed, or it was cancelled.",
    audiences: ["driver", "passenger"],
  },
  {
    key: "open_trips",
    label: "Open trips to claim",
    description: "A trip needs a driver and any driver may claim it.",
    audiences: ["driver"],
  },
  {
    key: "trip_progress",
    label: "Trip progress",
    description: "The driver is on the way, has arrived, or the trip started or ended.",
    audiences: ["passenger"],
  },
  {
    key: "dispatch_alerts",
    label: "Dispatch alerts",
    description: "Drivers declining or claiming trips, passenger bookings, changes and low ratings.",
    audiences: ["desktop"],
  },
  {
    key: "support",
    label: "Support replies",
    description: "The office replied to or closed a support ticket.",
    audiences: ["driver"],
  },
  {
    key: "documents",
    label: "Documents & profile reviews",
    description: "A document, vehicle paperwork or profile change was approved or needs attention.",
    audiences: ["driver"],
  },
  {
    key: "payments",
    label: "Payments",
    description: "Trip pay was marked paid, or a payment query was answered.",
    audiences: ["driver"],
  },
  {
    key: "messages",
    label: "Messages from the office",
    description: "Messages dispatch sends from the portal.",
    audiences: ["driver", "passenger"],
  },
] as const satisfies readonly { key: string; label: string; description: string; audiences: readonly PushAudience[] }[]

export type PushCategory = (typeof PUSH_CATEGORIES)[number]["key"]

export const PUSH_CATEGORY_KEYS = PUSH_CATEGORIES.map((c) => c.key) as PushCategory[]

export function isPushCategory(value: unknown): value is PushCategory {
  return typeof value === "string" && (PUSH_CATEGORY_KEYS as string[]).includes(value)
}

/** Keeps known keys only, without duplicates, in catalog order. */
export function cleanCategories(values: readonly unknown[] | null | undefined): PushCategory[] {
  const set = new Set((values ?? []).filter(isPushCategory))
  return PUSH_CATEGORY_KEYS.filter((k) => set.has(k))
}

export function categoriesFor(audience: PushAudience) {
  return PUSH_CATEGORIES.filter((c) => (c.audiences as readonly PushAudience[]).includes(audience))
}

export type OrgPushSettings = {
  /** Categories the organization never sends (no push, no inbox copy). */
  disabled: PushCategory[]
  /** Categories users may not mute (for example assignments dispatch relies on). */
  locked: PushCategory[]
}

/** Without a saved row: everything on, and drivers can't mute trip assignments. */
export const DEFAULT_ORG_PUSH_SETTINGS: OrgPushSettings = { disabled: [], locked: ["trip_assigned"] }

export type PushDecision = "push" | "inbox_only" | "skip"

/**
 * What happens to one notification for one recipient:
 * - "skip": the organization turned the category off; nothing is sent or saved.
 * - "inbox_only": the user muted it; it is kept in their in-app inbox without a push.
 * - "push": sent to the device and saved in the inbox.
 */
export function pushDecision(category: PushCategory, org: OrgPushSettings, userMuted: readonly string[]): PushDecision {
  if (org.disabled.includes(category)) return "skip"
  if (!org.locked.includes(category) && userMuted.includes(category)) return "inbox_only"
  return "push"
}

export type PushPreferenceView = {
  key: PushCategory
  label: string
  description: string
  /** False when the organization turned this category off. */
  enabled: boolean
  /** True when the organization does not let users mute it. */
  locked: boolean
  /** True when this user muted it (ignored while locked). */
  muted: boolean
}

/** The categories one user can see in their app settings, with the organization's rules applied. */
export function preferencesView(audience: PushAudience, org: OrgPushSettings, userMuted: readonly string[]): PushPreferenceView[] {
  return categoriesFor(audience).map((c) => ({
    key: c.key,
    label: c.label,
    description: c.description,
    enabled: !org.disabled.includes(c.key),
    locked: org.locked.includes(c.key),
    muted: userMuted.includes(c.key),
  }))
}
