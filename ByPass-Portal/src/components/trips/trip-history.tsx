"use client"

import { useState } from "react"
import { format } from "date-fns"

import { Button } from "@/components/ui/button"
import type { TripHistory } from "@/lib/data/trip-events"
import { cn } from "@/lib/utils"

const DOT: Record<string, string> = {
  created: "bg-primary",
  progress: "bg-emerald-500",
  cancelled: "bg-rose-500",
  no_show: "bg-rose-500",
  uncancelled: "bg-sky-500",
  will_call_activated: "bg-violet-500",
  billed: "bg-amber-500",
}

/** A trip's history, newest first. Shows the latest few with a "Show all" toggle. */
export function TripHistoryList({ history }: { history: TripHistory | null }) {
  const [all, setAll] = useState(false)
  if (!history) return <p className="text-muted-foreground text-xs">Loading history…</p>
  const shown = all ? history.entries : history.entries.slice(0, 6)
  return (
    <div className="grid gap-3">
      {!history.enabled ? (
        <p className="text-muted-foreground text-xs">Change history is not enabled in this database yet; only the booking and driver progress are shown.</p>
      ) : null}
      <ol className="relative grid gap-3 pl-5">
        <span aria-hidden className="bg-border absolute top-1.5 bottom-1.5 left-[5px] w-px" />
        {shown.map((e) => (
          <li key={e.key} className="relative">
            <span aria-hidden className={cn("ring-card absolute top-1.5 -left-5 size-2.5 rounded-full ring-2", DOT[e.kind] ?? "bg-muted-foreground")} />
            <p className="text-sm font-medium">{e.title}</p>
            <p className="text-muted-foreground text-xs">
              {format(new Date(e.at), "MMM d, yyyy, h:mm a")}
              {e.by ? ` · ${e.by}` : ""}
              {e.source && e.source !== "portal" ? ` · ${e.source === "api" ? "via API" : e.source}` : ""}
            </p>
            {e.changes.length > 0 ? (
              <ul className="mt-1 grid gap-0.5 text-xs">
                {e.changes.map((c, i) => (
                  <li key={i} className="break-words">
                    <span className="text-muted-foreground">{c.label}:</span> <span className="line-through opacity-70">{c.from}</span> → <span className="font-medium">{c.to}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {e.note ? <p className="mt-0.5 text-xs italic">{e.note}</p> : null}
          </li>
        ))}
      </ol>
      {history.entries.length > 6 ? (
        <Button type="button" variant="ghost" size="sm" className="justify-self-start" onClick={() => setAll((v) => !v)}>
          {all ? "Show fewer" : `Show all ${history.entries.length}`}
        </Button>
      ) : null}
    </div>
  )
}
