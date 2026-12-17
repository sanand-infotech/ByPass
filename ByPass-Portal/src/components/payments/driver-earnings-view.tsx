"use client"

import { guarded } from "@/lib/client/guard-action"

import { useState, useTransition } from "react"
import { usePathname, useSearchParams } from "next/navigation"
import { useAppRouter } from "@/hooks/use-app-router"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { DateRangeFilter } from "@/components/shared/date-range-filter"
import { TripLedger } from "@/components/payments/trip-ledger"
import { resolvePayoutDisputeAction } from "@/lib/actions/payments"
import type { TripLedger as TripLedgerData } from "@/lib/data/earnings-ledger"
import { DEFAULT_PRESETS, type RangePreset } from "@/lib/dates/range"
import { DISTANCE_INFO, milesToUnit, type DistanceUnit } from "@/lib/metrics/units"
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react"

type DriverOption = { id: number; licenseNo: string | null; driverName: string | null }
type DisputeItem = {
  id: number
  trip_id: number
  driver_id: number
  driver_name: string
  reason: string
  details: string | null
  reported_amount: number | null
  reported_currency: string | null
  status: string
  confirmed_amount: number | null
  resolution_note: string | null
  created_at: string
}

type Props = {
  from: string
  to: string
  preset: RangePreset
  driverId?: number
  drivers: DriverOption[]
  ledger: TripLedgerData
  disputes: DisputeItem[]
  canEdit: boolean
  /** Show what the company is paid per trip (billing view access). */
  showTripPayment: boolean
  /** The organisation's distance unit; distances are stored in miles. */
  distanceUnit: DistanceUnit
}

function fmtMoney(n: number, currency = "INR") {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(n)
  } catch {
    return `$${n.toFixed(2)}`
  }
}

const EARNINGS_PRESETS = [...DEFAULT_PRESETS, "all" as const]

type DriverSum = { driverId: number; name: string; trips: number; miles: number; pay: number; bonus: number; total: number; approved: number; currency: string }
type DriverSort = { key: keyof DriverSum; dir: "asc" | "desc" }

function DriverHead({
  k,
  label,
  right,
  sort,
  onSort,
}: {
  k: keyof DriverSum
  label: string
  right?: boolean
  sort: DriverSort
  onSort: (key: keyof DriverSum) => void
}) {
  const active = sort.key === k
  const Icon = active ? (sort.dir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown
  return (
    <TableHead className={right ? "text-right" : undefined} aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button type="button" onClick={() => onSort(k)} className={`inline-flex items-center gap-1 hover:text-foreground ${active ? "text-foreground" : ""}`}>
        {label}
        <Icon className="size-3.5 opacity-70" />
      </button>
    </TableHead>
  )
}

export function DriverEarningsView({
  from,
  to,
  preset,
  driverId,
  drivers,
  ledger,
  disputes,
  canEdit,
  showTripPayment,
  distanceUnit,
}: Props) {
  const router = useAppRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [isPending, startTransition] = useTransition()

  const [activeDispute, setActiveDispute] = useState<DisputeItem | null>(null)
  const [disputeStatus, setDisputeStatus] = useState<"under_review" | "resolved" | "rejected">("resolved")
  const [confirmedAmount, setConfirmedAmount] = useState("")
  const [resolutionNote, setResolutionNote] = useState("")

  function chooseDriver(value: string) {
    const params = new URLSearchParams(searchParams.toString())
    if (value === "all") params.delete("driver")
    else params.set("driver", value)
    const qs = params.toString()
    router.push(qs ? `${pathname}?${qs}` : pathname)
  }

  const byDriver = new Map<number, DriverSum>()
  for (const r of ledger.rows) {
    const cur = byDriver.get(r.driverId) ?? {
      driverId: r.driverId,
      name: r.driverName,
      trips: 0,
      miles: 0,
      pay: 0,
      bonus: 0,
      total: 0,
      approved: 0,
      currency: r.currency,
    }
    cur.trips += 1
    cur.miles += r.gpsMiles
    cur.pay += r.pay
    cur.bonus += r.bonus
    cur.total += r.total
    if (r.status === "approved" || r.status === "paid") cur.approved += r.total
    byDriver.set(r.driverId, cur)
  }
  const [driverSort, setDriverSort] = useState<DriverSort>({ key: "name", dir: "asc" })
  const driverRows = Array.from(byDriver.values()).sort((a, b) => {
    const va = a[driverSort.key]
    const vb = b[driverSort.key]
    const c = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb))
    return driverSort.dir === "asc" ? c : -c
  })
  function sortDrivers(key: keyof DriverSum) {
    setDriverSort((cur) => (cur.key === key ? { key, dir: cur.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" }))
  }
  function openDisputeDialog(d: DisputeItem) {
    setActiveDispute(d)
    setDisputeStatus("resolved")
    setConfirmedAmount(d.confirmed_amount != null ? String(d.confirmed_amount) : "")
    setResolutionNote(d.resolution_note ?? "")
  }

  function handleResolveDispute(e: React.FormEvent) {
    e.preventDefault()
    if (!activeDispute) return
    startTransition(async () => {
      const res = await guarded(resolvePayoutDisputeAction)({
        disputeId: activeDispute.id,
        status: disputeStatus,
        confirmedAmount: confirmedAmount.trim() ? Number(confirmedAmount) : null,
        resolutionNote: resolutionNote.trim() || null,
      })
      if (res.ok) {
        toast.success("Dispute updated")
        setActiveDispute(null)
        router.refresh()
      } else {
        toast.error(res.error)
      }
    })
  }

  return (
    <div className="space-y-5">
      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-4">
          <div className="space-y-1">
            <Label className="text-xs">Period</Label>
            <DateRangeFilter from={from} to={to} preset={preset} presets={EARNINGS_PRESETS} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Driver</Label>
            <Select value={driverId ? String(driverId) : "all"} onValueChange={chooseDriver}>
              <SelectTrigger className="w-52" aria-label="Driver">
                <SelectValue placeholder="All drivers" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All drivers</SelectItem>
                {drivers.map((d) => (
                  <SelectItem key={d.id} value={String(d.id)}>
                    {d.driverName || `Driver #${d.id}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      <TripLedger
        rows={ledger.rows}
        from={from}
        to={to}
        canEdit={canEdit}
        showTripPayment={showTripPayment}
        hasProfiles={ledger.hasProfiles}
        truncated={ledger.truncated}
        distanceUnit={distanceUnit}
      />

      <Card>
        <CardHeader>
          <CardTitle>Totals by driver</CardTitle>
          <CardDescription>The trip ledger added up per driver. &quot;Approved&quot; is what the driver sees in the app.</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <DriverHead k="name" label="Driver" sort={driverSort} onSort={sortDrivers} />
                <DriverHead k="trips" label="Trips" right sort={driverSort} onSort={sortDrivers} />
                <DriverHead k="miles" label={`GPS ${DISTANCE_INFO[distanceUnit].short}`} right sort={driverSort} onSort={sortDrivers} />
                <DriverHead k="pay" label="Calculated pay" right sort={driverSort} onSort={sortDrivers} />
                <DriverHead k="bonus" label="Bonus" right sort={driverSort} onSort={sortDrivers} />
                <DriverHead k="total" label="Total" right sort={driverSort} onSort={sortDrivers} />
                <DriverHead k="approved" label="Approved" right sort={driverSort} onSort={sortDrivers} />
              </TableRow>
            </TableHeader>
            <TableBody>
              {driverRows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-muted-foreground h-20 text-center">
                    No finished trips in these dates.
                  </TableCell>
                </TableRow>
              ) : (
                driverRows.map((d) => (
                  <TableRow key={d.driverId}>
                    <TableCell className="font-medium">{d.name}</TableCell>
                    <TableCell className="text-right tabular-nums">{d.trips}</TableCell>
                    <TableCell className="text-right tabular-nums">{milesToUnit(d.miles, distanceUnit).toFixed(2)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtMoney(d.pay, d.currency)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtMoney(d.bonus, d.currency)}</TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{fmtMoney(d.total, d.currency)}</TableCell>
                    <TableCell className="text-success text-right tabular-nums">{fmtMoney(d.approved, d.currency)}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Payout Disputes</CardTitle>
          <CardDescription>Review and resolve driver-submitted fare or mileage disputes.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Driver</TableHead>
                <TableHead>Trip #</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead>Reported Amount</TableHead>
                <TableHead>Status</TableHead>
                {canEdit ? <TableHead className="text-right">Action</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {disputes.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={canEdit ? 6 : 5}
                    className="text-muted-foreground h-20 text-center"
                  >
                    No payout disputes reported.
                  </TableCell>
                </TableRow>
              ) : (
                disputes.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell className="font-medium">{d.driver_name}</TableCell>
                    <TableCell className="font-mono text-xs">#{d.trip_id}</TableCell>
                    <TableCell>
                      <div>{d.reason}</div>
                      {d.details ? (
                        <div className="text-muted-foreground text-xs">{d.details}</div>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      {d.reported_amount != null
                        ? fmtMoney(Number(d.reported_amount), d.reported_currency || "INR")
                        : "—"}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="capitalize">
                        {d.status.replaceAll("_", " ")}
                      </Badge>
                    </TableCell>
                    {canEdit ? (
                      <TableCell className="text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openDisputeDialog(d)}
                        >
                          Review
                        </Button>
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={Boolean(activeDispute)} onOpenChange={(o) => !o && setActiveDispute(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Review Dispute · Trip #{activeDispute?.trip_id}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleResolveDispute} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Resolution Status</Label>
              <Select
                value={disputeStatus}
                onValueChange={(v) =>
                  setDisputeStatus(v as "under_review" | "resolved" | "rejected")
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="under_review">Under Review</SelectItem>
                  <SelectItem value="resolved">Resolved</SelectItem>
                  <SelectItem value="rejected">Rejected</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Confirmed Amount (optional)</Label>
              <Input
                type="number"
                step="0.01"
                value={confirmedAmount}
                onChange={(e) => setConfirmedAmount(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Resolution Note</Label>
              <Textarea
                rows={3}
                value={resolutionNote}
                onChange={(e) => setResolutionNote(e.target.value)}
                placeholder="Explain payout verification outcome..."
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setActiveDispute(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isPending}>
                Update Dispute
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
