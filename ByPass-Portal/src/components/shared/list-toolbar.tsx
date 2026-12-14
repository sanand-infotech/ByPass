"use client"

import { Search, X } from "lucide-react"

import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

export type ToolbarFilter<T extends string> = {
  value: T
  label: string
  count?: number
  /** Colours the count when it is non-zero. */
  tone?: "default" | "warning" | "destructive"
}

/** Keeps list state in the address bar without a navigation (refresh / share keeps it). */
export function syncUrlParam(key: string, value: string | null) {
  const url = new URL(window.location.href)
  if (value) url.searchParams.set(key, value)
  else url.searchParams.delete(key)
  window.history.replaceState(window.history.state, "", url)
}

/** Status tabs + search box shown at the top of a list card. */
export function ListToolbar<T extends string>({
  label,
  filters,
  value,
  onChange,
  query,
  onQuery,
  placeholder,
}: {
  label: string
  filters: ToolbarFilter<T>[]
  value: T
  onChange: (v: T) => void
  query: string
  onQuery: (q: string) => void
  placeholder: string
}) {
  return (
    <div className="flex flex-col gap-3 border-b p-3 sm:p-4 lg:flex-row lg:items-center lg:justify-between">
      <div role="tablist" aria-label={label} className="flex flex-wrap gap-1.5">
        {filters.map((f) => {
          const active = value === f.value
          const hot = !active && (f.count ?? 0) > 0 && f.tone && f.tone !== "default"
          return (
            <button
              key={f.value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(f.value)}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-all",
                active
                  ? "bg-primary text-primary-foreground border-primary shadow-xs"
                  : "bg-card text-foreground/80 hover:border-primary/40 border-border"
              )}
            >
              {f.label}
              {f.count != null ? (
                <span
                  className={cn(
                    "min-w-5 rounded-full px-1.5 text-[10px] leading-4 tabular-nums",
                    active
                      ? "bg-primary-foreground/20"
                      : hot
                        ? f.tone === "destructive"
                          ? "bg-destructive/14 text-destructive"
                          : "bg-warning/18 text-warning"
                        : "bg-muted text-muted-foreground"
                  )}
                >
                  {f.count}
                </span>
              ) : null}
            </button>
          )
        })}
      </div>
      <div className="relative lg:w-72">
        <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
        <Input
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder={placeholder}
          aria-label={placeholder}
          className="bg-background h-9 rounded-full pr-9 pl-9"
        />
        {query ? (
          <button
            type="button"
            onClick={() => onQuery("")}
            aria-label="Clear search"
            className="text-muted-foreground hover:text-foreground absolute top-1/2 right-3 -translate-y-1/2"
          >
            <X className="size-4" />
          </button>
        ) : null}
      </div>
    </div>
  )
}

/** "Showing X of Y" footer with a clear-filters link. */
export function ListFooter({
  shown,
  total,
  noun,
  filtered,
  onClear,
}: {
  shown: number
  total: number
  noun: string
  filtered: boolean
  onClear: () => void
}) {
  return (
    <div className="text-muted-foreground border-t px-4 py-2.5 text-xs">
      Showing {shown} of {total} {noun}
      {total === 1 ? "" : "s"}
      {filtered ? (
        <button type="button" className="text-primary ml-2 font-medium hover:underline" onClick={onClear}>
          Clear filters
        </button>
      ) : null}
    </div>
  )
}
