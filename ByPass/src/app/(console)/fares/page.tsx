import type { Metadata } from "next"

import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge, Card, Field, Input, Notice, PageHeader } from "@/components/ui"
import { dateTime, rupees, VEHICLE_LABEL } from "@/lib/format"
import { portal, type FareRule, type FareService, type MobilityCity, type VehicleType } from "@/lib/portal"
import { saveFareRule } from "../mobility-actions"

export const metadata: Metadata = { title: "Fares" }

const SERVICES: { id: FareService; label: string }[] = [
  { id: "ride", label: "Quick ride" },
  { id: "parcel", label: "Parcel" },
  { id: "shared", label: "Shared ride" },
]
const VEHICLES: VehicleType[] = ["bike", "auto", "car"]

/** Paise → the rupee value shown in an input ("35", "12.5"). */
const r = (paise: number | null | undefined) => (paise === null || paise === undefined ? "" : String(paise / 100))

function summary(rule: FareRule | undefined): string {
  if (!rule) return "Not set: this service can't be booked here yet."
  if (rule.service === "shared") return `Up to ${rupees(rule.sharedMaxPerKmPaise)}/km per seat · ${rule.commissionPct}% commission`
  return `${rupees(rule.basePaise)} + ${rupees(rule.perKmPaise)}/km + ${rupees(rule.perMinPaise)}/min · minimum ${rupees(rule.minimumPaise)} · ${rule.commissionPct}% commission`
}

function Money({ name, label, value, hint }: { name: string; label: string; value: number | null | undefined; hint?: string }) {
  return (
    <Field label={label} hint={hint}>
      <Input name={name} defaultValue={r(value)} inputMode="decimal" required pattern="\d{1,6}(\.\d{1,2})?" />
    </Field>
  )
}

function RuleForm({ cityId, vehicle, service, rule }: { cityId: number; vehicle: VehicleType; service: FareService; rule?: FareRule }) {
  return (
    <ActionForm action={saveFareRule} className="pt-3">
      <input type="hidden" name="cityId" value={cityId} />
      <input type="hidden" name="vehicleType" value={vehicle} />
      <input type="hidden" name="service" value={service} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {service === "shared" ? (
          <Money name="sharedMaxPerKm" label="Max price per km, per seat (₹)" value={rule?.sharedMaxPerKmPaise} hint="Pilots set their own price up to this." />
        ) : null}
        <Money name="base" label="Base fare (₹)" value={rule?.basePaise ?? 0} />
        <Money name="perKm" label="Per km (₹)" value={rule?.perKmPaise ?? 0} />
        <Money name="perMin" label="Per minute (₹)" value={rule?.perMinPaise ?? 0} />
        <Money name="minimum" label="Minimum fare (₹)" value={rule?.minimumPaise ?? 0} />
        <Field label="Free waiting (minutes)">
          <Input name="freeWaitMin" type="number" min={0} max={60} step={1} defaultValue={rule?.freeWaitMin ?? 3} required />
        </Field>
        <Money name="waitPerMin" label="Waiting, per minute after that (₹)" value={rule?.waitPerMinPaise ?? 0} />
        {service === "parcel" ? (
          <>
            <Money name="parcelMedium" label="Medium parcel extra (₹)" value={rule?.parcelMediumPaise ?? 0} />
            <Money name="parcelLarge" label="Large parcel extra (₹)" value={rule?.parcelLargePaise ?? 0} />
            <Field label="Heaviest parcel (kg)">
              <Input name="parcelMaxKg" type="number" min={0.5} max={999} step={0.5} defaultValue={rule?.parcelMaxKg ?? ""} required />
            </Field>
          </>
        ) : null}
        <Field label="ByPass commission (%)">
          <Input name="commissionPct" type="number" min={0} max={100} step={0.5} defaultValue={rule?.commissionPct ?? 10} required />
        </Field>
      </div>
      <div>
        <SubmitButton pendingLabel="Saving…">{rule ? "Save new prices" : "Set prices"}</SubmitButton>
      </div>
    </ActionForm>
  )
}

export default async function FaresPage() {
  const res = await portal<{ cities: MobilityCity[]; rules: FareRule[] }>("/mobility/fare-rules")
  if (!res.ok) return <Notice tone="error">{res.error}</Notice>
  const { cities, rules } = res.data

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Fares"
        description="Prices for pilots and passengers, per city, vehicle and service. Saving makes a new version: trips already booked keep the price they were quoted."
      />
      {cities.length === 0 ? <Notice tone="info">No cities yet.</Notice> : null}
      {cities.map((city) => (
        <section key={city.id} className="grid gap-3" aria-label={city.name}>
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            {city.name}
            {city.state ? <span className="text-sm font-normal text-muted">{city.state}</span> : null}
            {!city.active ? <Badge>Not live</Badge> : null}
          </h2>
          {SERVICES.map((s) => (
            <Card key={s.id} className="grid gap-2 p-0">
              <h3 className="px-5 pt-4 font-semibold">{s.label}</h3>
              <ul className="divide-y divide-line">
                {VEHICLES.filter((v) => !(s.id === "shared" && v === "bike")).map((v) => {
                  const rule = rules.find((x) => x.cityId === city.id && x.vehicleType === v && x.service === s.id)
                  return (
                    <li key={v}>
                      <details className="group px-5 py-3">
                        <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2">
                          <span className="font-medium">{VEHICLE_LABEL[v]}</span>
                          <span className="flex items-center gap-2 text-sm text-muted">
                            {summary(rule)}
                            {!rule ? <Badge tone="amber">Not set</Badge> : null}
                            <span className="text-primary group-open:hidden">Edit</span>
                          </span>
                        </summary>
                        {rule ? <p className="pt-2 text-xs text-muted">Current version saved {dateTime(rule.createdAt)}.</p> : null}
                        <RuleForm cityId={city.id} vehicle={v} service={s.id} rule={rule} />
                      </details>
                    </li>
                  )
                })}
              </ul>
            </Card>
          ))}
        </section>
      ))}
    </div>
  )
}
