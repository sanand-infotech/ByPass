import type { Metadata } from "next"

import { MapOverviewView } from "@/components/map-overview/map-overview-view"
import { NoOrgNotice, PageShell } from "@/components/shared/page-header"
import { requireFeature } from "@/lib/auth/require-feature"
import { getMapOverviewDrivers } from "@/lib/data/map-overview"

export const metadata: Metadata = { title: "Map Overview" }

export default async function MapOverviewPage() {
  const user = await requireFeature("dispatch")

  if (!user.orgId) {
    return <NoOrgNotice />
  }

  const drivers = await getMapOverviewDrivers(user.orgId)

  return (
    <PageShell>
      <MapOverviewView orgId={user.orgId} initialDrivers={drivers} />
    </PageShell>
  )
}
