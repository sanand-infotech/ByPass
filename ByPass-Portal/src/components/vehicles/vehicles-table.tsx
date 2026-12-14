"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { CalendarClock, ChevronRight, Pencil, Truck, UserRound, UserX } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { EmptyState } from "@/components/shared/empty-state"
import { ListFooter, ListToolbar, syncUrlParam } from "@/components/shared/list-toolbar"
import { StatGrid, StatTile } from "@/components/shared/stat-tile"
import { VehicleFormDialog } from "@/components/vehicles/vehicle-form-dialog"
import type { DriverOption } from "@/lib/data/trips"
import { AssignDriverButton } from "@/components/vehicles/assignment"
import type { VehicleItem } from "@/lib/data/vehicles"
import {
  countVehicles,
  filterVehicles,
  registrationState,
  VEHICLE_FILTERS,
  type VehicleFilter,
} from "@/lib/vehicles/list"

function formatDate(d: string | null) {
  if (!d) return null
  const t = new Date(`${d.slice(0, 10)}T00:00:00Z`)
  return Number.isNaN(t.getTime())
    ? d
    : t.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
}

function Registration({ v }: { v: VehicleItem }) {
  const state = registrationState(v)
  if (!state) return <span className="text-muted-foreground">Not on file</span>
  return (
    <div className="grid gap-0.5">
      <span className="tabular-nums">{formatDate(v.expiration)}</span>
      {state.state === "expired" ? (
        <span className="text-destructive text-xs font-medium">Expired {Math.abs(state.days)}d ago</span>
      ) : state.state === "expiring" ? (
        <span className="text-warning text-xs font-medium">Due in {state.days}d</span>
      ) : (
        <span className="text-muted-foreground text-xs">Valid</span>
      )}
    </div>
  )
}

function EditVehicle({ v, drivers }: { v: VehicleItem; drivers: DriverOption[] }) {
  return (
    <VehicleFormDialog
      mode="edit"
      vehicleId={v.id}
      drivers={drivers}
      defaultValues={{
        name: v.name ?? "",
        make: v.make ?? "",
        model: v.model ?? "",
        color: v.color ?? "",
        year: v.year ?? "",
        smartphoneLogin: v.smartphoneLogin ?? "",
        vehicleGroup: v.vehicleGroup ?? "",
        capacityType: v.capacityType ?? "",
        vin: v.vin ?? "",
        others: v.others ?? "",
        licensePlate: v.licensePlate ?? "",
        expiration: v.expiration ?? "",
        masVehicleType: v.masVehicleType ?? "",
        comment: v.comment ?? "",
        logisticCare: v.logisticCare ?? "",
        driverId: v.driverId ? String(v.driverId) : "",
        inActive: v.inActive,
      }}
      trigger={
        <button
          type="button"
          aria-label={`Edit ${v.name ?? "vehicle"}`}
          className="text-muted-foreground hover:text-foreground hover:bg-muted rounded-md p-1.5"
        >
          <Pencil className="size-4" />
        </button>
      }
    />
  )
}

export function VehiclesTable({
  vehicles,
  drivers,
  canEdit,
  initialFilter = "all",
  initialQuery = "",
}: {
  vehicles: VehicleItem[]
  drivers: DriverOption[]
  canEdit: boolean
  initialFilter?: VehicleFilter
  initialQuery?: string
}) {
  const [filter, setFilter] = useState<VehicleFilter>(initialFilter)
  const [query, setQuery] = useState(initialQuery)
  const counts = useMemo(() => countVehicles(vehicles), [vehicles])
  const rows = useMemo(() => filterVehicles(vehicles, query, filter), [vehicles, query, filter])

  function pick(f: VehicleFilter) {
    setFilter(f)
    syncUrlParam("status", f === "all" ? null : f)
  }

  if (vehicles.length === 0) {
    return (
      <EmptyState
        icon={Truck}
        title="No vehicles yet"
        description="Add the vans and cars in your fleet so drivers can pull them out and you can track odometer and paperwork."
      />
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <StatGrid>
        <StatTile label="Active fleet" value={counts.all} hint={`${counts.inactive} inactive`} icon={Truck} tone="primary" />
        <StatTile label="With a driver" value={counts.assigned} hint="Assigned right now" icon={UserRound} tone="success" />
        <StatTile
          label="No driver"
          value={counts.unassigned}
          hint="Available to assign"
          icon={UserX}
          tone={counts.unassigned > 0 ? "warning" : "default"}
        />
        <StatTile
          label="Registration due"
          value={counts.expiring}
          hint="Expired or within 30 days"
          icon={CalendarClock}
          tone={counts.expiring > 0 ? "destructive" : "default"}
        />
      </StatGrid>

      <div className="bg-card surface-elevated border-border/80 overflow-hidden rounded-2xl border">
        <ListToolbar
          label="Filter vehicles"
          filters={VEHICLE_FILTERS.map((f) => ({
            ...f,
            count: counts[f.value],
            tone: f.value === "expiring" ? ("destructive" as const) : f.value === "unassigned" ? ("warning" as const) : undefined,
          }))}
          value={filter}
          onChange={pick}
          query={query}
          onQuery={(q) => {
            setQuery(q)
            syncUrlParam("q", q || null)
          }}
          placeholder="Search plate, VIN, driver…"
        />

        {rows.length === 0 ? (
          <EmptyState compact icon={Truck} title="No vehicles match" description="Try another search or filter." className="m-4 border-none" />
        ) : (
          <>
            <div className="hidden lg:block">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Vehicle</TableHead>
                    <TableHead>Plate / VIN</TableHead>
                    <TableHead>Driver</TableHead>
                    <TableHead className="hidden lg:table-cell">Capacity</TableHead>
                    <TableHead>Registration</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="w-20" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((v) => (
                    <TableRow key={v.id} className="group">
                      <TableCell>
                        <Link href={`/vehicles/${v.id}`} className="flex items-center gap-3">
                          <span className="bg-primary/10 text-primary flex size-9 shrink-0 items-center justify-center rounded-xl">
                            <Truck className="size-4" aria-hidden />
                          </span>
                          <span className="min-w-0">
                            <span className="group-hover:text-primary block max-w-48 truncate font-semibold transition-colors">
                              {v.name || `Vehicle #${v.id}`}
                            </span>
                            <span className="text-muted-foreground block max-w-48 truncate text-xs">
                              {[v.year, v.make, v.model, v.color].filter(Boolean).join(" · ") || "No details yet"}
                            </span>
                          </span>
                        </Link>
                      </TableCell>
                      <TableCell>
                        <div className="grid gap-0.5">
                          <span className="font-mono text-xs font-semibold tracking-wide">{v.licensePlate || "—"}</span>
                          <span className="text-muted-foreground max-w-40 truncate font-mono text-[11px]">{v.vin || "No VIN"}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        {v.driverName && v.driverId ? (
                          <Link href={`/drivers/${v.driverId}`} className="hover:text-primary flex items-center gap-1.5 transition-colors">
                            <UserRound className="text-muted-foreground size-3.5" aria-hidden />
                            {v.driverName}
                          </Link>
                        ) : canEdit && !v.inActive ? (
                          <AssignDriverButton
                            vehicleId={v.id}
                            vehicleLabel={v.name || [v.make, v.model].filter(Boolean).join(" ") || `Vehicle #${v.id}`}
                            currentDriverId={null}
                            drivers={drivers}
                            size="xs"
                          />
                        ) : (
                          <span className="text-warning flex items-center gap-1 text-sm font-medium">
                            <UserX className="size-3.5" aria-hidden /> No driver
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="hidden lg:table-cell">
                        <div className="grid gap-0.5 text-sm">
                          <span>{v.capacityType || "—"}</span>
                          {v.vehicleGroup ? <span className="text-muted-foreground text-xs">{v.vehicleGroup}</span> : null}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Registration v={v} />
                      </TableCell>
                      <TableCell>
                        <Badge variant={v.inActive ? "outline" : "success"}>{v.inActive ? "Inactive" : "Active"}</Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center justify-end gap-1">
                          {canEdit ? <EditVehicle v={v} drivers={drivers} /> : null}
                          <Link
                            href={`/vehicles/${v.id}`}
                            aria-label={`Open ${v.name ?? "vehicle"}`}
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

            <ul className="divide-y lg:hidden">
              {rows.map((v) => {
                const reg = registrationState(v)
                return (
                  <li key={v.id}>
                    <Link href={`/vehicles/${v.id}`} className="hover:bg-muted/40 flex items-center gap-3 p-3">
                      <span className="bg-primary/10 text-primary flex size-9 shrink-0 items-center justify-center rounded-xl">
                        <Truck className="size-4" aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">{v.name || `Vehicle #${v.id}`}</span>
                        <span className="text-muted-foreground block truncate text-xs">
                          {v.licensePlate || "No plate"} · {v.driverName ?? "No driver"}
                        </span>
                      </span>
                      <span className="flex flex-col items-end gap-1">
                        <Badge variant={v.inActive ? "outline" : "success"}>{v.inActive ? "Inactive" : "Active"}</Badge>
                        {reg && reg.state !== "ok" ? (
                          <span className={reg.state === "expired" ? "text-destructive text-[11px]" : "text-warning text-[11px]"}>
                            Registration {reg.state === "expired" ? "expired" : "due"}
                          </span>
                        ) : null}
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </>
        )}
        <ListFooter
          shown={rows.length}
          total={vehicles.length}
          noun="vehicle"
          filtered={filter !== "all" || !!query}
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
