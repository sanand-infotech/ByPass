"use client"

import { useEffect, useId, useRef, useState } from "react"
import { House, Loader2, LocateFixed, Map as MapIcon, MapPin, Search, Star } from "lucide-react"

import { OlaAddressPicker, type PickedLocation } from "@/components/maps/ola-address-picker"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover"
import type { OlaAutocompletePrediction, OlaGeocodeResult } from "@/lib/ola-maps/types"
import type { LatLon, SuggestedPlace } from "@/lib/trips/suggestions"
import { cn } from "@/lib/utils"

export type Address = { street: string; city: string; state: string; zipcode: string }

/** What a pick changed: the address, its map point when known, and a place name when it has one. */
export type AddressPick = { address: Address; point: LatLon | null; label: string | null }

type Option =
  | { kind: "place"; id: string; place: SuggestedPlace }
  | { kind: "prediction"; id: string; prediction: OlaAutocompletePrediction }

const MIN_QUERY = 3
const DEBOUNCE_MS = 250

const oneLine = (a: Address) => [a.street, a.city, [a.state, a.zipcode].filter(Boolean).join(" ")].filter(Boolean).join(", ")

function matches(place: SuggestedPlace, q: string) {
  if (!q) return true
  const needle = q.toLowerCase()
  return place.label.toLowerCase().includes(needle) || oneLine(place.address).toLowerCase().includes(needle)
}

/**
 * Street input with suggestions: the passenger's saved and recent places first, then Ola Maps address
 * search as you type. Picking either fills street, city, state and ZIP and places the address on the map.
 * Typing by hand still works; the point is then cleared and the server geocodes the address on save.
 */
export function AddressField({
  legend,
  tone,
  value,
  point,
  places,
  onChange,
  onPick,
  required,
}: {
  legend: string
  tone: "pickup" | "dropoff"
  value: Address
  point: LatLon | null
  places: SuggestedPlace[]
  /** Hand edits to any field. */
  onChange: (address: Address) => void
  /** A suggestion, search result or map pick. */
  onPick: (pick: AddressPick) => void
  required?: boolean
}) {
  const listId = useId()
  const anchorRef = useRef<HTMLDivElement>(null)
  const cache = useRef(new Map<string, OlaAutocompletePrediction[]>())
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [predictions, setPredictions] = useState<{ q: string; items: OlaAutocompletePrediction[] }>({ q: "", items: [] })
  const [searching, setSearching] = useState(false)
  const [resolving, setResolving] = useState<string | null>(null)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [active, setActive] = useState(-1)
  const [mapOpen, setMapOpen] = useState(false)

  // Address search, debounced. State changes only happen in the async callback.
  useEffect(() => {
    const q = query.trim()
    if (q.length < MIN_QUERY) return
    const hit = cache.current.get(q.toLowerCase())
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      if (hit) {
        setPredictions({ q, items: hit })
        return
      }
      setSearching(true)
      try {
        const res = await fetch(`/api/maps/autocomplete?input=${encodeURIComponent(q)}`, { signal: controller.signal })
        const json = (await res.json()) as { ok: boolean; data?: OlaAutocompletePrediction[] }
        const items = res.ok && json.ok ? (json.data ?? []).filter((p) => p.description).slice(0, 6) : []
        cache.current.set(q.toLowerCase(), items)
        setPredictions({ q, items })
        setSearchError(res.ok && json.ok ? null : "Address search is unavailable. Type the address in full.")
      } catch (err) {
        if ((err as Error).name !== "AbortError") setSearchError("Address search is unavailable. Type the address in full.")
      } finally {
        if (!controller.signal.aborted) setSearching(false)
      }
    }, hit ? 0 : DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [query])

  const q = query.trim()
  const shownPlaces = places.filter((p) => matches(p, q)).slice(0, 5)
  const shownPredictions = q.length >= MIN_QUERY && predictions.q === q ? predictions.items : []
  const options: Option[] = [
    ...shownPlaces.map((place): Option => ({ kind: "place", id: `place-${place.key}`, place })),
    ...shownPredictions.map((prediction, i): Option => ({ kind: "prediction", id: `pred-${i}-${prediction.placeId}`, prediction })),
  ]
  const showList = open && (options.length > 0 || searching || (q.length >= MIN_QUERY && !!searchError))

  function pickPlace(place: SuggestedPlace) {
    onPick({ address: place.address, point: place.point, label: place.isHome ? null : place.label })
    close()
  }

  async function pickPrediction(p: OlaAutocompletePrediction) {
    setResolving(p.placeId)
    let address: Address = { ...value, street: p.mainText || p.description }
    let pickedPoint: LatLon | null = p.lat != null && p.lon != null ? { lat: p.lat, lon: p.lon } : null
    try {
      // Predictions carry no city, state or ZIP: geocode the full description to get them.
      const res = await fetch(`/api/maps/geocode?address=${encodeURIComponent(p.description)}`)
      const json = (await res.json()) as { ok: boolean; data?: OlaGeocodeResult[] }
      const top = res.ok && json.ok ? json.data?.[0] : undefined
      if (top) {
        address = { street: top.street || p.mainText, city: top.city, state: top.state, zipcode: top.zipcode }
        pickedPoint = pickedPoint ?? { lat: top.lat, lon: top.lon }
      }
    } catch {
      // Keep what the prediction gave us; the user can finish the fields by hand.
    } finally {
      setResolving(null)
    }
    // A named place ("Springfield Dialysis Center") is a better label than its street.
    const named = p.mainText && !/^\d/.test(p.mainText) && p.mainText !== address.street ? p.mainText : null
    onPick({ address, point: pickedPoint, label: named })
    close()
  }

  function choose(o: Option) {
    if (o.kind === "place") pickPlace(o.place)
    else void pickPrediction(o.prediction)
  }

  function close() {
    setOpen(false)
    setActive(-1)
    setQuery("")
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!showList || options.length === 0) {
      if (e.key === "ArrowDown" && (places.length > 0 || q.length >= MIN_QUERY)) {
        e.preventDefault()
        setOpen(true)
      }
      return
    }
    if (e.key === "ArrowDown") {
      e.preventDefault()
      setActive((i) => (i + 1) % options.length)
    } else if (e.key === "ArrowUp") {
      e.preventDefault()
      setActive((i) => (i <= 0 ? options.length - 1 : i - 1))
    } else if (e.key === "Enter" && active >= 0 && options[active]) {
      e.preventDefault()
      choose(options[active])
    } else if (e.key === "Tab") {
      setOpen(false)
    }
  }

  function onMapConfirm(picked: PickedLocation) {
    const first = picked.formattedAddress.split(",")[0]
    // No address for the spot: keep what was typed, never half of a "lat, lon" pair.
    const fallback = /^-?\d+(\.\d+)?$/.test(first) ? value.street || picked.formattedAddress : first
    onPick({
      address: {
        street: picked.street || fallback || value.street,
        city: picked.city ?? value.city,
        state: picked.state ?? value.state,
        zipcode: picked.zipcode ?? value.zipcode,
      },
      point: { lat: picked.lat, lon: picked.lon },
      label: null,
    })
    setMapOpen(false)
  }

  const toneClass = tone === "pickup" ? "bg-primary text-primary-foreground" : "bg-success text-white"

  return (
    <fieldset className="grid min-w-0 gap-2">
      <legend className="mb-1.5 flex w-full items-center gap-2 text-sm font-medium">
        <span className={cn("grid size-5 place-items-center rounded-full text-[10px] font-bold", toneClass)} aria-hidden>
          {tone === "pickup" ? "P" : "D"}
        </span>
        {legend}
        {point ? (
          <span className="text-success ml-auto inline-flex items-center gap-1 text-xs font-normal" title={`${point.lat.toFixed(5)}, ${point.lon.toFixed(5)}`}>
            <LocateFixed className="size-3" aria-hidden /> On the map
          </span>
        ) : value.street ? (
          <span className="text-muted-foreground ml-auto text-xs font-normal">Located when saved</span>
        ) : null}
      </legend>

      <Popover open={showList} onOpenChange={(next) => (next ? setOpen(true) : close())}>
        <PopoverAnchor asChild>
          <div ref={anchorRef} className="relative">
            <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" aria-hidden />
            <Input
              aria-label={`${legend} street`}
              role="combobox"
              aria-expanded={showList}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={showList && active >= 0 && options[active] ? `${listId}-${active}` : undefined}
              autoComplete="off"
              data-1p-ignore
              data-lpignore="true"
              placeholder={places.length ? "Search or pick a saved place" : "Search an address"}
              className="pr-10 pl-9"
              value={value.street}
              onChange={(e) => {
                onChange({ ...value, street: e.target.value })
                setQuery(e.target.value)
                setActive(-1)
                setOpen(true)
              }}
              onFocus={() => setOpen(true)}
              onKeyDown={onKeyDown}
              required={required}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground absolute top-1/2 right-1 -translate-y-1/2"
              onClick={() => setMapOpen(true)}
              aria-label={`Pick ${legend.toLowerCase()} on the map`}
              title="Pick on the map"
            >
              <MapIcon className="size-4" />
            </Button>
          </div>
        </PopoverAnchor>
        <PopoverContent
          align="start"
          sideOffset={4}
          className="w-(--radix-popover-trigger-width) min-w-80 p-1"
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => e.preventDefault()}
          onInteractOutside={(e) => {
            if (anchorRef.current?.contains(e.target as Node)) e.preventDefault()
          }}
        >
          <ul id={listId} role="listbox" aria-label={`${legend} suggestions`} className="max-h-80 overflow-y-auto">
            {shownPlaces.length > 0 ? (
              <li role="presentation" className="text-muted-foreground px-2 pt-1.5 pb-1 text-[11px] font-semibold tracking-wide uppercase">
                Saved & recent
              </li>
            ) : null}
            {options.map((o, i) => {
              const isPlace = o.kind === "place"
              const title = isPlace ? o.place.label : o.prediction.mainText || o.prediction.description
              const sub = isPlace
                ? o.place.label === o.place.address.street
                  ? [o.place.address.city, o.place.address.state].filter(Boolean).join(", ")
                  : oneLine(o.place.address)
                : o.prediction.secondaryText
              const Icon = isPlace ? (o.place.isHome ? House : Star) : MapPin
              return (
                <li key={o.id} role="presentation">
                  {!isPlace && i === shownPlaces.length ? (
                    <div role="presentation" className="text-muted-foreground px-2 pt-2 pb-1 text-[11px] font-semibold tracking-wide uppercase">
                      Address search
                    </div>
                  ) : null}
                  <button
                    type="button"
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={active === i}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => choose(o)}
                    disabled={!!resolving}
                    className={cn(
                      "flex w-full items-start gap-2.5 rounded-md px-2 py-2 text-left transition-colors",
                      active === i ? "bg-accent text-accent-foreground" : "hover:bg-accent/60"
                    )}
                  >
                    <Icon className={cn("mt-0.5 size-4 shrink-0", isPlace ? "text-primary" : "text-muted-foreground")} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{title}</span>
                      {sub ? <span className="text-muted-foreground block truncate text-xs">{sub}</span> : null}
                    </span>
                    {isPlace && o.place.uses > 0 ? (
                      <span className="text-muted-foreground shrink-0 text-[11px]">{o.place.uses}×</span>
                    ) : null}
                    {!isPlace && resolving === o.prediction.placeId ? <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden /> : null}
                  </button>
                </li>
              )
            })}
            {searching && shownPredictions.length === 0 ? (
              <li role="presentation" className="text-muted-foreground flex items-center gap-2 px-2 py-2 text-xs">
                <Loader2 className="size-3.5 animate-spin" aria-hidden /> Searching addresses…
              </li>
            ) : null}
            {!searching && searchError && q.length >= MIN_QUERY ? (
              <li role="presentation" className="text-muted-foreground px-2 py-2 text-xs">
                {searchError}
              </li>
            ) : null}
          </ul>
        </PopoverContent>
      </Popover>

      <div className="grid grid-cols-[minmax(0,1fr)_4.5rem_6rem] gap-2">
        <Input aria-label={`${legend} city`} placeholder="City" value={value.city} onChange={(e) => onChange({ ...value, city: e.target.value })} required={required} />
        <Input aria-label={`${legend} state`} placeholder="State" value={value.state} onChange={(e) => onChange({ ...value, state: e.target.value })} />
        <Input aria-label={`${legend} ZIP code`} placeholder="ZIP" inputMode="numeric" value={value.zipcode} onChange={(e) => onChange({ ...value, zipcode: e.target.value })} />
      </div>

      <Dialog open={mapOpen} onOpenChange={setMapOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Pick the {legend.toLowerCase()} on the map</DialogTitle>
            <DialogDescription>Search, or click the exact spot: an entrance, a gate, a building.</DialogDescription>
          </DialogHeader>
          {mapOpen ? (
            <OlaAddressPicker initialAddress={oneLine(value)} initialLocation={point} onConfirm={onMapConfirm} />
          ) : null}
        </DialogContent>
      </Dialog>
    </fieldset>
  )
}
