"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { describeDbError, isMissingTableError } from "@/lib/api/db-errors"
import { requireCurrentUser } from "@/lib/auth/current-user"
import { canEdit } from "@/lib/auth/permissions"
import { unknownVariables } from "@/lib/notifications/templates"
import { createClient } from "@/lib/supabase/server"

const schema = z.object({
  event: z.enum(["trip_booked", "driver_assigned", "driver_on_the_way", "trip_reminder", "trip_cancelled"]),
  channel: z.enum(["sms", "email"]),
  subject: z.string().trim().max(200).nullable(),
  body: z.string().trim().min(1, "Write the message").max(2000),
  enabled: z.boolean(),
})

/** Saves one template. Unknown {{variables}} are refused so a typo can't reach a passenger. */
export async function saveNotificationTemplateAction(raw: z.input<typeof schema>): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireCurrentUser()
  if (!user.orgId) return { ok: false, error: "Your account isn't linked to an organization." }
  if (!canEdit(user, "rules")) return { ok: false, error: "You don't have permission to change notifications." }
  const parsed = schema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the template." }
  const v = parsed.data
  const unknown = unknownVariables(`${v.subject ?? ""} ${v.body}`)
  if (unknown.length) return { ok: false, error: `Unknown variable${unknown.length > 1 ? "s" : ""}: ${unknown.map((u) => `{{${u}}}`).join(", ")}` }
  if (v.channel === "email" && !v.subject) return { ok: false, error: "Add a subject for the email." }

  const supabase = await createClient()
  const { error } = await supabase.from("notification_templates").upsert(
    {
      org_id: user.orgId,
      event: v.event,
      channel: v.channel,
      subject: v.channel === "email" ? v.subject : null,
      body: v.body,
      enabled: v.enabled,
      updated_at: new Date().toISOString(),
      updated_by: user.id,
    },
    { onConflict: "org_id,event,channel" }
  )
  if (error) return { ok: false, error: isMissingTableError(error) ? "Notifications aren't enabled in this database yet (migration not applied)." : describeDbError(error).message }
  revalidatePath("/notifications")
  return { ok: true }
}
