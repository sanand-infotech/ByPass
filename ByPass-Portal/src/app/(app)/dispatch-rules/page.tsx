import type { Metadata } from "next"
import { Timer } from "lucide-react"

import { DispatchRulesForm } from "@/components/settings/dispatch-rules-form"
import { NoOrgNotice, PageHeader, PageShell } from "@/components/shared/page-header"
import { canEdit } from "@/lib/auth/permissions"
import { requireFeature } from "@/lib/auth/require-feature"
import { getDispatchRules } from "@/lib/data/dispatch-settings"
import { getOrgMetrics } from "@/lib/data/org-metrics"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Dispatch Rules" }

export default async function DispatchRulesPage() {
  const user = await requireFeature("rules")
  if (!user.orgId) return <NoOrgNotice />
  const supabase = await createClient()
  const [{ saved: _saved, enabled, ...rules }, { distanceUnit }] = await Promise.all([getDispatchRules(supabase, user.orgId), getOrgMetrics(user.orgId)])
  void _saved

  return (
    <PageShell>
      <PageHeader
        icon={Timer}
        eyebrow="Admin"
        title="Dispatch Rules"
        description="Pickup time suggestions, late pickups, will calls, no-shows and default rates for your organization."
      />
      <div className="max-w-3xl">
        <DispatchRulesForm initial={rules} canEdit={canEdit(user, "rules")} enabled={enabled} distanceUnit={distanceUnit} />
      </div>
    </PageShell>
  )
}
