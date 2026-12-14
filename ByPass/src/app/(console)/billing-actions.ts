"use server"

import { revalidatePath } from "next/cache"

import { portal, type Invoice } from "@/lib/portal"
import type { FormState } from "./org-actions"

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim()

type GenerateResult = {
  created: { orgName: string; number: string; total: number }[]
  skipped: { orgName: string; reason: string }[]
}

export async function generateInvoices(_prev: FormState, f: FormData): Promise<FormState> {
  const month = text(f, "month")
  const res = await portal<GenerateResult>("/billing/invoices", { method: "POST", body: { month } })
  if (!res.ok) return { status: "error", error: res.error }
  revalidatePath("/billing")
  const { created, skipped } = res.data
  const notInvoiced = skipped.filter((s) => !s.reason.startsWith("Already invoiced"))
  return {
    status: "done",
    message:
      `${created.length} invoice${created.length === 1 ? "" : "s"} issued.` +
      (notInvoiced.length ? ` Not invoiced: ${notInvoiced.map((s) => `${s.orgName} (${s.reason.toLowerCase()})`).join(", ")}.` : ""),
  }
}

export async function setInvoiceStatus(_prev: FormState, f: FormData): Promise<FormState> {
  const id = Number(text(f, "invoiceId"))
  const status = text(f, "status")
  const res = await portal<Invoice>(`/billing/invoices/${id}`, {
    method: "PATCH",
    body: { status, reference: text(f, "reference") || undefined },
  })
  if (!res.ok) return { status: "error", error: res.error }
  revalidatePath("/billing")
  revalidatePath(`/billing/invoices/${id}`)
  revalidatePath(`/organizations/${res.data.orgId}`)
  const label = status === "paid" ? "Marked paid." : status === "void" ? "Invoice voided." : "Marked unpaid."
  return { status: "done", message: label }
}
