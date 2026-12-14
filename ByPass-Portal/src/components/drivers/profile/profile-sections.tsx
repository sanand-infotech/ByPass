import Link from "next/link"
import { Star } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import type {
  DriverProfile,
  FeedbackEntry,
  ProfileEarnings,
} from "@/lib/data/driver-profile"
import {
  formatMoney,
  RANGE_OPTIONS,
  type EarningsRange,
} from "@/lib/drivers/profile-format"
import { TRIP_STATUS_LABEL, tripStatusVariant } from "@/lib/format/trip-display"
import { CATEGORY_LABEL, officeStatus } from "@/lib/support/format"
import { DOCUMENT_KIND_LABEL, STATUS_LABEL, type ReviewStatus } from "@/lib/verification/rules"
import type { TripStatus } from "@/lib/supabase/database.types"

const dateTime = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString("en-US", { month: "short", day: "2-digit", year: "numeric", hour: "numeric", minute: "2-digit" })
    : "—"
const dateOnly = (d: string | null | undefined) =>
  d ? new Date(d.length <= 10 ? `${d}T00:00:00` : d).toLocaleDateString("en-US", { month: "short", day: "2-digit", year: "numeric" }) : "—"

export function Card({
  title,
  action,
  error,
  children,
  id,
}: {
  title: string
  action?: React.ReactNode
  error?: string
  children: React.ReactNode
  id?: string
}) {
  return (
    <section id={id} className="bg-card flex flex-col gap-3 rounded-2xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{title}</h2>
        {action}
      </div>
      {error ? <p className="text-destructive text-sm">Could not load this section: {error}</p> : null}
      {children}
    </section>
  )
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-muted-foreground py-4 text-center text-sm">{children}</p>
}

export function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">{label}</p>
      <p className="mt-0.5 text-sm">{value || "—"}</p>
    </div>
  )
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

function Stars({ rating }: { rating: number | null }) {
  if (rating == null) return <span className="text-muted-foreground text-xs">No rating</span>
  return (
    <span className="inline-flex items-center gap-1 text-sm font-medium">
      <Star className="size-3.5 fill-amber-400 text-amber-400" aria-hidden />
      {rating}
      <span className="sr-only"> out of 5</span>
    </span>
  )
}

/* ------------------------------ Earnings ------------------------------ */

export function EarningsSection({
  driverId,
  earnings,
  error,
  range,
}: {
  driverId: number
  earnings: ProfileEarnings | null
  error?: string
  range: EarningsRange
}) {
  const rangeLabel = RANGE_OPTIONS.find((r) => r.id === range)?.label ?? ""
  const filter = (
    <nav aria-label="Earnings period" className="flex gap-1.5">
      {RANGE_OPTIONS.map((r) => (
        <Link
          key={r.id}
          href={`/drivers/${driverId}?range=${r.id}#earnings`}
          scroll={false}
          aria-current={r.id === range ? "true" : undefined}
          className={`rounded-full border px-3 py-1 text-xs ${r.id === range ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}
        >
          {r.label}
        </Link>
      ))}
    </nav>
  )

  if (!earnings) {
    return (
      <Card id="earnings" title="Earnings" action={filter} error={error}>
        <Empty>No earnings data.</Empty>
      </Card>
    )
  }
  const cur = earnings.currency
  return (
    <Card id="earnings" title="Earnings" action={filter} error={error}>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Lifetime earnings" value={formatMoney(earnings.lifetime.net, cur)} hint={`${plural(earnings.lifetime.trips, "trip")} earned`} />
        <Stat label={range === "all" ? "All time" : `Last ${rangeLabel}`} value={formatMoney(earnings.range.net, cur)} hint={`${plural(earnings.range.trips, "trip")} · avg ${formatMoney(earnings.range.average, cur)}`} />
        <Stat label="Paid out" value={formatMoney(earnings.range.paid, cur)} hint="in this period" />
        <Stat label="Awaiting payment" value={formatMoney(earnings.range.unpaid, cur)} hint={`lifetime ${formatMoney(earnings.lifetime.unpaid, cur)}`} />
      </div>
      {earnings.truncated ? (
        <p className="text-muted-foreground text-xs">Showing the most recent 10,000 earning lines; lifetime totals may be understated.</p>
      ) : null}
      {earnings.disputes.total > 0 ? (
        <p className="text-sm">
          Pay disputes: {earnings.disputes.total} raised
          {earnings.disputes.open ? <Badge variant="secondary" className="ml-2">{earnings.disputes.open} open</Badge> : null}
        </p>
      ) : null}
      {earnings.recent.length === 0 ? (
        <Empty>No earnings in this period.</Empty>
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Trip date</TableHead>
              <TableHead>Profile</TableHead>
              <TableHead className="text-right">Net</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Reference</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {earnings.recent.map((r) => (
              <TableRow key={r.id}>
                <TableCell>{dateOnly(r.tripDate)}</TableCell>
                <TableCell>{r.profileName || "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{formatMoney(r.net, cur)}</TableCell>
                <TableCell>
                  <Badge variant={r.isPaid ? "default" : "secondary"}>{r.isPaid ? "Paid" : "Unpaid"}</Badge>
                </TableCell>
                <TableCell className="font-mono text-xs">{r.reference || "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Link href="/driver-earnings" className="text-muted-foreground text-xs underline">
        Open full Driver Earnings
      </Link>
    </Card>
  )
}

/* ------------------------------ Documents ------------------------------ */

export function DocumentsSection({ data, error }: { data: DriverProfile["documents"]["data"]; error?: string }) {
  const kinds = Object.keys(DOCUMENT_KIND_LABEL)
  const byKind = new Map(data.documents.map((d) => [d.kind, d]))
  return (
    <Card
      title="Documents"
      error={error}
      action={
        <Link href="/driver-verification" className="text-muted-foreground text-xs underline">
          Review in Driver Verification
        </Link>
      }
    >
      <ul className="divide-y rounded-md border text-sm">
        {kinds.map((k) => {
          const d = byKind.get(k)
          return (
            <li key={k} className="flex items-center justify-between gap-3 px-3 py-2">
              <div className="min-w-0">
                <p>{DOCUMENT_KIND_LABEL[k]}</p>
                {d?.note ? <p className="text-muted-foreground truncate text-xs">{d.note}</p> : null}
              </div>
              {d ? (
                <Badge variant={d.status === "verified" ? "default" : d.status === "rejected" ? "destructive" : "secondary"}>
                  {STATUS_LABEL[d.status as ReviewStatus] ?? d.status}
                </Badge>
              ) : (
                <Badge variant="outline">Not submitted</Badge>
              )}
            </li>
          )
        })}
        <li className="flex items-center justify-between gap-3 px-3 py-2">
          <div className="min-w-0">
            <p>Vehicle paperwork</p>
            {data.paperwork ? (
              <p className="text-muted-foreground truncate text-xs">
                {[data.paperwork.registration, data.paperwork.insurer, data.paperwork.insuranceExpiry ? `expires ${data.paperwork.insuranceExpiry}` : null]
                  .filter(Boolean)
                  .join(" · ") || "—"}
              </p>
            ) : null}
          </div>
          {data.paperwork ? (
            <Badge variant={data.paperwork.status === "verified" ? "default" : data.paperwork.status === "rejected" ? "destructive" : "secondary"}>
              {STATUS_LABEL[data.paperwork.status as ReviewStatus] ?? data.paperwork.status}
            </Badge>
          ) : (
            <Badge variant="outline">Not submitted</Badge>
          )}
        </li>
      </ul>
    </Card>
  )
}

/* ------------------------------ Feedback ------------------------------ */

function FeedbackList({ items, empty }: { items: FeedbackEntry[]; empty: string }) {
  if (items.length === 0) return <Empty>{empty}</Empty>
  return (
    <ul className="divide-y rounded-md border">
      {items.slice(0, 10).map((f) => (
        <li key={f.tripId} className="flex flex-col gap-1 px-3 py-2 text-sm">
          <div className="flex items-center justify-between gap-2">
            <Stars rating={f.rating} />
            <span className="text-muted-foreground text-xs">
              Trip {f.tripNumber} · {dateOnly(f.date)}
            </span>
          </div>
          {f.text ? <p className="whitespace-pre-wrap">{f.text}</p> : null}
        </li>
      ))}
    </ul>
  )
}

export function FeedbackSection({ data, error }: { data: DriverProfile["feedback"]["data"]; error?: string }) {
  return (
    <Card title="Feedback" error={error}>
      {!data ? (
        <Empty>No feedback data.</Empty>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-medium">Received from passengers</h3>
              <span className="text-muted-foreground text-xs">
                {data.received.length} · avg {data.receivedAverage ?? "—"}
              </span>
            </div>
            <FeedbackList items={data.received} empty="No passenger feedback yet." />
          </div>
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-medium">Given by this driver</h3>
              <span className="text-muted-foreground text-xs">
                {data.given.length} · avg {data.givenAverage ?? "—"}
              </span>
            </div>
            <FeedbackList items={data.given} empty="This driver hasn't left feedback yet." />
          </div>
        </div>
      )}
    </Card>
  )
}

/* ------------------------------ Trips ------------------------------ */

export function TripsSection({ data, error }: { data: DriverProfile["trips"]["data"]; error?: string }) {
  return (
    <Card title="Trips" error={error} action={<Link href="/past-trips" className="text-muted-foreground text-xs underline">Trips History</Link>}>
      {!data ? (
        <Empty>No trip data.</Empty>
      ) : (
        <>
          <p className="text-muted-foreground text-sm">
            {plural(data.total, "trip")} total · {data.completed} completed · {data.cancelled} cancelled
          </p>
          {data.recent.length === 0 ? (
            <Empty>No trips yet.</Empty>
          ) : (
            <ul className="divide-y rounded-md border text-sm">
              {data.recent.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <div>
                    <p>{t.tripNumber}</p>
                    <p className="text-muted-foreground text-xs">{dateOnly(t.date)}</p>
                  </div>
                  {t.status ? (
                    <Badge variant={tripStatusVariant(t.status as TripStatus)}>{TRIP_STATUS_LABEL[t.status as TripStatus] ?? t.status}</Badge>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Card>
  )
}

/* ------------------------------ Shifts ------------------------------ */

export function ShiftsSection({ data, error }: { data: DriverProfile["shifts"]["data"]; error?: string }) {
  return (
    <Card title="Shifts · Pull-In / Pull-Out" error={error}>
      {data.length === 0 ? (
        <Empty>No pull-in or pull-out records.</Empty>
      ) : (
        <ul className="divide-y rounded-md border text-sm">
          {data.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <div className="min-w-0">
                <p>{s.type === "pullOut" ? "Pull Out" : s.type === "pullIn" ? "Pull In" : "—"} · {s.vehicle ?? "No vehicle recorded"}</p>
                <p className="text-muted-foreground truncate text-xs">{dateTime(s.time)}{s.address ? ` · ${s.address}` : ""}</p>
              </div>
              <span className="font-mono tabular-nums">{s.odometer ?? "—"}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

/* ------------------------------ Vehicle history ------------------------------ */

export function VehicleHistorySection({ data, error }: { data: DriverProfile["vehicleHistory"]["data"]; error?: string }) {
  return (
    <Card title="Vehicle history" error={error}>
      {data.length === 0 ? (
        <Empty>No vehicle assignments recorded yet.</Empty>
      ) : (
        <ol className="divide-y rounded-md border text-sm">
          {data.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <div className="min-w-0">
                <p className="flex items-center gap-2">
                  <Link href={`/vehicles/${a.vehicleId}`} className="truncate font-medium hover:underline">{a.vehicle}</Link>
                  {a.unassignedAt == null ? <Badge>Current</Badge> : null}
                </p>
                <p className="text-muted-foreground text-xs">
                  {a.source === "backfill" ? "Assigned before history was recorded" : `From ${dateTime(a.assignedAt)}`}
                  {" · "}
                  {a.unassignedAt ? `until ${dateTime(a.unassignedAt)}` : "until now"}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
      <p className="text-muted-foreground text-xs">The days they actually drove each vehicle are in Shifts (pull-out / pull-in).</p>
    </Card>
  )
}

/* ------------------------------ Support ------------------------------ */

export function TicketsSection({ data, error }: { data: DriverProfile["tickets"]["data"]; error?: string }) {
  return (
    <Card title="Support ticket history" error={error}>
      {data.length === 0 ? (
        <Empty>This driver hasn&apos;t raised any support tickets.</Empty>
      ) : (
        <ul className="divide-y rounded-md border text-sm">
          {data.map((t) => {
            const st = officeStatus(t.status)
            return (
              <li key={t.id}>
                <Link href={`/support-tickets?status=all&ticket=${t.id}`} className="hover:bg-muted/50 flex items-center justify-between gap-3 px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate">#{t.id} · {t.subject}</p>
                    <p className="text-muted-foreground text-xs">{CATEGORY_LABEL[t.category] ?? t.category} · {dateTime(t.lastMessageAt)}</p>
                  </div>
                  <Badge variant={st.needsOffice ? "default" : "outline"} className="shrink-0">{st.label}</Badge>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}
