"use client"

import { guarded } from "@/lib/client/guard-action"

import { useState, useTransition } from "react"
import { toast } from "sonner"
import { Edit2, Plus, Trash2 } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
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
import { Switch } from "@/components/ui/switch"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import {
  deletePaymentProfile,
  savePaymentProfile,
  togglePaymentProfile,
} from "@/lib/actions/payments"
import type { PaymentProfile } from "@/lib/data/payments"
import {
  CURRENCIES,
  CURRENCY_INFO,
  DISTANCE_INFO,
  formatMoney,
  type CurrencyCode,
  type DistanceUnit,
} from "@/lib/metrics/units"
import { cn } from "@/lib/utils"

type DriverOption = { id: number; licenseNo: string | null; driverName: string | null }
type VehicleOption = { id: number; name: string | null; license_plate: string | null }

type OrgMetricsProp = {
  distanceUnit: DistanceUnit
  currency: CurrencyCode
  /** Migration 20261215000100 applied: revenue share and km can be saved. */
  schemaReady: boolean
}

type Props = {
  profiles: PaymentProfile[]
  drivers: DriverOption[]
  vehicles: VehicleOption[]
  canEdit: boolean
  metrics?: OrgMetricsProp
}

const FALLBACK_METRICS: OrgMetricsProp = { distanceUnit: "km", currency: "INR", schemaReady: false }

function emptyDraft(metrics: OrgMetricsProp = FALLBACK_METRICS): PaymentProfile {
  return {
    id: 0,
    org_id: 0,
    name: "",
    scope: "default",
    driver_id: null,
    vehicle_id: null,
    priority: 100,
    is_active: true,
    effective_from: null,
    effective_to: null,
    currency: metrics.currency,
    distance_unit: metrics.distanceUnit,
    distance_source: "miles_covered",
    pay_model: "per_distance",
    revenue_share_percent: null,
    base_fare: 0,
    included_distance: 0,
    per_unit_rate: 1.5,
    per_minute_rate: 0,
    minimum_fare: 0,
    max_billable_distance: null,
    max_billable_minutes: null,
    delay_threshold_minutes: 0,
    delay_rate: 0,
    free_wait_minutes: 0,
    wait_time_rate: 0,
    deadhead_rate: 0,
    night_multiplier: 1,
    night_start: "21:00",
    night_end: "06:00",
    weekend_multiplier: 1,
    holiday_multiplier: 1,
    round_trip_multiplier: 1,
    accessible_surcharge: 0,
    stretcher_surcharge: 0,
    stretcher_replaces_accessible: true,
    extra_passenger_surcharge: 0,
    pay_cancelled_trips: false,
    cancellation_fee: 0,
    auto_generate: false,
    daily_guarantee: 0,
    guarantee_basis: "per_calendar_day",
    guarantee_shift_gap_minutes: 480,
    round_mode: "nearest",
    round_increment: 0.01,
    extra_params: {},
    notes: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    created_by: null,
    updated_by: null,
  }
}

export function PaymentProfilesView({ profiles, drivers, vehicles, canEdit, metrics = FALLBACK_METRICS }: Props) {
  const [isPending, startTransition] = useTransition()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<PaymentProfile>(() => emptyDraft(metrics))
  const isShare = draft.pay_model === "revenue_share"
  const unitShort = DISTANCE_INFO[draft.distance_unit === "km" ? "km" : "mile"].short
  const draftCurrency = (CURRENCIES as readonly string[]).includes(draft.currency) ? (draft.currency as CurrencyCode) : "INR"

  function openNew() {
    setDraft(emptyDraft(metrics))
    setOpen(true)
  }

  function openEdit(profile: PaymentProfile) {
    setDraft({ ...profile })
    setOpen(true)
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault()
    if (!draft.name.trim()) {
      toast.error("Profile name is required")
      return
    }
    if (draft.scope === "driver" && !draft.driver_id) {
      toast.error("Select a driver for a driver-scoped profile")
      return
    }
    if (draft.scope === "vehicle" && !draft.vehicle_id) {
      toast.error("Select a vehicle for a vehicle-scoped profile")
      return
    }

    startTransition(async () => {
      const cleaned: PaymentProfile = {
        ...draft,
        name: draft.name.trim(),
        driver_id: draft.scope === "driver" ? draft.driver_id : null,
        vehicle_id: draft.scope === "vehicle" ? draft.vehicle_id : null,
      }
      const res = await guarded(savePaymentProfile)(cleaned)
      if (res.ok) {
        toast.success(draft.id === 0 ? "Payment profile created" : "Payment profile updated")
        setOpen(false)
      } else {
        toast.error(res.error)
      }
    })
  }

  function handleToggle(profile: PaymentProfile, active: boolean) {
    startTransition(async () => {
      const res = await guarded(togglePaymentProfile)(profile, active)
      if (res.ok) toast.success(active ? "Profile enabled" : "Profile disabled")
      else toast.error(res.error)
    })
  }

  function handleDelete(id: number) {
    startTransition(async () => {
      const res = await guarded(deletePaymentProfile)(id)
      if (res.ok) toast.success("Profile deleted")
      else toast.error(res.error)
    })
  }

  const driverNames = new Map(drivers.map((d) => [d.id, d.driverName || `Driver #${d.id}`]))
  const vehicleNames = new Map(vehicles.map((v) => [v.id, v.name || `Vehicle #${v.id}`]))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted-foreground text-sm">
          Rate precedence during runs: Vehicle profile &gt; Driver profile &gt; Organization default.
        </p>
        {canEdit ? (
          <Button size="sm" onClick={openNew}>
            <Plus className="mr-1.5 h-4 w-4" />
            New Payment Profile
          </Button>
        ) : null}
      </div>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Profile Name</TableHead>
                <TableHead>Scope</TableHead>
                <TableHead>Base + Per Unit</TableHead>
                <TableHead>Min Fare</TableHead>
                <TableHead>Surcharges</TableHead>
                <TableHead>Guarantee</TableHead>
                <TableHead>Active</TableHead>
                {canEdit ? <TableHead className="text-right">Actions</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {profiles.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={canEdit ? 8 : 7}
                    className="text-muted-foreground h-24 text-center"
                  >
                    No payment profiles yet. Create a default rate card to start generating runs.
                  </TableCell>
                </TableRow>
              ) : (
                profiles.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell>
                      <div className="font-medium">{p.name}</div>
                      <div className="text-muted-foreground text-xs">
                        Priority {p.priority} · {p.distance_source}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="capitalize">
                        {p.scope}
                      </Badge>
                      <div className="text-muted-foreground mt-0.5 text-xs">
                        {p.scope === "driver" && p.driver_id
                          ? driverNames.get(p.driver_id) ?? `Driver #${p.driver_id}`
                          : p.scope === "vehicle" && p.vehicle_id
                            ? vehicleNames.get(p.vehicle_id) ?? `Vehicle #${p.vehicle_id}`
                            : "Organization Default"}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs">
                      {p.pay_model === "revenue_share" ? (
                        <>
                          <div className="font-semibold">{Number(p.revenue_share_percent ?? 0)}% of trip revenue</div>
                          <div className="text-muted-foreground">Revenue share</div>
                        </>
                      ) : (
                        <>
                          <div>
                            Base {p.currency} {Number(p.base_fare).toFixed(2)} (incl.{" "}
                            {Number(p.included_distance)} {p.distance_unit})
                          </div>
                          <div className="text-muted-foreground">
                            + {p.currency} {Number(p.per_unit_rate).toFixed(2)}/{p.distance_unit}
                          </div>
                        </>
                      )}
                    </TableCell>
                    <TableCell className="text-xs">
                      {p.currency} {Number(p.minimum_fare).toFixed(2)}
                    </TableCell>
                    <TableCell className="text-xs">
                      WCH +{Number(p.accessible_surcharge).toFixed(2)} · STR +
                      {Number(p.stretcher_surcharge).toFixed(2)}
                    </TableCell>
                    <TableCell className="text-xs">
                      {Number(p.daily_guarantee) > 0
                        ? `${p.currency} ${Number(p.daily_guarantee).toFixed(2)} (${p.guarantee_basis})`
                        : "—"}
                    </TableCell>
                    <TableCell>
                      <Switch
                        checked={p.is_active}
                        disabled={!canEdit || isPending}
                        onCheckedChange={(v) => handleToggle(p, v)}
                      />
                    </TableCell>
                    {canEdit ? (
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => openEdit(p)}
                            title="Edit profile"
                          >
                            <Edit2 className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            disabled={isPending}
                            onClick={() => handleDelete(p.id)}
                            title="Delete profile"
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </div>
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {draft.id === 0 ? "Create Payment Profile" : `Edit ${draft.name}`}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1 sm:col-span-2">
                <Label>Profile Name *</Label>
                <Input
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  placeholder="Standard Driver Rate"
                />
              </div>
              <div className="space-y-1">
                <Label>Priority (lower wins)</Label>
                <Input
                  type="number"
                  value={draft.priority}
                  onChange={(e) =>
                    setDraft({ ...draft, priority: Number(e.target.value) || 100 })
                  }
                />
              </div>

              <div className="space-y-1">
                <Label>Scope</Label>
                <Select
                  value={draft.scope}
                  onValueChange={(v) =>
                    setDraft({
                      ...draft,
                      scope: v as PaymentProfile["scope"],
                    })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="default">Default (All Trips)</SelectItem>
                    <SelectItem value="driver">Driver Override</SelectItem>
                    <SelectItem value="vehicle">Vehicle Override</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {draft.scope === "driver" ? (
                <div className="space-y-1 sm:col-span-2">
                  <Label>Driver</Label>
                  <Select
                    value={draft.driver_id ? String(draft.driver_id) : ""}
                    onValueChange={(v) => setDraft({ ...draft, driver_id: Number(v) })}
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
              ) : null}

              {draft.scope === "vehicle" ? (
                <div className="space-y-1 sm:col-span-2">
                  <Label>Vehicle</Label>
                  <Select
                    value={draft.vehicle_id ? String(draft.vehicle_id) : ""}
                    onValueChange={(v) => setDraft({ ...draft, vehicle_id: Number(v) })}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Choose vehicle" />
                    </SelectTrigger>
                    <SelectContent>
                      {vehicles.map((v) => (
                        <SelectItem key={v.id} value={String(v.id)}>
                          {v.name || v.license_plate || `Vehicle #${v.id}`}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : null}
            </div>

            <div className="grid gap-2 border-t pt-4">
              <Label>How the driver is paid</Label>
              <div role="radiogroup" aria-label="How the driver is paid" className="grid gap-2 sm:grid-cols-2">
                {(
                  [
                    ["per_distance", `Rate per ${unitShort}`, "Base fare + a rate per distance, plus time, waits and surcharges."],
                    ["revenue_share", "% of trip revenue", "A share of what the funding source pays for the trip (its mileage rate)."],
                  ] as const
                ).map(([model, title, hint]) => {
                  const off = model === "revenue_share" && !metrics.schemaReady
                  const on = (draft.pay_model ?? "per_distance") === model
                  return (
                    <button
                      key={model}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      disabled={off}
                      onClick={() =>
                        setDraft({
                          ...draft,
                          pay_model: model,
                          revenue_share_percent:
                            model === "revenue_share" ? (draft.revenue_share_percent ?? 60) : draft.revenue_share_percent ?? null,
                        })
                      }
                      className={cn(
                        "rounded-xl border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                        on ? "border-primary bg-primary/5 ring-primary/30 ring-2" : "hover:bg-accent/50"
                      )}
                    >
                      <span className="block text-sm font-semibold">{title}</span>
                      <span className="text-muted-foreground block text-xs">
                        {off ? "Needs the database update 20261215000100." : hint}
                      </span>
                    </button>
                  )
                })}
              </div>
              {isShare ? (
                <div className="grid gap-3 rounded-xl border p-3 sm:grid-cols-[10rem_1fr] sm:items-end">
                  <div className="space-y-1">
                    <Label htmlFor="revenue-share">Driver share (%)</Label>
                    <Input
                      id="revenue-share"
                      type="number"
                      inputMode="decimal"
                      min={0}
                      max={100}
                      step="0.5"
                      value={draft.revenue_share_percent ?? ""}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          revenue_share_percent: e.target.value === "" ? null : Math.min(100, Math.max(0, Number(e.target.value))),
                        })
                      }
                    />
                  </div>
                  <p className="text-muted-foreground text-xs">
                    Example: on a trip the funding source pays{" "}
                    <strong className="text-foreground">{formatMoney(30, draftCurrency)}</strong>, the driver earns{" "}
                    <strong className="text-foreground">
                      {formatMoney((30 * Number(draft.revenue_share_percent ?? 0)) / 100, draftCurrency)}
                    </strong>{" "}
                    and the organization keeps{" "}
                    <strong className="text-foreground">
                      {formatMoney(30 - (30 * Number(draft.revenue_share_percent ?? 0)) / 100, draftCurrency)}
                    </strong>
                    . Trip revenue comes from the trip&apos;s own rates, else its funding source&apos;s rate card, else the
                    organization defaults. Minimum fare and rounding below still apply.
                  </p>
                </div>
              ) : null}
            </div>

            <div className="grid gap-3 border-t pt-4 sm:grid-cols-3">
              <div className="space-y-1">
                <Label>Currency</Label>
                <Select value={draftCurrency} onValueChange={(v) => setDraft({ ...draft, currency: v })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CURRENCIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c} ({CURRENCY_INFO[c].symbol})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Distance Unit</Label>
                <Select
                  value={draft.distance_unit}
                  onValueChange={(v) =>
                    setDraft({ ...draft, distance_unit: v as "mile" | "km" })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="mile">Miles</SelectItem>
                    <SelectItem value="km" disabled={!metrics.schemaReady && draft.distance_unit !== "km"}>
                      Kilometers
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Distance Source</Label>
                <Select
                  value={draft.distance_source}
                  onValueChange={(v) =>
                    setDraft({
                      ...draft,
                      distance_source: v as PaymentProfile["distance_source"],
                    })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="miles_covered">GPS Covered Miles</SelectItem>
                    <SelectItem value="miles">Planned Route Miles</SelectItem>
                    <SelectItem value="customer_miles">Billed Customer Miles</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-3 border-t pt-4 sm:grid-cols-4">
              {!isShare ? (
              <>
              <div className="space-y-1">
                <Label>Base Fare</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={draft.base_fare}
                  onChange={(e) =>
                    setDraft({ ...draft, base_fare: Number(e.target.value) || 0 })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Included Distance</Label>
                <Input
                  type="number"
                  step="0.1"
                  value={draft.included_distance}
                  onChange={(e) =>
                    setDraft({ ...draft, included_distance: Number(e.target.value) || 0 })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Rate per {unitShort}</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={draft.per_unit_rate}
                  onChange={(e) =>
                    setDraft({ ...draft, per_unit_rate: Number(e.target.value) || 0 })
                  }
                />
              </div>
              </>
              ) : null}
              <div className="space-y-1">
                <Label>Minimum Fare</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={draft.minimum_fare}
                  onChange={(e) =>
                    setDraft({ ...draft, minimum_fare: Number(e.target.value) || 0 })
                  }
                />
              </div>

              <div className="space-y-1">
                <Label>Per Minute Rate</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={draft.per_minute_rate}
                  onChange={(e) =>
                    setDraft({ ...draft, per_minute_rate: Number(e.target.value) || 0 })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Wait Rate / min</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={draft.wait_time_rate}
                  onChange={(e) =>
                    setDraft({ ...draft, wait_time_rate: Number(e.target.value) || 0 })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Free Wait (min)</Label>
                <Input
                  type="number"
                  value={draft.free_wait_minutes}
                  onChange={(e) =>
                    setDraft({ ...draft, free_wait_minutes: Number(e.target.value) || 0 })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Delay Rate / min</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={draft.delay_rate}
                  onChange={(e) =>
                    setDraft({ ...draft, delay_rate: Number(e.target.value) || 0 })
                  }
                />
              </div>
            </div>

            <div className="grid gap-3 border-t pt-4 sm:grid-cols-4">
              <div className="space-y-1">
                <Label>Wheelchair Surcharge</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={draft.accessible_surcharge}
                  onChange={(e) =>
                    setDraft({ ...draft, accessible_surcharge: Number(e.target.value) || 0 })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Stretcher Surcharge</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={draft.stretcher_surcharge}
                  onChange={(e) =>
                    setDraft({ ...draft, stretcher_surcharge: Number(e.target.value) || 0 })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Extra Passenger</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={draft.extra_passenger_surcharge}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      extra_passenger_surcharge: Number(e.target.value) || 0,
                    })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Daily Guarantee</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={draft.daily_guarantee}
                  onChange={(e) =>
                    setDraft({ ...draft, daily_guarantee: Number(e.target.value) || 0 })
                  }
                />
              </div>

              <div className="space-y-1">
                <Label>Night Multiplier</Label>
                <Input
                  type="number"
                  step="0.05"
                  value={draft.night_multiplier}
                  onChange={(e) =>
                    setDraft({ ...draft, night_multiplier: Number(e.target.value) || 1 })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Weekend Multiplier</Label>
                <Input
                  type="number"
                  step="0.05"
                  value={draft.weekend_multiplier}
                  onChange={(e) =>
                    setDraft({ ...draft, weekend_multiplier: Number(e.target.value) || 1 })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Round Trip Multiplier</Label>
                <Input
                  type="number"
                  step="0.05"
                  value={draft.round_trip_multiplier}
                  onChange={(e) =>
                    setDraft({ ...draft, round_trip_multiplier: Number(e.target.value) || 1 })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Rounding Mode</Label>
                <Select
                  value={draft.round_mode}
                  onValueChange={(v) =>
                    setDraft({ ...draft, round_mode: v as PaymentProfile["round_mode"] })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="nearest">Nearest</SelectItem>
                    <SelectItem value="up">Up</SelectItem>
                    <SelectItem value="down">Down</SelectItem>
                    <SelectItem value="none">None</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-3 border-t pt-4 sm:grid-cols-2">
              <div className="flex items-center justify-between rounded-md border p-3">
                <div>
                  <div className="text-sm font-medium">Pay Cancelled Trips</div>
                  <div className="text-muted-foreground text-xs">
                    Pay flat cancellation fee when a trip is cancelled.
                  </div>
                </div>
                <Switch
                  checked={draft.pay_cancelled_trips}
                  onCheckedChange={(v) => setDraft({ ...draft, pay_cancelled_trips: v })}
                />
              </div>
              {draft.pay_cancelled_trips ? (
                <div className="space-y-1">
                  <Label>Cancellation Fee</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={draft.cancellation_fee}
                    onChange={(e) =>
                      setDraft({ ...draft, cancellation_fee: Number(e.target.value) || 0 })
                    }
                  />
                </div>
              ) : null}
            </div>

            <div className="space-y-1">
              <Label>Notes</Label>
              <Textarea
                rows={2}
                value={draft.notes ?? ""}
                onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                placeholder="Optional payroll notes..."
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? "Saving..." : "Save Profile"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
