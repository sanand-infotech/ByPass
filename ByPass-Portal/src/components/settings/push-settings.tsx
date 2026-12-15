"use client"

import { useMemo, useState, useTransition } from "react"
import { Loader2, Send, Smartphone } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { guarded } from "@/lib/client/guard-action"
import { savePushSettingsAction, sendOfficeMessageAction } from "@/lib/actions/push-settings"
import { PUSH_CATEGORIES, type PushCategory } from "@/lib/notifications/push-categories"

const AUDIENCE_LABEL = { driver: "Drivers", passenger: "Passengers", desktop: "Dispatch" } as const

/** Org-wide push controls: which categories are sent, and which ones users may turn off in their app. */
export function PushSettings({
  initial,
  available,
  canEdit,
  pushReady,
}: {
  initial: { disabled: PushCategory[]; locked: PushCategory[] }
  /** False until the push settings migration is applied. */
  available: boolean
  canEdit: boolean
  pushReady: boolean
}) {
  const [disabled, setDisabled] = useState(new Set(initial.disabled))
  const [locked, setLocked] = useState(new Set(initial.locked))
  const [saved, setSaved] = useState(() => key(initial.disabled, initial.locked))
  const [saving, startSaving] = useTransition()
  const dirty = key([...disabled], [...locked]) !== saved
  const editable = canEdit && available

  function toggle(set: Set<PushCategory>, update: (s: Set<PushCategory>) => void, k: PushCategory, on: boolean) {
    const next = new Set(set)
    if (on) next.add(k)
    else next.delete(k)
    update(next)
  }

  function save() {
    startSaving(async () => {
      const r = await guarded(savePushSettingsAction)({ disabled: [...disabled], locked: [...locked] })
      if (!r.ok) return void toast.error(r.error)
      setSaved(key([...disabled], [...locked]))
      toast.success("Push settings saved")
    })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Smartphone className="size-4" /> Push notifications
        </CardTitle>
        <CardDescription>
          Choose which notifications are sent to phones. Turned-off kinds are not sent or saved at all. Users can mute the
          others in their app (they still see them in the app&apos;s inbox), unless you lock them.
        </CardDescription>
        {!pushReady ? (
          <p className="text-sm text-amber-700 dark:text-amber-400">
            Push isn&apos;t set up on the server yet (Firebase service account missing), so nothing is sent.
          </p>
        ) : null}
        {!available ? (
          <p className="text-sm text-amber-700 dark:text-amber-400">
            These settings need the push preferences migration (20261219000100). Until then every kind is sent.
          </p>
        ) : null}
      </CardHeader>
      <CardContent className="grid gap-1">
        <div className="hidden grid-cols-[1fr_6rem_8rem] gap-3 px-2 pb-1 text-xs font-medium text-muted-foreground sm:grid">
          <span>Notification</span>
          <span className="text-center">Send</span>
          <span className="text-center">Users can mute</span>
        </div>
        {PUSH_CATEGORIES.map((c) => {
          const on = !disabled.has(c.key)
          const userFacing = c.audiences.some((a) => a !== "desktop")
          return (
            <div key={c.key} className="grid items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-muted/40 sm:grid-cols-[1fr_6rem_8rem]">
              <div className="grid gap-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium">{c.label}</span>
                  {c.audiences.map((a) => (
                    <Badge key={a} variant="outline" className="text-[11px]">
                      {AUDIENCE_LABEL[a]}
                    </Badge>
                  ))}
                </div>
                <span className="text-xs text-muted-foreground">{c.description}</span>
              </div>
              <div className="flex items-center gap-2 sm:justify-center">
                <Switch
                  checked={on}
                  disabled={!editable}
                  aria-label={`Send ${c.label}`}
                  onCheckedChange={(v) => toggle(disabled, setDisabled, c.key, !v)}
                />
                <span className="text-xs text-muted-foreground sm:hidden">Send</span>
              </div>
              <div className="flex items-center gap-2 sm:justify-center">
                <Switch
                  checked={userFacing && on && !locked.has(c.key)}
                  disabled={!editable || !userFacing || !on}
                  aria-label={`Users can mute ${c.label}`}
                  onCheckedChange={(v) => toggle(locked, setLocked, c.key, !v)}
                />
                <span className="text-xs text-muted-foreground sm:hidden">Users can mute</span>
              </div>
            </div>
          )
        })}
        {canEdit ? (
          <div className="flex justify-end pt-2">
            <Button onClick={save} disabled={!dirty || saving || !available}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              Save push settings
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

function key(disabled: readonly string[], locked: readonly string[]) {
  return `${[...disabled].sort().join(",")}|${[...locked].sort().join(",")}`
}

/** Sends a message from the office to one driver or every active driver. */
export function OfficeMessageForm({
  drivers,
  disabledByAdmin,
  pushReady,
}: {
  drivers: { id: number; name: string }[]
  disabledByAdmin: boolean
  pushReady: boolean
}) {
  const [target, setTarget] = useState<"all_drivers" | "driver">("all_drivers")
  const [driverId, setDriverId] = useState<string>("")
  const [title, setTitle] = useState("")
  const [message, setMessage] = useState("")
  const [sending, startSending] = useTransition()
  const sorted = useMemo(() => [...drivers].sort((a, b) => a.name.localeCompare(b.name)), [drivers])
  const blocked = disabledByAdmin || !pushReady
  const ready = title.trim() && message.trim() && (target === "all_drivers" || driverId)

  function send() {
    startSending(async () => {
      const r = await guarded(sendOfficeMessageAction)({
        target,
        driverId: target === "driver" ? Number(driverId) : undefined,
        title,
        message,
      })
      if (!r.ok) return void toast.error(r.error)
      toast.success(r.message ?? "Message sent")
      setTitle("")
      setMessage("")
    })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Send className="size-4" /> Message drivers
        </CardTitle>
        <CardDescription>
          Sends a push to the driver app and saves it in each driver&apos;s inbox. Drivers who muted office messages only
          see it in the inbox.
        </CardDescription>
        {disabledByAdmin ? (
          <p className="text-sm text-amber-700 dark:text-amber-400">&quot;Messages from the office&quot; is turned off above.</p>
        ) : null}
      </CardHeader>
      <CardContent className="grid gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label>Send to</Label>
            <Select value={target} onValueChange={(v) => setTarget(v as "all_drivers" | "driver")}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all_drivers">All active drivers</SelectItem>
                <SelectItem value="driver">One driver</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {target === "driver" ? (
            <div className="grid gap-1.5">
              <Label>Driver</Label>
              <Select value={driverId} onValueChange={setDriverId}>
                <SelectTrigger>
                  <SelectValue placeholder="Choose a driver" />
                </SelectTrigger>
                <SelectContent>
                  {sorted.map((d) => (
                    <SelectItem key={d.id} value={String(d.id)}>
                      {d.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="office-message-title">Title</Label>
          <Input id="office-message-title" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="Road closure on MG Road" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="office-message-body">Message</Label>
          <Textarea
            id="office-message-body"
            rows={3}
            value={message}
            maxLength={500}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Use FC Road for pickups in the city centre until 4 PM."
          />
          <span className="text-right text-xs text-muted-foreground">{message.length}/500</span>
        </div>
        <div className="flex justify-end">
          <Button onClick={send} disabled={!ready || sending || blocked}>
            {sending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
            Send message
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
