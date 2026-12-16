"use client"

import { guarded } from "@/lib/client/guard-action"

import { useState, useTransition } from "react"
import { Loader2 } from "lucide-react"
import { toast } from "sonner"

import { GarageField } from "@/components/settings/garage-field"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { saveDispatchSettingsAction, type DispatchSettingsValues } from "@/lib/actions/dispatch-settings"
import { SERVICE_LEVEL_LABEL, suggestPickupTime, suggestReturnTime, type DispatchRules, type ServiceLevelKey } from "@/lib/dispatch/rules"
import { formatDistance, milesToUnit, unitToMiles, type DistanceUnit } from "@/lib/metrics/units"
import { cn } from "@/lib/utils"

/** The example trip's length: 5 miles, a round 8 km. */
const EXAMPLE_MILES = 5

function NumberField({
  id,
  label,
  hint,
  value,
  onChange,
  suffix,
  step = 1,
  disabled,
}: {
  id: string
  label: string
  hint?: string
  value: number
  onChange: (n: number) => void
  suffix?: string
  step?: number
  disabled?: boolean
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-2">
        <Input
          id={id}
          type="number"
          inputMode="decimal"
          min={0}
          step={step}
          value={Number.isFinite(value) ? value : ""}
          onChange={(e) => onChange(e.target.value === "" ? NaN : Number(e.target.value))}
          className="w-28 tabular-nums"
          disabled={disabled}
        />
        {suffix ? <span className="text-muted-foreground text-sm">{suffix}</span> : null}
      </div>
      {hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
    </div>
  )
}

/** Scheduling rules and default rates for the org. Read-only unless `canEdit` (org admin). */
export function DispatchRulesForm({
  initial,
  canEdit,
  enabled,
  distanceUnit,
}: {
  initial: DispatchRules
  canEdit: boolean
  enabled: boolean
  /** The speed is stored in mph and shown in this unit. */
  distanceUnit: DistanceUnit
}) {
  const [v, setV] = useState<DispatchSettingsValues>({
    lateAfterMinutes: initial.lateAfterMinutes,
    pickupCalc: initial.pickupCalc,
    pickupLeadMinutes: initial.pickupLeadMinutes,
    arriveEarlyMinutes: initial.arriveEarlyMinutes,
    garageAddress: initial.garageAddress,
    garagePoint: initial.garagePoint,
    averageSpeedMph: initial.averageSpeedMph,
    returnAfterMinutes: initial.returnAfterMinutes,
    willCallOffsetMinutes: initial.willCallOffsetMinutes,
    autoCancelReturnOnNoShow: initial.autoCancelReturnOnNoShow,
    defaultBaseRate: initial.defaultBaseRate,
    defaultPerMileRate: initial.defaultPerMileRate,
    serviceLevels: initial.serviceLevels,
    billingNpi: initial.billingNpi ?? "",
    billingTaxId: initial.billingTaxId ?? "",
    billingAddress: initial.billingAddress ?? { street: "", city: "", state: "", zipcode: "", phone: "" },
  })
  const [saving, startSaving] = useTransition()
  const set = <K extends keyof DispatchSettingsValues>(k: K) => (val: DispatchSettingsValues[K]) => setV((p) => ({ ...p, [k]: val }))
  const disabled = !canEdit || !enabled || saving
  const addr = v.billingAddress ?? { street: "", city: "", state: "", zipcode: "", phone: "" }
  const setAddr = (k: keyof typeof addr, val: string) => setV((p) => ({ ...p, billingAddress: { ...addr, [k]: val } }))
  const asRules = v as unknown as DispatchRules
  const example = suggestPickupTime("10:00", asRules, EXAMPLE_MILES)
  const exampleWch = suggestPickupTime("10:00", asRules, EXAMPLE_MILES, "wch")
  const exampleReturn = suggestReturnTime("10:00", asRules)
  const setLevel = (k: ServiceLevelKey, part: "load" | "unload", n: number) =>
    setV((p) => ({ ...p, serviceLevels: { ...p.serviceLevels, [k]: { ...p.serviceLevels[k], [part]: n } } as DispatchSettingsValues["serviceLevels"] }))

  function save() {
    startSaving(async () => {
      const r = await guarded(saveDispatchSettingsAction)(v)
      if (!r.ok) toast.error(r.error)
      else toast.success("Dispatch rules saved")
    })
  }

  return (
    <div className="grid gap-5">
      {!enabled ? (
        <p className="border-warning/40 bg-warning/10 rounded-xl border p-3 text-sm">
          Dispatch rules aren&apos;t enabled in this database yet. The defaults below are in use until the migration is applied.
        </p>
      ) : !canEdit ? (
        <p className="text-muted-foreground text-sm">You have View only access to Rules & notifications. Ask the organization owner for Full access to change them.</p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Pickup times</CardTitle>
          <CardDescription>How the New trip form suggests the pickup time from the appointment time.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5">
          <div className="grid gap-2" role="radiogroup" aria-label="Pickup time calculation">
            {(
              [
                [
                  "driver",
                  "Closest driver",
                  "Pickup = appointment − drive to it, checked against where each driver will be: the garage before their first trip, then their previous drop-off. Suggests the driver with the shortest drive to the pickup.",
                ],
                ["fixed", "Fixed lead time", "Pickup = appointment − lead time."],
                ["distance", "Lead time + drive time", "Adds the drive at the average speed when the trip's distance is known (editing a trip or booking it again); otherwise the lead time alone."],
              ] as const
            ).map(([key, title, body]) => (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={v.pickupCalc === key}
                disabled={disabled}
                onClick={() => set("pickupCalc")(key)}
                className={cn(
                  "rounded-xl border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-70",
                  v.pickupCalc === key ? "border-primary bg-primary/10" : "border-border hover:bg-muted/60"
                )}
              >
                <p className="text-sm font-medium">{title}</p>
                <p className="text-muted-foreground text-xs">{body}</p>
              </button>
            ))}
          </div>
          <div className="grid gap-5 sm:grid-cols-3">
            {v.pickupCalc === "driver" ? (
              <NumberField
                id="early"
                label="Arrive early"
                suffix="min before"
                hint="How long before the appointment the passenger should be there."
                value={v.arriveEarlyMinutes}
                onChange={set("arriveEarlyMinutes")}
                disabled={disabled}
              />
            ) : (
              <NumberField id="lead" label="Lead time" suffix="min before" value={v.pickupLeadMinutes} onChange={set("pickupLeadMinutes")} disabled={disabled} />
            )}
            <NumberField
              id="speed"
              label="Average speed"
              suffix={distanceUnit === "km" ? "km/h" : "mph"}
              step={0.5}
              value={Math.round(milesToUnit(v.averageSpeedMph, distanceUnit) * 10) / 10}
              onChange={(n) => set("averageSpeedMph")(Math.round(unitToMiles(n, distanceUnit) * 100) / 100)}
              hint={v.pickupCalc === "driver" ? "Used when the map has no road time." : undefined}
              disabled={disabled || v.pickupCalc === "fixed"}
            />
            <NumberField id="return" label="Return pickup" suffix="min after" hint="After the appointment, for round trips." value={v.returnAfterMinutes} onChange={set("returnAfterMinutes")} disabled={disabled} />
          </div>
          <GarageField
            address={v.garageAddress}
            point={v.garagePoint}
            onChange={(g) => setV((p) => ({ ...p, garageAddress: g.address, garagePoint: g.point }))}
            disabled={disabled}
          />
          <p className="text-muted-foreground text-xs">
            Example: a 10:00 appointment{v.pickupCalc !== "fixed" ? ` ${formatDistance(EXAMPLE_MILES, distanceUnit, 0)} away` : ""} is picked up at <strong className="text-foreground">{example ?? "—"}</strong>
            {" "}(<strong className="text-foreground">{exampleWch ?? "—"}</strong> in a wheelchair) and the return pickup is{" "}
            <strong className="text-foreground">{exampleReturn ?? "—"}</strong>.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Levels of service</CardTitle>
          <CardDescription>Minutes to load the passenger at pickup and unload at drop-off. Both are added to the time allowed before the appointment.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-x-4 gap-y-3 sm:grid-cols-[1fr_auto_auto]">
            <span className="text-muted-foreground hidden text-xs font-semibold tracking-wide uppercase sm:block">Space type</span>
            <span className="text-muted-foreground hidden w-28 text-xs font-semibold tracking-wide uppercase sm:block">Load</span>
            <span className="text-muted-foreground hidden w-28 text-xs font-semibold tracking-wide uppercase sm:block">Unload</span>
            {(Object.keys(SERVICE_LEVEL_LABEL) as ServiceLevelKey[]).map((k) => (
              <div key={k} className="contents">
                <span className="self-center text-sm font-medium">{SERVICE_LEVEL_LABEL[k]}</span>
                <Input
                  aria-label={`${SERVICE_LEVEL_LABEL[k]} load minutes`}
                  type="number"
                  min={0}
                  className="w-28 tabular-nums"
                  value={v.serviceLevels[k]?.load ?? 0}
                  onChange={(e) => setLevel(k, "load", Number(e.target.value))}
                  disabled={disabled}
                />
                <Input
                  aria-label={`${SERVICE_LEVEL_LABEL[k]} unload minutes`}
                  type="number"
                  min={0}
                  className="w-28 tabular-nums"
                  value={v.serviceLevels[k]?.unload ?? 0}
                  onChange={(e) => setLevel(k, "unload", Number(e.target.value))}
                  disabled={disabled}
                />
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Late pickups, will calls and no-shows</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <NumberField id="late" label="Late after" suffix="min" hint="Used by the Home figures for late and on-time pickups." value={v.lateAfterMinutes} onChange={set("lateAfterMinutes")} disabled={disabled} />
            <NumberField id="willcall" label="Will call pickup" suffix="min after the call" hint="“Activate will call” sets the pickup to now plus this." value={v.willCallOffsetMinutes} onChange={set("willCallOffsetMinutes")} disabled={disabled} />
          </div>
          <div className="flex items-start gap-3">
            <Switch id="noshow" checked={v.autoCancelReturnOnNoShow} onCheckedChange={set("autoCancelReturnOnNoShow")} disabled={disabled} />
            <div>
              <Label htmlFor="noshow">Cancel the return leg on a no-show</Label>
              <p className="text-muted-foreground text-xs">When a passenger misses the outbound pickup of a round trip, the way back is cancelled too.</p>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Default rates</CardTitle>
          <CardDescription>
            Used for estimated revenue and invoices when a trip has no rates of its own and its funding source has no rate card.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5 sm:grid-cols-2">
          <NumberField id="base" label="Base rate" suffix="per trip" step={0.01} value={v.defaultBaseRate} onChange={set("defaultBaseRate")} disabled={disabled} />
          <NumberField id="permile" label="Per mile" suffix="per mile" step={0.01} value={v.defaultPerMileRate} onChange={set("defaultPerMileRate")} disabled={disabled} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Claim identifiers</CardTitle>
          <CardDescription>Your billing provider details for EDI 837 claim files. Each funding source&apos;s payer ID is set under Contractor Sources.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="npi">Billing NPI</Label>
            <Input id="npi" inputMode="numeric" maxLength={10} value={v.billingNpi ?? ""} onChange={(e) => set("billingNpi")(e.target.value)} placeholder="10 digits" disabled={disabled} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="taxid">Tax ID (EIN)</Label>
            <Input id="taxid" value={v.billingTaxId ?? ""} onChange={(e) => set("billingTaxId")(e.target.value)} placeholder="12-3456789" disabled={disabled} />
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="bill-street">Billing address</Label>
            <Input id="bill-street" value={addr.street} onChange={(e) => setAddr("street", e.target.value)} placeholder="Street (no PO box)" disabled={disabled} />
          </div>
          <div className="grid grid-cols-[1fr_4.5rem_6.5rem] gap-2 sm:col-span-2">
            <Input aria-label="Billing city" value={addr.city} onChange={(e) => setAddr("city", e.target.value)} placeholder="City" disabled={disabled} />
            <Input aria-label="Billing state" maxLength={2} value={addr.state} onChange={(e) => setAddr("state", e.target.value.toUpperCase())} placeholder="ST" disabled={disabled} />
            <Input aria-label="Billing ZIP code" inputMode="numeric" maxLength={10} value={addr.zipcode} onChange={(e) => setAddr("zipcode", e.target.value)} placeholder="ZIP" disabled={disabled} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="bill-phone">Billing contact phone</Label>
            <Input id="bill-phone" type="tel" value={addr.phone} onChange={(e) => setAddr("phone", e.target.value)} placeholder="Optional" disabled={disabled} />
          </div>
        </CardContent>
      </Card>

      {canEdit && enabled ? (
        <div>
          <Button type="button" onClick={save} disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : null}
            Save dispatch rules
          </Button>
        </div>
      ) : null}
    </div>
  )
}
