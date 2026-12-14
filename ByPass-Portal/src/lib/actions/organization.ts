"use server"

import { requireCurrentUser } from "@/lib/auth/current-user"
import { createClient } from "@/lib/supabase/server"

export type ActionResult = { ok: true } | { ok: false; error: string }

export type OrgRow = {
  id: number
  org_name: string | null
  admin: string | null
}

/** Ported from OrgController.registerOrganization in the Flutter app
 * (lib/controller/admin/organization_controller.dart).
 */
export async function registerOrganization({
  orgName,
}: {
  orgName: string
}): Promise<ActionResult & { org?: OrgRow }> {
  const user = await requireCurrentUser()

  const supabase = await createClient()
  const { data, error } = await supabase
    .from("org")
    .insert({ org_name: orgName.trim(), admin: user.uuid })
    .select("id, org_name, admin")
    .single()

  if (error) return { ok: false, error: error.message }
  return { ok: true, org: data as OrgRow }
}
