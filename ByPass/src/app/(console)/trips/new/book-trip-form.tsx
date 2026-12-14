"use client"

import { useRouter } from "next/navigation"
import { useActionState, useState } from "react"

import { Button, ButtonLink, Field, Input, Notice, Select } from "@/components/ui"
import type { PlatformPerson } from "@/lib/portal"
import { bookTrip, type BookTripState } from "../../actions"

function AddressFields({ prefix, title }: { prefix: "pickup" | "drop"; title: string }) {
  return (
    <fieldset className="grid gap-3 rounded-xl border border-line p-4">
      <legend className="px-1 text-sm font-semibold">{title}</legend>
      <Field label="Street / area"><Input name={`${prefix}Street`} required /></Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="City"><Input name={`${prefix}City`} required /></Field>
        <Field label="State"><Input name={`${prefix}State`} /></Field>
        <Field label="PIN code"><Input name={`${prefix}Pincode`} inputMode="numeric" pattern="[0-9]{6}" title="6-digit PIN code" /></Field>
      </div>
    </fieldset>
  )
}

export function BookTripForm({
  orgs,
  orgId,
  passengers,
  drivers,
  today,
}: {
  orgs: { id: number; name: string }[]
  orgId: number
  passengers: PlatformPerson[]
  drivers: PlatformPerson[]
  today: string
}) {
  const router = useRouter()
  const [state, action, pending] = useActionState<BookTripState, FormData>(bookTrip, { status: "idle" })
  const [newPassenger, setNewPassenger] = useState(passengers.length === 0)
  const [round, setRound] = useState(false)

  if (state.status === "done") {
    return (
      <div className="grid gap-4">
        <Notice tone="success">Trip {state.tripNumber} is booked for {state.date}.</Notice>
        <div className="flex gap-2">
          <ButtonLink href={`/trips?org=${orgId}&from=${state.date}&to=${state.date}`}>See the trip</ButtonLink>
          <Button type="button" variant="outline" onClick={() => location.reload()}>Book another</Button>
        </div>
      </div>
    )
  }

  const label = (p: PlatformPerson) => `${p.name ?? `#${p.id}`}${p.mobile ? ` · ${p.mobile}` : ""}`

  return (
    <form action={action} className="grid gap-4">
      {state.status === "error" ? <Notice tone="error">{state.error}</Notice> : null}
      <Field label="Organisation">
        <Select name="orgId" value={orgId} onChange={(e) => router.push(`/trips/new?org=${e.target.value}`)}>
          {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </Select>
      </Field>

      <fieldset className="grid gap-3 rounded-xl border border-line p-4">
        <legend className="px-1 text-sm font-semibold">Passenger</legend>
        {newPassenger ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name"><Input name="newPassengerName" required maxLength={120} /></Field>
            <Field label="Mobile"><Input name="newPassengerMobile" type="tel" maxLength={20} placeholder="+91" /></Field>
          </div>
        ) : (
          <Field label="Existing passenger">
            <Select name="passengerId" required defaultValue="">
              <option value="" disabled>Choose…</option>
              {passengers.map((p) => <option key={p.id} value={p.id}>{label(p)}</option>)}
            </Select>
          </Field>
        )}
        {passengers.length > 0 ? (
          <button type="button" className="justify-self-start text-sm text-primary hover:underline" onClick={() => setNewPassenger((v) => !v)}>
            {newPassenger ? "Choose an existing passenger" : "Add a new passenger instead"}
          </button>
        ) : null}
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Date"><Input type="date" name="tripDate" required min={today} defaultValue={today} /></Field>
        <Field label="Pickup time"><Input type="time" name="tripTime" required /></Field>
        <Field label="Trip">
          <Select name="tripType" value={round ? "round" : "one"} onChange={(e) => setRound(e.target.value === "round")}>
            <option value="one">One way</option>
            <option value="round">Round trip</option>
          </Select>
        </Field>
      </div>
      {round ? (
        <Field label="Return pickup time" className="sm:max-w-xs"><Input type="time" name="returnTime" /></Field>
      ) : null}

      <AddressFields prefix="pickup" title="Pickup" />
      <AddressFields prefix="drop" title="Drop-off" />

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Destination name" hint="Office, site or place, shown to the driver."><Input name="destinationName" maxLength={150} /></Field>
        <Field label="Driver" hint="Optional. Leave unassigned for the organisation to dispatch.">
          <Select name="driverId" defaultValue="">
            <option value="">Unassigned</option>
            {drivers.map((d) => <option key={d.id} value={d.id}>{label(d)}</option>)}
          </Select>
        </Field>
      </div>
      <Field label="Note for pickup"><Input name="pickupComment" maxLength={300} /></Field>

      <div>
        <Button type="submit" disabled={pending}>{pending ? "Booking…" : "Book trip"}</Button>
      </div>
    </form>
  )
}
