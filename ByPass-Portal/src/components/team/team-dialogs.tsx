"use client"

import { guarded } from "@/lib/client/guard-action"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Check, Copy, Eye, EyeOff, Loader2, Lock, PencilLine } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { createDesktopUser, resetTeamMemberTwoStep, updateDesktopUser } from "@/lib/actions/desktop-users"
import {
  ACCESS_PRESETS,
  FEATURES,
  LEVEL_HINT,
  LEVEL_LABEL,
  presetForAccess,
  type AccessLevel,
  type AccessMap,
  type FeatureId,
} from "@/lib/auth/access"
import type { DesktopUserItem } from "@/lib/data/desktop-users"
import { cn } from "@/lib/utils"

const LEVELS: AccessLevel[] = ["none", "view", "edit"]
const LEVEL_ICON = { none: EyeOff, view: Eye, edit: PencilLine } as const

const DEFAULT_ACCESS: AccessMap = ACCESS_PRESETS.find((p) => p.id === "dispatcher")!.access

/** Segmented No access / View only / Full access control for one feature. */
function LevelPicker({
  feature,
  value,
  onChange,
  disabled,
}: {
  feature: (typeof FEATURES)[number]
  value: AccessLevel
  onChange: (level: AccessLevel) => void
  disabled?: boolean
}) {
  const maxRank = LEVELS.indexOf(feature.maxForStaff)
  return (
    <div
      role="radiogroup"
      aria-label={`${feature.label} access`}
      className="bg-muted/60 inline-flex shrink-0 rounded-lg border p-0.5"
    >
      {LEVELS.map((level, i) => {
        const Icon = LEVEL_ICON[level]
        const locked = i > maxRank
        const active = value === level
        return (
          <button
            key={level}
            type="button"
            role="radio"
            aria-checked={active}
            title={locked ? "Only the owner can change driver pay" : LEVEL_HINT[level]}
            disabled={disabled || locked}
            onClick={() => onChange(level)}
            className={cn(
              "flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap transition-colors",
              active
                ? level === "edit"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : level === "view"
                    ? "bg-background text-foreground shadow-xs"
                    : "bg-background text-muted-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
              (disabled || locked) && "cursor-not-allowed opacity-50 hover:text-muted-foreground"
            )}
          >
            {locked ? <Lock className="size-3" /> : <Icon className="size-3" />}
            {LEVEL_LABEL[level]}
          </button>
        )
      })}
    </div>
  )
}

/** Role presets plus one level picker per feature. */
export function AccessEditor({
  access,
  onChange,
  disabled,
}: {
  access: AccessMap
  onChange: (next: AccessMap) => void
  disabled?: boolean
}) {
  const current = presetForAccess(access)
  const set = (id: FeatureId, level: AccessLevel) => onChange({ ...access, [id]: level })
  return (
    <div className="grid gap-3">
      <div className="grid gap-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
          <Label>Role</Label>
          <span className="text-muted-foreground text-xs">
            {current ? current.description : "Custom: levels set feature by feature"}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Role presets">
          {ACCESS_PRESETS.map((p) => (
            <Button
              key={p.id}
              type="button"
              size="sm"
              variant={current?.id === p.id ? "default" : "outline"}
              aria-pressed={current?.id === p.id}
              disabled={disabled}
              onClick={() => onChange({ ...p.access })}
            >
              {p.label}
            </Button>
          ))}
        </div>
      </div>

      <div className="grid gap-1.5">
        <Label>Access by feature</Label>
        <div className="divide-y rounded-lg border">
          {FEATURES.map((f) => (
            <div key={f.id} className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-sm font-medium">{f.label}</p>
                <p className="text-muted-foreground text-xs">{f.description}</p>
              </div>
              <LevelPicker feature={f} value={access[f.id]} onChange={(l) => set(f.id, l)} disabled={disabled} />
            </div>
          ))}
        </div>
        <p className="text-muted-foreground text-xs">
          <strong>No access</strong> hides the feature from their menu and search. <strong>View only</strong> shows it
          without any buttons that change things. <strong>Full access</strong> lets them add, edit and remove.
        </p>
      </div>
    </div>
  )
}

export function TeamMemberAddDialog({ trigger }: { trigger: React.ReactNode }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [credentials, setCredentials] = useState<{
    email: string
    password: string
    mustChangePassword: boolean
  } | null>(null)
  const [copied, setCopied] = useState(false)

  const [firstName, setFirstName] = useState("")
  const [lastName, setLastName] = useState("")
  const [email, setEmail] = useState("")
  const [mobile, setMobile] = useState("")
  const [clientCode, setClientCode] = useState("")
  const [comment, setComment] = useState("")
  const [access, setAccess] = useState<AccessMap>({ ...DEFAULT_ACCESS })

  function reset() {
    setFirstName("")
    setLastName("")
    setEmail("")
    setMobile("")
    setClientCode("")
    setComment("")
    setAccess({ ...DEFAULT_ACCESS })
    setError(null)
    setCredentials(null)
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitting(true)
    setError(null)
    const res = await guarded(createDesktopUser)({ firstName, lastName, email, mobile, clientCode, comment, access })
    setSubmitting(false)
    if (!res.ok) {
      setError(res.error)
      return
    }
    setCredentials({ email: res.email, password: res.password, mustChangePassword: res.mustChangePassword })
    router.refresh()
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) reset()
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        {credentials ? (
          <>
            <DialogHeader>
              <DialogTitle>Team member added</DialogTitle>
              <DialogDescription>
                Share these sign-in details with them. The password won&apos;t be shown again.
                {credentials.mustChangePassword
                  ? " It's temporary: the first time they sign in, they'll be asked to choose their own."
                  : null}
              </DialogDescription>
            </DialogHeader>
            <div className="bg-muted grid gap-3 rounded-lg border p-4">
              <div>
                <p className="text-muted-foreground text-xs">Email</p>
                <p className="font-mono text-sm">{credentials.email}</p>
              </div>
              {credentials.password ? (
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-muted-foreground text-xs">Temporary password</p>
                    <p className="truncate font-mono text-sm">{credentials.password}</p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Copy password"
                    onClick={() => {
                      navigator.clipboard.writeText(credentials.password)
                      setCopied(true)
                      setTimeout(() => setCopied(false), 1500)
                    }}
                  >
                    {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                  </Button>
                </div>
              ) : null}
            </div>
            <DialogFooter>
              <Button onClick={() => setOpen(false)}>Done</Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Add team member</DialogTitle>
              <DialogDescription>
                Create a console login and choose what they can see and change.
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={onSubmit} className="grid gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="tm-first">First name *</Label>
                  <Input id="tm-first" value={firstName} onChange={(e) => setFirstName(e.target.value)} required disabled={submitting} />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="tm-last">Last name *</Label>
                  <Input id="tm-last" value={lastName} onChange={(e) => setLastName(e.target.value)} required disabled={submitting} />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="tm-email">Email *</Label>
                  <Input id="tm-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required disabled={submitting} />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="tm-mobile">Mobile</Label>
                  <Input id="tm-mobile" value={mobile} onChange={(e) => setMobile(e.target.value)} disabled={submitting} />
                </div>
              </div>

              <AccessEditor access={access} onChange={setAccess} disabled={submitting} />

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="tm-code">Client code</Label>
                  <Input id="tm-code" value={clientCode} onChange={(e) => setClientCode(e.target.value)} disabled={submitting} />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="tm-comment">Note</Label>
                  <Textarea id="tm-comment" rows={1} value={comment} onChange={(e) => setComment(e.target.value)} disabled={submitting} />
                </div>
              </div>

              {error ? (
                <p className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm">{error}</p>
              ) : null}

              <DialogFooter>
                <Button type="submit" disabled={submitting}>
                  {submitting ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      Creating…
                    </>
                  ) : (
                    "Add team member"
                  )}
                </Button>
              </DialogFooter>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

export function TeamMemberEditDialog({
  user,
  trigger,
  twoStepOn,
}: {
  user: DesktopUserItem
  trigger: React.ReactNode
  /** Whether they use two-step sign-in; undefined when it couldn't be checked. */
  twoStepOn?: boolean
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [clientCode, setClientCode] = useState(user.clientCode ?? "")
  const [comment, setComment] = useState(user.comment ?? "")
  const [isActive, setIsActive] = useState(user.isActive)
  const [access, setAccess] = useState<AccessMap>({ ...user.access })

  function syncFromProps() {
    setClientCode(user.clientCode ?? "")
    setComment(user.comment ?? "")
    setIsActive(user.isActive)
    setAccess({ ...user.access })
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    const res = await guarded(updateDesktopUser)({ id: user.id, uuid: user.uuid, clientCode, comment, isActive, access })
    setSaving(false)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    toast.success(`Access saved for ${user.name}`)
    setOpen(false)
    router.refresh()
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) syncFromProps()
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Access · {user.name}</DialogTitle>
          <DialogDescription>{user.email ?? "Team member"}</DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="grid gap-4">
          <div className="flex items-center justify-between rounded-lg border px-3 py-2.5">
            <div>
              <Label htmlFor={`active-${user.id}`} className="text-sm font-medium">
                Can sign in
              </Label>
              <p className="text-muted-foreground text-xs">Turn off to block their login without deleting them.</p>
            </div>
            <Switch id={`active-${user.id}`} checked={isActive} onCheckedChange={setIsActive} disabled={saving} />
          </div>

          <AccessEditor access={access} onChange={setAccess} disabled={saving} />

          {twoStepOn ? <TwoStepReset user={user} disabled={saving} /> : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor={`code-${user.id}`}>Client code</Label>
              <Input id={`code-${user.id}`} value={clientCode} onChange={(e) => setClientCode(e.target.value)} disabled={saving} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={`comment-${user.id}`}>Note</Label>
              <Textarea id={`comment-${user.id}`} rows={1} value={comment} onChange={(e) => setComment(e.target.value)} disabled={saving} />
            </div>
          </div>

          <DialogFooter>
            <Button type="submit" disabled={saving}>
              {saving ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Saving…
                </>
              ) : (
                "Save access"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Lost or replaced phone: removes the member's authenticator so they can sign in and set it up again. */
function TwoStepReset({ user, disabled }: { user: DesktopUserItem; disabled: boolean }) {
  const router = useRouter()
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)

  async function reset() {
    setBusy(true)
    const res = await guarded(resetTeamMemberTwoStep)({ uuid: user.uuid })
    setBusy(false)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    toast.success(`Two-step sign-in reset for ${user.name}`)
    setConfirming(false)
    router.refresh()
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2.5">
      <div>
        <p className="text-sm font-medium">Two-step sign-in is on</p>
        <p className="text-muted-foreground text-xs">Lost their phone? Reset it, and they can set it up again after signing in.</p>
      </div>
      {confirming ? (
        <div className="flex items-center gap-2">
          <Button type="button" variant="destructive" size="sm" onClick={reset} disabled={busy || disabled}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : "Reset"}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setConfirming(false)} disabled={busy}>
            Cancel
          </Button>
        </div>
      ) : (
        <Button type="button" variant="outline" size="sm" onClick={() => setConfirming(true)} disabled={disabled}>
          Reset two-step sign-in
        </Button>
      )}
    </div>
  )
}
