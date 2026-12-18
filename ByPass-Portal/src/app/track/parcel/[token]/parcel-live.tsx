"use client"

import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"

/** Reloads the page data every 15 seconds while the parcel is on its way. */
export function AutoRefresh({ active }: { active: boolean }) {
  const router = useRouter()
  useEffect(() => {
    if (!active) return
    const t = setInterval(() => router.refresh(), 15_000)
    return () => clearInterval(t)
  }, [active, router])
  return null
}

/**
 * The delivery code the sender put after `#` in the link. The part after `#` never leaves the phone, so the server
 * never sees or logs it; only this page shows it.
 */
export function DeliveryCode() {
  const [code, setCode] = useState<string | null>(null)
  useEffect(() => {
    const read = () => {
      const m = /(?:^|[#&])code=(\d{4})(?:&|$)/.exec(window.location.hash)
      setCode(m ? m[1] : null)
    }
    read()
    window.addEventListener("hashchange", read)
    return () => window.removeEventListener("hashchange", read)
  }, [])
  if (!code) return null
  return (
    <section className="bg-card rounded-2xl border p-4 text-center" aria-label="Delivery code">
      <p className="text-muted-foreground text-sm">Your delivery code</p>
      <p className="mt-1 font-mono text-4xl font-semibold tracking-[0.4em]">{code}</p>
      <p className="text-muted-foreground mt-1 text-xs">Give this code to the pilot when they hand you the parcel. Don&apos;t share it before.</p>
    </section>
  )
}
