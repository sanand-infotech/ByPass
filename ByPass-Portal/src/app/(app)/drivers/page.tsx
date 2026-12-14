import Link from "next/link"
import type { Metadata } from "next"
import { BadgeCheck, IdCard, Plus } from "lucide-react"

import { Button } from "@/components/ui/button"
import { DriverAddDialog } from "@/components/drivers/driver-add-dialog"
import { DriversTable } from "@/components/drivers/drivers-table"
import { NoOrgNotice, PageHeader, PageShell } from "@/components/shared/page-header"
import { requireFeature } from "@/lib/auth/require-feature"
import { canControlDrivers } from "@/lib/auth/permissions"
import { getDrivers } from "@/lib/data/drivers"
import { parseDriverStatusFilter } from "@/lib/drivers/list"

export const metadata: Metadata = { title: "Drivers" }

export default async function DriversPage({ searchParams }: PageProps<"/drivers">) {
  const user = await requireFeature("drivers")
  if (!user.orgId) return <NoOrgNotice />

  const params = await searchParams
  const q = Array.isArray(params.q) ? params.q[0] : params.q
  const newParam = Array.isArray(params.new) ? params.new[0] : params.new
  const newDriverId = newParam && /^\d+$/.test(newParam) ? Number(newParam) : null
  const canEdit = canControlDrivers(user)
  const drivers = await getDrivers(user.orgId)

  return (
    <PageShell>
      <PageHeader
        icon={IdCard}
        eyebrow="People"
        title="Drivers"
        description="Who's on the road, what they're driving and whose paperwork needs a look."
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href="/driver-verification">
                <BadgeCheck className="size-4" />
                Verification
              </Link>
            </Button>
            {canEdit ? (
              <DriverAddDialog
                trigger={
                  <Button>
                    <Plus className="size-4" />
                    Add driver
                  </Button>
                }
              />
            ) : null}
          </>
        }
      />
      <DriversTable
        drivers={drivers}
        canEdit={canEdit}
        initialStatus={parseDriverStatusFilter(params.status)}
        initialQuery={q ?? ""}
        newDriverId={newDriverId}
      />
    </PageShell>
  )
}
