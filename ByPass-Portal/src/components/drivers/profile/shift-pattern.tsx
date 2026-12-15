"use client"

import { guarded } from "@/lib/client/guard-action"

import { useState, useTransition } from "react"
import { useAppRouter } from "@/hooks/use-app-router"
import { Loader2, Pencil } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { saveShiftPatternAction } from "@/lib/actions/shift-templates"
import { formatShift, shiftForDate, validateShiftDays, weeklyHours, WEEKDAY_LABEL, type ShiftDay } from "@/lib/drivers/shift-templates"

const NONE = "__none__"
// Monday-first, as a work week reads.
const ORDER = [1, 2, 3, 4, 5, 6, 0]

type Row = { on: boolean; start: string; end: string; vehicleId: number | null }

function toRows(days: ShiftDay[]): Row[] {
  return Array.from({ length: 7 }, (_, weekday) => {
    const d = days.find((x) => x.weekday === weekday)
    return d ? { on: true, start: d.start, end: d.end, vehicleId: d.vehicleId } : { on: false, start: "08:00", end: "16:00", vehicleId: null }
  })
}

/** The driver's usual week: read-only list, plus an editor for staff who manage drivers. */
export function ShiftPattern({
  driverId,
  days,
  vehicles,
  canEdit,
  today,
}: {
  driverId: number
  days: ShiftDay[]
  vehicles: { id: number; label: string }[]
  canEdit: boolean
  today: string
}) {
  const vehicleLabel = new Map(vehicles.map((v) => [v.id, v.label]))
  const todayShift = shiftForDate(today, days)
  const todayWeekday = new Date(`${today}T12:00:00Z`).getUTCDay()

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p className="text-muted-foreground">
          {days.length === 0
            ? "No usual shifts set."
            : `${days.length} day${days.length === 1 ? "" : "s"} · ${weeklyHours(days)} h a week`}
          {todayShift ? ` · Today ${formatShift(todayShift)}` : days.length ? " · Off today" : ""}
        </p>
        {canEdit ? <ShiftPatternDialog driverId={driverId} days={days} vehicles={vehicles} /> : null}
      </div>
      {days.length ? (
        <ul className="divide-y rounded-lg border text-sm">
          {ORDER.map((weekday) => {
            const d = days.find((x) => x.weekday === weekday)
            return (
              <li
                key={weekday}
                className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-0.5 px-3 py-2 ${weekday === todayWeekday ? "bg-muted/50" : ""}`}
              >
                <span className="w-24 font-medium">{WEEKDAY_LABEL[weekday]}</span>
                {d ? (
                  <>
                    <span className="tabular-nums">{formatShift(d)}</span>
                    <span className="text-muted-foreground ml-auto text-xs">
                      {d.vehicleId ? vehicleLabel.get(d.vehicleId) ?? `Vehicle #${d.vehicleId}` : "Any vehicle"}
                    </span>
                  </>
                ) : (
                  <span className="text-muted-foreground">Off</span>
                )}
              </li>
            )
          })}
        </ul>
      ) : null}
    </div>
  )
}

function ShiftPatternDialog({
  driverId,
  days,
  vehicles,
}: {
  driverId: number
  days: ShiftDay[]
  vehicles: { id: number; label: string }[]
}) {
  const router = useAppRouter()
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<Row[]>(() => toRows(days))
  const [error, setError] = useState<string | null>(null)
  const [saving, startSaving] = useTransition()

  const set = (weekday: number, patch: Partial<Row>) =>
    setRows((prev) => prev.map((r, i) => (i === weekday ? { ...r, ...patch } : r)))

  const picked: ShiftDay[] = rows.flatMap((r, weekday) => (r.on ? [{ weekday, start: r.start, end: r.end, vehicleId: r.vehicleId }] : []))

  function save() {
    const problem = validateShiftDays(picked)
    if (problem) return setError(problem)
    setError(null)
    startSaving(async () => {
      const r = await guarded(saveShiftPatternAction)(driverId, picked)
      if (!r.ok) return setError(r.error)
      toast.success("Shift pattern saved")
      setOpen(false)
      router.refresh()
    })
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) {
          setRows(toRows(days))
          setError(null)
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" aria-label="Edit shift pattern">
          <Pencil className="size-3" /> Edit
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Usual weekly shifts</DialogTitle>
          <DialogDescription>
            The days and hours this driver normally works. A shift that ends at or before it starts runs past midnight.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          {ORDER.map((weekday) => {
            const r = rows[weekday]
            const name = WEEKDAY_LABEL[weekday]
            return (
              <div key={weekday} className="grid grid-cols-[auto_6rem_1fr] items-center gap-x-3 gap-y-2 sm:grid-cols-[auto_6rem_9rem_9rem_1fr]">
                <Switch checked={r.on} onCheckedChange={(on) => set(weekday, { on })} aria-label={`Works on ${name}`} />
                <span className="text-sm font-medium">{name}</span>
                {r.on ? (
                  <>
                    <div className="col-span-1 flex items-center gap-2 sm:contents">
                      <Input type="time" aria-label={`${name} start`} value={r.start} onChange={(e) => set(weekday, { start: e.target.value })} />
                      <Input type="time" aria-label={`${name} end`} value={r.end} onChange={(e) => set(weekday, { end: e.target.value })} />
                    </div>
                    <div className="col-span-3 sm:col-span-1">
                      <Select
                        value={r.vehicleId ? String(r.vehicleId) : NONE}
                        onValueChange={(v) => set(weekday, { vehicleId: v === NONE ? null : Number(v) })}
                      >
                        <SelectTrigger className="w-full" aria-label={`${name} vehicle`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>Any vehicle</SelectItem>
                          {vehicles.map((v) => (
                            <SelectItem key={v.id} value={String(v.id)}>
                              {v.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </>
                ) : (
                  <span className="text-muted-foreground text-sm sm:col-span-3">Off</span>
                )}
              </div>
            )
          })}
          <p className="text-muted-foreground text-xs">
            {picked.length ? `${weeklyHours(picked)} hours a week` : "No working days selected."}
          </p>
          {error ? (
            <p role="alert" className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm">
              {error}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button type="button" onClick={save} disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : null}
            Save shifts
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
