import "server-only"

import { hasVerifiedTotp } from "@/lib/auth/mfa"
import { createAdminClient } from "@/lib/supabase/admin"

/** Which of these accounts have two-step sign-in on (for Team & Access). Unknown when the admin key is missing. */
export async function twoStepStatus(uuids: string[]): Promise<Map<string, boolean>> {
  const result = new Map<string, boolean>()
  const admin = createAdminClient()
  if (!admin || uuids.length === 0) return result
  await Promise.all(
    uuids.map(async (uuid) => {
      const { data, error } = await admin.auth.admin.mfa.listFactors({ userId: uuid })
      if (!error) result.set(uuid, hasVerifiedTotp(data?.factors))
    })
  )
  return result
}
