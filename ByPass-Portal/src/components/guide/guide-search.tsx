"use client"

import { useId, useMemo, useState } from "react"
import Link from "next/link"
import { ArrowRight, Search, X } from "lucide-react"

import { getGuideCategory, searchGuide } from "@/lib/help/guide"
import { cn } from "@/lib/utils"

const MAX_RESULTS = 8

export function GuideSearch({ className }: { className?: string }) {
  const [query, setQuery] = useState("")
  const resultsId = useId()
  const trimmed = query.trim()
  const results = useMemo(() => searchGuide(trimmed).slice(0, MAX_RESULTS), [trimmed])

  return (
    <div className={cn("text-foreground relative w-full", className)}>
      <form role="search" onSubmit={(event) => event.preventDefault()}>
        <label htmlFor={`${resultsId}-input`} className="sr-only">
          Search the guide
        </label>
        <div className="bg-card focus-within:ring-primary/40 border-border flex items-center gap-3 rounded-2xl border px-4 shadow-sm focus-within:ring-2">
          <Search className="text-muted-foreground size-5 shrink-0" aria-hidden="true" />
          <input
            id={`${resultsId}-input`}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setQuery("")
            }}
            placeholder="Search, e.g. will call, import, odometer, payout"
            autoComplete="off"
            aria-controls={trimmed ? resultsId : undefined}
            className="placeholder:text-muted-foreground h-14 w-full min-w-0 bg-transparent text-base outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="text-muted-foreground hover:text-foreground rounded-full p-1"
              aria-label="Clear search"
            >
              <X className="size-4" />
            </button>
          ) : null}
        </div>
      </form>

      {trimmed ? (
        <div
          id={resultsId}
          aria-live="polite"
          className="bg-card border-border mt-2 overflow-hidden rounded-2xl border text-left shadow-lg"
        >
          {results.length === 0 ? (
            <p className="text-muted-foreground px-5 py-4 text-sm">
              No articles match &ldquo;{trimmed}&rdquo;. Try a different word, or browse the topics below.
            </p>
          ) : (
            <ul className="divide-border divide-y">
              {results.map((article) => (
                <li key={article.slug}>
                  <Link
                    href={`/guide/${article.slug}`}
                    className="hover:bg-muted/60 group flex items-start gap-3 px-5 py-3.5 transition-colors"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{article.title}</span>
                      <span className="text-muted-foreground mt-0.5 block text-sm">{article.summary}</span>
                      <span className="text-primary mt-1 block text-xs font-medium">
                        {getGuideCategory(article.category)?.title}
                      </span>
                    </span>
                    <ArrowRight
                      className="text-muted-foreground group-hover:text-primary mt-1 size-4 shrink-0 transition-colors"
                      aria-hidden="true"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  )
}
