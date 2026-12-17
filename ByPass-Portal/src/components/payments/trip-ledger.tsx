"use client"

import dynamic from "next/dynamic"
import Link from "next/link"
import { useEffect, useMemo, useState, useTransition } from "react"
import { ArrowDown, ArrowUp, ArrowUpDown, CheckCircle2, Download, Loader2, MapPinned, TriangleAlert } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useAppRouter } from "@/hooks/use-app-router"
import { approveLedgerAction, loadTripTraceAction, setTripBonusAction, type TripTrace } from "@/lib/actions/earnings-ledger"
import { guardAction } from "@/lib/client/guard-action"
import { XLSX_MIME } from "@/lib/export/xlsx-writer"
import {
  LEDGER_STATUS_LABEL,
  ledgerTotals,
  ledgerWorkbook,
  sortLedger,
  type LedgerRow,
  type LedgerSortKey,
  type LedgerStatus,
  type SortDir,
} from "@/lib/payments/ledger"
import { DISTANCE_INFO, milesToUnit, type DistanceUnit } from "@/lib/metrics/units"

// MapLibre touches `window` at module init: never during SSR.
const TraceMap = dynamic(() => import("@/components/track-record/track-record-map-inner"), {
  ssr: false,
  loading: () => <Skeleton className="h-full w-full" />,
})

/** Distances are stored in miles; show them in the organisation's unit. */
function fmtDist(miles: number, unit: DistanceUnit) {
  return milesToUnit(miles, unit).toFixed(2)
}

function fmtMoney(n: number, currency = "INR") {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 2 }).format(n)
  } catch {
    return `$${n.toFixed(2)}`
  }
}

const STATUS_CLASS: Record<LedgerStatus, string> = {
  not_payable: "border-destructive/40 text-destructive",
  not_approved: "border-amber-500/50 text-amber-600",
  generated: "border-sky-500/50 text-sky-600",
  approved: "border-emerald-500/50 text-emerald-600",
  paid: "border-emerald-600/60 bg-emerald-500/10 text-emerald-700",
}

const COLUMNS: Array<{ key: LedgerSortKey; label: string; numeric?: boolean }> = [
  { key: "tripDate", label: "Date" },
  { key: "driverName", label: "Driver" },
  { key: "passengerName", label: "Passenger" },
  { key: "pickup", label: "Pickup" },
  { key: "dropoff", label: "Drop-off" },
  { key: "gpsMiles", label: "GPS", numeric: true },
  { key: "tripPayment", label: "Trip payment", numeric: true },
  { key: "pay", label: "Calculated pay", numeric: true },
  { key: "bonus", label: "Bonus", numeric: true },
  { key: "total", label: "Total", numeric: true },
  { key: "status", label: "Status" },
]

export function TripLedger({
  rows,
  from,
  to,
  canEdit,
  showTripPayment,
  hasProfiles,
  truncated,
  distanceUnit,
}: {
  rows: LedgerRow[]
  /** The organisation's distance unit (Settings); distances are stored in miles. */
  distanceUnit: DistanceUnit
  from: string
  to: string
  canEdit: boolean
  showTripPayment: boolean
  hasProfiles: boolean
  truncated: boolean
}) {
  const router = useAppRouter()
  const [sort, setSort] = useState<{ key: LedgerSortKey; dir: SortDir }>({ key: "tripDate", dir: "desc" })
  const [traceFor, setTraceFor] = useState<LedgerRow | null>(null)
  const [bonusFor, setBonusFor] = useState<LedgerRow | null>(null)
  const [approveOpen, setApproveOpen] = useState(false)
  const [approving, startApproving] = useTransition()

  const columns = showTripPayment ? COLUMNS : COLUMNS.filter((c) => c.key !== "tripPayment")
  const sorted = useMemo(() => sortLedger(rows, sort.key, sort.dir), [rows, sort])
  const totals = useMemo(() => ledgerTotals(rows), [rows])
  const currency = rows[0]?.currency ?? "INR"
  const unitShort = DISTANCE_INFO[distanceUnit].short

  function toggleSort(key: LedgerSortKey) {
    setSort((cur) => (cur.key === key ? { key, dir: cur.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "tripDate" ? "desc" : "asc" }))
  }

  function download() {
    const bytes = ledgerWorkbook(sorted, showTripPayment, distanceUnit)
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: XLSX_MIME }))
    const a = document.createElement("a")
    a.href = url
    a.download = `driver-earnings_${from}_to_${to}.xlsx`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  function approve() {
    startApproving(async () => {
      const res = await guardAction(approveLedgerAction({ from, to }))
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      toast.success(res.message ?? "Approved")
      if (res.warning) toast.warning(res.warning)
      setApproveOpen(false)
      router.refresh()
    })
  }

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <CardTitle>Trip ledger</CardTitle>
          <CardDescription>
            Every finished trip in these dates with the pay the app calculated from the GPS distance. Click a trip to see its route on the map;
            add a bonus where it&apos;s earned, then approve the dates so the drivers see their totals.
          </CardDescription>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={download} disabled={rows.length === 0}>
            <Download />
            Download Excel
          </Button>
          {canEdit ? (
            <Button type="button" size="sm" onClick={() => setApproveOpen(true)} disabled={totals.unapproved === 0 || !hasProfiles}>
              <CheckCircle2 />
              Approve these dates
            </Button>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="grid gap-4 p-0">
        {!hasProfiles ? (
          <div className="border-amber-500/40 bg-amber-500/10 mx-4 flex items-start gap-2 rounded-lg border p-3 text-sm sm:mx-6">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" />
            <p>
              No driver pay rates are set up yet, so trips can&apos;t be paid.{" "}
              <Link href="/payment-profiles" className="font-semibold underline">
                Set up pay rates in Payment Profiles
              </Link>{" "}
              (for example a base fare plus a rate per mile), then come back here.
            </p>
          </div>
        ) : null}

        <div className={`grid grid-cols-2 gap-3 px-4 sm:px-6 ${showTripPayment ? "sm:grid-cols-6" : "sm:grid-cols-5"}`}>
          <Stat label="Trips" value={String(totals.trips)} />
          {showTripPayment ? <Stat label="Trip payments" value={fmtMoney(totals.tripPayment, currency)} /> : null}
          <Stat label="Calculated pay" value={fmtMoney(totals.pay, currency)} />
          <Stat label="Bonuses" value={fmtMoney(totals.bonus, currency)} />
          <Stat label="Total" value={fmtMoney(totals.total, currency)} strong />
          <Stat label="Waiting for approval" value={String(totals.unapproved)} warn={totals.unapproved > 0} />
        </div>

        {truncated ? (
          <p className="text-muted-foreground px-4 text-xs sm:px-6">Showing the first 2,000 trips. Choose shorter dates to see the rest.</p>
        ) : null}

        <div className="overflow-x-auto border-t">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                {columns.map((c) => {
                  const active = sort.key === c.key
                  const Icon = active ? (sort.dir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown
                  return (
                    <TableHead
                      key={c.key}
                      className={c.numeric ? "text-right" : undefined}
                      aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
                    >
                      <button
                        type="button"
                        onClick={() => toggleSort(c.key)}
                        className={`inline-flex items-center gap-1 hover:text-foreground ${active ? "text-foreground" : ""}`}
                      >
                        {c.key === "gpsMiles" ? `GPS ${unitShort}` : c.label}
                        <Icon className="size-3.5 opacity-70" />
                      </button>
                    </TableHead>
                  )
                })}
              </TableRow>
            </TableHeader>
            <TableBody>
              {sorted.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={columns.length} className="text-muted-foreground h-24 text-center">
                    No finished trips in these dates.
                  </TableCell>
                </TableRow>
              ) : (
                sorted.map((r) => {
                  const bonusLocked = !canEdit || r.status === "paid"
                  return (
                    <TableRow key={r.tripId} className="cursor-pointer" onClick={() => setTraceFor(r)} title="Show the route on the map">
                      <TableCell className="whitespace-nowrap">
                        <div>{r.tripDate}</div>
                        <div className="text-muted-foreground font-mono text-xs">{r.tripNumber}</div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-medium">{r.driverName}</TableCell>
                      <TableCell className="max-w-40 truncate">{r.passengerName || "—"}</TableCell>
                      <TableCell className="max-w-56 truncate text-xs" title={r.pickup}>
                        {r.pickup || "—"}
                      </TableCell>
                      <TableCell className="max-w-56 truncate text-xs" title={r.dropoff}>
                        {r.dropoff || "—"}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{fmtDist(r.gpsMiles, distanceUnit)}</TableCell>
                      {showTripPayment ? (
                        <TableCell
                          className="text-right tabular-nums"
                          title={r.tripPayment == null ? "No price on this trip, its funding source or the default rates" : undefined}
                        >
                          {r.tripPayment == null ? "—" : fmtMoney(r.tripPayment, r.currency)}
                        </TableCell>
                      ) : null}
                      <TableCell className="text-right tabular-nums">{fmtMoney(r.pay, r.currency)}</TableCell>
                      <TableCell className="text-right tabular-nums" onClick={(e) => e.stopPropagation()}>
                        {bonusLocked ? (
                          fmtMoney(r.bonus, r.currency)
                        ) : (
                          <Button type="button" variant="ghost" size="sm" className="h-7 px-2 tabular-nums" onClick={() => setBonusFor(r)}>
                            {fmtMoney(r.bonus, r.currency)}
                          </Button>
                        )}
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">{fmtMoney(r.total, r.currency)}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        <Badge variant="outline" className={STATUS_CLASS[r.status]} title={r.note ?? undefined}>
                          {LEDGER_STATUS_LABEL[r.status]}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>

      <TraceDialog row={traceFor} unit={distanceUnit} onClose={() => setTraceFor(null)} />
      <BonusDialog row={bonusFor} unit={distanceUnit} from={from} to={to} onClose={() => setBonusFor(null)} onSaved={() => router.refresh()} />

      <Dialog open={approveOpen} onOpenChange={(o) => !approving && setApproveOpen(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Approve driver pay for {from === to ? from : `${from} to ${to}`}?</DialogTitle>
            <DialogDescription>
              This creates the pay run for exactly these dates with every bonus you set, and marks it approved. Each driver then sees their
              total in the driver app (not the per-trip amounts). You can still mark payments as paid on Payment Run.
            </DialogDescription>
          </DialogHeader>
          <p className="text-sm">
            {totals.unapproved} trip{totals.unapproved === 1 ? "" : "s"} waiting · total for the dates {fmtMoney(totals.total, currency)}
          </p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setApproveOpen(false)} disabled={approving}>
              Cancel
            </Button>
            <Button type="button" onClick={approve} disabled={approving}>
              {approving ? <Loader2 className="animate-spin" /> : <CheckCircle2 />}
              Approve
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}

function Stat({ label, value, strong, warn }: { label: string; value: string; strong?: boolean; warn?: boolean }) {
  return (
    <div className="bg-muted/40 rounded-lg border p-3">
      <div className="text-muted-foreground text-xs">{label}</div>
      <div className={`mt-1 tabular-nums ${strong ? "text-lg font-bold" : "font-semibold"} ${warn ? "text-amber-600" : ""}`}>{value}</div>
    </div>
  )
}

function BonusDialog({
  row,
  unit,
  from,
  to,
  onClose,
  onSaved,
}: {
  row: LedgerRow | null
  unit: DistanceUnit
  from: string
  to: string
  onClose: () => void
  onSaved: () => void
}) {
  return (
    <Dialog open={row != null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>{row ? <BonusForm key={row.tripId} row={row} unit={unit} from={from} to={to} onClose={onClose} onSaved={onSaved} /> : null}</DialogContent>
    </Dialog>
  )
}

function BonusForm({
  row,
  unit,
  from,
  to,
  onClose,
  onSaved,
}: {
  row: LedgerRow
  unit: DistanceUnit
  from: string
  to: string
  onClose: () => void
  onSaved: () => void
}) {
  const [amount, setAmount] = useState(row.bonus ? String(row.bonus) : "")
  const [reason, setReason] = useState("")
  const [saving, startSaving] = useTransition()

  function save(e: React.FormEvent) {
    e.preventDefault()
    const value = amount.trim() === "" ? 0 : Number(amount)
    if (!Number.isFinite(value) || value < 0) {
      toast.error("Enter a bonus of zero or more.")
      return
    }
    startSaving(async () => {
      const res = await guardAction(setTripBonusAction({ tripId: row.tripId, amount: value, reason, from, to }))
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      toast.success(value > 0 ? "Bonus saved" : "Bonus removed")
      if (res.warning) toast.warning(res.warning)
      onClose()
      onSaved()
    })
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Bonus for trip {row.tripNumber}</DialogTitle>
        <DialogDescription>
          {row.driverName} · calculated pay {fmtMoney(row.pay, row.currency)} for {fmtDist(row.gpsMiles, unit)} GPS {DISTANCE_INFO[unit].short}.
          {row.tripPayment != null
            ? ` We're paid ${fmtMoney(row.tripPayment, row.currency)} for this trip, leaving ${fmtMoney(row.tripPayment - row.pay, row.currency)} before any bonus.`
            : ""}{" "}
          Set 0 to remove the bonus.
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={save} className="grid gap-4">
        <div className="grid gap-1.5">
          <Label htmlFor="ledger-bonus">Bonus ($)</Label>
          <Input id="ledger-bonus" type="number" inputMode="decimal" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="ledger-bonus-reason">Reason (optional)</Label>
          <Input
            id="ledger-bonus-reason"
            value={reason}
            maxLength={200}
            placeholder="e.g. Long-distance pickup"
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? <Loader2 className="animate-spin" /> : null}
            Save bonus
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}

function TraceDialog({ row, unit, onClose }: { row: LedgerRow | null; unit: DistanceUnit; onClose: () => void }) {
  return (
    <Dialog open={row != null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-3xl">{row ? <TraceBody key={row.tripId} row={row} unit={unit} onClose={onClose} /> : null}</DialogContent>
    </Dialog>
  )
}

function TraceBody({ row, unit, onClose }: { row: LedgerRow; unit: DistanceUnit; onClose: () => void }) {
  const [trace, setTrace] = useState<TripTrace | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    guardAction(loadTripTraceAction(row.tripId)).then(
      (res) => {
        if (!live) return
        if (res.ok) setTrace(res.trace)
        else setError(res.error)
      },
      () => live && setError("The route couldn't be loaded. Try again.")
    )
    return () => {
      live = false
    }
  }, [row.tripId])

  const stops = trace?.pickup ? [{ id: row.tripId, index: 1, lat: trace.pickup.lat, lon: trace.pickup.lon, selected: true }] : []

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <MapPinned className="size-5" />
          Trip {row.tripNumber} · route driven
        </DialogTitle>
        <DialogDescription>
          {row.driverName} · {row.tripDate} · {row.pickup || "pickup"} → {row.dropoff || "drop-off"}
        </DialogDescription>
      </DialogHeader>
      <div className="bg-muted relative h-[380px] overflow-hidden rounded-lg border">
        {error ? (
          <p className="text-destructive p-4 text-sm">{error}</p>
        ) : !trace ? (
          <Skeleton className="h-full w-full" />
        ) : trace.points.length === 0 ? (
          <p className="text-muted-foreground p-4 text-sm">
            {trace.failed ? "The route couldn't be loaded. Try again." : "The driver app didn't record a GPS route for this trip."}
          </p>
        ) : (
          <TraceMap stops={stops} drop={trace.drop} route={trace.points} live={null} onSelectTrip={() => {}} />
        )}
      </div>
      <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <Stat label={`GPS ${DISTANCE_INFO[unit].short} (app)`} value={fmtDist(row.gpsMiles, unit)} />
        <Stat label={`Traced ${DISTANCE_INFO[unit].short}`} value={trace?.miles != null ? fmtDist(trace.miles, unit) : "—"} />
        <Stat label="Calculated pay" value={fmtMoney(row.pay, row.currency)} />
        <Stat label="Bonus" value={fmtMoney(row.bonus, row.currency)} />
      </div>
      <DialogFooter>
        <Button asChild variant="outline">
          <Link href={`/track-record?driver=${row.driverId}&date=${row.tripDate}&trip=${row.tripId}`}>Open in Track Record</Link>
        </Button>
        <Button type="button" onClick={onClose}>
          Close
        </Button>
      </DialogFooter>
    </>
  )
}
