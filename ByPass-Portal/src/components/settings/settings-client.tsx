"use client"

import { guarded } from "@/lib/client/guard-action"

import { useState, useSyncExternalStore, useTransition } from "react"
import { useAppRouter } from "@/hooks/use-app-router"
import { Check, KeyRound, Loader2, LogOut, Monitor, Moon, Save, Sun } from "lucide-react"
import { useTheme } from "next-themes"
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
import { changeMyPassword, updateMyProfile } from "@/lib/actions/account"
import { signOut } from "@/lib/auth/actions"

const noopSubscribe = () => () => {}

const THEMES = [
  {
    value: "light",
    label: "Light",
    icon: Sun,
    hint: "Cool, low-glare",
    swatch: { bg: "oklch(0.968 0.006 250)", card: "oklch(0.992 0.0035 250)", side: "oklch(0.235 0.042 264)", accent: "oklch(0.52 0.2 264)" },
  },
  {
    value: "dark",
    label: "Dark",
    icon: Moon,
    hint: "Easy on the eyes at night",
    swatch: { bg: "oklch(0.165 0.012 262)", card: "oklch(0.2 0.014 262)", side: "oklch(0.14 0.012 262)", accent: "oklch(0.72 0.15 264)" },
  },
  {
    value: "system",
    label: "System",
    icon: Monitor,
    hint: "Follow this device",
    swatch: null,
  },
] as const

function Swatch({ s }: { s: { bg: string; card: string; side: string; accent: string } }) {
  return (
    <span className="flex h-16 w-full overflow-hidden rounded-lg border" style={{ background: s.bg }} aria-hidden>
      <span className="h-full w-5" style={{ background: s.side }} />
      <span className="flex flex-1 flex-col gap-1 p-1.5">
        <span className="h-2 w-10 rounded-full" style={{ background: s.accent }} />
        <span className="flex-1 rounded-md" style={{ background: s.card }} />
      </span>
    </span>
  )
}

/** Light / Dark / System picker with a small preview of each palette. */
export function ThemePicker() {
  const { theme, setTheme } = useTheme()
  const mounted = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false
  )
  const current = mounted ? (theme ?? "system") : null

  return (
    <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-3">
      {THEMES.map((t) => {
        const active = current === t.value
        return (
          <button
            key={t.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => setTheme(t.value)}
            className={`group bg-card hover:border-primary/40 flex flex-col gap-2 rounded-xl border p-2.5 text-left transition-all ${
              active ? "border-primary ring-primary/20 ring-2" : ""
            }`}
          >
            {t.swatch ? (
              <Swatch s={t.swatch} />
            ) : (
              <span className="flex h-16 w-full overflow-hidden rounded-lg border" aria-hidden>
                <span className="flex-1">
                  <Swatch s={THEMES[0].swatch} />
                </span>
                <span className="flex-1">
                  <Swatch s={THEMES[1].swatch} />
                </span>
              </span>
            )}
            <span className="flex items-center gap-1.5 text-sm font-semibold">
              <t.icon className="size-3.5" aria-hidden /> {t.label}
              {active ? <Check className="text-primary ml-auto size-4" aria-hidden /> : null}
            </span>
            <span className="text-muted-foreground -mt-1.5 text-xs">{t.hint}</span>
          </button>
        )
      })}
    </div>
  )
}

/** Edit your own name, phone and address. */
export function ProfileForm({
  initial,
}: {
  initial: { name: string; mobile: string; street: string; city: string; state: string; zipcode: string }
}) {
  const router = useAppRouter()
  const [values, setValues] = useState(initial)
  const [saving, startSaving] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const dirty = JSON.stringify(values) !== JSON.stringify(initial)

  function field(key: keyof typeof values, label: string, props: React.ComponentProps<typeof Input> = {}) {
    return (
      <div className="grid gap-1.5">
        <Label htmlFor={`profile-${key}`}>{label}</Label>
        <Input
          id={`profile-${key}`}
          value={values[key]}
          onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
          disabled={saving}
          {...props}
        />
      </div>
    )
  }

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        startSaving(async () => {
          const result = await guarded(updateMyProfile)(values)
          if (!result.ok) {
            setError(result.error)
            return
          }
          toast.success("Profile saved")
          router.refresh()
        })
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {field("name", "Full name", { required: true, autoComplete: "name" })}
        {field("mobile", "Mobile", { type: "tel", autoComplete: "tel", placeholder: "+1 555 000 0000" })}
      </div>
      <div className="grid gap-4 sm:grid-cols-[2fr_1fr_6rem_7rem]">
        {field("street", "Street", { autoComplete: "street-address" })}
        {field("city", "City", { autoComplete: "address-level2" })}
        {field("state", "State", { autoComplete: "address-level1" })}
        {field("zipcode", "ZIP", { autoComplete: "postal-code" })}
      </div>
      {error ? <p role="alert" className="bg-destructive/10 text-destructive rounded-lg px-3 py-2 text-sm">{error}</p> : null}
      <div className="flex items-center justify-end gap-2">
        {dirty ? (
          <Button type="button" variant="ghost" onClick={() => setValues(initial)} disabled={saving}>
            Discard
          </Button>
        ) : null}
        <Button type="submit" disabled={!dirty || saving}>
          {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          Save changes
        </Button>
      </div>
    </form>
  )
}

type PasswordField = "currentPassword" | "newPassword" | "confirmPassword"
type ErrorField = PasswordField | "code"

const PASSWORD_FIELDS: { id: PasswordField; label: string; autoComplete: string; hint?: string }[] = [
  { id: "currentPassword", label: "Current password", autoComplete: "current-password" },
  { id: "newPassword", label: "New password", autoComplete: "new-password", hint: "6 to 30 characters." },
  { id: "confirmPassword", label: "Confirm new password", autoComplete: "new-password" },
]

const EMPTY_PASSWORDS: Record<PasswordField, string> = { currentPassword: "", newPassword: "", confirmPassword: "" }

/** Change your own password. With two-step sign-in on, a fresh authenticator code is asked for too. */
export function ChangePasswordDialog({ twoStepOn = false }: { twoStepOn?: boolean }) {
  const [open, setOpen] = useState(false)
  const [values, setValues] = useState(EMPTY_PASSWORDS)
  const [code, setCode] = useState("")
  const [show, setShow] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<{ message: string; field?: ErrorField } | null>(null)

  function reset(next: boolean) {
    setOpen(next)
    if (!next) {
      setValues(EMPTY_PASSWORDS)
      setCode("")
      setError(null)
      setShow(false)
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError(null)
    const res = await guarded(changeMyPassword)(twoStepOn ? { ...values, code } : values)
    setSaving(false)
    if (!res.ok) {
      if (res.field === "code") setCode("")
      setError({ message: res.error, field: res.field })
      return
    }
    toast.success("Password changed")
    reset(false)
  }

  return (
    <Dialog open={open} onOpenChange={reset}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline">
          <KeyRound className="size-4" />
          Change password
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Change password</DialogTitle>
          <DialogDescription>
            {twoStepOn
              ? "Enter your current password and a code from your authenticator app, then choose a new one."
              : "Enter your current password, then choose a new one."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="grid gap-4">
          {PASSWORD_FIELDS.map((f) => {
            const invalid = error?.field === f.id
            return (
              <div key={f.id} className="grid gap-1.5">
                <Label htmlFor={`pw-${f.id}`}>{f.label}</Label>
                <Input
                  id={`pw-${f.id}`}
                  type={show ? "text" : "password"}
                  autoComplete={f.autoComplete}
                  value={values[f.id]}
                  onChange={(e) => setValues((v) => ({ ...v, [f.id]: e.target.value }))}
                  disabled={saving}
                  aria-invalid={invalid || undefined}
                  aria-describedby={invalid ? "pw-error" : undefined}
                  required
                />
                {invalid ? (
                  <p id="pw-error" className="text-destructive text-xs font-medium">{error.message}</p>
                ) : f.hint ? (
                  <p className="text-muted-foreground text-xs">{f.hint}</p>
                ) : null}
              </div>
            )
          })}
          {twoStepOn ? (
            <div className="grid gap-1.5">
              <Label htmlFor="pw-code">Code from your authenticator app</Label>
              <Input
                id="pw-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={7}
                placeholder="123456"
                className="font-mono tracking-[0.3em]"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                disabled={saving}
                aria-invalid={error?.field === "code" || undefined}
                aria-describedby={error?.field === "code" ? "pw-code-error" : undefined}
                required
              />
              {error?.field === "code" ? (
                <p id="pw-code-error" className="text-destructive text-xs font-medium">{error.message}</p>
              ) : null}
            </div>
          ) : null}
          <label className="text-muted-foreground flex items-center gap-2 text-sm">
            <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} className="accent-primary size-4" />
            Show passwords
          </label>
          {error && !error.field ? (
            <p role="alert" className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm">
              {error.message}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => reset(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || !values.currentPassword || !values.newPassword || (twoStepOn && !code.trim())}>
              {saving ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Saving…
                </>
              ) : (
                "Change password"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function SettingsSignOutButton() {
  return (
    <form action={signOut}>
      <Button type="submit" variant="destructive">
        <LogOut className="size-4" />
        Sign out
      </Button>
    </form>
  )
}
