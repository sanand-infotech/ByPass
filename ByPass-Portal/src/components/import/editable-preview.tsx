"use client"

import { useState } from "react"
import { AlertCircle, ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { Label } from "@/components/ui/label"
import type { ImportColumn } from "@/lib/import/rows"
import { cn } from "@/lib/utils"

const PAGE = 50

/**
 * The import preview as a spreadsheet: every cell is an input, problems are
 * outlined per cell (with the reason on hover and for screen readers), and
 * rows can be added or removed before importing.
 */
export function EditablePreview<K extends string, R extends Partial<Record<K, string>>>({
  columns,
  rows,
  issues,
  extraIssue,
  onChange,
  onRemove,
  onAdd,
  disabled,
  label,
}: {
  columns: ImportColumn<K>[]
  rows: R[]
  issues: Array<Partial<Record<K, string>>>
  /** A row-level problem that isn't tied to one cell, e.g. a repeated trip number. */
  extraIssue?: (row: R) => string | null
  onChange: (index: number, key: K, value: string) => void
  onRemove: (index: number) => void
  onAdd: () => void
  disabled?: boolean
  label: string
}) {
  const [page, setPage] = useState(0)
  const [problemsOnly, setProblemsOnly] = useState(false)

  const hasProblem = (i: number) => Object.keys(issues[i] ?? {}).length > 0 || !!extraIssue?.(rows[i])
  const indexes = rows.map((_, i) => i).filter((i) => !problemsOnly || hasProblem(i))
  const pages = Math.max(1, Math.ceil(indexes.length / PAGE))
  const current = Math.min(page, pages - 1)
  const visible = indexes.slice(current * PAGE, current * PAGE + PAGE)
  const problemCount = rows.filter((_, i) => hasProblem(i)).length

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <div className="flex items-center gap-2">
          <Switch
            id={`${label}-problems`}
            checked={problemsOnly}
            onCheckedChange={(v) => {
              setProblemsOnly(v)
              setPage(0)
            }}
            disabled={problemCount === 0 && !problemsOnly}
          />
          <Label htmlFor={`${label}-problems`} className="font-normal">
            Only rows that need fixing{problemCount ? ` (${problemCount})` : ""}
          </Label>
        </div>
        <p className="text-muted-foreground text-xs">Click any cell to edit it. Changes stay in this preview until you import.</p>
      </div>

      <div className="overflow-x-auto rounded-xl border">
        <table className="w-max min-w-full border-collapse text-sm" aria-label={label}>
          <thead className="bg-muted/60 sticky top-0">
            <tr>
              <th className="text-muted-foreground w-10 px-2 py-2 text-left text-xs font-medium">#</th>
              {columns.map((c) => (
                <th key={c.key} scope="col" className="text-muted-foreground px-1 py-2 text-left text-xs font-medium whitespace-nowrap">
                  {c.label}
                  {c.required ? <span className="text-destructive"> *</span> : null}
                </th>
              ))}
              <th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {visible.map((i) => {
              const row = rows[i]
              const rowIssue = extraIssue?.(row)
              const bad = hasProblem(i)
              // Placeholders only guide a fresh row; on imported data they look like real values.
              const blankRow = columns.every((c) => !(row[c.key] ?? "").trim() || c.key === "tripDate")
              return (
                <tr key={i} className={cn("border-t", bad && "bg-destructive/[0.04]")}>
                  <td className="text-muted-foreground px-2 py-1 align-middle text-xs tabular-nums">
                    <span className="flex items-center gap-1">
                      {i + 1}
                      {rowIssue ? (
                        <span title={rowIssue} className="text-destructive">
                          <AlertCircle className="size-3.5" aria-label={rowIssue} />
                        </span>
                      ) : null}
                    </span>
                  </td>
                  {columns.map((c) => {
                    const issue = issues[i]?.[c.key]
                    const id = `${label}-${i}-${c.key}`
                    return (
                      <td key={c.key} className="px-1 py-1">
                        <input
                          id={id}
                          aria-label={`Row ${i + 1} ${c.label}`}
                          aria-invalid={issue ? true : undefined}
                          title={issue}
                          value={row[c.key] ?? ""}
                          placeholder={blankRow ? c.placeholder : undefined}
                          disabled={disabled}
                          onChange={(e) => onChange(i, c.key, e.target.value)}
                          className={cn(
                            c.width,
                            "bg-transparent hover:border-input focus:border-ring focus:ring-ring/40 h-8 rounded-md border border-transparent px-2 text-sm outline-none focus:bg-background focus:ring-2 placeholder:text-muted-foreground/50",
                            issue && "border-destructive/60 bg-destructive/5 hover:border-destructive"
                          )}
                        />
                      </td>
                    )
                  })}
                  <td className="px-1 py-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      className="text-muted-foreground hover:text-destructive"
                      aria-label={`Remove row ${i + 1}`}
                      onClick={() => onRemove(i)}
                      disabled={disabled}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </td>
                </tr>
              )
            })}
            {visible.length === 0 ? (
              <tr>
                <td colSpan={columns.length + 2} className="text-muted-foreground px-3 py-6 text-center">
                  {problemsOnly ? "Every row looks good." : "No rows."}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onAdd} disabled={disabled}>
          <Plus className="size-3.5" /> Add row
        </Button>
        {pages > 1 ? (
          <div className="flex items-center gap-2 text-xs">
            <Button variant="outline" size="icon-xs" aria-label="Previous rows" disabled={current === 0} onClick={() => setPage(current - 1)}>
              <ChevronLeft className="size-3.5" />
            </Button>
            <span className="text-muted-foreground tabular-nums">
              Rows {current * PAGE + 1}–{Math.min(indexes.length, current * PAGE + PAGE)} of {indexes.length}
            </span>
            <Button variant="outline" size="icon-xs" aria-label="Next rows" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>
              <ChevronRight className="size-3.5" />
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  )
}
