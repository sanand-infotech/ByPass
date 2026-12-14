import Link from "next/link"
import type { Metadata } from "next"
import { CalendarCheck2, Plus, UserCheck, UserMinus, UsersRound } from "lucide-react"

import { Button } from "@/components/ui/button"
import { FilterChips } from "@/components/shared/filter-chips"
import { NoOrgNotice, PageHeader, PageShell } from "@/components/shared/page-header"
import { StatGrid, StatTile } from "@/components/shared/stat-tile"
import { PassengerAddDialog } from "@/components/passengers/passenger-add-dialog"
import { PassengersTable } from "@/components/passengers/passengers-table"
import { requireFeature } from "@/lib/auth/require-feature"
import { canControlDispatch, canControlPassengers } from "@/lib/auth/permissions"
import { serverToday } from "@/lib/data/dashboard"
import { getPassengers } from "@/lib/data/passengers"
import { getAssignableDrivers } from "@/lib/data/trips"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Passengers" }

export default async function PassengersPage({ searchParams }: PageProps<"/passengers">) {
  const user = await requireFeature("passengers")
  if (!user.orgId) return <NoOrgNotice />

  const params = await searchParams
  const statusParam = Array.isArray(params.status) ? params.status[0] : params.status
  const q = Array.isArray(params.q) ? params.q[0] : params.q
  const showActive = statusParam !== "disabled"
  const canEdit = canControlPassengers(user)
  const canBook = canControlDispatch(user)
  const orgId = user.orgId

  const supabase = await createClient()
  const [passengers, drivers, otherCount] = await Promise.all([
    getPassengers(orgId, showActive),
    canBook && showActive ? getAssignableDrivers(orgId) : Promise.resolve([]),
    supabase
      .from("passengers")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .eq("is_active", !showActive)
      .then((r) => r.count ?? 0),
  ])
  const activeCount = showActive ? passengers.length : otherCount
  const disabledCount = showActive ? otherCount : passengers.length
  const booked = passengers.filter((p) => p.nextTrip).length
  const riders30 = passengers.filter((p) => p.tripsLast30 > 0).length
  const { dateStr: today } = serverToday()

  return (
    <PageShell>
      <PageHeader
        icon={UsersRound}
        eyebrow="People"
        title="Passengers"
        description="Everyone you drive. Open a passenger for their trip history, or book their next ride."
        actions={
          canEdit ? (
            <PassengerAddDialog
              canBook={canBook}
              drivers={drivers}
              today={today}
              trigger={
                <Button>
                  <Plus className="size-4" />
                  Add passenger
                </Button>
              }
            />
          ) : null
        }
      >
        <FilterChips
          label="Passenger status"
          items={[
            { label: "Active", href: "/passengers?status=active", active: showActive, count: activeCount },
            { label: "Disabled", href: "/passengers?status=disabled", active: !showActive, count: disabledCount },
          ]}
        />
      </PageHeader>

      {showActive ? (
        <StatGrid>
          <StatTile label="Active passengers" value={activeCount} hint={`${disabledCount} disabled`} icon={UserCheck} tone="primary" />
          <StatTile label="Trip booked" value={booked} hint="Have an upcoming pending trip" icon={CalendarCheck2} tone="success" />
          <StatTile label="Rode recently" value={riders30} hint="At least one trip in 30 days" icon={UsersRound} tone="info" />
          <StatTile
            label="Disabled"
            value={disabledCount}
            hint={<Link href="/passengers?status=disabled" className="hover:text-primary underline">Review disabled</Link>}
            icon={UserMinus}
          />
        </StatGrid>
      ) : null}

      <PassengersTable
        passengers={passengers}
        canEdit={canEdit}
        canBook={canBook}
        showActive={showActive}
        drivers={drivers}
        today={today}
        initialQuery={q ?? ""}
      />
    </PageShell>
  )
}
