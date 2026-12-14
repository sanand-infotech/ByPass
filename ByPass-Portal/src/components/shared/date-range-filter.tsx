"use client"

import { useState } from "react"
import { usePathname, useSearchParams } from "next/navigation"
import { useAppRouter } from "@/hooks/use-app-router"
import { CalendarRange, ChevronLeft, ChevronRight, Loader2 } from "lucide-react"
import { format, parseISO } from "date-fns"
import type { DateRange as DayPickerRange } from "react-day-picker"

import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import {
  DEFAULT_PRESETS,
  formatRange,
  isIsoDate,
  RANGE_PRESET_LABEL,
  shiftRange,
  type RangePreset,
} from "@/lib/dates/range"
import { cn } from "@/lib/utils"
import { useShortcut } from "@/hooks/use-shortcut"

type Preset = Exclude<RangePreset, "custom">

/**
 * Today / Last 7 days / Last 30 days / This year presets plus a custom
 * from–to range, kept in the URL (?range= or ?from=&to=) so every list page
 * filters the same way and links can point straight at a period. Other query
 * params (status, search, driver…) are preserved; paging resets.
 */
export function DateRangeFilter({
  from,
  to,
  preset,
  presets = DEFAULT_PRESETS,
  className,
}: {
  from: string
  to: string
  preset: RangePreset
  presets?: Preset[]
  className?: string
}) {
  const router = useAppRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState({ from, to })
  // Which control started the load, so only that one shows a spinner.
  const [target, setTarget] = useState<string | null>(null)
  const loading = (key: string) => router.isPending && target === key

  function navigate(mutate: (p: URLSearchParams) => void, key: string) {
    setTarget(key)
    const params = new URLSearchParams(searchParams.toString())
    for (const k of ["range", "from", "to", "date", "page"]) params.delete(k)
    mutate(params)
    const qs = params.toString()
    router.push(qs ? `${pathname}?${qs}` : pathname)
  }

  const choosePreset = (p: Preset) => navigate((params) => params.set("range", p), p)
  const chooseRange = (f: string, t: string, key = "custom") =>
    navigate((params) => {
      params.set("from", f <= t ? f : t)
      params.set("to", f <= t ? t : f)
    }, key)
  const step = (dir: -1 | 1) => {
    const next = shiftRange(from, to, dir)
    chooseRange(next.from, next.to, dir < 0 ? "prev" : "next")
  }

  useShortcut("date", () => {
    setDraft({ from, to })
    setOpen(true)
  })
  useShortcut("prev-period", () => step(-1))
  useShortcut("next-period", () => step(1))
  useShortcut("today", () => {
    if (!presets.includes("today")) return false
    choosePreset("today")
  })

  const selected: DayPickerRange = { from: parseISO(draft.from), to: parseISO(draft.to) }
  const draftValid = isIsoDate(draft.from) && isIsoDate(draft.to)

  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      <div
        role="group"
        aria-label="Date range"
        className="surface-elevated border-border/80 bg-card inline-flex max-w-full items-center overflow-x-auto rounded-xl border p-0.5"
      >
        {presets.map((p) => (
          <Button
            key={p}
            type="button"
            variant="ghost"
            size="sm"
            aria-pressed={preset === p}
            aria-busy={loading(p) || undefined}
            onClick={() => choosePreset(p)}
            className={cn(
              "shrink-0 gap-1.5 rounded-lg px-3",
              (preset === p || loading(p)) && "bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground"
            )}
          >
            {loading(p) ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : null}
            {RANGE_PRESET_LABEL[p]}
          </Button>
        ))}
      </div>

      <div className="surface-elevated border-border/80 bg-card inline-flex items-center rounded-xl border p-0.5">
        <Button type="button" variant="ghost" size="icon-sm" className="rounded-lg" onClick={() => step(-1)} aria-label="Previous period">
          {loading("prev") ? <Loader2 className="size-4 animate-spin" /> : <ChevronLeft className="size-4" />}
        </Button>

        <Popover
          open={open}
          onOpenChange={(next) => {
            setOpen(next)
            if (next) setDraft({ from, to })
          }}
        >
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className={cn(
                "min-w-40 justify-center gap-2 rounded-lg px-3 font-semibold",
                preset === "custom" && "text-primary"
              )}
              aria-label={`Choose dates, currently ${formatRange(from, to)}`}
            >
              {loading("custom") ? <Loader2 className="text-primary size-3.5 animate-spin" /> : <CalendarRange className="text-primary size-3.5" />}
              <span className="whitespace-nowrap">{formatRange(from, to)}</span>
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0" align="center">
            <div className="flex flex-col">
              <Calendar
                mode="range"
                numberOfMonths={2}
                defaultMonth={parseISO(draft.from)}
                selected={selected}
                onSelect={(r) => {
                  if (!r?.from) return
                  setDraft({
                    from: format(r.from, "yyyy-MM-dd"),
                    to: format(r.to ?? r.from, "yyyy-MM-dd"),
                  })
                }}
                className="[&_.rdp-months]:flex-col sm:[&_.rdp-months]:flex-row"
              />
              <div className="flex flex-wrap items-end gap-3 border-t p-3">
                <div className="grid gap-1">
                  <Label htmlFor="range-from" className="text-xs">From</Label>
                  <Input
                    id="range-from"
                    type="date"
                    value={draft.from}
                    onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))}
                    className="h-8 w-36"
                  />
                </div>
                <div className="grid gap-1">
                  <Label htmlFor="range-to" className="text-xs">To</Label>
                  <Input
                    id="range-to"
                    type="date"
                    value={draft.to}
                    onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))}
                    className="h-8 w-36"
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  className="ml-auto"
                  disabled={!draftValid}
                  onClick={() => {
                    setOpen(false)
                    chooseRange(draft.from, draft.to)
                  }}
                >
                  Apply
                </Button>
              </div>
            </div>
          </PopoverContent>
        </Popover>

        <Button type="button" variant="ghost" size="icon-sm" className="rounded-lg" onClick={() => step(1)} aria-label="Next period">
          {loading("next") ? <Loader2 className="size-4 animate-spin" /> : <ChevronRight className="size-4" />}
        </Button>
      </div>
    </div>
  )
}
