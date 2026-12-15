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
import { resolvePayoutDisputeAction } from "@/lib/actions/payments"
import type { PaymentRunItem } from "@/lib/data/payments"
import { DEFAULT_PRESETS, type RangePreset } from "@/lib/dates/range"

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
  items: PaymentRunItem[]
  disputes: DisputeItem[]
  canEdit: boolean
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

export function DriverEarningsView({
  from,
  to,
  preset,
  driverId,
  drivers,
  items,
  disputes,
  canEdit,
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

  const byDriver = new Map<
    number,
    {
      driverId: number
      name: string
      trips: number
      distance: number
      gross: number
      net: number
      paid: number
      currency: string
    }
  >()

  for (const item of items) {
    const cur = byDriver.get(item.driver_id) ?? {
      driverId: item.driver_id,
      name: item.driver_name || `Driver #${item.driver_id}`,
      trips: 0,
      distance: 0,
      gross: 0,
      net: 0,
      paid: 0,
      currency: item.currency || "INR",
    }
    cur.trips += 1
    cur.distance += Number(item.distance_billed ?? 0)
    cur.gross += Number(item.gross_amount ?? 0)
    cur.net += Number(item.net_amount ?? 0)
    if (item.is_paid) cur.paid += Number(item.paid_amount ?? item.net_amount ?? 0)
    byDriver.set(item.driver_id, cur)
  }

  const totalNet = items.reduce((s, i) => s + Number(i.net_amount ?? 0), 0)
  const totalPaid = items.reduce(
    (s, i) => s + (i.is_paid ? Number(i.paid_amount ?? i.net_amount ?? 0) : 0),
    0
  )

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

      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-muted-foreground text-xs">Drivers Paid / Active</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-bold">{byDriver.size}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-muted-foreground text-xs">Total Earnings</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-bold">{fmtMoney(totalNet)}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-muted-foreground text-xs">Outstanding Unpaid</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-bold text-warning">
            {fmtMoney(Math.max(0, totalNet - totalPaid))}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Driver Ledger</CardTitle>
          <CardDescription>Computed payouts across the selected date window.</CardDescription>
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
                <TableHead>Unpaid Balance</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {byDriver.size === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-muted-foreground h-24 text-center">
                    No earnings records found for this filter.
                  </TableCell>
                </TableRow>
              ) : (
                Array.from(byDriver.values()).map((d) => (
                  <TableRow key={d.driverId}>
                    <TableCell className="font-medium">{d.name}</TableCell>
                    <TableCell>{d.trips}</TableCell>
                    <TableCell>{d.distance.toFixed(1)}</TableCell>
                    <TableCell>{fmtMoney(d.gross, d.currency)}</TableCell>
                    <TableCell className="font-semibold">{fmtMoney(d.net, d.currency)}</TableCell>
                    <TableCell className="text-success">
                      {fmtMoney(d.paid, d.currency)}
                    </TableCell>
                    <TableCell>{fmtMoney(Math.max(0, d.net - d.paid), d.currency)}</TableCell>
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
