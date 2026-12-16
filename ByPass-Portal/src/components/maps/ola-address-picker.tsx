"use client"

import { useState } from "react"
import { Check, Loader2, MapPin, Search } from "lucide-react"

import { OlaMap, type OlaMapMarker } from "@/components/maps/ola-map"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import type { OlaGeocodeResult } from "@/lib/ola-maps/types"
import { parsePoint } from "@/lib/trips/suggestions"

export type PickedLocation = {
  lat: number
  lon: number
  formattedAddress: string
  street?: string
  city?: string
  state?: string
  zipcode?: string
}

export function OlaAddressPicker({
  initialAddress = "",
  initialLocation = null,
  onConfirm,
}: {
  initialAddress?: string
  initialLocation?: { lat: number; lon: number } | null
  onConfirm: (picked: PickedLocation) => void
}) {
  const [query, setQuery] = useState(initialAddress)
  const [searching, setSearching] = useState(false)
  /** Looking up the address of a clicked spot: confirming now would save bare coordinates as the street. */
  const [locating, setLocating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [results, setResults] = useState<OlaGeocodeResult[]>([])
  /** The town shown because the typed street wasn't found: the next click on the map places that street. */
  const [town, setTown] = useState<OlaGeocodeResult | null>(null)
  const [selected, setSelected] = useState<PickedLocation | null>(
    initialLocation
      ? {
          lat: initialLocation.lat,
          lon: initialLocation.lon,
          formattedAddress: initialAddress,
        }
      : null
  )

  async function handleSearch() {
    const trimmed = query.trim()
    if (trimmed.length < 3) {
      setError("Enter at least 3 characters to search.")
      return
    }
    // "5.1167, 7.3667" copied from another map app: pin that exact spot.
    const point = /^-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?$/.test(trimmed) ? parsePoint(trimmed) : null
    if (point) {
      setTown(null)
      await handleMapClick(point, null)
      return
    }
    setSearching(true)
    setError(null)
    setTown(null)
    try {
      const res = await fetch(`/api/maps/geocode?address=${encodeURIComponent(trimmed)}`)
      const json = (await res.json()) as {
        ok: boolean
        data?: OlaGeocodeResult[]
        error?: { message?: string }
      }
      if (!res.ok || !json.ok) {
        setError(json.error?.message ?? "Address search failed. Try again.")
        setResults([])
      } else {
        const found = json.data ?? []
        setResults(found)
        if (found.length === 0) {
          setError("No matching locations found. Check the address, or click the spot on the map.")
        } else {
          // Pin the best match straight away so the map shows it; other matches stay listed.
          const top = found[0]
          setTown(top.approximate ? top : null)
          setSelected({
            lat: top.lat,
            lon: top.lon,
            formattedAddress: top.approximate ? `${top.street}, ${top.formattedAddress}` : top.formattedAddress,
            street: top.street,
            city: top.city,
            state: top.state,
            zipcode: top.zipcode,
          })
          if (found.length === 1) setResults([])
        }
      }
    } catch {
      setError("Network error while searching addresses.")
    } finally {
      setSearching(false)
    }
  }

  async function handleMapClick(pt: { lat: number; lon: number }, town: OlaGeocodeResult | null) {
    setResults([])
    setError(null)
    if (town) {
      // Keep the street as typed (the map doesn't know it); only the spot changes.
      setSelected({
        lat: pt.lat,
        lon: pt.lon,
        formattedAddress: `${town.street}, ${town.formattedAddress}`,
        street: town.street,
        city: town.city,
        state: town.state,
        zipcode: town.zipcode,
      })
      return
    }
    setSelected({
      lat: pt.lat,
      lon: pt.lon,
      formattedAddress: `${pt.lat.toFixed(5)}, ${pt.lon.toFixed(5)}`,
    })
    setLocating(true)
    try {
      const res = await fetch(
        `/api/maps/reverse-geocode?lat=${encodeURIComponent(pt.lat)}&lng=${encodeURIComponent(pt.lon)}`
      )
      const json = (await res.json()) as { ok: boolean; data?: OlaGeocodeResult[] }
      const top = json.data?.[0]
      if (top) {
        setSelected({
          lat: pt.lat,
          lon: pt.lon,
          formattedAddress: top.formattedAddress,
          street: top.street,
          city: top.city,
          state: top.state,
          zipcode: top.zipcode,
        })
        setQuery(top.formattedAddress)
      }
    } catch {
      // Keep raw coordinates when reverse-geocode is unavailable.
    } finally {
      setLocating(false)
    }
  }

  const markers: OlaMapMarker[] = selected
    ? [
        {
          id: "picked-pin",
          lat: selected.lat,
          lon: selected.lon,
          width: 32,
          height: 32,
          html: `<div style="width:32px;height:32px;border-radius:9999px;background:#6d3aa6;border:2.5px solid white;box-shadow:0 2px 6px rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;color:white;font-weight:700;font-size:12px;">P</div>`,
        },
      ]
    : []

  return (
    <div className="flex flex-col gap-3">
      {/* Not a <form>: this picker opens inside the trip form, and a nested form's submit
          reaches the trip form too (React events bubble through portals), which created
          the trip half-filled. Enter and the button search here only. */}
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return
              e.preventDefault()
              e.stopPropagation()
              void handleSearch()
            }}
            placeholder="Search an address, or paste coordinates (lat, lon)"
            className="pl-9"
          />
        </div>
        <Button
          type="button"
          disabled={searching}
          onClick={(e) => {
            e.stopPropagation()
            void handleSearch()
          }}
        >
          {searching ? <Loader2 className="size-4 animate-spin" /> : "Search"}
        </Button>
      </div>

      {error ? <p className="text-destructive text-xs">{error}</p> : null}

      {town ? (
        <p className="text-warning text-xs" role="status">
          That street isn&apos;t on the map. This is {town.formattedAddress}: click the exact spot and your address is kept as typed.
        </p>
      ) : null}

      {results.length > 0 ? (
        <ul className="bg-card max-h-44 divide-y overflow-y-auto rounded-lg border">
          {results.map((r) => (
            <li key={r.placeId}>
              <button
                type="button"
                onClick={() => {
                  setTown(r.approximate ? r : null)
                  setSelected({
                    lat: r.lat,
                    lon: r.lon,
                    formattedAddress: r.approximate ? `${r.street}, ${r.formattedAddress}` : r.formattedAddress,
                    street: r.street,
                    city: r.city,
                    state: r.state,
                    zipcode: r.zipcode,
                  })
                  if (!r.approximate) setQuery(r.formattedAddress)
                  setResults([])
                }}
                className="hover:bg-accent flex w-full items-start gap-2 px-3 py-2 text-left text-xs transition-colors"
              >
                <MapPin className="text-primary mt-0.5 size-3.5 shrink-0" />
                <span className="line-clamp-2">
                  {r.formattedAddress || r.name}
                  {r.approximate ? " (town)" : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="h-72 overflow-hidden rounded-xl border">
        <OlaMap
          markers={markers}
          fitPoints={selected ? [{ lat: selected.lat, lon: selected.lon }] : []}
          fitKey={selected ? `${selected.lat},${selected.lon}` : "empty"}
          onMapClick={(pt) => void handleMapClick(pt, town)}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted-foreground truncate text-xs">
          {selected
            ? `Selected: ${selected.formattedAddress} (${selected.lat.toFixed(5)}, ${selected.lon.toFixed(5)})`
            : "Search an address or click directly on the map to drop a pin."}
        </p>
        <Button
          type="button"
          disabled={!selected || locating}
          onClick={() => selected && onConfirm(selected)}
        >
          {locating ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
          Confirm Location
        </Button>
      </div>
    </div>
  )
}
