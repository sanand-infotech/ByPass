"use client"

import { guarded } from "@/lib/client/guard-action"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Loader2, MapPin, Search, X } from "lucide-react"
import { toast } from "sonner"

import { TimeZoneSelect } from "@/components/shared/time-zone-select"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { saveOrgProfile, searchOrgPlaces } from "@/lib/actions/org-profile"
import { placeLabel, type GeoPlace } from "@/lib/weather/codes"

type Place = { city: string; region: string | null; country: string | null; latitude: number; longitude: number }

export function OrgProfileForm({
  initial,
  profileSupported,
}: {
  initial: { name: string; timeZone: string; place: Place | null }
  profileSupported: boolean
}) {
  const router = useRouter()
  const [name, setName] = useState(initial.name)
  const [timeZone, setTimeZone] = useState(initial.timeZone)
  const [place, setPlace] = useState<Place | null>(initial.place)
  const [query, setQuery] = useState("")
  const [results, setResults] = useState<GeoPlace[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [saving, setSaving] = useState(false)

  async function search() {
    if (query.trim().length < 2) return
    setSearching(true)
    try {
      setResults(await searchOrgPlaces(query))
    } finally {
      setSearching(false)
    }
  }

  function choose(p: GeoPlace) {
    setPlace({ city: p.name, region: p.region, country: p.country, latitude: p.latitude, longitude: p.longitude })
    // A city carries its own zone; take it, the owner can still pick another.
    if (p.timeZone) setTimeZone(p.timeZone)
    setResults(null)
    setQuery("")
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    const res = await guarded(saveOrgProfile)({ name, timeZone, place })
    setSaving(false)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    toast.success("Organization profile saved")
    router.refresh()
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4">
      <div className="grid gap-1.5">
        <Label htmlFor="org-name">Organization name</Label>
        <Input id="org-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} disabled={saving} />
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="org-place">Location</Label>
        {place ? (
          <div className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm">
            <span className="flex min-w-0 items-center gap-2">
              <MapPin className="text-primary size-4 shrink-0" />
              <span className="truncate">{placeLabel(place)}</span>
            </span>
            <Button type="button" variant="ghost" size="sm" onClick={() => setPlace(null)} disabled={saving || !profileSupported}>
              <X className="size-4" />
              Change
            </Button>
          </div>
        ) : (
          <div className="grid gap-2">
            <div className="flex gap-2">
              <Input
                id="org-place"
                value={query}
                placeholder="Search a city, e.g. Columbus"
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault()
                    void search()
                  }
                }}
                disabled={saving || !profileSupported}
              />
              <Button type="button" variant="outline" onClick={() => void search()} disabled={searching || saving || !profileSupported}>
                {searching ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
                Search
              </Button>
            </div>
            {results ? (
              results.length === 0 ? (
                <p className="text-muted-foreground text-xs">No places found. Try the city name only.</p>
              ) : (
                <ul className="divide-y rounded-lg border" aria-label="Places">
                  {results.map((r) => (
                    <li key={`${r.latitude},${r.longitude}`}>
                      <button
                        type="button"
                        onClick={() => choose(r)}
                        className="hover:bg-accent flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm"
                      >
                        <span className="truncate">{placeLabel(r)}</span>
                        {r.timeZone ? <span className="text-muted-foreground shrink-0 text-xs">{r.timeZone}</span> : null}
                      </button>
                    </li>
                  ))}
                </ul>
              )
            ) : null}
          </div>
        )}
        <p className="text-muted-foreground text-xs">
          Used for the clock and weather on Home. Only the city is looked up (Open-Meteo, free and keyless).
        </p>
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="org-tz">Time zone</Label>
        <TimeZoneSelect id="org-tz" value={timeZone} onChange={setTimeZone} disabled={saving} />
        <p className="text-muted-foreground text-xs">
          Trip dates and times, Home&apos;s &quot;today&quot;, reports and pay periods all follow this zone.
        </p>
      </div>

      {!profileSupported ? (
        <p className="bg-warning/10 text-foreground rounded-md border border-warning/30 px-3 py-2 text-xs">
          Location can be saved once the database update for organization profiles is applied. Name and time zone save now.
        </p>
      ) : null}

      <div>
        <Button type="submit" disabled={saving}>
          {saving ? <Loader2 className="size-4 animate-spin" /> : null}
          Save organization
        </Button>
      </div>
    </form>
  )
}
