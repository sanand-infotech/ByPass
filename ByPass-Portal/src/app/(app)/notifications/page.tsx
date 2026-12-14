import type { Metadata } from "next"
import { BellRing } from "lucide-react"

import { NotificationTemplates } from "@/components/settings/notification-templates"
import { NoOrgNotice, PageHeader, PageShell } from "@/components/shared/page-header"
import { loadNotificationTemplates } from "@/lib/data/notifications"
import { requireFeature } from "@/lib/auth/require-feature"
import { canEdit } from "@/lib/auth/permissions"

export const metadata: Metadata = { title: "Passenger Notifications" }

export default async function NotificationsPage() {
  const user = await requireFeature("rules")
  if (!user.orgId) return <NoOrgNotice />
  const { templates, enabled } = await loadNotificationTemplates(user.orgId)
  return (
    <PageShell>
      <PageHeader
        icon={BellRing}
        eyebrow="Admin"
        title="Passenger Notifications"
        description="The texts and emails passengers get when a trip is booked, assigned, on the way or cancelled."
      />
      <div className="max-w-5xl">
        <NotificationTemplates templates={templates} canEdit={canEdit(user, "rules")} enabled={enabled} />
      </div>
    </PageShell>
  )
}
