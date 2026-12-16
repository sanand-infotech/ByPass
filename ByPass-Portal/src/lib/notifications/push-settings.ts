import "server-only"

import { isMissingTableError } from "@/lib/api/db-errors"
import {
  cleanCategories,
  DEFAULT_ORG_PUSH_SETTINGS,
  type OrgPushSettings,
  type PushCategory,
} from "@/lib/notifications/push-categories"
import { createAdminClient } from "@/lib/supabase/admin"

// Reads and writes the push controls. These tables are service-role only, so every caller must check
// permissions first (org settings: Admin "rules" edit access; user mutes: the user themselves).
// Until the migration is applied the tables are missing: reads return defaults, writes report "not_enabled".

export class PushSettingsUnavailable extends Error {
  constructor(readonly reason: "no_service_role" | "not_enabled" | "db_error") {
    super(
      reason === "not_enabled"
        ? "Notification settings aren't enabled in this database yet (migration not applied)."
        : reason === "no_service_role"
          ? "SUPABASE_SERVICE_ROLE_KEY is not configured on the server."
          : "Could not save notification settings."
    )
  }
}

export async function loadOrgPushSettings(orgId: number): Promise<OrgPushSettings & { saved: boolean; available: boolean }> {
  const admin = createAdminClient()
  if (!admin) return { ...DEFAULT_ORG_PUSH_SETTINGS, saved: false, available: false }
  const { data, error } = await admin
    .from("org_push_settings")
    .select("disabled_categories, locked_categories")
    .eq("org_id", orgId)
    .maybeSingle()
  if (error) {
    if (!isMissingTableError(error)) console.warn(`[push] org ${orgId} settings unreadable (${error.code ?? "db"}); using defaults`)
    return { ...DEFAULT_ORG_PUSH_SETTINGS, saved: false, available: !isMissingTableError(error) }
  }
  if (!data) return { ...DEFAULT_ORG_PUSH_SETTINGS, saved: false, available: true }
  return {
    disabled: cleanCategories(data.disabled_categories),
    locked: cleanCategories(data.locked_categories),
    saved: true,
    available: true,
  }
}

export async function saveOrgPushSettings(orgId: number, settings: OrgPushSettings, userId: number): Promise<void> {
  const admin = createAdminClient()
  if (!admin) throw new PushSettingsUnavailable("no_service_role")
  const { error } = await admin.from("org_push_settings").upsert(
    {
      org_id: orgId,
      disabled_categories: cleanCategories(settings.disabled),
      locked_categories: cleanCategories(settings.locked),
      updated_at: new Date().toISOString(),
      updated_by: userId,
    } as never,
    { onConflict: "org_id" }
  )
  if (error) throw new PushSettingsUnavailable(isMissingTableError(error) ? "not_enabled" : "db_error")
}

/** Muted categories by user id. Users without a row muted nothing. */
export async function loadMutedCategories(userIds: number[]): Promise<Map<number, PushCategory[]>> {
  const result = new Map<number, PushCategory[]>()
  const admin = createAdminClient()
  if (!admin || userIds.length === 0) return result
  for (let i = 0; i < userIds.length; i += 500) {
    const { data, error } = await admin
      .from("user_push_preferences")
      .select("user_id, muted_categories")
      .in("user_id", userIds.slice(i, i + 500))
    if (error) {
      if (!isMissingTableError(error)) console.warn(`[push] user mutes unreadable (${error.code ?? "db"}); sending to everyone`)
      return result
    }
    for (const row of data ?? []) result.set(row.user_id, cleanCategories(row.muted_categories))
  }
  return result
}

export async function saveMutedCategories(userId: number, orgId: number, muted: readonly unknown[]): Promise<PushCategory[]> {
  const admin = createAdminClient()
  if (!admin) throw new PushSettingsUnavailable("no_service_role")
  const clean = cleanCategories(muted)
  const { error } = await admin.from("user_push_preferences").upsert(
    { user_id: userId, org_id: orgId, muted_categories: clean, updated_at: new Date().toISOString() } as never,
    { onConflict: "user_id" }
  )
  if (error) throw new PushSettingsUnavailable(isMissingTableError(error) ? "not_enabled" : "db_error")
  return clean
}
