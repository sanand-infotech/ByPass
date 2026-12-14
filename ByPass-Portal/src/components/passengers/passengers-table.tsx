"use client"

import { useMemo, useState } from "react"
import { CalendarPlus, MapPin, Phone, UsersRound } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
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
import { PersonAvatar } from "@/components/shared/person-avatar"
import {
  PassengerDetailsButton,
  PassengerDetailsScope,
} from "@/components/passengers/passenger-details-scope"
import { PassengerRowMenu } from "@/components/passengers/passenger-row-actions"
import { TripCreateDialog } from "@/components/trips/trip-create-dialog"
import type { PassengerListItem } from "@/lib/data/passengers"
import type { DriverOption } from "@/lib/data/trips"
import { formatTimeOrWillCall } from "@/lib/format/trip-display"

type Filter = "all" | "upcoming" | "recent" | "idle"

const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "upcoming", label: "Trip booked" },
  { value: "recent", label: "Rode in last 30 days" },
  { value: "idle", label: "No recent trips" },
]

function matchesFilter(p: PassengerListItem, f: Filter) {
  if (f === "upcoming") return !!p.nextTrip
  if (f === "recent") return p.tripsLast30 > 0
  if (f === "idle") return p.tripsLast30 === 0 && !p.nextTrip
  return true
}

function shortDate(d: string) {
  return new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })
}

export function PassengersTable({
  passengers,
  canEdit,
  canBook,
  showActive,
  drivers,
  today,
  initialQuery = "",
}: {
  passengers: PassengerListItem[]
  canEdit: boolean
  canBook: boolean
  showActive: boolean
  drivers: DriverOption[]
  today: string
  initialQuery?: string
}) {
  const [filter, setFilter] = useState<Filter>("all")
  const [query, setQuery] = useState(initialQuery)

  const counts = useMemo(() => {
    const c = { all: 0, upcoming: 0, recent: 0, idle: 0 } as Record<Filter, number>
    for (const p of passengers) for (const f of FILTERS) if (matchesFilter(p, f.value)) c[f.value]++
    return c
  }, [passengers])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return passengers
      .filter((p) => matchesFilter(p, filter))
      .filter(
        (p) =>
          !needle ||
          [p.name, p.email, p.mobile, p.clientCode, p.address?.street, p.address?.city].some((v) =>
            v?.toLowerCase().includes(needle)
          )
      )
      .sort((a, b) => (a.name ?? "~").localeCompare(b.name ?? "~"))
  }, [passengers, filter, query])

  if (passengers.length === 0) {
    return (
      <EmptyState
        icon={UsersRound}
        title={showActive ? "No passengers yet" : "No disabled passengers"}
        description={showActive ? "Add riders so you can book trips for them." : "Passengers you disable will show up here."}
      />
    )
  }

  return (
    <PassengerDetailsScope>
      <div className="bg-card surface-elevated border-border/80 overflow-hidden rounded-2xl border">
        <ListToolbar
          label="Filter passengers"
          filters={FILTERS.map((f) => ({ ...f, count: counts[f.value] }))}
          value={filter}
          onChange={setFilter}
          query={query}
          onQuery={(q) => {
            setQuery(q)
            syncUrlParam("q", q || null)
          }}
          placeholder="Search passengers…"
        />

        {rows.length === 0 ? (
          <EmptyState compact icon={UsersRound} title="No passengers match" description="Try another search or filter." className="m-4 border-none" />
        ) : (
          <>
            <div className="hidden lg:block">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    {canEdit ? <TableHead className="w-12" /> : null}
                    <TableHead>Passenger</TableHead>
                    <TableHead>Contact</TableHead>
                    <TableHead className="hidden lg:table-cell">Home address</TableHead>
                    <TableHead>Next trip</TableHead>
                    <TableHead className="text-right">Trips (30d)</TableHead>
                    <TableHead className="hidden xl:table-cell">Client code</TableHead>
                    {canBook && showActive ? <TableHead className="w-28" /> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((p) => (
                    <TableRow key={p.id} className="group">
                      {canEdit ? (
                        <TableCell>
                          <PassengerRowMenu passengerId={p.id} isActive={p.isActive} />
                        </TableCell>
                      ) : null}
                      <TableCell>
                        <PassengerDetailsButton passengerId={p.id} className="flex items-center gap-3 text-left">
                          <PersonAvatar name={p.name} />
                          <span className="min-w-0">
                            <span className="group-hover:text-primary block max-w-52 truncate font-semibold transition-colors">
                              {p.name || `Passenger #${p.id}`}
                            </span>
                            <span className="text-muted-foreground block text-xs">
                              {p.dob
                                ? `Born ${new Date(p.dob).toLocaleDateString("en-US", { month: "short", day: "2-digit", year: "numeric", timeZone: "UTC" })}`
                                : "No date of birth"}
                            </span>
                          </span>
                        </PassengerDetailsButton>
                      </TableCell>
                      <TableCell>
                        <div className="grid gap-0.5 text-sm">
                          {p.mobile ? (
                            <a href={`tel:${p.mobile}`} className="hover:text-primary flex items-center gap-1.5">
                              <Phone className="text-muted-foreground size-3" aria-hidden />
                              {p.mobile}
                            </a>
                          ) : (
                            <span className="text-muted-foreground">No phone</span>
                          )}
                          {p.email ? <span className="text-muted-foreground max-w-48 truncate text-xs">{p.email}</span> : null}
                        </div>
                      </TableCell>
                      <TableCell className="hidden lg:table-cell">
                        {p.address ? (
                          <span className="flex max-w-60 items-center gap-1.5">
                            <MapPin className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
                            <span className="truncate">
                              {p.address.street}, {p.address.city}
                              <span className="text-muted-foreground">
                                {" "}
                                {p.address.state} {p.address.zipcode}
                              </span>
                            </span>
                          </span>
                        ) : (
                          <span className="text-muted-foreground">Not on file</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {p.nextTrip ? (
                          <Badge variant={p.nextTrip.date === today ? "warning" : "soft"}>
                            {p.nextTrip.date === today ? "Today" : shortDate(p.nextTrip.date)} · {formatTimeOrWillCall(p.nextTrip.time)}
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground text-xs">
                            {p.lastTripDate ? `Last ride ${shortDate(p.lastTripDate)}` : "None booked"}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">{p.tripsLast30}</TableCell>
                      <TableCell className="text-muted-foreground hidden font-mono text-xs xl:table-cell">{p.clientCode || "—"}</TableCell>
                      {canBook && showActive ? (
                        <TableCell>
                          <TripCreateDialog
                            drivers={drivers}
                            defaultDate={today}
                            passengerId={p.id}
                            trigger={
                              <Button variant="outline" size="sm" className="opacity-80 group-hover:opacity-100">
                                <CalendarPlus className="size-3.5" /> Book trip
                              </Button>
                            }
                          />
                        </TableCell>
                      ) : null}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <ul className="divide-y lg:hidden">
              {rows.map((p) => (
                <li key={p.id} className="flex items-center gap-3 p-3">
                  <PassengerDetailsButton passengerId={p.id} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                    <PersonAvatar name={p.name} />
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{p.name || `Passenger #${p.id}`}</span>
                      <span className="text-muted-foreground block truncate text-xs">
                        {p.mobile || "No phone"} · {p.nextTrip ? `Next ${shortDate(p.nextTrip.date)}` : `${p.tripsLast30} trips (30d)`}
                      </span>
                    </span>
                  </PassengerDetailsButton>
                  {canEdit ? <PassengerRowMenu passengerId={p.id} isActive={p.isActive} /> : null}
                </li>
              ))}
            </ul>
          </>
        )}
        <ListFooter
          shown={rows.length}
          total={passengers.length}
          noun="passenger"
          filtered={filter !== "all" || !!query}
          onClear={() => {
            setFilter("all")
            setQuery("")
            syncUrlParam("q", null)
          }}
        />
      </div>
    </PassengerDetailsScope>
  )
}
