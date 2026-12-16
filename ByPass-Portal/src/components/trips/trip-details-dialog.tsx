"use client"

import { useEffect, useState, useTransition } from "react"
import Link from "next/link"
import { format, parseISO } from "date-fns"
import { CalendarClock, CircleDollarSign, ClipboardCheck, CopyPlus, History, KeyRound, Link2, Loader2, MapPin, Navigation, Pencil, Phone, PhoneCall, Repeat, RotateCw, Undo2, UserRound, UserX } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Skeleton } from "@/components/ui/skeleton"
import { TripCreateDialog } from "@/components/trips/trip-create-dialog"
import { TripHistoryList } from "@/components/trips/trip-history"
import { TripReportSection, TripReportSummary } from "@/components/trips/trip-report"
import { activateWillCallAction, getTripDetailAction, getTripHistoryAction, markNoShowAction, uncancelTripAction } from "@/lib/actions/trips"
import type { TripHistory } from "@/lib/data/trip-events"
import { getTrackingLinkAction } from "@/lib/actions/tracking"
import { statusGroup } from "@/lib/dispatch/metrics"
import { formatDistance, formatMoney, formatRate } from "@/lib/metrics/units"
import type { DriverOption, TripDetail, TripRevenueInfo } from "@/lib/data/trips"
import {
  formatAddress,
  formatAddressLine2,
  formatSpaceType,
  formatTimeOrWillCall,
  formatTripType,
  TRIP_STATUS_LABEL,
  tripStatusVariant,
} from "@/lib/format/trip-display"
import { tripLegs, type TripLeg } from "@/lib/trips/legs"
import { guardAction } from "@/lib/client/guard-action"

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-muted-foreground text-[11px] font-semibold tracking-wide uppercase">{label}</p>
      <div className="mt-0.5 text-sm break-words">{value}</div>
    </div>
  )
}

function Section({ icon: Icon, title, children }: { icon: React.ComponentType<{ className?: string }>; title: string; children: React.ReactNode }) {
  return (
    <section className="bg-surface-sunken/60 rounded-xl border p-4">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
        <Icon className="text-primary size-4" />
        {title}
      </h3>
      {children}
    </section>
  )
}

/** What the client pays, the driver's pay and what is left, in the org's currency and unit. Only rendered for people with revenue access. */
function RevenueSection({ revenue }: { revenue: TripRevenueInfo }) {
  const money = (n: number) => formatMoney(n, revenue.currency)
  const metrics = { currency: revenue.currency, distanceUnit: revenue.distanceUnit }
  const price =
    revenue.expectedPayment != null
      ? money(revenue.expectedPayment)
      : revenue.perMilePrice
        ? `${formatRate(revenue.perMilePrice.perMile, metrics)} + ${money(revenue.perMilePrice.fixed)}`
        : "Not set"
  return (
    <Section icon={CircleDollarSign} title="Revenue (office only)">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="Expected payment" value={price} />
        <Field label="Estimated distance" value={revenue.estimatedMiles != null ? formatDistance(revenue.estimatedMiles, revenue.distanceUnit) : "—"} />
        {revenue.payVisible ? (
          <>
            <Field label="Driver pay" value={revenue.driverPay != null ? money(revenue.driverPay) : "Not in a pay run yet"} />
            <Field
              label="Margin"
              value={
                revenue.margin != null ? (
                  <span className={revenue.margin < 0 ? "text-destructive font-medium" : "font-medium"}>{money(revenue.margin)}</span>
                ) : (
                  "—"
                )
              }
            />
          </>
        ) : null}
      </div>
      {revenue.expectedPayment == null && !revenue.perMilePrice ? (
        <p className="text-muted-foreground mt-2 text-xs">Without a price of its own, the trip is priced by its funding source&apos;s rates in reports.</p>
      ) : null}
    </Section>
  )
}

function shortDay(d: string | null) {
  return d ? format(parseISO(d), "EEE, MMM d") : null
}

/** One journey: pick-up stop → drop-off stop, with times and notes. */
function LegTimeline({
  leg,
  title,
  miles,
}: {
  leg: TripLeg
  title: string | null
  miles: number | null
}) {
  const isReturn = leg.kind === "return"
  return (
    <div className={isReturn ? "border-t pt-4" : undefined}>
      {title ? (
        <p className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold">
          {isReturn ? <Repeat className="text-primary size-3.5" aria-hidden /> : null}
          {title}
          {isReturn && leg.date ? <span className="text-muted-foreground font-normal">{shortDay(leg.date)}</span> : null}
          {miles != null && miles > 0 ? <span className="text-muted-foreground font-normal">· {miles.toFixed(1)} mi</span> : null}
        </p>
      ) : null}
      <ol className="relative grid gap-4 pl-6">
        <span aria-hidden className="border-primary/30 absolute top-2 bottom-2 left-[7px] border-l-2 border-dashed" />
        <li className="relative">
          <span aria-hidden className="bg-primary ring-surface-sunken absolute top-1 -left-6 size-3.5 rounded-full ring-4" />
          <p className="text-muted-foreground text-[11px] font-semibold uppercase">
            {isReturn ? "Return pick-up" : "Pick-up"} · {formatTimeOrWillCall(leg.pickupTime)}
          </p>
          <p className="text-sm font-medium">{formatAddress(leg.from)}</p>
          <p className="text-muted-foreground text-xs">{formatAddressLine2(leg.from)}</p>
          {leg.pickupComment ? <p className="mt-1 text-xs italic">“{leg.pickupComment}”</p> : null}
        </li>
        <li className="relative">
          <span aria-hidden className="bg-sidebar-primary ring-surface-sunken absolute top-1 -left-6 size-3.5 rounded-full ring-4" />
          <p className="text-muted-foreground text-[11px] font-semibold uppercase">
            {isReturn
              ? leg.appointmentTime
                ? `Drop-off home · by ${formatTimeOrWillCall(leg.appointmentTime)}`
                : "Drop-off home"
              : `Drop-off · appointment ${formatTimeOrWillCall(leg.appointmentTime)}`}
          </p>
          <p className="text-sm font-medium">{formatAddress(leg.to)}</p>
          <p className="text-muted-foreground text-xs">{formatAddressLine2(leg.to)}</p>
          {leg.dropOffComment ? <p className="mt-1 text-xs italic">“{leg.dropOffComment}”</p> : null}
        </li>
      </ol>
    </div>
  )
}

/**
 * Trip details in a centred dialog (replaces the old side sheet). Pass
 * `drivers` and `canEdit` to show Edit / Book again.
 */
export function TripDetailsDialog({
  tripId,
  open,
  onOpenChange,
  drivers,
  canEdit = false,
}: {
  tripId: number | null
  open: boolean
  onOpenChange: (open: boolean) => void
  drivers?: DriverOption[]
  canEdit?: boolean
}) {
  const [detail, setDetail] = useState<TripDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [reload, setReload] = useState(0)
  const [history, setHistory] = useState<TripHistory | null>(null)
  const [acting, startAction] = useTransition()
  // startTransition only keeps react-hooks/set-state-in-effect happy; this
  // is a genuine fetch-on-open effect.
  const [, startTransition] = useTransition()

  useEffect(() => {
    if (!open || tripId == null) return
    let cancelled = false
    startTransition(() => {
      setLoading(true)
      setLoadFailed(false)
      setDetail(null)
      setHistory(null)
    })
    getTripHistoryAction(tripId)
      .then((h) => {
        if (!cancelled) startTransition(() => setHistory(h))
      })
      // History is secondary: show it as empty rather than "Loading…" forever.
      .catch(() => {
        if (!cancelled) startTransition(() => setHistory({ entries: [], enabled: true }))
      })
    getTripDetailAction(tripId)
      .then((d) => {
        if (!cancelled) startTransition(() => setDetail(d))
      })
      .catch((err) => {
        console.error("[trip details] load failed", err)
        if (!cancelled) startTransition(() => setLoadFailed(true))
      })
      .finally(() => {
        if (!cancelled) startTransition(() => setLoading(false))
      })
    return () => {
      cancelled = true
    }
  }, [open, tripId, reload])

  const pending = detail ? detail.tripStatus == null || detail.tripStatus === "pending" : false
  const round = detail?.tripType === "round"
  const group = detail
    ? statusGroup({
        status: detail.tripStatus,
        driverId: detail.driverId,
        tripType: detail.tripType,
        apptCompleted: detail.apptCompleted,
        pickupTime: detail.tripTimeOnly,
        returnPickupTime: detail.returnTripTimeOnly,
      })
    : null
  const finished = detail?.tripStatus === "completed" || detail?.tripStatus === "droppedOff" || detail?.tripStatus === "cancelled"
  const underway = detail ? ["started", "pickedUp", "dropping"].includes(detail.tripStatus ?? "") : false
  const showReport = !!detail && (finished || underway || detail.report.hasRunData)
  const reportSection = detail && showReport ? (
    <Section icon={ClipboardCheck} title={detail.tripStatus === "cancelled" ? "Cancellation" : finished ? "How the trip went" : "So far"}>
      <TripReportSection report={detail.report} status={detail.tripStatus} round={round} />
    </Section>
  ) : null
  const canNoShow = detail ? (detail.tripStatus === "pending" || detail.tripStatus === "started") && !detail.apptCompleted : false

  function act(run: () => Promise<{ ok: true; message: string } | { ok: false; error: string }>) {
    startAction(async () => {
      const r = await guardAction(run())
      if (!r.ok) toast.error(r.error)
      else {
        toast.success(r.message)
        setReload((n) => n + 1)
      }
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2 pr-8">
            <DialogTitle className="text-lg">
              {detail ? `Trip ${detail.tripNumber || `#${detail.id}`}` : "Trip details"}
            </DialogTitle>
            {detail?.tripStatus ? (
              <Badge variant={tripStatusVariant(detail.tripStatus)}>{TRIP_STATUS_LABEL[detail.tripStatus]}</Badge>
            ) : null}
          </div>
          <DialogDescription>
            {detail
              ? [
                  detail.tripDate ? format(parseISO(detail.tripDate), "EEEE, MMM d, yyyy") : null,
                  formatTripType(detail.tripType),
                  formatSpaceType(detail.spaceType),
                ]
                  .filter(Boolean)
                  .join(" · ")
              : "Full details for this trip"}
          </DialogDescription>
          {detail && finished && detail.tripStatus !== "cancelled" ? <TripReportSummary report={detail.report} /> : null}
        </DialogHeader>

        {loading ? (
          <div className="grid gap-3" aria-busy="true" aria-label="Loading trip">
            <div className="bg-surface-sunken/60 grid gap-3 rounded-xl border p-4">
              <Skeleton className="h-4 w-32" />
              <div className="grid gap-3 pl-6">
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-4 w-2/3" />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {[0, 1].map((i) => (
                <div key={i} className="bg-surface-sunken/60 grid gap-3 rounded-xl border p-4">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-3 w-20" />
                  <Skeleton className="h-4 w-36" />
                  <Skeleton className="h-3 w-20" />
                  <Skeleton className="h-4 w-28" />
                </div>
              ))}
            </div>
            <Skeleton className="h-20 rounded-xl" />
          </div>
        ) : loadFailed ? (
          <div role="alert" className="grid justify-items-center gap-3 py-10 text-center">
            <p className="text-sm font-medium">Couldn&apos;t load this trip.</p>
            <p className="text-muted-foreground text-xs">Check your connection, then try again.</p>
            <Button type="button" variant="outline" size="sm" onClick={() => setReload((n) => n + 1)}>
              <RotateCw className="size-3.5" /> Try again
            </Button>
          </div>
        ) : !detail ? (
          <p className="text-muted-foreground py-8 text-center text-sm">Trip not found. It may have been deleted, or it belongs to another organization.</p>
        ) : (
          <div className="grid gap-3">
            {finished ? reportSection : null}
            <Section icon={MapPin} title={round ? "Route · round trip" : "Route"}>
              <div className="grid gap-4">
                {tripLegs(detail).map((leg) => (
                  <LegTimeline
                    key={leg.kind}
                    leg={leg}
                    title={
                      !round
                        ? null
                        : leg.kind === "outbound"
                          ? "Leg 1 · To the appointment"
                          : "Leg 2 · Return home"
                    }
                    miles={round ? (leg.kind === "outbound" ? detail.outboundMiles : detail.returnMiles) : null}
                  />
                ))}
              </div>
            </Section>

            {!finished ? reportSection : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <Section icon={UserRound} title="People">
                <div className="grid gap-3">
                  <Field
                    label="Passenger"
                    value={
                      detail.passengerId ? (
                        <Link href={`/passengers/${detail.passengerId}`} className="text-primary font-medium hover:underline">
                          {detail.passengerName ?? `Passenger #${detail.passengerId}`}
                        </Link>
                      ) : (
                        "—"
                      )
                    }
                  />
                  {detail.passengerPhone ? (
                    <a href={`tel:${detail.passengerPhone}`} className="text-muted-foreground hover:text-foreground -mt-2 inline-flex items-center gap-1.5 text-xs">
                      <Phone className="size-3" /> {detail.passengerPhone}
                    </a>
                  ) : null}
                  <Field
                    label="Driver"
                    value={
                      detail.driverId ? (
                        <Link href={`/drivers/${detail.driverId}`} className="text-primary font-medium hover:underline">
                          {detail.driverName ?? `Driver #${detail.driverId}`}
                        </Link>
                      ) : (
                        <span className="text-warning font-medium">No driver assigned</span>
                      )
                    }
                  />
                </div>
              </Section>

              <Section icon={CalendarClock} title="Booking">
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Funding source" value={detail.fundingSourceName || "—"} />
                  <Field label="Authorization" value={detail.authorization || "—"} />
                  <Field
                    label={round ? "Miles (both legs)" : "Miles"}
                    value={
                      round
                        ? ((detail.outboundMiles ?? 0) + (detail.returnMiles ?? 0)).toFixed(1)
                        : detail.customerMiles != null
                          ? detail.customerMiles.toFixed(1)
                          : "—"
                    }
                  />
                </div>
              </Section>
            </div>

            {detail.revenue ? <RevenueSection revenue={detail.revenue} /> : null}

            <Section icon={KeyRound} title="Pick-up codes">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Pick-up code" value={<span className="font-mono">{detail.pickUpOtp || "—"}</span>} />
                {round ? <Field label="Return pick-up code" value={<span className="font-mono">{detail.returnPickUpOtp || "—"}</span>} /> : null}
              </div>
              {detail.extraPassengers.length > 0 ? (
                <div className="mt-3 flex flex-wrap gap-1.5 border-t pt-3">
                  <span className="text-muted-foreground text-xs">Additional passengers:</span>
                  {detail.extraPassengers.map((p, i) => (
                    <Badge key={i} variant="outline">
                      {p.spaceType} × {p.number}
                    </Badge>
                  ))}
                </div>
              ) : null}
            </Section>

            <Section icon={History} title="History">
              <TripHistoryList key={reload} history={history} />
            </Section>
          </div>
        )}

        <DialogFooter className="flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          {detail?.driverId && (finished || underway) && detail.tripStatus !== "cancelled" ? (
            <Button type="button" variant="outline" asChild>
              <Link
                href={`/track-record?${new URLSearchParams({
                  ...(detail.tripDate ? { date: detail.tripDate } : {}),
                  driver: String(detail.driverId),
                  trip: String(detail.id),
                }).toString()}`}
              >
                <Navigation className="size-4" />
                GPS track
              </Link>
            </Button>
          ) : null}
          {detail && canEdit && detail.tripStatus !== "cancelled" && detail.tripStatus !== "completed" ? (
            <Button
              type="button"
              variant="outline"
              disabled={acting}
              onClick={() =>
                startAction(async () => {
                  const r = await guardAction(getTrackingLinkAction(detail.id))
                  if (!r.ok) return void toast.error(r.error)
                  try {
                    await navigator.clipboard.writeText(r.url)
                    toast.success("Tracking link copied", { description: r.url })
                  } catch {
                    toast.success("Tracking link", { description: r.url, duration: 15000 })
                  }
                })
              }
            >
              <Link2 className="size-4" />
              Share tracking link
            </Button>
          ) : null}
          {detail && canEdit && detail.tripStatus === "cancelled" ? (
            <Button type="button" variant="outline" disabled={acting} onClick={() => act(() => uncancelTripAction(detail.id))}>
              {acting ? <Loader2 className="size-4 animate-spin" /> : <Undo2 className="size-4" />}
              Bring trip back
            </Button>
          ) : null}
          {detail && canEdit && group === "willCall" ? (
            <Button
              type="button"
              variant="outline"
              disabled={acting}
              onClick={() => act(() => activateWillCallAction(detail.id, new Date().getHours() * 60 + new Date().getMinutes()))}
            >
              <PhoneCall className="size-4" />
              Activate will call
            </Button>
          ) : null}
          {detail && canEdit && canNoShow ? (
            <Button type="button" variant="outline" disabled={acting} onClick={() => act(() => markNoShowAction(detail.id))}>
              <UserX className="size-4" />
              No-show
            </Button>
          ) : null}
          {detail && canEdit && drivers ? (
            <TripCreateDialog
              key={`${detail.id}-${reload}`}
              drivers={drivers}
              defaultDate={detail.tripDate ?? detail.appointmentDate ?? ""}
              editTrip={detail}
              onSaved={() => setReload((n) => n + 1)}
              trigger={
                <Button type="button">
                  {pending ? <Pencil className="size-4" /> : <CopyPlus className="size-4" />}
                  {pending ? "Edit trip" : "Book again"}
                </Button>
              }
            />
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
