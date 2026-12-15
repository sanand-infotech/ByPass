"use client"

import { guarded } from "@/lib/client/guard-action"

import { useState, useTransition } from "react"
import { useAppRouter } from "@/hooks/use-app-router"
import { toast } from "sonner"
import {
  CheckCircle2,
  Download,
  Gift,
  Lock,
  Plus,
  RotateCcw,
  Wallet,
  X,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import {
  addPaymentAdjustment,
  deletePaymentAdjustment,
  markAllPeriodItemsPaidAction,
  markPaymentItemPaid,
  setPaymentPeriodStatus,
  unmarkPaymentItemPaid,
} from "@/lib/actions/payments"
import { downloadReportCsv } from "@/components/reports/report-print"
import {
  BONUS_REASONS,
  adjustmentsByTrip,
  describeTripAdjustment,
  driverLevelAdjustmentTotal,
  parseBonusAmount,
  resolveBonusReason,
} from "@/lib/payments/bonus"
import type {
  PaymentAdjustment,
  PaymentAuditEntry,
  PaymentPeriod,
  PaymentRunItem,
} from "@/lib/data/payments"

/** Trip select value for an adjustment that isn't tied to a trip (Radix Select can't use ""). */
const NO_TRIP = "none"

type DriverOption = { id: number; licenseNo: string | null; driverName: string | null }

type Props = {
  periods: PaymentPeriod[]
  selectedPeriod: PaymentPeriod | null
  items: PaymentRunItem[]
  adjustments: PaymentAdjustment[]
  auditLog: PaymentAuditEntry[]
  drivers: DriverOption[]
  canEdit: boolean
}

/** Trip revenue and the org's margin, recorded in each item's snapshot by the payment run (null for older runs). */
function snapNumber(item: PaymentRunItem, key: "trip_revenue" | "platform_margin"): number | null {
  const snap = item.snapshot
  if (!snap || typeof snap !== "object" || Array.isArray(snap)) return null
  const v = (snap as Record<string, unknown>)[key]
  const n = typeof v === "number" ? v : v == null ? NaN : Number(v)
  return Number.isFinite(n) ? n : null
}

function fmtMoney(amount: number, currency = "INR") {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(amount)
  } catch {
    return `$${amount.toFixed(2)}`
  }
}

export function PaymentReportsView({
  periods,
  selectedPeriod,
  items,
  adjustments,
  auditLog,
  drivers,
  canEdit,
}: Props) {
  const router = useAppRouter()
  const [isPending, startTransition] = useTransition()
  const [adjOpen, setAdjOpen] = useState(false)
  const [adjDriverId, setAdjDriverId] = useState("")
  const [adjAmount, setAdjAmount] = useState("")
  const [adjReason, setAdjReason] = useState("")
  const [adjTripId, setAdjTripId] = useState(NO_TRIP)
  const [payRef, setPayRef] = useState("")
  // "Add bonus" on one trip line.
  const [bonusItem, setBonusItem] = useState<PaymentRunItem | null>(null)
  const [bonusAmount, setBonusAmount] = useState("")
  const [bonusPick, setBonusPick] = useState<string>(BONUS_REASONS[0])
  const [bonusNote, setBonusNote] = useState("")

  const currency = selectedPeriod?.currency || "INR"
  // Same lock as the server (addAdjustment / deleteAdjustment): no pay changes once paid or closed.
  const periodLocked = selectedPeriod?.status === "paid" || selectedPeriod?.status === "closed"
  const canChangePay = canEdit && !periodLocked
  const tripAdjustments = adjustmentsByTrip(adjustments)
  const adjDriverTrips = items.filter((i) => String(i.driver_id) === adjDriverId && i.trip_id != null)

  const unpaidItems = items.filter((i) => !i.is_paid)
  const totalNet = items.reduce((s, i) => s + Number(i.net_amount ?? 0), 0)
  const totalPaid = items.reduce(
    (s, i) => s + (i.is_paid ? Number(i.paid_amount ?? i.net_amount ?? 0) : 0),
    0
  )
  const adjTotal = adjustments.reduce((s, a) => s + Number(a.amount ?? 0), 0)
  // Trip adjustments are already inside their line's net; only the rest is paid on top.
  const driverLevelAdjTotal = driverLevelAdjustmentTotal(adjustments)
  // Revenue vs driver pay: only items whose run computed revenue count, so old runs don't skew the margin.
  const withRevenue = items.filter((i) => snapNumber(i, "trip_revenue") != null)
  const totalRevenue = withRevenue.reduce((s, i) => s + (snapNumber(i, "trip_revenue") ?? 0), 0)
  const revenueDriverPay = withRevenue.reduce((s, i) => s + Number(i.net_amount ?? 0), 0)
  const totalMargin = totalRevenue - revenueDriverPay
  const marginPct = totalRevenue > 0 ? Math.round((totalMargin / totalRevenue) * 100) : null

  const byDriver = new Map<
    number,
    {
      driverId: number
      driverName: string
      trips: number
      distance: number
      gross: number
      net: number
      paid: number
    }
  >()
  for (const i of items) {
    const cur = byDriver.get(i.driver_id) ?? {
      driverId: i.driver_id,
      driverName: i.driver_name || `Driver #${i.driver_id}`,
      trips: 0,
      distance: 0,
      gross: 0,
      net: 0,
      paid: 0,
    }
    cur.trips += 1
    cur.distance += Number(i.distance_billed ?? 0)
    cur.gross += Number(i.gross_amount ?? 0)
    cur.net += Number(i.net_amount ?? 0)
    if (i.is_paid) cur.paid += Number(i.paid_amount ?? i.net_amount ?? 0)
    byDriver.set(i.driver_id, cur)
  }

  function handleSelectPeriod(periodId: string) {
    router.push(`/payment-reports?period=${periodId}`)
  }

  function handleMarkSinglePaid(item: PaymentRunItem) {
    if (!selectedPeriod) return
    startTransition(async () => {
      const res = await guarded(markPaymentItemPaid)({
        itemId: item.id,
        amount: Number(item.net_amount ?? 0),
        periodId: selectedPeriod.id,
        reference: payRef.trim() || null,
      })
      if (res.ok) {
        toast.success("Item marked as paid")
        router.refresh()
      } else {
        toast.error(res.error)
      }
    })
  }

  function handleUnmarkPaid(item: PaymentRunItem) {
    if (!selectedPeriod) return
    startTransition(async () => {
      const res = await guarded(unmarkPaymentItemPaid)({
        itemId: item.id,
        periodId: selectedPeriod.id,
      })
      if (res.ok) {
        toast.success("Item unmarked")
        router.refresh()
      } else {
        toast.error(res.error)
      }
    })
  }

  function handleMarkAllPaid() {
    if (!selectedPeriod || unpaidItems.length === 0) return
    startTransition(async () => {
      const res = await guarded(markAllPeriodItemsPaidAction)({
        periodId: selectedPeriod.id,
        itemIds: unpaidItems.map((i) => ({ id: i.id, amount: Number(i.net_amount ?? 0) })),
        reference: payRef.trim() || null,
      })
      if (res.ok) {
        toast.success(`Marked ${unpaidItems.length} items as paid`)
        router.refresh()
      } else {
        toast.error(res.error)
      }
    })
  }

  function handleStatusChange(status: "approved" | "closed") {
    if (!selectedPeriod) return
    startTransition(async () => {
      const res = await guarded(setPaymentPeriodStatus)({
        periodId: selectedPeriod.id,
        status,
      })
      if (res.ok) {
        toast.success(`Period marked ${status}`)
        router.refresh()
      } else {
        toast.error(res.error)
      }
    })
  }

  function handleCreateAdjustment(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedPeriod) return
    const driverId = Number(adjDriverId)
    const amount = Math.round(Number(adjAmount) * 100) / 100
    if (!driverId || !Number.isFinite(amount) || amount === 0 || !adjReason.trim()) {
      toast.error("Driver, non-zero amount, and reason are required.")
      return
    }
    const tripId = adjTripId === NO_TRIP ? null : Number(adjTripId)
    startTransition(async () => {
      const res = await guarded(addPaymentAdjustment)({
        periodId: selectedPeriod.id,
        driverId,
        amount,
        reason: adjReason.trim(),
        tripId,
      })
      if (res.ok) {
        if (res.warning) toast.warning(res.warning)
        else toast.success(tripId ? `Adjustment added to trip #${tripId}` : "Adjustment added")
        setAdjOpen(false)
        setAdjAmount("")
        setAdjReason("")
        setAdjTripId(NO_TRIP)
        router.refresh()
      } else {
        toast.error(res.error)
      }
    })
  }

  function openBonus(item: PaymentRunItem) {
    setBonusItem(item)
    setBonusAmount("")
    setBonusPick(BONUS_REASONS[0])
    setBonusNote("")
  }

  function handleCreateBonus(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedPeriod || !bonusItem || bonusItem.trip_id == null) return
    const amount = parseBonusAmount(bonusAmount)
    if (!amount.ok) {
      toast.error(amount.error)
      return
    }
    const reason = resolveBonusReason(bonusPick, bonusNote)
    if (!reason.ok) {
      toast.error(reason.error)
      return
    }
    const tripId = bonusItem.trip_id
    startTransition(async () => {
      const res = await guarded(addPaymentAdjustment)({
        periodId: selectedPeriod.id,
        driverId: bonusItem.driver_id,
        amount: amount.amount,
        reason: reason.reason,
        tripId,
      })
      if (res.ok) {
        if (res.warning) toast.warning(res.warning)
        else toast.success(`Bonus added to trip #${tripId}`)
        setBonusItem(null)
        router.refresh()
      } else {
        toast.error(res.error)
      }
    })
  }

  function handleRemoveAdjustment(adj: PaymentAdjustment) {
    if (!selectedPeriod) return
    const what = describeTripAdjustment(Number(adj.amount), adj.reason, currency)
    if (!window.confirm(`Remove ${what}${adj.trip_id ? ` from trip #${adj.trip_id}` : ""}?`)) return
    startTransition(async () => {
      const res = await guarded(deletePaymentAdjustment)({ periodId: selectedPeriod.id, adjustmentId: adj.id })
      if (res.ok) {
        if (res.warning) toast.warning(res.warning)
        else toast.success(adj.trip_id ? "Removed from the trip's pay" : "Adjustment removed")
        router.refresh()
      } else {
        toast.error(res.error)
      }
    })
  }

  function exportCsv() {
    if (!selectedPeriod) return
    const headers = [
      "Period",
      "Trip Date",
      "Trip ID",
      "Driver",
      "Profile",
      "Distance",
      "Base",
      "Distance Pay",
      "Surcharges",
      "Gross",
      "Adjustments",
      "Net",
      "Paid",
      "Status",
    ]
    const rows = items.map((i) => [
      selectedPeriod.label,
      i.trip_date,
      i.trip_id,
      i.driver_name || `Driver #${i.driver_id}`,
      i.profile_name || "",
      `${i.distance_billed} ${i.distance_unit}`,
      i.base_amount,
      i.distance_amount,
      i.surcharge_amount,
      i.gross_amount,
      i.adjustment_amount,
      i.net_amount,
      i.paid_amount,
      i.is_paid ? "Paid" : "Pending",
    ])
    // Quoted cells: period labels and names can contain commas.
    downloadReportCsv({ title: "Payment report", fileName: `payment-report-${selectedPeriod.period_start}`, columns: headers, rows })
  }

  if (periods.length === 0 || !selectedPeriod) {
    return (
      <Card>
        <CardContent className="text-muted-foreground flex h-36 items-center justify-center text-sm">
          No payment runs found yet. Generate your first run from Payment Run.
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Select value={String(selectedPeriod.id)} onValueChange={handleSelectPeriod}>
            <SelectTrigger className="w-72">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {periods.map((p) => (
                <SelectItem key={p.id} value={String(p.id)}>
                  {p.label} ({p.status})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Badge variant="outline" className="capitalize">
            {selectedPeriod.status}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canChangePay ? (
            <>
              <Button variant="outline" size="sm" onClick={() => setAdjOpen(true)}>
                <Plus className="mr-1.5 h-4 w-4" />
                Add Adjustment
              </Button>
              {selectedPeriod.status === "generated" ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isPending}
                  onClick={() => handleStatusChange("approved")}
                >
                  <CheckCircle2 className="mr-1.5 h-4 w-4" />
                  Approve
                </Button>
              ) : null}
              {unpaidItems.length > 0 ? (
                <Button size="sm" disabled={isPending} onClick={handleMarkAllPaid}>
                  <Wallet className="mr-1.5 h-4 w-4" />
                  Mark All Paid ({unpaidItems.length})
                </Button>
              ) : null}
              <Button
                variant="secondary"
                size="sm"
                disabled={isPending}
                onClick={() => handleStatusChange("closed")}
              >
                <Lock className="mr-1.5 h-4 w-4" />
                Close Period
              </Button>
            </>
          ) : null}
          <Button variant="outline" size="sm" onClick={exportCsv}>
            <Download className="mr-1.5 h-4 w-4" />
            CSV
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-muted-foreground text-xs">Trips in Run</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-bold">{items.length}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-muted-foreground text-xs">Net Payroll</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-bold">
            {fmtMoney(totalNet + driverLevelAdjTotal, currency)}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-muted-foreground text-xs">Paid Out</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-bold text-success">
            {fmtMoney(totalPaid, currency)}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-muted-foreground text-xs">Adjustments</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-bold">{fmtMoney(adjTotal, currency)}</CardContent>
        </Card>
      </div>

      {withRevenue.length > 0 ? (
        <div className="grid gap-3 sm:grid-cols-3" aria-label="Revenue and margin">
          <Card>
            <CardHeader className="pb-1">
              <CardTitle className="text-muted-foreground text-xs">Trip revenue (billed to payers)</CardTitle>
            </CardHeader>
            <CardContent className="text-2xl font-bold">{fmtMoney(totalRevenue, currency)}</CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-1">
              <CardTitle className="text-muted-foreground text-xs">Driver pay on those trips</CardTitle>
            </CardHeader>
            <CardContent className="text-2xl font-bold">{fmtMoney(revenueDriverPay, currency)}</CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-1">
              <CardTitle className="text-muted-foreground text-xs">Organization margin</CardTitle>
            </CardHeader>
            <CardContent className={`text-2xl font-bold ${totalMargin < 0 ? "text-destructive" : "text-success"}`}>
              {fmtMoney(totalMargin, currency)}
              {marginPct != null ? <span className="text-muted-foreground ml-2 text-sm font-medium">{marginPct}%</span> : null}
            </CardContent>
          </Card>
          {withRevenue.length < items.length ? (
            <p className="text-muted-foreground text-xs sm:col-span-3">
              {items.length - withRevenue.length} trip{items.length - withRevenue.length === 1 ? "" : "s"} in this run have no revenue
              recorded. Recalculate the period to include them.
            </p>
          ) : null}
        </div>
      ) : items.length > 0 ? (
        <p className="text-muted-foreground rounded-lg border border-dashed px-3 py-2 text-xs">
          Revenue and margin appear here once the period is recalculated: trip revenue comes from the trip&apos;s own rates,
          its funding source&apos;s rate card, or the organization defaults.
        </p>
      ) : null}

      {/* Driver Summary */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4">
          <div>
            <CardTitle>Driver Totals</CardTitle>
            <CardDescription>Aggregated payout per driver for {selectedPeriod.label}</CardDescription>
          </div>
          {canEdit ? (
            <Input
              className="w-56"
              placeholder="Optional payment ref #"
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
            />
          ) : null}
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Driver</TableHead>
                <TableHead>Trips</TableHead>
                <TableHead>Billed Distance</TableHead>
                <TableHead>Gross</TableHead>
                <TableHead>Net</TableHead>
                <TableHead>Paid</TableHead>
                <TableHead>Balance</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {byDriver.size === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-muted-foreground h-20 text-center">
                    No driver payouts computed in this period.
                  </TableCell>
                </TableRow>
              ) : (
                Array.from(byDriver.values()).map((d) => (
                  <TableRow key={d.driverId}>
                    <TableCell className="font-medium">{d.driverName}</TableCell>
                    <TableCell>{d.trips}</TableCell>
                    <TableCell>{d.distance.toFixed(1)}</TableCell>
                    <TableCell>{fmtMoney(d.gross, currency)}</TableCell>
                    <TableCell className="font-semibold">{fmtMoney(d.net, currency)}</TableCell>
                    <TableCell className="text-success">{fmtMoney(d.paid, currency)}</TableCell>
                    <TableCell>{fmtMoney(Math.max(0, d.net - d.paid), currency)}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Line Items */}
      <Card>
        <CardHeader>
          <CardTitle>Trip Breakdown</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Trip #</TableHead>
                <TableHead>Driver</TableHead>
                <TableHead>Profile</TableHead>
                <TableHead>Distance</TableHead>
                <TableHead>Base</TableHead>
                <TableHead>Dist Pay</TableHead>
                <TableHead>Surcharge</TableHead>
                <TableHead>Net</TableHead>
                <TableHead>Revenue</TableHead>
                <TableHead>Margin</TableHead>
                <TableHead>Status</TableHead>
                {canEdit ? <TableHead className="text-right">Action</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={canEdit ? 13 : 12}
                    className="text-muted-foreground h-24 text-center"
                  >
                    No trip items in this period.
                  </TableCell>
                </TableRow>
              ) : (
                items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="text-xs">{item.trip_date}</TableCell>
                    <TableCell className="font-mono text-xs">#{item.trip_id}</TableCell>
                    <TableCell>{item.driver_name || `Driver #${item.driver_id}`}</TableCell>
                    <TableCell className="text-xs">{item.profile_name || "—"}</TableCell>
                    <TableCell className="text-xs">
                      {Number(item.distance_billed).toFixed(1)} {item.distance_unit}
                    </TableCell>
                    <TableCell className="text-xs">{fmtMoney(Number(item.base_amount), currency)}</TableCell>
                    <TableCell className="text-xs">
                      {fmtMoney(Number(item.distance_amount), currency)}
                    </TableCell>
                    <TableCell className="text-xs">
                      {fmtMoney(Number(item.surcharge_amount), currency)}
                    </TableCell>
                    <TableCell className="font-medium">
                      {fmtMoney(Number(item.net_amount), currency)}
                      {item.trip_id != null && tripAdjustments.has(item.trip_id) ? (
                        <ul className="mt-1 space-y-0.5">
                          {tripAdjustments.get(item.trip_id)!.map((a) => (
                            <li
                              key={a.id}
                              className={`flex items-center gap-1 text-xs font-normal ${Number(a.amount) >= 0 ? "text-success" : "text-destructive"}`}
                            >
                              <span>{describeTripAdjustment(Number(a.amount), a.reason, currency)}</span>
                              {canChangePay && !item.is_paid ? (
                                <button
                                  type="button"
                                  className="text-muted-foreground hover:text-destructive rounded p-0.5 disabled:opacity-50"
                                  disabled={isPending}
                                  onClick={() => handleRemoveAdjustment(a)}
                                  aria-label={`Remove ${describeTripAdjustment(Number(a.amount), a.reason, currency)}`}
                                  title="Remove"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-xs">
                      {snapNumber(item, "trip_revenue") != null ? fmtMoney(snapNumber(item, "trip_revenue")!, currency) : "—"}
                    </TableCell>
                    <TableCell
                      className={`text-xs font-medium ${(snapNumber(item, "platform_margin") ?? 0) < 0 ? "text-destructive" : ""}`}
                    >
                      {snapNumber(item, "platform_margin") != null ? fmtMoney(snapNumber(item, "platform_margin")!, currency) : "—"}
                    </TableCell>
                    <TableCell>
                      <Badge variant={item.is_paid ? "default" : "secondary"}>
                        {item.is_paid ? "Paid" : "Pending"}
                      </Badge>
                    </TableCell>
                    {canEdit ? (
                      <TableCell className="space-x-1 text-right whitespace-nowrap">
                        {canChangePay && !item.is_paid && item.trip_id != null ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={isPending}
                            onClick={() => openBonus(item)}
                          >
                            <Gift className="mr-1 h-3.5 w-3.5" />
                            Add bonus
                          </Button>
                        ) : null}
                        {item.is_paid ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={isPending}
                            onClick={() => handleUnmarkPaid(item)}
                          >
                            <RotateCcw className="mr-1 h-3.5 w-3.5" />
                            Unmark
                          </Button>
                        ) : (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={isPending}
                            onClick={() => handleMarkSinglePaid(item)}
                          >
                            Mark Paid
                          </Button>
                        )}
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {adjustments.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Adjustments</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Driver ID</TableHead>
                  <TableHead>Trip</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Created By</TableHead>
                  {canChangePay ? <TableHead className="text-right">Action</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {adjustments.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell>#{a.driver_id}</TableCell>
                    <TableCell className="font-mono text-xs">{a.trip_id ? `#${a.trip_id}` : "—"}</TableCell>
                    <TableCell>{a.reason}</TableCell>
                    <TableCell className="font-medium">
                      {fmtMoney(Number(a.amount), currency)}
                    </TableCell>
                    <TableCell className="text-muted-foreground text-xs">
                      {a.created_by_email || "—"}
                    </TableCell>
                    {canChangePay ? (
                      <TableCell className="text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={isPending}
                          onClick={() => handleRemoveAdjustment(a)}
                        >
                          <X className="mr-1 h-3.5 w-3.5" />
                          Remove
                        </Button>
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}

      {auditLog.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Audit History</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {auditLog.slice(0, 10).map((entry) => (
              <div
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-2 border-b pb-2 last:border-b-0"
              >
                <span className="font-medium">{entry.action}</span>
                <span className="text-muted-foreground">
                  {entry.actor_email || "System"} ·{" "}
                  {new Date(entry.created_at).toLocaleString()}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <Dialog open={adjOpen} onOpenChange={setAdjOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Payroll Adjustment</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateAdjustment} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Driver</Label>
              <Select
                value={adjDriverId}
                onValueChange={(v) => {
                  setAdjDriverId(v)
                  setAdjTripId(NO_TRIP)
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Choose driver" />
                </SelectTrigger>
                <SelectContent>
                  {drivers.map((d) => (
                    <SelectItem key={d.id} value={String(d.id)}>
                      {d.driverName || `Driver #${d.id}`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Trip (optional)</Label>
              <Select value={adjTripId} onValueChange={setAdjTripId} disabled={!adjDriverId}>
                <SelectTrigger>
                  <SelectValue placeholder="Whole period" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_TRIP}>Whole period (not tied to a trip)</SelectItem>
                  {adjDriverTrips.map((i) => (
                    <SelectItem key={i.id} value={String(i.trip_id)} disabled={i.is_paid}>
                      Trip #{i.trip_id} · {i.trip_date} · {fmtMoney(Number(i.net_amount), currency)}
                      {i.is_paid ? " (paid)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-muted-foreground text-xs">
                Tied to a trip, the amount is added to that trip&apos;s pay, which the driver sees on the trip.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label>Amount (use negative for deduction)</Label>
              <Input
                type="number"
                step="0.01"
                value={adjAmount}
                onChange={(e) => setAdjAmount(e.target.value)}
                placeholder="25.00"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Reason</Label>
              <Input
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                placeholder="Bonus / toll reimbursement / deduction..."
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAdjOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isPending}>
                Save Adjustment
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={bonusItem != null} onOpenChange={(open) => {
          if (!open) setBonusItem(null)
        }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add bonus to trip #{bonusItem?.trip_id}</DialogTitle>
            <DialogDescription>
              {bonusItem
                ? `${bonusItem.driver_name || `Driver #${bonusItem.driver_id}`} · ${bonusItem.trip_date} · current pay ${fmtMoney(Number(bonusItem.net_amount), currency)}`
                : null}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateBonus} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="bonus-amount">Bonus amount ({currency})</Label>
              <Input
                id="bonus-amount"
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                required
                autoFocus
                value={bonusAmount}
                onChange={(e) => setBonusAmount(e.target.value)}
                placeholder="15.00"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Reason</Label>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Bonus reason">
                {BONUS_REASONS.map((r) => (
                  <Button
                    key={r}
                    type="button"
                    size="sm"
                    variant={bonusPick === r ? "default" : "outline"}
                    role="radio"
                    aria-checked={bonusPick === r}
                    onClick={() => setBonusPick(r)}
                  >
                    {r}
                  </Button>
                ))}
              </div>
              <Input
                value={bonusNote}
                maxLength={200}
                onChange={(e) => setBonusNote(e.target.value)}
                placeholder={bonusPick === "Other" ? "Why the driver gets this bonus (required)" : "Note (optional), e.g. 28 mi to pickup"}
                aria-label={bonusPick === "Other" ? "Reason" : "Note"}
              />
            </div>
            <p className="text-muted-foreground text-xs">
              The bonus is added to this trip&apos;s pay and shows on the trip in the driver app.
            </p>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setBonusItem(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isPending}>
                Add bonus
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
