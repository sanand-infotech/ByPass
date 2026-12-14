import type { Metadata } from "next"
import { Route } from "lucide-react"
import { format } from "date-fns"

import { TrackRecordView } from "@/components/track-record/track-record-view"
import { requireFeature } from "@/lib/auth/require-feature"
import {
  getDriverTrips,
  getTrackRecordDrivers,
  getTripBreadcrumbs,
  routeStats,
  type TrackRecordTrip,
} from "@/lib/data/track-record"
import { NoOrgNotice, PageHeader, PageShell } from "@/components/shared/page-header"

export const metadata: Metadata = { title: "Track Record" }

function todayStr() {
  return format(new Date(), "yyyy-MM-dd")
}

function one(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v
}

export default async function TrackRecordPage({ searchParams }: PageProps<"/track-record">) {
  const user = await requireFeature("dispatch")
  const params = await searchParams
  const dateParam = one(params.date)
  const date = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : todayStr()
  const recent = one(params.recent) === "1"
  const driverParam = Number(one(params.driver)) || null
  const tripParam = Number(one(params.trip)) || null
  // The whole day is the default; a trip link or ?view=trips shows one trip's breadcrumbs.
  const view = recent || tripParam || one(params.view) === "trips" ? "trips" : "day"

  if (!user.orgId) {
    return <NoOrgNotice />
  }

  const drivers = await getTrackRecordDrivers(user.orgId)
  const selectedDriver = drivers.find((d) => d.id === driverParam) ?? drivers[0] ?? null

  const trips = selectedDriver
    ? await getDriverTrips(user.orgId, selectedDriver.id, recent ? null : date)
    : []

  const defaultTrip: TrackRecordTrip | null = recent
    ? trips.reduce<TrackRecordTrip | null>(
        (best, t) => (!best || t.sortKey > best.sortKey ? t : best),
        null
      )
    : (trips[0] ?? null)
  const selectedTrip = trips.find((t) => t.id === tripParam) ?? defaultTrip

  const crumbs = selectedTrip && view === "trips"
    ? await getTripBreadcrumbs(selectedTrip.id)
    : { points: [], failed: false }
  const stats = crumbs.points.length > 0 ? routeStats(crumbs.points) : null

  return (
    <PageShell>
      <PageHeader
        icon={Route}
        eyebrow="Dispatch"
        title="Track Record"
        description={<>Where each driver was all day — drives, stops and breaks with times — or one trip&apos;s recorded route.</>}
      />

      <TrackRecordView
        date={date}
        view={view}
        recent={recent}
        drivers={drivers}
        selectedDriverId={selectedDriver?.id ?? null}
        trips={trips}
        selectedTripId={selectedTrip?.id ?? null}
        points={crumbs.points}
        routeFailed={crumbs.failed}
        stats={stats}
      />
    </PageShell>
  )
}
