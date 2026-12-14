"use client"

import { useState } from "react"
import { AlertTriangle, FileCode2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { build837P, claimIssues, type ClaimLine, type Edi837Input } from "@/lib/billing/edi837"
import type { BillData } from "@/lib/data/billing"

type Claim = NonNullable<Extract<BillData, { kind: "source" | "passenger" }>["claim"]>

/** Draft 837P download for a funding-source invoice, with what still needs fixing. */
export function ClaimExport({
  fileName,
  orgName,
  payerName,
  claim,
  lines,
}: {
  fileName: string
  orgName: string
  payerName: string
  claim: Claim
  lines: ClaimLine[]
}) {
  const [open, setOpen] = useState(false)
  const input = (now: Date): Edi837Input => ({
    provider: {
      name: orgName,
      npi: claim.npi,
      taxId: claim.taxId,
      street: claim.address?.street ?? "",
      city: claim.address?.city ?? "",
      state: claim.address?.state ?? "",
      zipcode: claim.address?.zipcode ?? "",
      phone: claim.address?.phone ?? "",
    },
    payer: { name: payerName, payerId: claim.payerId },
    lines,
    controlNumber: Math.floor(now.getTime() / 1000) % 1_000_000_000,
    createdAt: now,
  })
  // The dates in the file don't affect what is missing.
  const issues = claimIssues(input(new Date(0)))

  function download() {
    const blob = new Blob([build837P(input(new Date()))], { type: "text/plain;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `${fileName || "claims"}-837P-draft.txt`
    a.click()
    URL.revokeObjectURL(url)
    setOpen(false)
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="w-full" disabled={lines.length === 0}>
          <FileCode2 className="size-4" />
          837P claim draft
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>837P claim draft</DialogTitle>
          <DialogDescription>
            One claim per trip on this invoice ({lines.length}), marked as a test file. Payers differ on codes and
            required fields: check it with your clearinghouse before you send it.
          </DialogDescription>
        </DialogHeader>
        <ul className="grid gap-1.5 text-sm">
          {issues.map((i) => (
            <li key={i} className="flex gap-2">
              <AlertTriangle className="text-warning mt-0.5 size-4 shrink-0" aria-hidden />
              <span>{i}</span>
            </li>
          ))}
        </ul>
        <p className="text-muted-foreground text-xs">
          Procedure codes used: A0100 ambulatory, A0130 wheelchair, T2005 stretcher, S0215 per mile.
        </p>
        <DialogFooter>
          <Button type="button" onClick={download}>
            Download draft
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
