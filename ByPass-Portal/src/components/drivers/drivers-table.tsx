"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import {
  AlertTriangle,
  BadgeCheck,
  ChevronRight,
  Coffee,
  IdCard,
  MapPin,
  Search,
  Truck,
  UserCheck,
} from "lucide-react"

import { cn } from "@/lib/utils"
import { Badge } from "@/components/ui/badge"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { DriverEditButton } from "@/components/drivers/driver-edit-button"
import { EmptyState } from "@/components/shared/empty-state"
import { ListFooter, ListToolbar, syncUrlParam } from "@/components/shared/list-toolbar"
import { PersonAvatar } from "@/components/shared/person-avatar"
import { StatGrid, StatTile } from "@/components/shared/stat-tile"
import type { DriverListItem } from "@/lib/data/drivers"
import {
  countDrivers,
  DRIVER_STATUS_LABEL,
  filterDrivers,
  type DriverStatus,
  type DriverStatusFilter,
} from "@/lib/drivers/list"

const STATUS_STYLE: Record<DriverStatus, { variant: "success" | "info" | "warning" | "outline"; dot: "online" | "away" | "offline" }> = {
  on_shift: { variant: "success", dot: "online" },
  available: { variant: "info", dot: "online" },
  on_break: { variant: "warning", dot: "away" },
  inactive: { variant: "outline", dot: "offline" },
}

const FILTERS: { value: DriverStatusFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "on_shift", label: "On shift" },
  { value: "available", label: "Available" },
  { value: "on_break", label: "On break" },
  { value: "attention", label: "Needs attention" },
  { value: "inactive", label: "Inactive" },
]

function formatDate(d: string | null) {
  if (!d) return "—"
  const t = new Date(d.length <= 10 ? `${d}T00:00:00Z` : d)
  return Number.isNaN(t.getTime())
    ? d
    : t.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
}

function LicenceCell({ d }: { d: DriverListItem }) {
  if (!d.licence) return <span className="text-muted-foreground">Not on file</span>
  const { state, days } = d.licence
  return (
    <div className="flex flex-col gap-0.5">
      <span className="tabular-nums">{formatDate(d.licenceExpiry)}</span>
      {state === "expired" ? (
        <span className="text-destructive text-xs font-medium">Expired {Math.abs(days)}d ago</span>
      ) : state === "expiring" ? (
        <span className="text-warning text-xs font-medium">Expires in {days}d</span>
      ) : (
        <span className="text-muted-foreground text-xs">Valid</span>
      )}
    </div>
  )
}

export function DriversTable({
  drivers,
  canEdit,
  initialStatus = "all",
  initialQuery = "",
  newDriverId = null,
}: {
  drivers: DriverListItem[]
  canEdit: boolean
  initialStatus?: DriverStatusFilter
  initialQuery?: string
  /** Just added: pinned to the top and highlighted so it's easy to find. */
  newDriverId?: number | null
}) {
  const [status, setStatus] = useState<DriverStatusFilter>(initialStatus)
  const [query, setQuery] = useState(initialQuery)
  const counts = useMemo(() => countDrivers(drivers), [drivers])
  const rows = useMemo(
    () => pinFirst(filterDrivers(drivers, query, status), newDriverId),
    [drivers, query, status, newDriverId]
  )

  function pick(next: DriverStatusFilter) {
    setStatus(next)
    syncUrlParam("status", next === "all" ? null : next)
  }

  if (drivers.length === 0) {
    return (
      <EmptyState
        icon={IdCard}
        title="No drivers yet"
        description="Add your first driver to start assigning trips. They'll get an invite to the driver app."
      />
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <StatGrid>
        <StatTile label="Drivers" value={counts.all - counts.inactive} hint={`${counts.inactive} inactive`} icon={IdCard} tone="primary" />
        <StatTile label="On shift now" value={counts.on_shift} hint="Pulled out, not yet pulled in" icon={UserCheck} tone="success" />
        <StatTile label="On break" value={counts.on_break} hint={`${counts.available} available`} icon={Coffee} tone="warning" />
        <StatTile
          label="Needs attention"
          value={counts.attention}
          hint="Paperwork to review or licence expiring"
          icon={AlertTriangle}
          tone={counts.attention > 0 ? "destructive" : "default"}
        />
      </StatGrid>

      <div className="bg-card surface-elevated border-border/80 overflow-hidden rounded-2xl border">
        <ListToolbar
          label="Filter drivers by status"
          filters={FILTERS.map((f) => ({
            ...f,
            count: counts[f.value],
            tone: f.value === "attention" ? ("destructive" as const) : undefined,
          }))}
          value={status}
          onChange={pick}
          query={query}
          onQuery={(next) => {
            setQuery(next)
            syncUrlParam("q", next || null)
          }}
          placeholder="Search drivers or vehicles…"
        />

        {rows.length === 0 ? (
          <EmptyState
            compact
            icon={Search}
            title="No drivers match"
            description="Try a different name or clear the filters."
            className="m-4 border-none"
          />
        ) : (
          <>
            {/* Desktop / tablet */}
            <div className="hidden lg:block">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Driver</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Vehicle</TableHead>
                    <TableHead className="text-right">Trips today</TableHead>
                    <TableHead>Licence</TableHead>
                    <TableHead>Paperwork</TableHead>
                    <TableHead className="hidden xl:table-cell">Last event</TableHead>
                    <TableHead className="w-20" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((d) => (
                    <TableRow key={d.id} className={cn("group", d.id === newDriverId && "bg-primary/5")}>
                      <TableCell>
                        <Link href={`/drivers/${d.id}`} className="flex items-center gap-3">
                          <PersonAvatar name={d.name} status={STATUS_STYLE[d.status].dot} />
                          <span className="min-w-0">
                            <span className="group-hover:text-primary flex max-w-52 items-center gap-1.5 truncate font-semibold transition-colors">
                              {d.name || `Driver #${d.id}`}
                              {d.id === newDriverId ? <Badge className="h-5 px-1.5 text-[10px]">New</Badge> : null}
                            </span>
                            <span className="text-muted-foreground block max-w-52 truncate text-xs">
                              {d.mobile || d.email || "No contact on file"}
                            </span>
                          </span>
                        </Link>
                      </TableCell>
                      <TableCell>
                        <Badge variant={STATUS_STYLE[d.status].variant}>{DRIVER_STATUS_LABEL[d.status]}</Badge>
                        {d.hasLocation && d.status === "on_shift" ? (
                          <MapPin className="text-success ml-1.5 inline size-3.5" aria-label="Sharing location" />
                        ) : null}
                      </TableCell>
                      <TableCell>
                        {d.vehicles.length ? (
                          <span className="flex items-center gap-1.5">
                            <Truck className="text-muted-foreground size-3.5" aria-hidden />
                            <span className="max-w-36 truncate">{d.vehicles.join(", ")}</span>
                          </span>
                        ) : (
                          <span className="text-muted-foreground">Unassigned</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">{d.tripsToday}</TableCell>
                      <TableCell>
                        <LicenceCell d={d} />
                      </TableCell>
                      <TableCell>
                        {d.docsPending > 0 ? (
                          <Link href="/driver-verification">
                            <Badge variant="warning">{d.docsPending} to review</Badge>
                          </Link>
                        ) : (
                          <span className="text-muted-foreground flex items-center gap-1 text-xs">
                            <BadgeCheck className="text-success size-3.5" aria-hidden /> Up to date
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-muted-foreground hidden max-w-48 truncate text-xs xl:table-cell">
                        {d.lastEvent || "—"}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center justify-end gap-1">
                          {canEdit ? <DriverEditButton driverId={d.id} /> : null}
                          <Link
                            href={`/drivers/${d.id}`}
                            aria-label={`Open ${d.name ?? "driver"} profile`}
                            className="text-muted-foreground hover:text-foreground hover:bg-muted rounded-md p-1.5"
                          >
                            <ChevronRight className="size-4" />
                          </Link>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            {/* Phone */}
            <ul className="divide-y lg:hidden">
              {rows.map((d) => (
                <li key={d.id}>
                  <Link href={`/drivers/${d.id}`} className="hover:bg-muted/40 flex items-center gap-3 p-3">
                    <PersonAvatar name={d.name} status={STATUS_STYLE[d.status].dot} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 truncate font-semibold">
                        {d.name || `Driver #${d.id}`}
                        {d.id === newDriverId ? <Badge className="h-5 px-1.5 text-[10px]">New</Badge> : null}
                      </span>
                      <span className="text-muted-foreground block truncate text-xs">
                        {d.vehicles[0] ?? "No vehicle"} · {d.tripsToday} trip{d.tripsToday === 1 ? "" : "s"} today
                      </span>
                    </span>
                    <span className="flex flex-col items-end gap-1">
                      <Badge variant={STATUS_STYLE[d.status].variant}>{DRIVER_STATUS_LABEL[d.status]}</Badge>
                      {d.docsPending > 0 || d.licence?.state === "expired" || d.licence?.state === "expiring" ? (
                        <span className="text-warning flex items-center gap-1 text-[11px] font-medium">
                          <AlertTriangle className="size-3" aria-hidden /> Attention
                        </span>
                      ) : null}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
        <ListFooter
          shown={rows.length}
          total={drivers.length}
          noun="driver"
          filtered={status !== "all" || !!query}
          onClear={() => {
            pick("all")
            setQuery("")
            syncUrlParam("q", null)
          }}
        />
      </div>
    </div>
  )
}

function pinFirst<T extends { id: number }>(rows: T[], id: number | null): T[] {
  if (id == null) return rows
  const hit = rows.find((r) => r.id === id)
  return hit ? [hit, ...rows.filter((r) => r !== hit)] : rows
}
