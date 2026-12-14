"use client"

import { useState } from "react"
import { ExternalLink } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { getDocumentSignedUrl } from "@/lib/actions/verification"

/** Opens a private document through a short-lived signed link. */
export function ViewDocumentButton({ path }: { path: string }) {
  const [busy, setBusy] = useState(false)
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={busy}
      onClick={async () => {
        setBusy(true)
        try {
          const res = await getDocumentSignedUrl(path)
          if (res.ok) window.open(res.url, "_blank", "noopener,noreferrer")
          else toast.error(res.error)
        } catch {
          toast.error("Could not open the document.")
        } finally {
          setBusy(false)
        }
      }}
    >
      <ExternalLink className="size-3.5" />
      {busy ? "Opening…" : "View"}
    </Button>
  )
}
