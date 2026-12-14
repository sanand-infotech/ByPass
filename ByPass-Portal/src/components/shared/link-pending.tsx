"use client"

import { useLinkStatus } from "next/link"
import { Loader2 } from "lucide-react"

import { cn } from "@/lib/utils"

/**
 * A small spinner shown inside a <Link> while that link's navigation loads. Must be rendered as a
 * descendant of the Link. Server components can use it: it is the only client part.
 */
export function LinkPendingSpinner({ className }: { className?: string }) {
  const { pending } = useLinkStatus()
  return (
    <Loader2
      aria-hidden
      className={cn("size-3 shrink-0 animate-spin transition-opacity", pending ? "opacity-100" : "hidden", className)}
    />
  )
}
