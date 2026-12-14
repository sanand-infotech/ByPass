"use client"

import { useEffect, useSyncExternalStore } from "react"
import { MailCheck } from "lucide-react"

import { rememberSentMs, type PublicForm } from "@/lib/security/form-policy"

// Browser side of the public-form protection: remembers that this browser already sent a form so the page
// shows "already sent" instead of the form, and stamps when the form was shown (the server's time trap).
// The server enforces the same rules on its own; this layer only keeps honest people from resending.

const EVENT = "urbroute:form-sent"
const storageKey = (form: PublicForm) => `urbroute:sent:${form}`

function readSent(form: PublicForm): boolean {
  try {
    const at = Number(window.localStorage.getItem(storageKey(form)))
    return Number.isFinite(at) && at > 0 && Date.now() - at < rememberSentMs(form)
  } catch {
    return false
  }
}

function subscribe(callback: () => void) {
  window.addEventListener("storage", callback)
  window.addEventListener(EVENT, callback)
  return () => {
    window.removeEventListener("storage", callback)
    window.removeEventListener(EVENT, callback)
  }
}

export function markFormSent(form: PublicForm) {
  try {
    window.localStorage.setItem(storageKey(form), String(Date.now()))
  } catch {
    // Private mode or storage disabled: the server-side checks still apply.
  }
  window.dispatchEvent(new Event(EVENT))
}

/** True when this browser already sent `form` within its duplicate window. Always false during SSR. */
export function useAlreadySent(form: PublicForm): boolean {
  return useSyncExternalStore(
    subscribe,
    () => readSent(form),
    () => false
  )
}

/** Remembers the form as sent once the server confirms it (or says it already has one). */
export function useMarkSentWhen(form: PublicForm, sent: boolean) {
  useEffect(() => {
    if (sent) markFormSent(form)
  }, [form, sent])
}

/** Hidden field with the time the form was shown; set in the browser so it reflects when a person saw it. */
export function StartedAtField() {
  return (
    <input
      type="hidden"
      name="started_at"
      ref={(el) => {
        if (el && !el.value) el.value = String(Date.now())
      }}
    />
  )
}

export function AlreadySentNotice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div role="status" className="flex flex-col items-center px-2 py-10 text-center">
      <span className="bg-primary/12 text-primary flex size-14 items-center justify-center rounded-full">
        <MailCheck className="size-7" />
      </span>
      <h3 className="mt-5 text-xl font-bold">{title}</h3>
      <div className="text-muted-foreground mt-2 max-w-sm text-sm leading-relaxed">{children}</div>
    </div>
  )
}
