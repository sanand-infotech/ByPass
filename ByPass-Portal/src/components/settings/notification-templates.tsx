"use client"

import { guarded } from "@/lib/client/guard-action"

import { useMemo, useRef, useState, useTransition } from "react"
import { Loader2, Mail, MessageSquare, RotateCcw } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { saveNotificationTemplateAction } from "@/lib/actions/notifications-templates"
import type { TemplateState } from "@/lib/data/notifications"
import {
  DEFAULT_TEMPLATES,
  NOTIFICATION_EVENTS,
  renderTemplate,
  SAMPLE_VARIABLES,
  smsSegments,
  TEMPLATE_VARIABLES,
  unknownVariables,
  type NotificationChannel,
  type NotificationEvent,
} from "@/lib/notifications/templates"
import { cn } from "@/lib/utils"

function TemplateEditor({ initial, canEdit }: { initial: TemplateState; canEdit: boolean }) {
  const [subject, setSubject] = useState(initial.subject ?? "")
  const [body, setBody] = useState(initial.body)
  const [enabled, setEnabled] = useState(initial.enabled)
  const [saving, startSaving] = useTransition()
  const bodyRef = useRef<HTMLTextAreaElement>(null)
  const sms = initial.channel === "sms"
  const preview = renderTemplate(body, SAMPLE_VARIABLES)
  const seg = sms ? smsSegments(preview) : null
  const unknown = unknownVariables(`${subject} ${body}`)

  function insert(name: string) {
    const el = bodyRef.current
    const token = `{{${name}}}`
    if (!el) return setBody((b) => b + token)
    const start = el.selectionStart ?? body.length
    const end = el.selectionEnd ?? body.length
    const next = body.slice(0, start) + token + body.slice(end)
    setBody(next)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(start + token.length, start + token.length)
    })
  }

  function save() {
    startSaving(async () => {
      const r = await guarded(saveNotificationTemplateAction)({ event: initial.event, channel: initial.channel, subject: sms ? null : subject, body, enabled })
      if (!r.ok) toast.error(r.error)
      else toast.success("Template saved")
    })
  }

  const d = DEFAULT_TEMPLATES[initial.event][initial.channel]
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <div className="grid content-start gap-3">
        {!sms ? (
          <div className="grid gap-1.5">
            <Label htmlFor={`${initial.event}-${initial.channel}-subject`}>Subject</Label>
            <Input id={`${initial.event}-${initial.channel}-subject`} value={subject} onChange={(e) => setSubject(e.target.value)} disabled={!canEdit} />
          </div>
        ) : null}
        <div className="grid gap-1.5">
          <Label htmlFor={`${initial.event}-${initial.channel}-body`}>Message</Label>
          <Textarea
            id={`${initial.event}-${initial.channel}-body`}
            ref={bodyRef}
            rows={sms ? 3 : 7}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            disabled={!canEdit}
          />
        </div>
        {canEdit ? (
          <div className="flex flex-wrap gap-1">
            {TEMPLATE_VARIABLES.map((v) => (
              <button
                key={v.name}
                type="button"
                title={`Insert ${v.label.toLowerCase()}`}
                onClick={() => insert(v.name)}
                className="bg-muted hover:bg-muted/70 rounded-md px-1.5 py-0.5 font-mono text-[11px]"
              >
                {`{{${v.name}}}`}
              </button>
            ))}
          </div>
        ) : null}
        {unknown.length ? <p className="text-destructive text-xs">Unknown: {unknown.map((u) => `{{${u}}}`).join(", ")}</p> : null}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={enabled} onCheckedChange={setEnabled} disabled={!canEdit} />
            Send this {sms ? "text" : "email"} when sending is on
          </label>
          {canEdit ? (
            <div className="flex gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSubject(d.subject ?? "")
                  setBody(d.body)
                }}
              >
                <RotateCcw className="size-3.5" /> Default
              </Button>
              <Button type="button" size="sm" onClick={save} disabled={saving || unknown.length > 0}>
                {saving ? <Loader2 className="size-3.5 animate-spin" /> : null}
                Save
              </Button>
            </div>
          ) : null}
        </div>
      </div>
      <div className="bg-muted/40 grid content-start gap-2 rounded-xl border p-3">
        <p className="text-muted-foreground text-[11px] font-semibold tracking-wide uppercase">Preview with sample details</p>
        {!sms ? <p className="text-sm font-semibold">{renderTemplate(subject, SAMPLE_VARIABLES)}</p> : null}
        <p className={cn("text-sm whitespace-pre-wrap", sms && "bg-card w-fit max-w-full rounded-2xl rounded-bl-sm border px-3 py-2")}>{preview}</p>
        {seg ? (
          <p className="text-muted-foreground text-xs">
            {seg.characters} characters · {seg.segments} text message{seg.segments === 1 ? "" : "s"}
            {seg.unicode ? " (special characters make each message shorter)" : ""}
          </p>
        ) : null}
      </div>
    </div>
  )
}

/** All passenger notification templates, one card per event with SMS and email tabs. */
export function NotificationTemplates({ templates, canEdit, enabled }: { templates: TemplateState[]; canEdit: boolean; enabled: boolean }) {
  const [channel, setChannel] = useState<Record<NotificationEvent, NotificationChannel>>(
    () => Object.fromEntries(NOTIFICATION_EVENTS.map((e) => [e.event, "sms"])) as Record<NotificationEvent, NotificationChannel>
  )
  const byKey = useMemo(() => new Map(templates.map((t) => [`${t.event}:${t.channel}`, t])), [templates])

  return (
    <div className="grid gap-5">
      <div className="border-warning/40 bg-warning/10 rounded-xl border p-3 text-sm">
        <p className="font-medium">Sending is off</p>
        <p className="text-muted-foreground">
          No text-message provider is connected and passenger emails aren&apos;t sent yet, so nothing goes out. Templates you save here are used once sending is
          switched on. You can already share a tracking link from any trip.
        </p>
      </div>
      {!enabled ? <p className="text-muted-foreground text-sm">Notification templates aren&apos;t enabled in this database yet; the defaults are shown.</p> : null}
      {NOTIFICATION_EVENTS.map((e) => {
        const ch = channel[e.event]
        const t = byKey.get(`${e.event}:${ch}`)!
        return (
          <Card key={e.event}>
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
              <div>
                <CardTitle className="flex items-center gap-2">
                  {e.label}
                  {(["sms", "email"] as const).some((c) => byKey.get(`${e.event}:${c}`)?.enabled) ? <Badge variant="soft">On</Badge> : null}
                </CardTitle>
                <CardDescription>{e.when}</CardDescription>
              </div>
              <div role="tablist" aria-label={`${e.label} channel`} className="bg-muted inline-flex rounded-lg p-0.5">
                {(["sms", "email"] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    role="tab"
                    aria-selected={ch === c}
                    onClick={() => setChannel((p) => ({ ...p, [e.event]: c }))}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold",
                      ch === c ? "bg-card shadow-xs" : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {c === "sms" ? <MessageSquare className="size-3.5" /> : <Mail className="size-3.5" />}
                    {c === "sms" ? "Text" : "Email"}
                  </button>
                ))}
              </div>
            </CardHeader>
            <CardContent>
              <TemplateEditor key={`${e.event}:${ch}`} initial={t} canEdit={canEdit && enabled} />
            </CardContent>
          </Card>
        )
      })}
    </div>
  )
}
