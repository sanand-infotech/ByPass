"use client"

import { useState, useTransition } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import type { ActionResult } from "@/lib/actions/verification"

/** Asks for the (optionally required) note, runs the action, reports the result. */
export function ReviewDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  destructive,
  noteRequired,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  confirmLabel: string
  destructive?: boolean
  noteRequired: boolean
  onConfirm: (note: string) => Promise<ActionResult>
}) {
  const [note, setNote] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  function submit() {
    if (noteRequired && !note.trim()) {
      setError("A note is required.")
      return
    }
    setError(null)
    start(async () => {
      try {
        const res = await onConfirm(note.trim())
        if (res.ok) {
          toast.success("Saved")
          setNote("")
          onOpenChange(false)
        } else {
          setError(res.error)
        }
      } catch {
        setError("Something went wrong. Please try again.")
      }
    })
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !pending && onOpenChange(o)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <Textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={500}
          placeholder={noteRequired ? "Note for the driver (required)" : "Note (optional)"}
          aria-label="Review note"
        />
        {error ? <p className="text-destructive text-sm">{error}</p> : null}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
            Cancel
          </Button>
          <Button variant={destructive ? "destructive" : "default"} onClick={submit} disabled={pending}>
            {pending ? "Saving…" : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
