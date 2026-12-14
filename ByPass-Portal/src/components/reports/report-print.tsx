"use client"

import { useEffect } from "react"
import { createPortal } from "react-dom"
import { PaperLogo } from "@/components/brand/brand-logo"

/** One report as a table: the same data feeds its CSV and its PDF. */
export type ReportTable = {
  title: string
  fileName: string
  columns: string[]
  /** Columns to right-align (numbers, money). */
  numeric?: number[]
  rows: Array<Array<string | number | null>>
  /** Figures printed above the table. */
  summary?: Array<{ label: string; value: string }>
  /** A totals row under the table, one cell per column. */
  totals?: Array<string | number | null>
  footnote?: string
}

function csvCell(v: unknown): string {
  const s = String(v ?? "")
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}

export function downloadReportCsv(t: ReportTable) {
  const lines = [t.columns, ...t.rows, ...(t.totals ? [t.totals] : [])].map((r) => r.map(csvCell).join(","))
  // BOM so Excel reads names with accents correctly.
  const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = `${t.fileName}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

/**
 * The print copy of a report, portalled into <body> so only it goes on paper
 * (see the print rules in globals.css). Mounted only while printing; it calls
 * window.print() once it is on the page and `onDone` after the dialog closes.
 */
export function ReportPrint({
  table,
  orgName,
  period,
  filters,
  onDone,
}: {
  table: ReportTable
  orgName: string
  period: string
  filters: string[]
  onDone: () => void
}) {
  useEffect(() => {
    const done = () => onDone()
    window.addEventListener("afterprint", done)
    const id = window.setTimeout(() => window.print(), 50)
    return () => {
      window.clearTimeout(id)
      window.removeEventListener("afterprint", done)
    }
  }, [onDone])

  const wide = table.columns.length > 9
  const right = new Set(table.numeric ?? [])
  const generated = new Date().toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })

  return createPortal(
    <div className="print-only hidden bg-white text-neutral-900 print:block">
      <style>{`@page { size: letter ${wide ? "landscape" : "portrait"}; margin: 10mm; }`}</style>
      <header className="mb-3 flex items-start justify-between gap-6 border-b border-neutral-300 pb-2">
        <div>
          <PaperLogo className="mb-1.5 h-7 w-auto" />
          <h1 className="text-lg font-bold">{table.title}</h1>
          <p className="text-[11px] font-semibold text-neutral-600">{orgName}</p>
          {filters.length ? <p className="text-[11px] text-neutral-600">{filters.join(" · ")}</p> : null}
        </div>
        <div className="text-right text-[11px] text-neutral-600">
          <p className="font-semibold text-neutral-900">{period}</p>
          <p>Generated {generated}</p>
        </div>
      </header>
      {table.summary?.length ? (
        <dl className="mb-3 flex flex-wrap gap-x-8 gap-y-1 rounded border border-neutral-300 px-3 py-2">
          {table.summary.map((s) => (
            <div key={s.label}>
              <dt className="text-[10px] text-neutral-500 uppercase">{s.label}</dt>
              <dd className="text-sm font-bold tabular-nums">{s.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <table className={`w-full border-collapse ${wide ? "text-[8.5px]" : "text-[10px]"} leading-tight`}>
        <thead className="table-header-group">
          <tr className="bg-neutral-100">
            {table.columns.map((c, i) => (
              <th key={c} className={`border border-neutral-400 px-1 py-1 font-semibold ${right.has(i) ? "text-right" : "text-left"}`}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.length === 0 ? (
            <tr>
              <td colSpan={table.columns.length} className="border border-neutral-400 px-2 py-4 text-center text-neutral-500">
                Nothing in this period.
              </td>
            </tr>
          ) : (
            table.rows.map((r, i) => (
              <tr key={i} className="break-inside-avoid">
                {r.map((cell, j) => (
                  <td key={j} className={`border border-neutral-400 px-1 py-0.5 align-top ${right.has(j) ? "text-right tabular-nums" : ""}`}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
        {table.totals ? (
          <tfoot className="table-row-group">
            <tr className="bg-neutral-50 font-semibold">
              {table.totals.map((cell, j) => (
                <td key={j} className={`border border-neutral-400 px-1 py-1 ${right.has(j) ? "text-right tabular-nums" : ""}`}>
                  {cell}
                </td>
              ))}
            </tr>
          </tfoot>
        ) : null}
      </table>
      {table.footnote ? <p className="mt-2 text-[10px] text-neutral-600">{table.footnote}</p> : null}
    </div>,
    document.body
  )
}
