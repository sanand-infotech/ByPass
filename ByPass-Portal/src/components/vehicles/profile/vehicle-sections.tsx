import Link from "next/link"

import { Card, Field } from "@/components/drivers/profile/profile-sections"
import { ViewDocumentButton } from "@/components/vehicles/profile/view-document-button"
import { Badge } from "@/components/ui/badge"
import type { VehicleProfile } from "@/lib/data/vehicle-profile"
import { formatMoney } from "@/lib/drivers/profile-format"
import { TRIP_STATUS_LABEL, tripStatusVariant } from "@/lib/format/trip-display"
import type { TripStatus } from "@/lib/supabase/database.types"
import { expiryState } from "@/lib/vehicles/history"
import { DOCUMENT_KIND_LABEL, STATUS_LABEL, type ReviewStatus } from "@/lib/verification/rules"

const dateTime = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString("en-US", { month: "short", day: "2-digit", year: "numeric", hour: "numeric", minute: "2-digit" })
    : "—"
const dateOnly = (d: string | null | undefined) =>
  d ? new Date(d.length <= 10 ? `${d}T00:00:00` : d).toLocaleDateString("en-US", { month: "short", day: "2-digit", year: "numeric" }) : "—"
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-muted-foreground py-4 text-center text-sm">{children}</p>
}

function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="bg-card rounded-2xl border p-4">
      <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {hint ? <p className="text-muted-foreground mt-0.5 text-xs">{hint}</p> : null}
    </div>
  )
}

export function ExpiryBadge({ date, label }: { date: string | null; label: string }) {
  const e = expiryState(date)
  if (!e) return <Badge variant="outline">{label}: not set</Badge>
  if (e.state === "expired") return <Badge variant="destructive">{label} expired {Math.abs(e.days)}d ago</Badge>
  if (e.state === "expiring") return <Badge variant="secondary">{label} expires in {e.days}d</Badge>
  return <Badge variant="outline">{label} valid to {dateOnly(date)}</Badge>
}

export function StatsRow({ p }: { p: VehicleProfile }) {
  const o = p.odometer.data
  const e = p.earnings.data
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Stat
        label="Current odometer"
        value={o.last ? `${o.last.odometer.toLocaleString("en-US")} km` : "—"}
        hint={o.last ? `${dateTime(o.last.time)} · ${o.last.driverName}` : "No readings yet"}
      />
      <Stat label="Distance logged" value={o.totalKm != null ? `${o.totalKm.toLocaleString("en-US")} km` : "—"} hint={`${plural(o.readings, "reading")} recorded`} />
      <Stat label="Drivers so far" value={p.drivers.data.filter((d) => d.readings > 0).length} hint={p.currentDriverName ? `now: ${p.currentDriverName}` : "no driver assigned now"} />
      <Stat
        label="Earned by this vehicle"
        value={e ? formatMoney(e.net, e.currency) : "—"}
        hint={e ? `${plural(e.lines, "paid trip line")}` : undefined}
      />
    </div>
  )
}

export function DriversSection({ p }: { p: VehicleProfile }) {
  const list = p.drivers.data
  return (
    <Card title="Drivers · current and past" error={p.drivers.error}>
      {list.length === 0 ? (
        <Empty>No driver is assigned and no readings have been recorded.</Empty>
      ) : (
        <ul className="divide-y rounded-md border text-sm">
          {list.map((d) => (
            <li key={d.driverId} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2">
              <div className="min-w-0">
                <p className="flex items-center gap-2">
                  <Link href={`/drivers/${d.driverId}`} className="font-medium hover:underline">{d.name}</Link>
                  {d.isCurrent ? <Badge>Assigned now</Badge> : <Badge variant="outline">Past driver</Badge>}
                </p>
                <p className="text-muted-foreground text-xs">
                  {d.readings > 0
                    ? `${dateOnly(d.firstUsed)} – ${dateOnly(d.lastUsed)} · ${plural(d.readings, "reading")}`
                    : "No readings recorded yet"}
                </p>
              </div>
              <span className="text-muted-foreground text-xs">{d.kmDriven != null ? `${d.kmDriven.toLocaleString("en-US")} km driven` : ""}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-muted-foreground text-xs">
        Past drivers come from the pull-in / pull-out readings recorded against this vehicle. Assignments made before odometer tracking was enabled are not listed.
      </p>
    </Card>
  )
}

export function AssignmentsSection({ p }: { p: VehicleProfile }) {
  const list = p.assignments.data
  return (
    <Card title="Assignment history" error={p.assignments.error}>
      {list.length === 0 ? (
        <Empty>No assignments recorded yet. Every change of driver is listed here from now on.</Empty>
      ) : (
        <ol className="divide-y rounded-md border text-sm">
          {list.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2">
              <div className="min-w-0">
                <p className="flex items-center gap-2">
                  <Link href={`/drivers/${a.driverId}`} className="font-medium hover:underline">{a.driverName}</Link>
                  {a.unassignedAt == null ? <Badge>Current</Badge> : null}
                </p>
                <p className="text-muted-foreground text-xs">
                  {a.source === "backfill" ? "Assigned before history was recorded" : `From ${dateTime(a.assignedAt)}`}
                  {" · "}
                  {a.unassignedAt ? `until ${dateTime(a.unassignedAt)}` : "until now"}
                  {a.assignedBy ? ` · by ${a.assignedBy}` : ""}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
      <p className="text-muted-foreground text-xs">
        Who drove it on which day comes from pull-out / pull-in records: see Drivers and Odometer history.
      </p>
    </Card>
  )
}

export function OdometerSection({ p }: { p: VehicleProfile }) {
  const items = p.odometer.data.items
  return (
    <Card title="Odometer history" error={p.odometer.error}>
      {items.length === 0 ? (
        <Empty>No pull-out / pull-in readings recorded for this vehicle yet.</Empty>
      ) : (
        <ul className="divide-y rounded-md border text-sm">
          {items.map((e) => (
            <li key={e.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <div className="min-w-0">
                <p className="truncate">{e.type === "pullOut" ? "Pull Out" : e.type === "pullIn" ? "Pull In" : "—"} · {e.driverName}</p>
                <p className="text-muted-foreground truncate text-xs">{dateTime(e.time)}{e.address ? ` · ${e.address}` : ""}</p>
              </div>
              <span className="font-mono tabular-nums">{e.odometer}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function ReviewBadge({ status }: { status: string }) {
  return (
    <Badge variant={status === "verified" ? "default" : status === "rejected" ? "destructive" : "secondary"}>
      {STATUS_LABEL[status as ReviewStatus] ?? status}
    </Badge>
  )
}

export function DocumentsSection({ p, canView }: { p: VehicleProfile; canView: boolean }) {
  const docs = p.docs.data
  const v = p.vehicle
  return (
    <Card
      title="Documents & compliance"
      error={p.docs.error}
      action={<Link href="/driver-verification" className="text-muted-foreground text-xs underline">Review in Driver Verification</Link>}
    >
      <div className="flex flex-wrap gap-2">
        <ExpiryBadge date={v.expiration} label="Vehicle registration" />
        {docs?.paperwork ? <ExpiryBadge date={docs.paperwork.insuranceExpiry} label="Insurance" /> : null}
      </div>
      {!docs ? (
        <Empty>No paperwork is on file for this vehicle yet. The driver assigned to it can provide it from the driver app.</Empty>
      ) : (
        <>
          <p className="text-muted-foreground text-xs">
            {docs.ownedByVehicle
              ? "Kept with this vehicle when it changes driver. Provided from the driver app by the driver assigned at the time."
              : `Uploaded by the assigned driver.`}
            {docs.pendingUpdates > 0
              ? ` ${docs.pendingUpdates} newer submission${docs.pendingUpdates === 1 ? "" : "s"} waiting for review.`
              : ""}
          </p>
          <ul className="divide-y rounded-md border text-sm">
            {docs.documents.length === 0 ? (
              <li className="text-muted-foreground flex items-center justify-between px-3 py-2">
                {DOCUMENT_KIND_LABEL.vehicle_registration}
                <Badge variant="outline">Not submitted</Badge>
              </li>
            ) : (
              docs.documents.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <div className="min-w-0">
                    <p>{DOCUMENT_KIND_LABEL[d.kind] ?? d.kind}</p>
                    <p className="text-muted-foreground truncate text-xs">
                      {d.providedBy} · {dateTime(d.updatedAt)}{d.note ? ` · ${d.note}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {canView ? <ViewDocumentButton path={d.storagePath} /> : null}
                    <ReviewBadge status={d.status} />
                  </div>
                </li>
              ))
            )}
            <li className="flex items-start justify-between gap-3 px-3 py-2">
              <div className="min-w-0">
                <p>Vehicle paperwork</p>
                {docs.paperwork ? (
                  <p className="text-muted-foreground text-xs">
                    Provided by{" "}
                    <Link href={`/drivers/${docs.paperwork.providedById}`} className="hover:underline">
                      {docs.paperwork.providedBy}
                    </Link>{" "}
                    · {dateTime(docs.paperwork.updatedAt)}
                    {docs.paperwork.providedById !== p.vehicle.driverId ? " · earlier driver" : ""}
                  </p>
                ) : null}
                {docs.paperwork ? (
                  <dl className="text-muted-foreground mt-1 grid grid-cols-[auto_1fr] gap-x-4 text-xs">
                    <dt>Registration no.</dt><dd>{docs.paperwork.registration || "—"}</dd>
                    <dt>Engine no.</dt><dd>{docs.paperwork.engine || "—"}</dd>
                    <dt>Model</dt><dd>{docs.paperwork.model || "—"}</dd>
                    <dt>Insurance</dt><dd>{[docs.paperwork.insurer, docs.paperwork.policy].filter(Boolean).join(" · ") || "—"}</dd>
                    <dt>Insurance expiry</dt><dd>{docs.paperwork.insuranceExpiry || "—"}</dd>
                    {docs.paperwork.note ? (<><dt>Note</dt><dd>{docs.paperwork.note}</dd></>) : null}
                  </dl>
                ) : null}
              </div>
              {docs.paperwork ? <ReviewBadge status={docs.paperwork.status} /> : <Badge variant="outline">Not submitted</Badge>}
            </li>
          </ul>
        </>
      )}
    </Card>
  )
}

export function TripsSection({ p }: { p: VehicleProfile }) {
  const t = p.trips.data
  return (
    <Card
      title="Trips & passenger history"
      error={p.trips.error}
      action={<Link href="/past-trips" className="text-muted-foreground text-xs underline">Trips History</Link>}
    >
      {t.trips.length === 0 ? (
        <Empty>No trips could be linked to this vehicle yet.</Empty>
      ) : (
        <>
          <p className="text-muted-foreground text-sm">
            {plural(t.trips.length, "trip")} shown · {plural(t.passengerCount, "passenger")}
            {t.topPassengers.length ? ` · most frequent: ${t.topPassengers.map((x) => `${x.name} (${x.trips})`).join(", ")}` : ""}
          </p>
          <ul className="divide-y rounded-md border text-sm">
            {t.trips.map((x) => (
              <li key={x.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate">{x.tripNumber} · {x.passengerName}</p>
                  <p className="text-muted-foreground truncate text-xs">
                    {dateOnly(x.date)} · {x.driverName}{x.source === "payment" ? " · paid on this vehicle" : ""}
                  </p>
                </div>
                {x.status ? <Badge variant={tripStatusVariant(x.status as TripStatus)}>{TRIP_STATUS_LABEL[x.status as TripStatus] ?? x.status}</Badge> : null}
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="text-muted-foreground text-xs">
        Trips do not store a vehicle. This list combines trips paid out against this vehicle with trips its drivers ran on days the vehicle was pulled out.
      </p>
    </Card>
  )
}

export function DetailsSection({ p }: { p: VehicleProfile }) {
  const v = p.vehicle
  return (
    <Card title="Vehicle details">
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <Field label="Make" value={v.make} />
        <Field label="Model" value={v.model} />
        <Field label="Year" value={v.year} />
        <Field label="Colour" value={v.color} />
        <Field label="Licence plate" value={v.licensePlate} />
        <Field label="VIN" value={v.vin} />
        <Field label="Capacity type" value={v.capacityType} />
        <Field label="Vehicle type" value={v.masVehicleType} />
        <Field label="Group" value={v.vehicleGroup} />
        <Field label="Smartphone login" value={v.smartphoneLogin} />
        <Field label="Logistic care" value={v.logisticCare} />
        <Field label="Added" value={dateOnly(v.createdAt)} />
      </div>
      <Field label="Others" value={v.others} />
      <Field label="Comment" value={v.comment} />
    </Card>
  )
}
