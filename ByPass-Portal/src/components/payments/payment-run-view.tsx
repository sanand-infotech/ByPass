"use client"

import { guarded } from "@/lib/client/guard-action"

import { useState, useTransition } from "react"
import Link from "next/link"
import { useAppRouter } from "@/hooks/use-app-router"
import { format, subDays } from "date-fns"
import { toast } from "sonner"
import { Play, RefreshCw } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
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
import { generatePaymentRunAction } from "@/lib/actions/payments"
import type { PaymentPeriod, PaymentSettings } from "@/lib/data/payments"

type Props = {
  settings: PaymentSettings | null
  periods: PaymentPeriod[]
  profileCount: number
  canEdit: boolean
}

export function PaymentRunView({ settings, periods, profileCount, canEdit }: Props) {
  const router = useAppRouter()
  const [isPending, startTransition] = useTransition()
  const today = new Date()
  const defaultEnd = format(today, "yyyy-MM-dd")
  const defaultStart = format(subDays(today, 6), "yyyy-MM-dd")

  const [frequency, setFrequency] = useState(
    String(settings?.default_frequency || "weekly")
  )
  const [start, setStart] = useState(defaultStart)
  const [end, setEnd] = useState(defaultEnd)
  const [label, setLabel] = useState(`${defaultStart} to ${defaultEnd}`)

  function handleGenerate(regenerate = false) {
    if (!start || !end) {
      toast.error("Please select a start and end date.")
      return
    }
    if (start > end) {
      toast.error("Start date must be on or before end date.")
      return
    }
    startTransition(async () => {
      const res = await guarded(generatePaymentRunAction)({
        periodStart: start,
        periodEnd: end,
        frequency,
        label: label.trim() || `${start} to ${end}`,
        regenerate,
      })
      if (res.ok) {
        toast.success(`Generated payment run with ${res.itemCount} trips`)
        router.push(`/payment-reports?period=${res.periodId}`)
      } else {
        toast.error(res.error)
      }
    })
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Generate Pay Run</CardTitle>
          <CardDescription>
            Select the pay period dates and compute payouts using active Payment Profiles ({profileCount} configured).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-4">
            <div className="space-y-1.5">
              <Label>Cadence</Label>
              <Select value={frequency} onValueChange={setFrequency}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="weekly">Weekly</SelectItem>
                  <SelectItem value="biweekly">Bi-Weekly</SelectItem>
                  <SelectItem value="monthly">Monthly</SelectItem>
                  <SelectItem value="custom">Custom</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Period Start</Label>
              <Input
                type="date"
                value={start}
                onChange={(e) => {
                  const val = e.target.value
                  setStart(val)
                  setLabel(`${val} to ${end}`)
                }}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Period End</Label>
              <Input
                type="date"
                value={end}
                onChange={(e) => {
                  const val = e.target.value
                  setEnd(val)
                  setLabel(`${start} to ${val}`)
                }}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Period Label</Label>
              <Input
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g. Week 49"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button
              disabled={!canEdit || isPending}
              onClick={() => handleGenerate(false)}
            >
              <Play className="mr-1.5 h-4 w-4" />
              {isPending ? "Calculating..." : "Generate Payment Run"}
            </Button>
            <Button
              variant="outline"
              disabled={!canEdit || isPending}
              onClick={() => handleGenerate(true)}
            >
              <RefreshCw className="mr-1.5 h-4 w-4" />
              Recalculate Existing Period
            </Button>
            {profileCount === 0 ? (
              <Button variant="link" asChild>
                <Link href="/payment-profiles">Configure payment profiles first →</Link>
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recent Pay Periods</CardTitle>
          <CardDescription>Open any run in Payment Reports to review line items, add adjustments, or settle payouts.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Period</TableHead>
                <TableHead>Dates</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Trips</TableHead>
                <TableHead>Drivers</TableHead>
                <TableHead>Net Total</TableHead>
                <TableHead>Paid</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {periods.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-muted-foreground h-24 text-center">
                    No payment periods created yet.
                  </TableCell>
                </TableRow>
              ) : (
                periods.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="font-medium">{p.label}</TableCell>
                    <TableCell className="text-xs">
                      {p.period_start} → {p.period_end}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="capitalize">
                        {p.status}
                      </Badge>
                    </TableCell>
                    <TableCell>{p.trip_count}</TableCell>
                    <TableCell>{p.driver_count}</TableCell>
                    <TableCell className="font-medium">
                      {p.currency} {Number(p.total_net).toFixed(2)}
                    </TableCell>
                    <TableCell>
                      {p.currency} {Number(p.total_paid).toFixed(2)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button variant="ghost" size="sm" asChild>
                        <Link href={`/payment-reports?period=${p.id}`}>Open Report</Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
