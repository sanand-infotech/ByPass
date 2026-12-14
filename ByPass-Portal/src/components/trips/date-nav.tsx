"use client"

import { useSearchParams } from "next/navigation"
import { useAppRouter } from "@/hooks/use-app-router"
import { CalendarDays, ChevronLeft, ChevronRight, Loader2 } from "lucide-react"
import { format, parseISO } from "date-fns"

import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

function toDateStr(d: Date) {
  return format(d, "yyyy-MM-dd")
}

export function DateNav({ date, basePath }: { date: string; basePath: string }) {
  const router = useAppRouter()
  const searchParams = useSearchParams()
  const current = parseISO(date)

  function go(next: Date) {
    const params = new URLSearchParams(searchParams.toString())
    params.set("date", toDateStr(next))
    params.delete("page")
    router.push(`${basePath}?${params.toString()}`)
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="surface-elevated border-border/80 bg-card inline-flex items-center rounded-xl border p-0.5">
        <Button
          variant="ghost"
          size="icon-sm"
          className="rounded-lg"
          onClick={() => go(new Date(current.getTime() - 86400000))}
          aria-label="Previous day"
        >
          <ChevronLeft className="size-4" />
        </Button>

        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="min-w-44 justify-center gap-2 rounded-lg px-3 font-semibold"
            >
              {router.isPending ? <Loader2 className="text-primary size-3.5 animate-spin" /> : <CalendarDays className="text-primary size-3.5" />}
              <span>{format(current, "EEE, MMM d, yyyy")}</span>
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0" align="center">
            <Calendar
              mode="single"
              selected={current}
              onSelect={(d) => d && go(d)}
              autoFocus
            />
          </PopoverContent>
        </Popover>

        <Button
          variant="ghost"
          size="icon-sm"
          className="rounded-lg"
          onClick={() => go(new Date(current.getTime() + 86400000))}
          aria-label="Next day"
        >
          <ChevronRight className="size-4" />
        </Button>
      </div>

      <Button
        variant="outline"
        size="sm"
        className="rounded-xl"
        onClick={() => go(new Date())}
      >
        Today
      </Button>
    </div>
  )
}
