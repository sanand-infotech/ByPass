import { Suspense, cache } from "react"
import Link from "next/link"
import Form from "next/form"
import type { Metadata } from "next"
import {
  AlarmClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Loader,
  Plus,
  Search,
  UserX,
  X,
} from "lucide-react"
import { format } from "date-fns"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { FilterChips } from "@/components/shared/filter-chips"
import { NoOrgNotice, PageHeader, PageShell } from "@/components/shared/page-header"
import { RefreshButton } from "@/components/shared/refresh-button"
import { StatGrid, StatTile } from "@/components/shared/stat-tile"
import { DateRangeFilter } from "@/components/shared/date-range-filter"
import { TripCreateDialog } from "@/components/trips/trip-create-dialog"
import { RecheckLocationsButton } from "@/components/trips/recheck-locations-button"
import { TripsTable } from "@/components/trips/trips-table"
import { requireFeature } from "@/lib/auth/require-feature"
import { canControlDispatch } from "@/lib/auth/permissions"
import {
  getAssignableDrivers,
  getTripRangeCounts,
  getTripsForRange,
  searchTrips,
  TRIPS_PAGE_SIZE,
  type DriverOption,
} from "@/lib/data/trips"
import { serverToday } from "@/lib/data/dashboard"
import { formatRange, resolveDateRange } from "@/lib/dates/range"
import { parseTripFilter, sanitizeSearch, TRIP_FILTERS, type TripFilter } from "@/lib/trips/filters"

export const metadata: Metadata = { title: "Trips" }

// The header's trip count and the stat tiles read the same counts: one query per request.
const rangeCounts = cache((orgId: number, from: string, to: string) => getTripRangeCounts(orgId, from, to))

// Same "today" as the Home dashboard, so its "late" / "no driver" links land on the same day.
function todayStr() {
  return serverToday().dateStr
}

function parsePage(value: string | string[] | undefined) {
  const n = Number(Array.isArray(value) ? value[0] : value)
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1
}

function first(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v
}

type View = {
  orgId: number
  from: string
  to: string
  multiDay: boolean
  page: number
  filter: TripFilter
  q: string
  searching: boolean
  rangeParams: Record<string, string>
}

function hrefFor(v: View, over: Record<string, string | number | null>) {
  const p = new URLSearchParams()
  const merged: Record<string, string | number | null> = v.searching
    ? { q: v.q, page: null, ...over }
    : { ...v.rangeParams, status: v.filter === "all" ? null : v.filter, page: null, ...over }
  for (const [k, val] of Object.entries(merged)) if (val != null && val !== "" && !(k === "page" && val === 1)) p.set(k, String(val))
  const s = p.toString()
  return s ? `/trips?${s}` : "/trips"
}

export default async function TripsPage({ searchParams }: PageProps<"/trips">) {
  const user = await requireFeature("dispatch")
  if (!user.orgId) return <NoOrgNotice />

  const params = await searchParams
  const today = todayStr()
  const range = resolveDateRange(params, today, "today")
  const { from, to } = range
  const q = sanitizeSearch(params.q)
  const view: View = {
    orgId: user.orgId,
    from,
    to,
    multiDay: from !== to,
    page: parsePage(params.page),
    filter: parseTripFilter(params.status, params.driver),
    q,
    searching: q.length > 0,
    // Keep the period in every link: a named preset stays a preset ("Today" moves with the clock), a custom range keeps its dates.
    rangeParams: range.preset === "custom" ? { from, to } : { range: range.preset },
  }
  const openTripId = Number(first(params.trip)) || null
  const canEdit = canControlDispatch(user)
  // Drivers are needed by the header (New trip) and the table, and the list is small: load it up front.
  const drivers = await getAssignableDrivers(user.orgId)

  const prettyDate = view.multiDay ? formatRange(from, to) : format(new Date(`${from}T00:00:00`), "EEEE, MMMM d")
  const backToRange = `/trips?${new URLSearchParams(view.rangeParams).toString()}`
  // A new key for every period, filter, search and page: the body shows its skeleton while that view loads.
  const bodyKey = [from, to, view.filter, q, view.page].join("|")

  return (
    <PageShell>
      <PageHeader
        icon={ClipboardList}
        eyebrow="Dispatch"
        title="Trips"
        description={
          view.searching ? (
            <>
              Search results for <span className="text-foreground font-semibold">“{q}”</span> across all dates
            </>
          ) : (
            <>
              {prettyDate} ·{" "}
              <Suspense key={bodyKey} fallback={<Skeleton className="inline-block h-3.5 w-14 align-middle" />}>
                <TripCount orgId={user.orgId} from={from} to={to} />
              </Suspense>
            </>
          )
        }
        actions={
          <>
            {!view.searching ? <DateRangeFilter from={from} to={to} preset={range.preset} /> : null}
            <RefreshButton label="Refresh trips" />
            {canEdit && !view.searching ? <RecheckLocationsButton from={from} to={to} /> : null}
            {canEdit ? (
              <TripCreateDialog
                drivers={drivers}
                defaultDate={from <= today && today <= to ? today : from}
                trigger={
                  <Button>
                    <Plus className="size-4" />
                    New trip
                  </Button>
                }
              />
            ) : null}
          </>
        }
      >
        <Form action="/trips" className="relative w-full sm:max-w-sm" role="search">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
          <Input
            name="q"
            defaultValue={q}
            placeholder="Search trip #, passenger, driver or address"
            aria-label="Search all trips"
            className="bg-card h-9 rounded-full pr-9 pl-9"
          />
          {view.searching ? (
            <Link
              href={backToRange}
              aria-label="Clear search"
              className="text-muted-foreground hover:text-foreground absolute top-1/2 right-3 -translate-y-1/2"
            >
              <X className="size-4" />
            </Link>
          ) : null}
        </Form>
      </PageHeader>

      <Suspense key={bodyKey} fallback={<TripsBodySkeleton stats={!view.searching} />}>
        <TripsBody view={view} drivers={drivers} canEdit={canEdit} openTripId={openTripId} backToRange={backToRange} />
      </Suspense>
    </PageShell>
  )
}

async function TripCount({ orgId, from, to }: { orgId: number; from: string; to: string }) {
  const counts = await rangeCounts(orgId, from, to)
  return (
    <>
      {counts.all} trip{counts.all === 1 ? "" : "s"}
    </>
  )
}

async function TripsBody({
  view,
  drivers,
  canEdit,
  openTripId,
  backToRange,
}: {
  view: View
  drivers: DriverOption[]
  canEdit: boolean
  openTripId: number | null
  backToRange: string
}) {
  const { orgId, from, to, page, filter, q, searching, multiDay } = view
  const [{ trips, hasMore, error }, counts] = await Promise.all([
    searching ? searchTrips(orgId, q, page) : getTripsForRange(orgId, from, to, page, filter),
    searching ? Promise.resolve(null) : rangeCounts(orgId, from, to),
  ])
  const href = (over: Record<string, string | number | null>) => hrefFor(view, over)

  return (
    <>
      {searching ? (
        <p className="text-muted-foreground -mt-2 text-xs">
          {trips.length}
          {hasMore ? "+" : ""} match{trips.length === 1 ? "" : "es"} ·{" "}
          <Link href={backToRange} className="text-primary font-medium hover:underline">
            Back to {formatRange(from, to)}
          </Link>
        </p>
      ) : null}

      {counts ? (
        <StatGrid>
          <StatTile
            label="Trips"
            value={counts.all - counts.cancelled}
            hint={`${counts.cancelled} cancelled`}
            icon={ClipboardList}
            tone="primary"
            href={href({ status: null })}
            active={filter === "all"}
          />
          <StatTile
            label="No driver"
            value={counts.unassigned}
            hint="Waiting to be assigned"
            icon={UserX}
            tone={counts.unassigned > 0 ? "warning" : "default"}
            href={href({ status: "unassigned" })}
            active={filter === "unassigned"}
          />
          <StatTile
            label="Late"
            value={counts.late}
            hint="Past appointment, still pending"
            icon={AlarmClock}
            tone={counts.late > 0 ? "destructive" : "default"}
            href={href({ status: "late" })}
            active={filter === "late"}
          />
          <StatTile
            label="Done"
            value={counts.completed}
            hint={`${counts.active} in progress now`}
            icon={counts.active > 0 ? Loader : CheckCircle2}
            tone="success"
            href={href({ status: "completed" })}
            active={filter === "completed"}
          />
        </StatGrid>
      ) : null}

      {counts ? (
        <FilterChips
          label="Filter trips by status"
          items={TRIP_FILTERS.map((f) => ({
            label: f.label,
            href: href({ status: f.value === "all" ? null : f.value }),
            active: filter === f.value,
            count: counts[f.value as TripFilter],
            tone: f.value === "late" ? "destructive" : f.value === "unassigned" ? "warning" : "default",
          }))}
        />
      ) : null}

      {error ? (
        <p role="alert" className="bg-destructive/10 text-destructive rounded-xl px-4 py-3 text-sm">
          Couldn&apos;t load trips: {error}
        </p>
      ) : null}

      <TripsTable
        trips={trips}
        drivers={drivers}
        canEdit={canEdit}
        showDate={searching || multiDay}
        openTripId={openTripId}
        emptyTitle={
          searching
            ? "No trips match your search"
            : filter === "all"
              ? multiDay
                ? "No trips in this period"
                : "No trips on this day"
              : "Nothing in this filter"
        }
        emptyDescription={
          searching
            ? "Try a trip number, part of a passenger or driver name, or a street."
            : filter === "all"
              ? "Pick other dates or book a new trip."
              : "Every trip in this period is in another status. Clear the filter to see them all."
        }
      />

      {page > 1 || hasMore ? (
        <nav aria-label="Pagination" className="flex items-center justify-center gap-4">
          <Button variant="outline" size="sm" disabled={page <= 1} asChild={page > 1}>
            {page > 1 ? (
              <Link href={href({ page: page - 1 })}>
                <ChevronLeft className="size-4" /> Prev
              </Link>
            ) : (
              <span>
                <ChevronLeft className="size-4" /> Prev
              </span>
            )}
          </Button>
          <span className="text-muted-foreground text-xs">
            Page {page} · {TRIPS_PAGE_SIZE} per page
          </span>
          <Button variant="outline" size="sm" disabled={!hasMore} asChild={hasMore}>
            {hasMore ? (
              <Link href={href({ page: page + 1 })}>
                Next <ChevronRight className="size-4" />
              </Link>
            ) : (
              <span>
                Next <ChevronRight className="size-4" />
              </span>
            )}
          </Button>
        </nav>
      ) : null}
    </>
  )
}

/** Stat tiles, filter chips and table rows in the shape of the real thing, shown while a view loads. */
function TripsBodySkeleton({ stats }: { stats: boolean }) {
  return (
    <div className="grid gap-5 md:gap-6" aria-busy="true" aria-label="Loading trips">
      {stats ? (
        <>
          <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="bg-card border-border/80 grid gap-3 rounded-2xl border p-4">
                <div className="flex items-start justify-between">
                  <Skeleton className="h-3 w-20" />
                  <Skeleton className="size-8 rounded-lg" />
                </div>
                <Skeleton className="h-7 w-12" />
                <Skeleton className="h-3 w-32" />
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[44, 80, 56, 72, 88, 84, 78].map((w, i) => (
              <Skeleton key={i} className="h-8 rounded-full" style={{ width: w }} />
            ))}
          </div>
        </>
      ) : null}
      <div className="bg-card border-border/80 overflow-hidden rounded-2xl border">
        <div className="hidden grid-cols-[2.5rem_1.2fr_1fr_1.1fr_2fr_1fr_0.8fr] gap-4 border-b px-4 py-3 lg:grid">
          {Array.from({ length: 7 }, (_, i) => (
            <Skeleton key={i} className="h-3 w-16" />
          ))}
        </div>
        <div className="divide-y">
          {Array.from({ length: 7 }, (_, i) => (
            <div key={i} className="grid grid-cols-[2.5rem_1fr] gap-4 px-4 py-4 lg:grid-cols-[2.5rem_1.2fr_1fr_1.1fr_2fr_1fr_0.8fr] lg:items-center">
              <Skeleton className="size-7 rounded-full" />
              <div className="grid gap-1.5">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-3 w-36" />
              </div>
              <div className="hidden gap-1.5 lg:grid">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-3 w-24" />
              </div>
              <Skeleton className="hidden h-4 w-28 lg:block" />
              <div className="hidden gap-1.5 lg:grid">
                <Skeleton className="h-4 w-4/5" />
                <Skeleton className="h-4 w-3/5" />
              </div>
              <Skeleton className="hidden h-4 w-20 lg:block" />
              <Skeleton className="hidden h-6 w-20 rounded-full lg:block" />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
