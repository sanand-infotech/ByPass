import "server-only"

import { redirect } from "next/navigation"

import type { FeatureId } from "@/lib/auth/access"
import { requireCurrentUser, type CurrentUser } from "@/lib/auth/current-user"
import { canView } from "@/lib/auth/permissions"

/**
 * Page guard: the signed-in user, or a redirect to the "no access" screen when the owner has set this
 * feature to No access for them. Pass several features when a page serves more than one (any is enough).
 */
export async function requireFeature(...features: FeatureId[]): Promise<CurrentUser> {
  const user = await requireCurrentUser()
  if (!features.some((f) => canView(user, f))) {
    redirect(`/no-access?feature=${encodeURIComponent(features[0])}`)
  }
  return user
}

/** Page guard for owner-only pages (team and access, organization billing settings). */
export async function requireOwner(): Promise<CurrentUser> {
  const user = await requireCurrentUser()
  if (!user.isOrgAdmin) redirect("/no-access?feature=owner")
  return user
}
