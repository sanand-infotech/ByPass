"use client"

import { useMemo, useState } from "react"
import { Check, ChevronsUpDown, Globe2, LocateFixed } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { filterTimeZones, formatOffset, placeFromZone, timeZoneOptions, zoneOffsetMinutes } from "@/lib/dates/time-zones"
import { cn } from "@/lib/utils"

/**
 * Searchable picker over every IANA time zone in the world, grouped by region and labelled with today's
 * UTC offset. Search by city ("Chicago"), zone id ("Asia/Kolkata") or offset ("+05:30", "utc-5").
 */
export function TimeZoneSelect({
  id,
  value,
  onChange,
  disabled,
  className,
}: {
  id?: string
  value: string
  onChange: (zone: string) => void
  disabled?: boolean
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const options = useMemo(() => timeZoneOptions(), [])
  const filtered = useMemo(() => filterTimeZones(options, query), [options, query])
  const groups = useMemo(() => {
    const byRegion = new Map<string, typeof filtered>()
    for (const o of filtered) {
      const list = byRegion.get(o.region) ?? []
      list.push(o)
      byRegion.set(o.region, list)
    }
    return [...byRegion.entries()].sort(([a], [b]) => a.localeCompare(b))
  }, [filtered])

  const label = value ? `${placeFromZone(value)} (${formatOffset(zoneOffsetMinutes(value))})` : "Choose a time zone"

  function pick(zone: string) {
    onChange(zone)
    setOpen(false)
    setQuery("")
  }

  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            disabled={disabled}
            className="min-w-0 flex-1 justify-between font-normal sm:min-w-72"
          >
            <span className="flex min-w-0 items-center gap-2">
              <Globe2 className="text-muted-foreground size-4 shrink-0" />
              <span className="truncate">{label}</span>
              {value ? <span className="text-muted-foreground hidden truncate text-xs md:inline">{value}</span> : null}
            </span>
            <ChevronsUpDown className="text-muted-foreground size-4 shrink-0" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-(--radix-popover-trigger-width) min-w-80 p-0" align="start">
          <Command shouldFilter={false}>
            <CommandInput value={query} onValueChange={setQuery} placeholder="Search city, zone or offset (e.g. +05:30)" />
            <CommandList className="max-h-80">
              <CommandEmpty>No time zone matches “{query}”.</CommandEmpty>
              {groups.map(([region, zones]) => (
                <CommandGroup key={region} heading={region}>
                  {zones.map((z) => (
                    <CommandItem key={z.id} value={z.id} onSelect={() => pick(z.id)} className="gap-2">
                      <Check className={cn("size-4 shrink-0", value === z.id ? "opacity-100" : "opacity-0")} />
                      <span className="min-w-0 flex-1 truncate">{z.place}</span>
                      <span className="text-muted-foreground shrink-0 font-mono text-xs tabular-nums">{z.offsetLabel}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={disabled}
        onClick={() => {
          const local = Intl.DateTimeFormat().resolvedOptions().timeZone
          if (local) onChange(options.find((o) => o.id === local)?.id ?? local)
        }}
        title="Use the time zone this computer is set to"
      >
        <LocateFixed className="size-4" />
        Use this computer&apos;s
      </Button>
    </div>
  )
}
