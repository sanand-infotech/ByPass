import type { Metadata } from "next"
import Link from "next/link"
import {
  ArrowRight,
  BookOpen,
  CarFront,
  ClipboardList,
  Headset,
  LifeBuoy,
  MapPinned,
  Route,
  ShieldCheck,
  Smartphone,
  Wallet,
  type LucideIcon,
} from "lucide-react"

import { GuideContactCard } from "@/components/guide/guide-contact-card"
import { GuideSearch } from "@/components/guide/guide-search"
import {
  AUDIENCE_LABELS,
  GUIDE_CATEGORIES,
  POPULAR_ARTICLES,
  SETUP_PATH,
  articlesInCategory,
  getGuideArticle,
  type GuideArticle,
  type GuideAudience,
  type GuideCategoryId,
} from "@/lib/help/guide"

export const metadata: Metadata = {
  title: "Urbroute Guide",
  description:
    "How-to articles for dispatchers, office admins and drivers using Urbroute: booking trips, dispatch, the Urban Captain driver app, tracking, driver pay and troubleshooting.",
}

const CATEGORY_ICONS: Record<GuideCategoryId, LucideIcon> = {
  "getting-started": BookOpen,
  trips: ClipboardList,
  dispatch: Route,
  "driver-app": Smartphone,
  "tracking-reports": MapPinned,
  pay: Wallet,
  account: ShieldCheck,
  troubleshooting: LifeBuoy,
}

const PATHS: { audience: GuideAudience; icon: LucideIcon; blurb: string; slugs: string[] }[] = [
  {
    audience: "dispatcher",
    icon: Headset,
    blurb: "Book rides, keep the board covered and answer “where's my driver?”",
    slugs: ["book-a-trip", "assign-a-driver", "round-trips-and-will-calls", "share-a-tracking-link"],
  },
  {
    audience: "admin",
    icon: ShieldCheck,
    blurb: "Set up the organization, your team, the rules and driver pay.",
    slugs: ["set-up-your-organization", "invite-your-office-team", "set-dispatch-rules", "run-driver-pay"],
  },
  {
    audience: "driver",
    icon: CarFront,
    blurb: "Sign in to Urban Captain, start your day and run each trip.",
    slugs: ["driver-first-sign-in", "driver-start-your-day", "run-a-trip-in-the-driver-app", "driver-documents"],
  },
]

function articles(slugs: readonly string[]): GuideArticle[] {
  return slugs.map((slug) => getGuideArticle(slug)).filter((a): a is GuideArticle => Boolean(a))
}

export default function GuidePage() {
  const setup = articles(SETUP_PATH)
  const popular = articles(POPULAR_ARTICLES)

  return (
    <>
      {/* Hero + search */}
      <section className="px-2.5 pt-2.5 md:px-4 md:pt-4">
        <div className="bg-ink text-ink-foreground relative isolate rounded-[1.75rem] md:rounded-[2.25rem]">
          <div aria-hidden="true" className="bg-ink-glow absolute inset-0 -z-10 rounded-[inherit]" />
          <div aria-hidden="true" className="bg-grid-fade absolute inset-0 -z-10 rounded-[inherit]" />
          <div className="mx-auto max-w-3xl px-5 pt-14 pb-16 text-center sm:px-8 md:pt-20 md:pb-20">
            <p className="mx-auto inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3.5 py-1.5 text-xs font-semibold tracking-wide text-white/85">
              <span className="bg-sidebar-primary size-1.5 rounded-full" />
              Help for dispatchers, admins and drivers
            </p>
            <h1 className="mt-6 text-4xl font-extrabold tracking-tight text-balance sm:text-5xl">
              Urbroute <span className="text-ink-gradient">Guide</span>
            </h1>
            <p className="text-ink-muted mx-auto mt-4 max-w-xl text-base leading-relaxed sm:text-lg">
              Step-by-step answers for running your day in Urbroute, from the first trip you book to the
              driver&apos;s last drop-off and pay day.
            </p>
            <GuideSearch className="mx-auto mt-8 max-w-2xl" />
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-4 py-14 md:px-6 md:py-20">
        {/* Role paths */}
        <section aria-labelledby="paths-heading">
          <h2 id="paths-heading" className="text-2xl font-bold tracking-tight md:text-3xl">
            Pick your path
          </h2>
          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {PATHS.map((path) => (
              <div key={path.audience} className="bg-card border-border flex flex-col rounded-2xl border p-6">
                <div className="flex items-center gap-3">
                  <span className="bg-primary/10 text-primary grid size-10 place-items-center rounded-xl">
                    <path.icon className="size-5" aria-hidden="true" />
                  </span>
                  <h3 className="text-lg font-semibold">{AUDIENCE_LABELS[path.audience]}</h3>
                </div>
                <p className="text-muted-foreground mt-3 text-sm leading-relaxed">{path.blurb}</p>
                <ul className="mt-4 space-y-2">
                  {articles(path.slugs).map((a) => (
                    <li key={a.slug}>
                      <Link
                        href={`/guide/${a.slug}`}
                        className="hover:text-primary inline-flex items-start gap-2 text-sm font-medium transition-colors"
                      >
                        <ArrowRight className="text-primary mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                        {a.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        {/* Setup path + popular */}
        <div className="mt-16 grid gap-10 lg:grid-cols-[1.4fr_1fr]">
          <section aria-labelledby="setup-heading">
            <p className="text-primary text-xs font-bold tracking-[0.18em] uppercase">New to Urbroute?</p>
            <h2 id="setup-heading" className="mt-2 text-2xl font-bold tracking-tight md:text-3xl">
              Start here: your first day in seven steps
            </h2>
            <ol className="mt-6 space-y-3">
              {setup.map((a, i) => (
                <li key={a.slug}>
                  <Link
                    href={`/guide/${a.slug}`}
                    className="bg-card border-border hover:border-primary/50 group flex items-start gap-4 rounded-2xl border p-4 transition-colors"
                  >
                    <span className="bg-primary text-primary-foreground grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold">
                      {i + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="group-hover:text-primary block font-semibold transition-colors">
                        {a.title}
                      </span>
                      <span className="text-muted-foreground mt-0.5 block text-sm">{a.summary}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          </section>

          <section aria-labelledby="popular-heading">
            <p className="text-primary text-xs font-bold tracking-[0.18em] uppercase">Most read</p>
            <h2 id="popular-heading" className="mt-2 text-2xl font-bold tracking-tight md:text-3xl">
              Popular articles
            </h2>
            <ul className="bg-card border-border divide-border mt-6 divide-y rounded-2xl border">
              {popular.map((a) => (
                <li key={a.slug}>
                  <Link
                    href={`/guide/${a.slug}`}
                    className="hover:text-primary flex items-center justify-between gap-3 px-5 py-4 text-sm font-medium transition-colors"
                  >
                    {a.title}
                    <ArrowRight className="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </div>

        {/* All topics */}
        <section aria-labelledby="topics-heading" className="mt-16">
          <h2 id="topics-heading" className="text-2xl font-bold tracking-tight md:text-3xl">
            Browse by topic
          </h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {GUIDE_CATEGORIES.map((category) => {
              const Icon = CATEGORY_ICONS[category.id]
              const list = articlesInCategory(category.id)
              return (
                <div
                  key={category.id}
                  id={category.id}
                  className="bg-card border-border flex scroll-mt-24 flex-col rounded-2xl border p-5"
                >
                  <div className="flex items-center gap-2.5">
                    <Icon className="text-primary size-5" aria-hidden="true" />
                    <h3 className="font-semibold">{category.title}</h3>
                  </div>
                  <p className="text-muted-foreground mt-2 text-sm leading-relaxed">{category.description}</p>
                  <ul className="mt-4 space-y-2 border-t pt-4">
                    {list.map((a) => (
                      <li key={a.slug}>
                        <Link
                          href={`/guide/${a.slug}`}
                          className="hover:text-primary text-sm transition-colors"
                        >
                          {a.title}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )
            })}
          </div>
        </section>

        <GuideContactCard />
      </div>
    </>
  )
}
