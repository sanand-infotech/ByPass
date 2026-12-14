import "server-only"

import { isMissingTableError } from "@/lib/api/db-errors"
import { DEFAULT_TEMPLATES, type NotificationChannel, type NotificationEvent } from "@/lib/notifications/templates"
import { createClient } from "@/lib/supabase/server"

export type TemplateState = {
  event: NotificationEvent
  channel: NotificationChannel
  subject: string | null
  body: string
  enabled: boolean
  /** True when the org saved its own wording; false = the default text. */
  custom: boolean
}

/** Every event × channel, with the org's saved wording where it has one. */
export async function loadNotificationTemplates(orgId: number): Promise<{ templates: TemplateState[]; enabled: boolean }> {
  const supabase = await createClient()
  const { data, error } = await supabase.from("notification_templates").select("*").eq("org_id", orgId)
  const saved = new Map((data ?? []).map((r) => [`${r.event}:${r.channel}`, r]))
  const templates: TemplateState[] = []
  for (const event of Object.keys(DEFAULT_TEMPLATES) as NotificationEvent[]) {
    for (const channel of ["sms", "email"] as const) {
      const row = saved.get(`${event}:${channel}`)
      const d = DEFAULT_TEMPLATES[event][channel]
      templates.push({
        event,
        channel,
        subject: row ? row.subject : d.subject,
        body: row?.body ?? d.body,
        enabled: row?.enabled ?? false,
        custom: !!row,
      })
    }
  }
  return { templates, enabled: !(error && isMissingTableError(error)) }
}

