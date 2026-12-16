import type { Metadata } from "next"
import { BellRing } from "lucide-react"
import { NotificationTemplates } from "@/components/settings/notification-templates"
import { OfficeMessageForm, PushSettings } from "@/components/settings/push-settings"
import { NoOrgNotice, PageHeader, PageShell } from "@/components/shared/page-header"
import { loadNotificationTemplates } from "@/lib/data/notifications"
import { fetchDriverOptions } from "@/lib/data/payments"
import { loadOrgPushSettings } from "@/lib/notifications/push-settings"
import { notificationsConfigured } from "@/lib/services/notifications"
import { requireFeature } from "@/lib/auth/require-feature"
import { canControlDispatch, canEdit } from "@/lib/auth/permissions"

export const metadata: Metadata = { title: "Notifications" }

export default async function NotificationsPage() {
  const user = await requireFeature("rules")
  if (!user.orgId) return <NoOrgNotice />
  const canMessage = canControlDispatch(user)
  const [{ templates, enabled }, push, drivers] = await Promise.all([
    loadNotificationTemplates(user.orgId),
    loadOrgPushSettings(user.orgId),
    canMessage ? fetchDriverOptions(user.orgId) : Promise.resolve([]),
  ])
  const pushReady = notificationsConfigured()

  return (
    <PageShell>
      <PageHeader
        icon={BellRing}
        eyebrow="Admin"
        title="Notifications"
        description="Push notifications to the apps, messages to drivers, and the texts and emails passengers get."
      />
      <div className="grid max-w-5xl gap-6">
        <PushSettings
          initial={{ disabled: push.disabled, locked: push.locked }}
          available={push.available}
          canEdit={canEdit(user, "rules")}
          pushReady={pushReady}
        />
        {canMessage ? (
          <OfficeMessageForm
            drivers={drivers.map((d) => ({ id: d.id, name: d.driverName ?? `Driver #${d.id}` }))}
            disabledByAdmin={push.disabled.includes("messages")}
            pushReady={pushReady}
          />
        ) : null}
        <NotificationTemplates templates={templates} canEdit={canEdit(user, "rules")} enabled={enabled} />
      </div>
    </PageShell>
  )
}
