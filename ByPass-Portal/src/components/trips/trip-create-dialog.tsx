"use client"

import { useEffect, useRef, useState, useTransition } from "react"
import dynamic from "next/dynamic"
import { useAppRouter } from "@/hooks/use-app-router"
import {
  Accessibility,
  ArrowUpDown,
  BedSingle,
  CalendarDays,
  Check,
  ChevronsUpDown,
  CopyPlus,
  Info,
  Loader2,
  LockKeyhole,
  MapPin,
  PersonStanding,
  Phone,
  Plus,
  Repeat,
  Route,
  Save,
  Sparkles,
  Stethoscope,
  Undo2,
  UserRound,
  Weight,
} from "lucide-react"
import { toast } from "sonner"

import { AddressField, type Address, type AddressPick } from "@/components/trips/address-field"
import { ClosestDrivers } from "@/components/trips/closest-drivers"
import { Button } from "@/components/ui/button"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import {
  createTripAction,
  getPassengerBookingSuggestionsAction,
  getTripFormOptionsAction,
  updateTripAction,
} from "@/lib/actions/trips"
import { suggestPickupPlanAction, type PickupPlanInput, type PickupPlanResult } from "@/lib/actions/pickup-plan"
import type { DriverOption, TripDetail } from "@/lib/data/trips"
import { cn } from "@/lib/utils"
import { guardAction } from "@/lib/client/guard-action"
import { addStandardFundingSource } from "@/lib/actions/funding-sources"
import { missingStandardSources, type StandardSourceKey } from "@/lib/billing/standard-sources"
import { useShortcut } from "@/hooks/use-shortcut"
import { DEFAULT_RULES, ROAD_FACTOR, suggestPickupTime, suggestReturnTime } from "@/lib/dispatch/rules"
import { straightLineMiles, type BookingSuggestions, type LatLon, type SuggestedPlace } from "@/lib/trips/suggestions"
import { parseMiles, parseMoney, round2 } from "@/lib/trips/trip-money"
import { CURRENCY_INFO, DEFAULT_METRICS, DISTANCE_INFO, formatDistance, formatMoney, formatRate, formatSpeed, milesToUnit, type DistanceUnit, unitToMiles } from "@/lib/metrics/units"

// The map pulls in maplibre; load it only when there is something to show.
const RoutePreview = dynamic(() => import("@/components/trips/route-preview"), {
  ssr: false,
  loading: () => <div className="bg-muted/40 h-full w-full animate-pulse" />,
})

/** Wait for typing and clicking to settle before asking where the drivers will be. */
const PLAN_DEBOUNCE_MS = 500

type Options = Awaited<ReturnType<typeof getTripFormOptionsAction>>
type PassengerOption = NonNullable<Options>["passengers"][number]

const EMPTY_ADDRESS: Address = { street: "", city: "", state: "", zipcode: "" }

const SPACE_TYPES = [
  { value: "amb", label: "Ambulatory", short: "AMB", icon: PersonStanding },
  { value: "wch", label: "Wheelchair", short: "WCH", icon: Accessibility },
  { value: "str", label: "Stretcher", short: "STR", icon: BedSingle },
  { value: "brk", label: "Bariatric", short: "BRK", icon: Weight },
] as const

const TRIP_WAYS = [
  { value: "appt", label: "To appointment" },
  { value: "ret", label: "Return" },
  { value: "custom", label: "Custom" },
] as const

type SpaceValue = (typeof SPACE_TYPES)[number]["value"]
type WayValue = (typeof TRIP_WAYS)[number]["value"]

type FormState = {
  passengerId: number | null
  driverId: number | null
  fundingId: number | null
  date: string
  pickupTime: string
  apptTime: string
  round: boolean
  returnTime: string
  spaceType: SpaceValue
  tripWay: WayValue
  pickup: Address
  pickupPoint: LatLon | null
  dropoff: Address
  dropoffPoint: LatLon | null
  destinationName: string
  notes: string
  authorization: string
  /** Office-only (Billing & revenue: Full access): what the client pays for the trip, and its distance in the org's unit. */
  expectedPayment: string
  estimatedMiles: string
  /** Times the dispatcher typed are never overwritten by a suggestion. */
  pickupTouched: boolean
  returnTouched: boolean
}

type Rules = NonNullable<Options>["rules"]

function SearchPicker<T extends { id: number; name: string }>({
  items,
  value,
  onChange,
  placeholder,
  empty,
  describe,
  allowNone,
  id,
}: {
  items: T[]
  value: number | null
  onChange: (item: T | null) => void
  placeholder: string
  empty: string
  describe?: (item: T) => string | null
  allowNone?: string
  id?: string
}) {
  const [open, setOpen] = useState(false)
  const selected = items.find((i) => i.id === value) ?? null
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button id={id} variant="outline" role="combobox" aria-expanded={open} className="w-full justify-between font-normal">
          <span className={cn("truncate", !selected && "text-muted-foreground")}>{selected ? selected.name : placeholder}</span>
          <ChevronsUpDown className="size-4 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-(--radix-popover-trigger-width) min-w-64 p-0" align="start">
        <Command>
          <CommandInput placeholder="Type to search…" />
          <CommandList>
            <CommandEmpty>{empty}</CommandEmpty>
            <CommandGroup>
              {allowNone ? (
                <CommandItem
                  value="__none__"
                  onSelect={() => {
                    onChange(null)
                    setOpen(false)
                  }}
                >
                  <span className="text-muted-foreground">{allowNone}</span>
                  {value == null ? <Check className="ml-auto size-4" /> : null}
                </CommandItem>
              ) : null}
              {items.map((i) => (
                <CommandItem
                  key={i.id}
                  value={`${i.name} ${describe?.(i) ?? ""} ${i.id}`}
                  onSelect={() => {
                    onChange(i)
                    setOpen(false)
                  }}
                >
                  <span className="min-w-0">
                    <span className="block truncate">{i.name}</span>
                    {describe?.(i) ? <span className="text-muted-foreground block truncate text-xs">{describe(i)}</span> : null}
                  </span>
                  {value === i.id ? <Check className="ml-auto size-4" /> : null}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

function Section({
  step,
  title,
  hint,
  action,
  children,
}: {
  step: number
  title: string
  hint?: string
  action?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section className="bg-card rounded-xl border p-4 shadow-xs">
      <div className="mb-3 flex items-start gap-2.5">
        <span className="bg-primary/10 text-primary grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold" aria-hidden>
          {step}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm leading-6 font-semibold">{title}</h3>
          {hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
        </div>
        {action}
      </div>
      <div className="grid gap-4">{children}</div>
    </section>
  )
}

const hhmm = (t: string | null | undefined) => (t ? t.slice(0, 5) : "")
const toAddress = (a: { street?: string; city?: string; state?: string; zipcode?: string } | null | undefined): Address => ({
  street: a?.street ?? "",
  city: a?.city ?? "",
  state: a?.state ?? "",
  zipcode: a?.zipcode ?? "",
})
const pointOf = (lat: number | null | undefined, lon: number | null | undefined): LatLon | null =>
  lat != null && lon != null && Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null
const sameAddress = (a: Address, b: Address) =>
  [a.street, a.city, a.state, a.zipcode].join("|").toLowerCase().replace(/\s+/g, " ") ===
  [b.street, b.city, b.state, b.zipcode].join("|").toLowerCase().replace(/\s+/g, " ")

function addDays(date: string, days: number) {
  const d = new Date(`${date}T12:00:00Z`)
  if (Number.isNaN(d.getTime())) return date
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

function longDate(date: string) {
  const d = new Date(`${date}T12:00:00Z`)
  return Number.isNaN(d.getTime())
    ? date
    : d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })
}

function to12h(t: string) {
  const [h, m] = t.split(":").map(Number)
  if (!Number.isFinite(h) || !Number.isFinite(m)) return t
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`
}

/** Starting values: blank for a new booking, the trip's own details when editing. */
function initialValues(trip: TripDetail | undefined, defaultDate: string): FormState {
  return {
    passengerId: trip?.passengerId ?? null,
    driverId: trip?.driverId ?? null,
    fundingId: trip?.fundingSourceId ?? null,
    date: trip?.tripDate ?? trip?.appointmentDate ?? defaultDate,
    pickupTime: hhmm(trip?.tripTimeOnly) || "09:00",
    apptTime: hhmm(trip?.appointmentTimeOnly),
    round: trip?.tripType === "round",
    returnTime: hhmm(trip?.returnTripTimeOnly),
    spaceType: ((trip?.spaceType as SpaceValue | null) ?? "amb") as SpaceValue,
    tripWay: ((trip?.tripWay as WayValue | null) ?? "appt") as WayValue,
    pickup: trip ? toAddress(trip.pickUpAddress) : EMPTY_ADDRESS,
    pickupPoint: trip ? pointOf(trip.pickupLat, trip.pickupLon) : null,
    dropoff: trip ? toAddress(trip.dropOffAddress) : EMPTY_ADDRESS,
    dropoffPoint: trip ? pointOf(trip.dropLat, trip.dropLon) : null,
    destinationName: trip?.destinationName ?? "",
    notes: trip?.pickupComment ?? "",
    authorization: trip?.authorization ?? "",
    expectedPayment: trip?.revenue?.expectedPayment != null ? String(trip.revenue.expectedPayment) : "",
    estimatedMiles: trip?.revenue?.estimatedMiles != null ? distanceForInput(trip.revenue.estimatedMiles, trip.revenue.distanceUnit) : "",
    pickupTouched: !!trip,
    returnTouched: !!trip?.returnTripTimeOnly,
  }
}

/** Miles between the two pins when both are known, else the trip's billed miles when editing. */
function tripMiles(f: FormState, fallback: number | null): number | null {
  if (f.pickupPoint && f.dropoffPoint) return straightLineMiles(f.pickupPoint, f.dropoffPoint)
  return fallback
}

/** The closest-driver result for one set of trip details; `key` says which, so a late answer is never misapplied. */
type Plan = { key: string; result: PickupPlanResult }

/** What the closest-driver lookup needs from the form, or null until it is complete or when the org uses lead times. */
function planInput(f: FormState, rules: Rules, editTripId: number | null): PickupPlanInput | null {
  if (rules.pickupCalc !== "driver" || !f.date || !f.apptTime || !f.pickupPoint || !f.dropoffPoint) return null
  const at = (p: LatLon) => ({ lat: p.lat, lon: p.lon })
  return {
    date: f.date,
    appointmentTime: f.apptTime.slice(0, 5),
    pickup: at(f.pickupPoint),
    dropoff: at(f.dropoffPoint),
    spaceType: f.spaceType,
    round: f.round,
    returnTime: f.round && f.returnTime ? f.returnTime.slice(0, 5) : null,
    excludeTripId: editTripId,
  }
}

/** The plan's pick-up time: the chosen driver's, else the closest driver's, else the ideal one. */
function plannedPickup(result: PickupPlanResult, driverId: number | null): string | null {
  if (!result.ok) return null
  const driver = driverId == null ? result.options[0] : result.options.find((o) => o.driverId === driverId)
  return driver?.pickupTime ?? result.pickupTime
}

/** Pick-up and return times the org's rules suggest for this form, or nothing to change. */
function suggestTimes(f: FormState, rules: Rules, fallbackMiles: number | null, plan: Plan | null, editTripId: number | null) {
  if (!f.apptTime) return { pickupTime: null, returnTime: null }
  const full = { ...DEFAULT_RULES, ...rules }
  const planned = plan && plan.key === JSON.stringify(planInput(f, rules, editTripId)) ? plannedPickup(plan.result, f.driverId) : null
  return {
    pickupTime: planned ?? suggestPickupTime(f.apptTime, full, tripMiles(f, fallbackMiles), f.spaceType),
    returnTime: suggestReturnTime(f.apptTime, full),
  }
}

/**
 * Stored miles (2 decimals, about 16 m) as typed text in the org's unit. Kilometres get 1 decimal so a value saved
 * as "10" km reopens as "10", not "9.99".
 */
function distanceForInput(miles: number, unit: DistanceUnit): string {
  const v = milesToUnit(miles, unit)
  return String(unit === "km" ? Math.round(v * 10) / 10 : round2(v))
}

export function TripCreateDialog({
  drivers,
  defaultDate,
  trigger,
  passengerId: presetPassengerId,
  editTrip,
  onSaved,
  autoOpen = false,
  onClosed,
}: {
  drivers: DriverOption[]
  defaultDate: string
  trigger?: React.ReactNode
  /** Opens with this passenger already chosen (e.g. "Book trip" on the Passengers list). */
  passengerId?: number
  /** Opens as "Edit trip" with this trip's details filled in. */
  editTrip?: TripDetail
  /** Called after a successful save (e.g. to close the trip details). */
  onSaved?: () => void
  /** Opens as soon as it mounts (e.g. "Book trip" right after adding a passenger). */
  autoOpen?: boolean
  /** Called whenever the dialog closes. */
  onClosed?: () => void
}) {
  const router = useAppRouter()
  const init = initialValues(editTrip, defaultDate)
  // Only pending trips can change; anything under way or done can be copied.
  const editable = !!editTrip && (editTrip.tripStatus == null || editTrip.tripStatus === "pending")
  const [open, setOpen] = useState(false)
  const [options, setOptions] = useState<Options | null>(null)
  /** The org's currency and distance unit for the office-only price and distance fields. */
  const metrics = options?.metrics ?? DEFAULT_METRICS
  const [loadingOptions, setLoadingOptions] = useState(false)
  const [saving, startSaving] = useTransition()
  const [addingSource, startAddingSource] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState<FormState>(init)
  const [suggestions, setSuggestions] = useState<BookingSuggestions | null>(null)
  const [loadingSuggestions, setLoadingSuggestions] = useState(false)
  /** What was filled in automatically, with the values to go back to. */
  const [prefill, setPrefill] = useState<{ text: string; before: FormState } | null>(null)
  const [plan, setPlan] = useState<Plan | null>(null)
  const formRef = useRef(form)
  const requestRef = useRef(0)

  useEffect(() => {
    formRef.current = form
  }, [form])

  const rules: Rules = options?.rules ?? {
    pickupCalc: DEFAULT_RULES.pickupCalc,
    pickupLeadMinutes: DEFAULT_RULES.pickupLeadMinutes,
    arriveEarlyMinutes: DEFAULT_RULES.arriveEarlyMinutes,
    averageSpeedMph: DEFAULT_RULES.averageSpeedMph,
    returnAfterMinutes: DEFAULT_RULES.returnAfterMinutes,
    serviceLevels: DEFAULT_RULES.serviceLevels,
  }
  const fallbackMiles = editTrip?.outboundMiles ?? null
  // Booking a finished trip again makes a new one, so only an edited trip is left out of its driver's day.
  const editTripId = editable ? editTrip.id : null
  const planRequest = planInput(form, rules, editTripId)
  const planKey = planRequest ? JSON.stringify(planRequest) : null

  // "Closest driver" pick-up times: asks the server once the details settle.
  useEffect(() => {
    if (!open || !planKey) return
    let stale = false
    const timer = setTimeout(async () => {
      let result: PickupPlanResult
      try {
        result = await suggestPickupPlanAction(JSON.parse(planKey) as PickupPlanInput)
      } catch {
        result = { ok: false, error: "Couldn't check the drivers." }
      }
      if (stale) return
      setPlan({ key: planKey, result })
      setForm((prev) => {
        const time = prev.pickupTouched ? null : plannedPickup(result, prev.driverId)
        return time ? { ...prev, pickupTime: time } : prev
      })
    }, PLAN_DEBOUNCE_MS)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [open, planKey])

  /** Applies a change, then re-suggests the pick-up and return times the dispatcher hasn't typed. */
  function update(patch: Partial<FormState>) {
    setForm((prev) => {
      const next = { ...prev, ...patch }
      const s = suggestTimes(next, rules, fallbackMiles, plan, editTripId)
      if (!next.pickupTouched && s.pickupTime) next.pickupTime = s.pickupTime
      if (next.round && !next.returnTouched && s.returnTime) next.returnTime = s.returnTime
      return next
    })
  }

  function reset() {
    requestRef.current += 1
    setForm(init)
    setSuggestions(null)
    setLoadingSuggestions(false)
    setPrefill(null)
    setPlan(null)
    setError(null)
  }

  /** Loads the passenger's places and last trip; on a new booking, fills the usual destination and notes. */
  async function loadSuggestions(p: PassengerOption, autofill: boolean) {
    const request = ++requestRef.current
    setLoadingSuggestions(true)
    try {
      const s = await getPassengerBookingSuggestionsAction(p.id)
      if (request !== requestRef.current) return
      setSuggestions(s)
      if (!autofill) return
      const current = formRef.current
      if (current.passengerId !== p.id) return
      const patch: Partial<FormState> = {}
      const filled: string[] = []
      if (!current.dropoff.street && s.usualDestination) {
        patch.dropoff = s.usualDestination.address
        patch.dropoffPoint = s.usualDestination.point
        if (!current.destinationName && !s.usualDestination.isHome && s.usualDestination.label !== s.usualDestination.address.street) {
          patch.destinationName = s.usualDestination.label
        }
        filled.push(`drop-off ${s.usualDestination.label} (usual destination, ${s.usualDestination.dropOffs} trips)`)
      }
      if (!current.pickupPoint && current.pickup.street) {
        const home = s.places.find((pl) => pl.point && sameAddress(pl.address, current.pickup))
        if (home) patch.pickupPoint = home.point
      }
      if (!current.notes && s.usualNotes) {
        patch.notes = s.usualNotes
        filled.push("pick-up notes from the last trip")
      }
      if (Object.keys(patch).length > 0) {
        update(patch)
        if (filled.length > 0) setPrefill({ text: `Filled from ${p.name}'s history: ${filled.join(" and ")}.`, before: current })
      }
    } catch {
      if (request === requestRef.current) setSuggestions(null)
    } finally {
      if (request === requestRef.current) setLoadingSuggestions(false)
    }
  }

  /**
   * Choosing a passenger fills in their home address and, on a new booking, their trip defaults
   * (space type, funding source, preferred driver) where the dispatcher hasn't picked something already,
   * then loads their history for suggestions.
   */
  function applyPassenger(p: PassengerOption | null, overwrite = false) {
    setPrefill(null)
    if (!p) {
      requestRef.current += 1
      update({ passengerId: null })
      setSuggestions(null)
      return
    }
    const current = formRef.current
    const patch: Partial<FormState> = { passengerId: p.id }
    if (p.address && (overwrite || !current.pickup.street || current.passengerId !== p.id)) {
      if (!sameAddress(p.address, current.pickup)) patch.pickupPoint = null
      patch.pickup = p.address
    }
    if (!editTrip && p.defaults) {
      if (p.defaults.spaceType) patch.spaceType = p.defaults.spaceType as SpaceValue
      if (p.defaults.fundingSourceId && (overwrite || current.fundingId == null)) patch.fundingId = p.defaults.fundingSourceId
      const preferred = p.defaults.preferredDriverId
      if (preferred && (overwrite || current.driverId == null) && drivers.some((d) => d.id === preferred)) patch.driverId = preferred
    }
    // A new passenger on a new booking: the previous passenger's destination doesn't carry over.
    if (!editTrip && current.passengerId !== null && current.passengerId !== p.id) {
      patch.dropoff = EMPTY_ADDRESS
      patch.dropoffPoint = null
      patch.destinationName = ""
      patch.notes = ""
    }
    formRef.current = { ...current, ...patch }
    update(patch)
    void loadSuggestions(p, !editTrip)
  }

  function repeatLastTrip() {
    const last = suggestions?.lastTrip
    if (!last) return
    const before = form
    const fundingOk = last.fundingSourceId != null && options?.fundingSources.some((f) => f.id === last.fundingSourceId)
    const space = SPACE_TYPES.some((s) => s.value === last.spaceType) ? (last.spaceType as SpaceValue) : form.spaceType
    update({
      pickup: last.pickup,
      pickupPoint: last.pickupPoint,
      dropoff: last.dropoff,
      dropoffPoint: last.dropoffPoint,
      destinationName: last.destinationName ?? "",
      apptTime: last.appointmentTime ?? form.apptTime,
      pickupTime: last.pickupTime ?? form.pickupTime,
      pickupTouched: !!last.pickupTime || form.pickupTouched,
      round: last.round,
      returnTime: last.returnTime ?? (last.round ? form.returnTime : ""),
      returnTouched: !!last.returnTime,
      spaceType: space,
      fundingId: fundingOk ? last.fundingSourceId : form.fundingId,
      authorization: last.authorization ?? form.authorization,
      notes: last.notes ?? form.notes,
    })
    setPrefill({
      text: `Copied the trip from ${last.fromDate ? longDate(last.fromDate) : "last time"}: addresses, times, service and billing. The date stays ${longDate(form.date)}.`,
      before,
    })
  }

  function applyPlace(place: SuggestedPlace, as: "pickup" | "dropoff") {
    if (as === "pickup") update({ pickup: place.address, pickupPoint: place.point })
    else
      update({
        dropoff: place.address,
        dropoffPoint: place.point,
        destinationName: place.isHome ? "" : place.label !== place.address.street ? place.label : form.destinationName,
      })
  }

  function swapAddresses() {
    update({
      pickup: form.dropoff,
      pickupPoint: form.dropoffPoint,
      dropoff: form.pickup,
      dropoffPoint: form.pickupPoint,
      destinationName: "",
    })
  }

  // "N" opens the page's New trip dialog (not edit / book-again dialogs).
  useShortcut("new-trip", () => {
    if (editTrip || presetPassengerId) return false
    void onOpenChange(true)
  })

  async function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      reset()
      onClosed?.()
      return
    }
    let loaded = options
    if (!loaded && !loadingOptions) {
      setLoadingOptions(true)
      try {
        loaded = await getTripFormOptionsAction()
        setOptions(loaded)
      } catch {
        setError("Couldn't load passengers. Close and try again.")
      } finally {
        setLoadingOptions(false)
      }
    }
    if (!loaded) return
    const preset = presetPassengerId ? loaded.passengers.find((p) => p.id === presetPassengerId) : null
    if (preset) applyPassenger(preset, true)
    else if (editTrip?.passengerId) {
      const p = loaded.passengers.find((x) => x.id === editTrip.passengerId)
      if (p) void loadSuggestions(p, false)
    }
  }

  const autoOpened = useRef(false)
  useEffect(() => {
    if (!autoOpen || autoOpened.current) return
    autoOpened.current = true
    void onOpenChange(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, [autoOpen])

  function submit(e: React.FormEvent) {
    e.preventDefault()
    save(editable ? "update" : "create")
  }

  function save(mode: "update" | "create") {
    setError(null)
    const f = form
    if (!f.passengerId) return setError("Choose a passenger.")
    if (!f.pickup.street.trim()) return setError("Add the pick-up address.")
    if (!f.dropoff.street.trim()) return setError("Add the drop-off address.")
    if (f.round && !f.returnTime) return setError("Add a return pick-up time for a round trip.")
    if (f.apptTime && f.pickupTime && f.apptTime < f.pickupTime) {
      return setError("The pick-up is after the appointment. Check both times.")
    }
    // Office-only money: sent only by people who may change it. A new trip sends what was typed; an edit
    // sends only what changed, so an untouched field never overwrites the trip's price or miles.
    const revenueFields: { expectedPayment?: string; estimatedMiles?: string } = {}
    if (options?.canEditRevenue) {
      if (f.expectedPayment.trim() && parseMoney(f.expectedPayment) == null) return setError("Expected payment must be an amount like 113.14.")
      if (f.estimatedMiles.trim() && parseMiles(f.estimatedMiles) == null) return setError("Estimated distance must be a number like 12.5.")
      const send = (key: "expectedPayment" | "estimatedMiles") =>
        mode === "update" ? f[key].trim() !== init[key].trim() : f[key].trim() !== ""
      if (send("expectedPayment")) revenueFields.expectedPayment = f.expectedPayment.trim()
      if (send("estimatedMiles")) {
        // Typed in the org's unit; stored in miles.
        const typed = parseMiles(f.estimatedMiles)
        revenueFields.estimatedMiles = typed == null ? "" : String(round2(unitToMiles(typed, metrics.distanceUnit)))
      }
    }
    startSaving(async () => {
      const values = {
        passengerId: f.passengerId,
        driverId: f.driverId,
        fundingSourceId: f.fundingId,
        tripDate: f.date,
        tripTime: f.pickupTime,
        appointmentDate: f.date,
        appointmentTime: f.apptTime || f.pickupTime,
        tripType: f.round ? "round" : "one",
        returnTripDate: f.round ? f.date : null,
        returnTripTime: f.round ? f.returnTime : null,
        tripWay: f.tripWay,
        spaceType: f.spaceType,
        wheelChair: f.spaceType === "wch",
        pickUpAddress: f.pickup,
        dropOffAddress: f.dropoff,
        // Exact points from a suggestion or the map; without them the server geocodes the address.
        pickupLatlong: f.pickupPoint ?? undefined,
        dropLatlong: f.dropoffPoint ?? undefined,
        destinationName: f.destinationName.trim() || null,
        pickupComment: f.notes || null,
        authorization: f.authorization || null,
        ...revenueFields,
      }
      const result = await guardAction(mode === "update" && editTrip ? updateTripAction(editTrip.id, values) : createTripAction(values))
      if (!result.ok) {
        setError(result.error)
        return
      }
      toast.success(mode === "update" ? `Trip ${result.tripNumber} updated` : `Trip ${result.tripNumber} created`, {
        description: result.notified
          ? "The driver was notified in the app."
          : f.driverId
            ? "Driver assigned."
            : "No driver assigned yet.",
        action: { label: "View day", onClick: () => router.push(`/trips?from=${result.date}&to=${result.date}`) },
      })
      setOpen(false)
      if (!editTrip) reset()
      onSaved?.()
      router.refresh()
    })
  }

  const passengers = options?.passengers ?? []
  const selectedPassenger = passengers.find((p) => p.id === form.passengerId) ?? null
  const selectedFunding = options?.fundingSources.find((f) => f.id === form.fundingId) ?? null
  const missingFunding = options ? missingStandardSources(options.fundingSources.map((f) => f.name)) : []

  /** One click: create Company Paid / Private Pay for the organization, add it to the list and pick it. */
  function addFunding(key: StandardSourceKey) {
    startAddingSource(async () => {
      const result = await guardAction(addStandardFundingSource(key))
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      const source = result.source
      setOptions((prev) =>
        prev && !prev.fundingSources.some((f) => f.id === source.id)
          ? { ...prev, fundingSources: [...prev.fundingSources, source].sort((a, b) => a.name.localeCompare(b.name)) }
          : prev
      )
      update({ fundingId: source.id })
      toast.success(`${source.name} added to your funding sources`)
    })
  }
  const selectedDriver = drivers.find((d) => d.id === form.driverId) ?? null
  const authRequired = !!selectedFunding?.requiresAuthorization
  const places = suggestions?.places ?? []
  const lastTrip = suggestions?.lastTrip ?? null
  const whenChanged = !!editTrip && (form.date !== init.date || form.pickupTime !== init.pickupTime)

  const miles = tripMiles(form, fallbackMiles)
  const driveMinutes = miles != null ? Math.ceil(((miles * ROAD_FACTOR) / (rules.averageSpeedMph || 25)) * 60) : null
  const suggestedNow = suggestTimes(form, rules, fallbackMiles, plan, editTripId)
  const currentPlan = plan && plan.key === planKey ? plan.result : null
  const ride = currentPlan?.ok ? currentPlan.ride : null
  const byDriver = rules.pickupCalc === "driver"
  const planDriver = currentPlan?.ok
    ? ((form.driverId == null ? currentPlan.options[0] : currentPlan.options.find((o) => o.driverId === form.driverId)) ?? null)
    : null
  const planMovedPickup = !!planDriver && currentPlan?.ok && planDriver.pickupTime !== currentPlan.pickupTime
  const pickupIsSuggested = !form.pickupTouched && !!form.apptTime && suggestedNow.pickupTime === form.pickupTime
  const level = rules.serviceLevels?.[form.spaceType]
  const loadMin = level ? level.load + level.unload : 0
  const suggestionText = pickupIsSuggested
    ? [
        planMovedPickup
          ? `when ${planDriver.name} can be there`
          : `${byDriver && miles != null ? rules.arriveEarlyMinutes : rules.pickupLeadMinutes} min early`,
        rules.pickupCalc !== "fixed" && (ride || driveMinutes) ? (ride ? `${ride.minutes} min drive` : `~${driveMinutes} min drive`) : null,
        loadMin > 0 ? `${loadMin} min load/unload` : null,
      ]
        .filter(Boolean)
        .join(planMovedPickup ? ", " : " + ")
    : null

  const placeList = places.filter((p) => !p.isHome || p.uses > 0 || selectedPassenger?.address)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {autoOpen && !trigger ? null : (
        <DialogTrigger asChild>
          {trigger ?? (
            <Button>
              <Plus className="size-4" /> New trip
            </Button>
          )}
        </DialogTrigger>
      )}
      <DialogContent className="flex max-h-[94vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl sm:p-0 lg:max-w-6xl">
        <DialogHeader className="border-b px-6 pt-5 pb-4 text-left">
          <DialogTitle className="text-lg">
            {!editTrip ? "New trip" : editable ? `Edit trip ${editTrip.tripNumber}` : `Book ${editTrip.tripNumber} again`}
          </DialogTitle>
          <DialogDescription>
            {!editTrip
              ? "Pick a passenger and their saved places, usual destination and last trip are suggested. Assign a driver now or later."
              : editable
                ? "Change anything below. Save changes updates this trip, or save it as a new trip and leave this one as it is."
                : "This trip has already started or finished, so it stays as recorded. Adjust the details to book a new trip."}
          </DialogDescription>
        </DialogHeader>

        {loadingOptions ? (
          <div className="text-muted-foreground flex items-center justify-center gap-2 py-24 text-sm">
            <Loader2 className="size-4 animate-spin" /> Loading passengers…
          </div>
        ) : (
          <div className="bg-surface-sunken/40 min-h-0 flex-1 overflow-y-auto">
            <div className="grid gap-5 p-5 lg:grid-cols-[minmax(0,1fr)_21rem] lg:p-6">
              <form id="trip-create-form" onSubmit={submit} className="grid min-w-0 content-start gap-4">
                {prefill ? (
                  <div className="bg-primary/5 border-primary/20 flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm">
                    <Sparkles className="text-primary mt-0.5 size-4 shrink-0" aria-hidden />
                    <p className="flex-1">{prefill.text}</p>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="-my-1 shrink-0"
                      onClick={() => {
                        setForm(prefill.before)
                        setPrefill(null)
                      }}
                    >
                      <Undo2 className="size-3.5" /> Undo
                    </Button>
                  </div>
                ) : null}

                <Section
                  step={1}
                  title="Passenger & driver"
                  action={
                    lastTrip ? (
                      <Button type="button" variant="outline" size="sm" onClick={repeatLastTrip}>
                        <Repeat className="size-3.5" /> Repeat last trip
                      </Button>
                    ) : null
                  }
                >
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="grid content-start gap-1.5">
                      <Label htmlFor="trip-passenger" className="flex items-center gap-1.5">
                        <UserRound className="text-primary size-3.5" aria-hidden /> Passenger
                      </Label>
                      <SearchPicker
                        id="trip-passenger"
                        items={passengers}
                        value={form.passengerId}
                        onChange={(p) => applyPassenger(p)}
                        placeholder={passengers.length ? "Search by name or phone" : "No active passengers"}
                        empty="No passenger with that name."
                        describe={(p) => [p.phone, p.address?.street].filter(Boolean).join(" · ") || null}
                      />
                      {selectedPassenger?.defaults && (selectedPassenger.defaults.language || selectedPassenger.defaults.homePhone) ? (
                        <p className="text-muted-foreground text-xs">
                          {[
                            selectedPassenger.defaults.language ? `Speaks ${selectedPassenger.defaults.language}` : null,
                            selectedPassenger.defaults.homePhone ? `Home ${selectedPassenger.defaults.homePhone}` : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      ) : null}
                    </div>
                    <div className="grid content-start gap-1.5">
                      <Label htmlFor="trip-driver">Driver (optional)</Label>
                      <SearchPicker
                        id="trip-driver"
                        items={drivers}
                        value={form.driverId}
                        onChange={(d) => update({ driverId: d?.id ?? null })}
                        placeholder="Assign later"
                        empty="No driver with that name."
                        describe={(d) =>
                          [d.onBreak ? "On break" : null, selectedPassenger?.defaults?.preferredDriverId === d.id ? "Preferred driver" : null]
                            .filter(Boolean)
                            .join(" · ") || null
                        }
                        allowNone="No driver yet"
                      />
                      {selectedDriver && selectedPassenger?.defaults?.preferredDriverId === selectedDriver.id ? (
                        <p className="text-muted-foreground text-xs">{selectedPassenger.name}&apos;s preferred driver.</p>
                      ) : null}
                    </div>
                  </div>
                </Section>

                <Section step={2} title="When" hint="Enter the appointment time and the pick-up is suggested from your dispatch rules.">
                  <div className="grid gap-4 sm:grid-cols-[1.2fr_1fr_1fr]">
                    <div className="grid content-start gap-1.5">
                      <Label htmlFor="trip-date">Date</Label>
                      <Input id="trip-date" type="date" value={form.date} onChange={(e) => update({ date: e.target.value })} required />
                      <div className="flex gap-1.5">
                        {[
                          { label: "Today", value: defaultDate },
                          { label: "Tomorrow", value: addDays(defaultDate, 1) },
                        ].map((d) => (
                          <button
                            key={d.label}
                            type="button"
                            onClick={() => update({ date: d.value })}
                            className={cn(
                              "rounded-full border px-2.5 py-0.5 text-xs transition-colors",
                              form.date === d.value ? "bg-primary text-primary-foreground border-primary" : "hover:bg-accent"
                            )}
                          >
                            {d.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="grid content-start gap-1.5">
                      <Label htmlFor="trip-appt-time" className="flex items-center gap-1.5">
                        <Stethoscope className="text-primary size-3.5" aria-hidden /> Appointment
                      </Label>
                      <Input id="trip-appt-time" type="time" value={form.apptTime} onChange={(e) => update({ apptTime: e.target.value })} />
                    </div>
                    <div className="grid content-start gap-1.5">
                      <Label htmlFor="trip-pickup-time">Pick-up</Label>
                      <Input
                        id="trip-pickup-time"
                        type="time"
                        value={form.pickupTime}
                        onChange={(e) => update({ pickupTime: e.target.value, pickupTouched: true })}
                        required
                        className={cn(pickupIsSuggested && "border-primary/40 bg-primary/5")}
                      />
                      {suggestionText ? (
                        <p className="text-primary flex items-start gap-1 text-xs">
                          <Sparkles className="mt-0.5 size-3 shrink-0" aria-hidden /> Suggested: {suggestionText}
                        </p>
                      ) : form.pickupTouched && form.apptTime && suggestedNow.pickupTime && suggestedNow.pickupTime !== form.pickupTime ? (
                        <button
                          type="button"
                          className="text-primary text-left text-xs underline-offset-2 hover:underline"
                          onClick={() => update({ pickupTouched: false })}
                        >
                          Use suggested {to12h(suggestedNow.pickupTime)}
                        </button>
                      ) : null}
                    </div>
                  </div>

                  {byDriver ? (
                    <ClosestDrivers
                      plan={currentPlan}
                      loading={!!planKey && !currentPlan}
                      driverId={form.driverId}
                      onPick={(id) => update({ driverId: id })}
                      formatTime={to12h}
                      distanceUnit={metrics.distanceUnit}
                    />
                  ) : null}

                  <div className="bg-surface-sunken/70 flex flex-wrap items-center gap-3 rounded-lg border p-2.5">
                    <div role="radiogroup" aria-label="Trip type" className="bg-card inline-flex rounded-lg border p-0.5">
                      {[
                        { v: false, label: "One way" },
                        { v: true, label: "Round trip" },
                      ].map((o) => (
                        <button
                          key={o.label}
                          type="button"
                          role="radio"
                          aria-checked={form.round === o.v}
                          onClick={() => update({ round: o.v })}
                          className={cn(
                            "rounded-md px-3 py-1.5 text-xs font-semibold transition-colors",
                            form.round === o.v ? "bg-primary text-primary-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
                          )}
                        >
                          {o.label}
                        </button>
                      ))}
                    </div>
                    {form.round ? (
                      <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
                        <Repeat className="text-primary size-4" aria-hidden />
                        <Label htmlFor="trip-return-time" className="whitespace-nowrap">
                          Return pick-up
                        </Label>
                        <Input
                          id="trip-return-time"
                          type="time"
                          className="w-32"
                          value={form.returnTime}
                          onChange={(e) => update({ returnTime: e.target.value, returnTouched: true })}
                        />
                        {!form.returnTouched && form.apptTime && form.returnTime ? (
                          <span className="text-muted-foreground text-xs">{`Suggested: ${rules.returnAfterMinutes} min after the appointment`}</span>
                        ) : null}
                      </div>
                    ) : (
                      <p className="text-muted-foreground text-xs sm:ml-auto">Switch to round trip to book the ride home too.</p>
                    )}
                  </div>
                </Section>

                <Section step={3} title="Where" hint="Type to search addresses, or pick one of the passenger's saved places.">
                  <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:items-start">
                    <AddressField
                      legend="Pick-up"
                      tone="pickup"
                      value={form.pickup}
                      point={form.pickupPoint}
                      places={places}
                      onChange={(a) => update({ pickup: a, pickupPoint: null })}
                      onPick={(p: AddressPick) => update({ pickup: p.address, pickupPoint: p.point })}
                      required
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      className="justify-self-center md:mt-8"
                      onClick={swapAddresses}
                      disabled={!form.pickup.street && !form.dropoff.street}
                      aria-label="Swap pick-up and drop-off"
                      title="Swap pick-up and drop-off (for the ride home)"
                    >
                      <ArrowUpDown className="size-4 md:rotate-90" />
                    </Button>
                    <div className="grid min-w-0 gap-2">
                      <AddressField
                        legend="Drop-off"
                        tone="dropoff"
                        value={form.dropoff}
                        point={form.dropoffPoint}
                        places={places}
                        onChange={(a) => update({ dropoff: a, dropoffPoint: null })}
                        onPick={(p: AddressPick) =>
                          update({ dropoff: p.address, dropoffPoint: p.point, destinationName: p.label ?? form.destinationName })
                        }
                        required
                      />
                      <Input
                        aria-label="Destination name"
                        placeholder="Clinic or place name (optional)"
                        value={form.destinationName}
                        onChange={(e) => update({ destinationName: e.target.value })}
                        maxLength={150}
                      />
                    </div>
                  </div>
                </Section>

                <Section step={4} title="Service & billing">
                  <div className="grid gap-1.5">
                    <Label id="trip-space-label">Space type</Label>
                    <div role="radiogroup" aria-labelledby="trip-space-label" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {SPACE_TYPES.map((s) => {
                        const Icon = s.icon
                        const on = form.spaceType === s.value
                        return (
                          <button
                            key={s.value}
                            type="button"
                            role="radio"
                            aria-checked={on}
                            onClick={() => update({ spaceType: s.value })}
                            className={cn(
                              "flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors",
                              on ? "border-primary bg-primary/5 ring-primary/30 ring-2" : "hover:bg-accent"
                            )}
                          >
                            <Icon className={cn("size-4 shrink-0", on ? "text-primary" : "text-muted-foreground")} aria-hidden />
                            <span className="min-w-0">
                              <span className="block truncate font-medium">{s.label}</span>
                              <span className="text-muted-foreground block text-[11px]">{s.short}</span>
                            </span>
                          </button>
                        )
                      })}
                    </div>
                    {selectedPassenger?.defaults?.spaceType && selectedPassenger.defaults.spaceType !== form.spaceType ? (
                      <p className="text-muted-foreground text-xs">
                        {selectedPassenger.name} usually rides {SPACE_TYPES.find((s) => s.value === selectedPassenger.defaults?.spaceType)?.label.toLowerCase()}.
                      </p>
                    ) : null}
                  </div>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="grid content-start gap-1.5">
                      <Label>Trip way</Label>
                      <Select value={form.tripWay} onValueChange={(v) => update({ tripWay: v as WayValue })}>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {TRIP_WAYS.map((s) => (
                            <SelectItem key={s.value} value={s.value}>
                              {s.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="grid content-start gap-1.5">
                      <Label htmlFor="trip-funding">Funding source</Label>
                      <SearchPicker
                        id="trip-funding"
                        items={options?.fundingSources ?? []}
                        value={form.fundingId}
                        onChange={(f) => update({ fundingId: f?.id ?? null })}
                        placeholder="None"
                        empty="No funding source found."
                        describe={(f) => (f.requiresAuthorization ? "Needs an authorization #" : null)}
                        allowNone="None"
                      />
                      {options && missingFunding.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {missingFunding.map((s) => (
                            <Button
                              key={s.key}
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="text-primary h-6 px-1.5 text-xs"
                              disabled={addingSource}
                              onClick={() => addFunding(s.key)}
                            >
                              <Plus className="size-3" /> Add {s.name}
                            </Button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                    <div className="grid content-start gap-1.5">
                      <Label htmlFor="trip-auth">Authorization #{authRequired ? " *" : ""}</Label>
                      <Input
                        id="trip-auth"
                        value={form.authorization}
                        onChange={(e) => update({ authorization: e.target.value })}
                        placeholder={authRequired ? "Required" : "Optional"}
                        required={authRequired}
                        aria-describedby={authRequired ? "trip-auth-hint" : undefined}
                      />
                      {authRequired ? (
                        <p id="trip-auth-hint" className="text-muted-foreground text-xs">
                          {selectedFunding?.name} requires one for every trip.
                        </p>
                      ) : null}
                    </div>
                  </div>
                  {options?.canEditRevenue ? (
                    <fieldset className="grid gap-3 rounded-lg border border-dashed p-3 sm:grid-cols-2">
                      <legend className="text-muted-foreground flex items-center gap-1.5 px-1 text-xs font-medium">
                        <LockKeyhole className="size-3.5" aria-hidden /> Office only · for revenue and profit
                      </legend>
                      <div className="grid content-start gap-1.5">
                        <Label htmlFor="trip-expected-payment">Expected payment ({CURRENCY_INFO[metrics.currency].symbol})</Label>
                        <Input
                          id="trip-expected-payment"
                          inputMode="decimal"
                          placeholder="113.14"
                          value={form.expectedPayment}
                          onChange={(e) => update({ expectedPayment: e.target.value })}
                          aria-describedby="trip-expected-payment-hint"
                        />
                        <p id="trip-expected-payment-hint" className="text-muted-foreground text-xs">
                          {editTrip?.revenue?.perMilePrice && !init.expectedPayment
                            ? `Priced now at ${formatRate(editTrip.revenue.perMilePrice.perMile, metrics)} + ${formatMoney(editTrip.revenue.perMilePrice.fixed, metrics.currency)}. An amount here replaces that.`
                            : "What the client pays for the whole trip. Blank uses the funding source's rates."}
                        </p>
                      </div>
                      <div className="grid content-start gap-1.5">
                        <Label htmlFor="trip-estimated-miles">Estimated distance ({DISTANCE_INFO[metrics.distanceUnit].short})</Label>
                        <Input
                          id="trip-estimated-miles"
                          inputMode="decimal"
                          placeholder="12.5"
                          value={form.estimatedMiles}
                          onChange={(e) => update({ estimatedMiles: e.target.value })}
                          aria-describedby="trip-estimated-miles-hint"
                        />
                        <p id="trip-estimated-miles-hint" className="text-muted-foreground text-xs">
                          The whole trip{form.round ? ", both legs together" : ""}.
                        </p>
                      </div>
                    </fieldset>
                  ) : null}
                  <div className="grid gap-1.5">
                    <Label htmlFor="trip-notes">Pick-up notes</Label>
                    <Textarea
                      id="trip-notes"
                      rows={2}
                      placeholder="Gate code, which entrance, mobility help…"
                      value={form.notes}
                      onChange={(e) => update({ notes: e.target.value })}
                    />
                  </div>
                </Section>

                {editable && whenChanged ? (
                  <p className="bg-info/10 text-info flex items-start gap-2 rounded-lg px-3 py-2 text-sm">
                    <Info className="mt-0.5 size-4 shrink-0" />
                    You changed the date or time. Save changes moves this trip; Save as new trip books a separate trip and keeps this one.
                  </p>
                ) : null}

                {error ? (
                  <p role="alert" className="bg-destructive/10 text-destructive rounded-lg px-3 py-2 text-sm">
                    {error}
                  </p>
                ) : null}
              </form>

              <aside className="grid min-w-0 content-start gap-4 lg:sticky lg:top-0 lg:self-start">
                <div className="bg-card overflow-hidden rounded-xl border shadow-xs">
                  <div className="h-44 border-b">
                    {form.pickupPoint || form.dropoffPoint ? (
                      <RoutePreview pickup={form.pickupPoint} dropoff={form.dropoffPoint} />
                    ) : (
                      <div className="text-muted-foreground grid h-full place-items-center px-6 text-center text-xs">
                        <span>
                          <MapPin className="mx-auto mb-1.5 size-5 opacity-60" aria-hidden />
                          Pick addresses from the suggestions or the map to see the route.
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="grid gap-1 p-3.5 text-sm">
                    <p className="flex items-center gap-1.5 font-medium">
                      <Route className="text-primary size-4" aria-hidden />
                      {ride ? `${formatDistance(ride.miles, metrics.distanceUnit)} ${ride.byRoad ? "by road" : "(estimate)"}` : miles != null ? `${formatDistance(miles, metrics.distanceUnit)} straight line` : "Distance after both addresses are on the map"}
                    </p>
                    {ride ? (
                      <p className="text-muted-foreground text-xs">
                        About {ride.minutes} min driving{ride.byRoad ? "" : ` at ${formatSpeed(rules.averageSpeedMph, metrics.distanceUnit)} average`}.
                      </p>
                    ) : driveMinutes != null ? (
                      <p className="text-muted-foreground text-xs">About {driveMinutes} min driving at {formatSpeed(rules.averageSpeedMph, metrics.distanceUnit)} average.</p>
                    ) : null}
                    <p className="text-muted-foreground mt-1.5 flex items-center gap-1.5 text-xs">
                      <CalendarDays className="size-3.5" aria-hidden />
                      {longDate(form.date)} · pick-up {form.pickupTime ? to12h(form.pickupTime) : "—"}
                      {form.apptTime ? ` · appt ${to12h(form.apptTime)}` : ""}
                      {form.round && form.returnTime ? ` · return ${to12h(form.returnTime)}` : ""}
                    </p>
                  </div>
                </div>

                {selectedPassenger ? (
                  <div className="bg-card rounded-xl border p-3.5 shadow-xs">
                    <div className="flex items-start gap-3">
                      <span className="bg-primary/10 text-primary grid size-9 shrink-0 place-items-center rounded-full text-sm font-semibold" aria-hidden>
                        {selectedPassenger.name
                          .split(/\s+/)
                          .slice(0, 2)
                          .map((w) => w[0])
                          .join("")
                          .toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-medium">{selectedPassenger.name}</p>
                        {selectedPassenger.phone ? (
                          <p className="text-muted-foreground flex items-center gap-1 text-xs">
                            <Phone className="size-3" aria-hidden /> {selectedPassenger.phone}
                          </p>
                        ) : null}
                        <p className="text-muted-foreground text-xs">
                          {loadingSuggestions
                            ? "Loading trip history…"
                            : suggestions
                              ? suggestions.tripCount === 0
                                ? "First trip: no history yet."
                                : `${suggestions.tripCount}${suggestions.tripCount >= 60 ? "+" : ""} recent trip${suggestions.tripCount === 1 ? "" : "s"}`
                              : null}
                        </p>
                      </div>
                    </div>

                    {lastTrip ? (
                      <div className="bg-surface-sunken/60 mt-3 rounded-lg border p-2.5 text-xs">
                        <p className="text-muted-foreground mb-1 font-medium tracking-wide uppercase">
                          Last trip{lastTrip.fromDate ? ` · ${longDate(lastTrip.fromDate)}` : ""}
                        </p>
                        <p className="truncate">
                          <span className="font-medium">{lastTrip.destinationName ?? lastTrip.dropoff.street}</span>
                          {lastTrip.appointmentTime ? ` · appt ${to12h(lastTrip.appointmentTime)}` : ""}
                        </p>
                        <p className="text-muted-foreground truncate">
                          {[
                            lastTrip.round ? "Round trip" : "One way",
                            SPACE_TYPES.find((s) => s.value === lastTrip.spaceType)?.label,
                            options?.fundingSources.find((f) => f.id === lastTrip.fundingSourceId)?.name,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                        <Button type="button" size="sm" variant="secondary" className="mt-2 w-full" onClick={repeatLastTrip}>
                          <Repeat className="size-3.5" /> Repeat for {longDate(form.date)}
                        </Button>
                      </div>
                    ) : null}

                    {placeList.length > 0 ? (
                      <div className="mt-3">
                        <p className="text-muted-foreground mb-1.5 text-xs font-medium tracking-wide uppercase">Saved & recent places</p>
                        <ul className="grid gap-1">
                          {placeList.map((place) => (
                            <li key={place.key} className="hover:bg-accent/50 group flex items-center gap-2 rounded-md px-1.5 py-1">
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm">{place.label}</span>
                                <span className="text-muted-foreground block truncate text-[11px]">
                                  {place.label === place.address.street ? place.address.city : place.address.street}
                                  {place.uses > 0 ? ` · ${place.uses}×` : ""}
                                </span>
                              </span>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-7 px-2 text-xs"
                                onClick={() => applyPlace(place, "pickup")}
                                aria-label={`Use ${place.label} as pick-up`}
                              >
                                Pick-up
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-7 px-2 text-xs"
                                onClick={() => applyPlace(place, "dropoff")}
                                aria-label={`Use ${place.label} as drop-off`}
                              >
                                Drop-off
                              </Button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="text-muted-foreground rounded-xl border border-dashed p-4 text-center text-xs">
                    <UserRound className="mx-auto mb-1.5 size-5 opacity-60" aria-hidden />
                    Choose a passenger to see their saved places and last trip.
                  </div>
                )}
              </aside>
            </div>
          </div>
        )}

        <div className="bg-card flex flex-col-reverse gap-2 border-t px-6 py-3.5 sm:flex-row sm:items-center">
          <p className="text-muted-foreground hidden min-w-0 flex-1 truncate text-xs sm:block">
            {selectedPassenger ? `${selectedPassenger.name} · ` : ""}
            {longDate(form.date)} · {form.round ? "Round trip" : "One way"} · {SPACE_TYPES.find((s) => s.value === form.spaceType)?.short}
            {selectedDriver ? ` · ${selectedDriver.name}` : " · No driver yet"}
          </p>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          {editable ? (
            <Button
              type="button"
              variant={whenChanged ? "secondary" : "outline"}
              onClick={() => save("create")}
              disabled={saving || loadingOptions}
            >
              <CopyPlus className="size-4" />
              Save as new trip
            </Button>
          ) : null}
          <Button type="submit" form="trip-create-form" disabled={saving || loadingOptions}>
            {saving ? (
              <Loader2 className="size-4 animate-spin" />
            ) : editable ? (
              <Save className="size-4" />
            ) : editTrip ? (
              <CopyPlus className="size-4" />
            ) : (
              <Plus className="size-4" />
            )}
            {editable ? "Save changes" : editTrip ? "Book as new trip" : "Create trip"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
