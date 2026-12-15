"use client"

import { useEffect, useRef, useState } from "react"
import { usePathname } from "next/navigation"
import { useAppRouter } from "@/hooks/use-app-router"
import {
  BookOpen,
  ChevronRight,
  ClipboardList,
  ExternalLink,
  IdCard,
  Loader2,
  Search,
  Truck,
  UsersRound,
  type LucideIcon,
} from "lucide-react"

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { visibleNavGroups } from "@/components/app-shell/nav-data"
import type { AccessMap } from "@/lib/auth/access"
import { globalSearch, type SearchHit, type SearchResults } from "@/lib/actions/search"
import { searchGuide } from "@/lib/help/guide"

const RESULT_GROUPS: { key: keyof SearchResults; heading: string; icon: LucideIcon }[] = [
  { key: "drivers", heading: "Drivers", icon: IdCard },
  { key: "passengers", heading: "Passengers", icon: UsersRound },
  { key: "vehicles", heading: "Vehicles", icon: Truck },
  { key: "trips", heading: "Trips", icon: ClipboardList },
]

export function QuickSearch({ isOrgAdmin, access }: { isOrgAdmin: boolean; access: AccessMap }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [results, setResults] = useState<SearchResults | null>(null)
  const [searching, setSearching] = useState(false)
  const latest = useRef(0)
  const router = useAppRouter()
  const pathname = usePathname()

  // Debounced record search; stale responses are dropped.
  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) return
    const ticket = ++latest.current
    const id = window.setTimeout(async () => {
      setSearching(true)
      try {
        const r = await globalSearch(q)
        if (ticket === latest.current) setResults(r)
      } catch (err) {
        // Keep the screen links usable; a failed people/trip search just shows no record hits.
        console.error("[quick search] failed", err)
        if (ticket === latest.current) setResults(null)
      } finally {
        if (ticket === latest.current) setSearching(false)
      }
    }, 220)
    return () => window.clearTimeout(id)
  }, [query])

  const shownResults = query.trim().length >= 2 ? results : null
  const hitCount = shownResults ? RESULT_GROUPS.reduce((n, g) => n + shownResults[g.key].length, 0) : 0

  const guideHits = query.trim().length >= 2 ? searchGuide(query).slice(0, 4) : []

  function go(href: string, newTab = false) {
    setOpen(false)
    setQuery("")
    setResults(null)
    // The guide lives outside the console, so it opens beside the current work.
    if (newTab) window.open(href, "_blank", "noopener")
    else router.push(href)
  }

  const groups = visibleNavGroups(isOrgAdmin, access)

  let currentTitle: { group: string; title: string } | null = null
  for (const group of groups) {
    const match = group.items.find(
      (item) => pathname === item.href || pathname.startsWith(`${item.href}/`)
    )
    if (match) {
      currentTitle = { group: group.title, title: match.title }
      break
    }
  }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        setOpen((prev) => !prev)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])

  return (
    <>
      <div className="flex min-w-0 flex-1 items-center justify-between gap-4">
        {currentTitle ? (
          <nav
            aria-label="Breadcrumb"
            className="flex min-w-0 items-center gap-1.5 text-sm"
          >
            <span className="text-muted-foreground hidden truncate text-xs font-medium sm:inline">
              {currentTitle.group}
            </span>
            <ChevronRight className="text-muted-foreground/50 hidden size-3.5 shrink-0 sm:inline" />
            <span className="truncate font-semibold tracking-tight">
              {currentTitle.title}
            </span>
          </nav>
        ) : (
          <div />
        )}

        <button
          type="button"
          onClick={() => setOpen(true)}
          className="border-border/80 bg-card/60 text-muted-foreground hover:border-foreground/20 hover:bg-accent/50 hover:text-foreground inline-flex h-8 cursor-pointer items-center gap-2 rounded-full border px-3 text-xs font-medium shadow-2xs transition-all duration-150"
        >
          <Search className="size-3.5 shrink-0" />
          <span className="hidden whitespace-nowrap lg:inline">Search or jump</span>
          <kbd className="bg-muted text-muted-foreground pointer-events-none hidden h-4.5 items-center rounded px-1.5 font-mono text-[10px] font-semibold select-none lg:inline-flex">
            ⌘K
          </kbd>
        </button>
      </div>

      <CommandDialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          if (!next) {
            setQuery("")
            setResults(null)
          }
        }}
        title="Search"
        description="Find a driver, passenger, vehicle or trip, jump to any screen, or look something up in the guide."
      >
        <CommandInput
          value={query}
          onValueChange={setQuery}
          placeholder="Search people, vehicles, trip numbers or screens…"
        />
        <CommandList className="max-h-[60vh]">
          <CommandEmpty>
            {searching ? (
              <span className="inline-flex items-center gap-2">
                <Loader2 className="size-4 animate-spin" /> Searching…
              </span>
            ) : (
              "Nothing found. Try a name, phone number, plate or trip number."
            )}
          </CommandEmpty>
          {shownResults && hitCount > 0
            ? RESULT_GROUPS.filter((g) => shownResults[g.key].length > 0).map((g) => (
                <CommandGroup key={g.key} heading={g.heading}>
                  {shownResults[g.key].map((hit: SearchHit) => (
                    <CommandItem
                      key={hit.id}
                      value={`${hit.id} ${hit.label}`}
                      keywords={[query]}
                      onSelect={() => go(hit.href)}
                    >
                      <g.icon className="size-4" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{hit.label}</span>
                        {hit.detail ? <span className="text-muted-foreground block truncate text-xs">{hit.detail}</span> : null}
                      </span>
                      <ChevronRight className="text-muted-foreground size-3.5" />
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))
            : null}
          {guideHits.length > 0 ? (
            <CommandGroup heading="Guide">
              {guideHits.map((article) => (
                <CommandItem
                  key={article.slug}
                  value={`guide ${article.slug} ${article.title}`}
                  keywords={[query]}
                  onSelect={() => go(`/guide/${article.slug}`, true)}
                >
                  <BookOpen className="size-4" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{article.title}</span>
                    <span className="text-muted-foreground block truncate text-xs">{article.summary}</span>
                  </span>
                  <ExternalLink className="text-muted-foreground size-3.5" />
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          {groups.map((group) => (
            <CommandGroup key={group.title} heading={group.title}>
              {group.items.map((item) => (
                <CommandItem
                  key={item.href}
                  value={`${group.title} ${item.title}`}
                  onSelect={() => go(item.href, item.newTab)}
                >
                  <item.icon className="size-4" />
                  <span>{item.title}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          ))}
        </CommandList>
      </CommandDialog>
    </>
  )
}
