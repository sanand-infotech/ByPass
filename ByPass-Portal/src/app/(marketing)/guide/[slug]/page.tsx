import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft, ArrowRight, ChevronRight, Lightbulb } from "lucide-react"

import { GuideContactCard } from "@/components/guide/guide-contact-card"
import {
  AUDIENCE_LABELS,
  GUIDE_ARTICLES,
  articlesInCategory,
  getGuideArticle,
  getGuideCategory,
  type GuideArticle,
  type GuideBlock,
} from "@/lib/help/guide"

export const dynamicParams = false

export function generateStaticParams() {
  return GUIDE_ARTICLES.map((article) => ({ slug: article.slug }))
}

export async function generateMetadata({ params }: PageProps<"/guide/[slug]">): Promise<Metadata> {
  const { slug } = await params
  const article = getGuideArticle(slug)
  if (!article) return {}
  return { title: `${article.title} · Guide`, description: article.summary }
}

function Block({ block }: { block: GuideBlock }) {
  switch (block.type) {
    case "h":
      return <h2 className="mt-8 text-lg font-semibold">{block.text}</h2>
    case "p":
      return <p className="mt-4 leading-relaxed">{block.text}</p>
    case "list":
      return (
        <ul className="mt-4 list-disc space-y-2 pl-5 leading-relaxed">
          {block.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )
    case "steps":
      return (
        <ol className="mt-5 space-y-3">
          {block.items.map((item, i) => (
            <li key={item} className="flex gap-3.5">
              <span className="bg-primary/10 text-primary grid size-7 shrink-0 place-items-center rounded-full text-sm font-bold">
                {i + 1}
              </span>
              <span className="pt-0.5 leading-relaxed">{item}</span>
            </li>
          ))}
        </ol>
      )
    case "tip":
      return (
        <div className="border-primary/30 bg-primary/5 mt-6 flex gap-3 rounded-xl border p-4">
          <Lightbulb className="text-primary mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <p className="text-sm leading-relaxed">
            <span className="font-semibold">Tip: </span>
            {block.text}
          </p>
        </div>
      )
  }
}

export default async function GuideArticlePage({ params }: PageProps<"/guide/[slug]">) {
  const { slug } = await params
  const article = getGuideArticle(slug)
  if (!article) notFound()

  const category = getGuideCategory(article.category)
  const related = article.related
    .map((s) => getGuideArticle(s))
    .filter((a): a is GuideArticle => Boolean(a))
  const siblings = articlesInCategory(article.category)
  const index = siblings.findIndex((a) => a.slug === article.slug)
  const previous = index > 0 ? siblings[index - 1] : null
  const next = index >= 0 && index < siblings.length - 1 ? siblings[index + 1] : null

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 md:px-6 md:py-16">
      <nav aria-label="Breadcrumb" className="text-muted-foreground flex flex-wrap items-center gap-1.5 text-sm">
        <Link href="/guide" className="hover:text-foreground transition-colors">
          Guide
        </Link>
        <ChevronRight className="size-3.5" aria-hidden="true" />
        <Link href={`/guide#${article.category}`} className="hover:text-foreground transition-colors">
          {category?.title}
        </Link>
      </nav>

      <div className="mt-6 grid gap-12 lg:grid-cols-[minmax(0,1fr)_280px]">
        <article className="min-w-0 max-w-3xl">
          <h1 className="text-3xl font-bold tracking-tight text-balance md:text-4xl">{article.title}</h1>
          <p className="text-muted-foreground mt-3 text-lg leading-relaxed">{article.summary}</p>
          <ul className="mt-4 flex flex-wrap gap-2" aria-label="Written for">
            {article.audience.map((a) => (
              <li key={a} className="bg-muted rounded-full px-3 py-1 text-xs font-medium">
                {AUDIENCE_LABELS[a]}
              </li>
            ))}
          </ul>

          <div className="mt-6 border-t pt-2">
            {article.body.map((block, i) => (
              <Block key={i} block={block} />
            ))}
          </div>

          {related.length > 0 ? (
            <section aria-labelledby="related-heading" className="mt-12">
              <h2 id="related-heading" className="text-lg font-semibold">
                Related articles
              </h2>
              <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                {related.map((a) => (
                  <li key={a.slug}>
                    <Link
                      href={`/guide/${a.slug}`}
                      className="bg-card border-border hover:border-primary/50 group block h-full rounded-xl border p-4 transition-colors"
                    >
                      <span className="group-hover:text-primary block font-medium transition-colors">{a.title}</span>
                      <span className="text-muted-foreground mt-1 block text-sm">{a.summary}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {previous || next ? (
            <nav aria-label="More in this topic" className="mt-10 flex flex-col gap-3 border-t pt-6 sm:flex-row sm:justify-between">
              {previous ? (
                <Link href={`/guide/${previous.slug}`} className="hover:text-primary group inline-flex items-center gap-2 text-sm">
                  <ArrowLeft className="size-4" aria-hidden="true" />
                  <span>
                    <span className="text-muted-foreground block text-xs">Previous</span>
                    <span className="font-medium">{previous.title}</span>
                  </span>
                </Link>
              ) : (
                <span />
              )}
              {next ? (
                <Link
                  href={`/guide/${next.slug}`}
                  className="hover:text-primary group inline-flex items-center gap-2 text-sm sm:text-right"
                >
                  <span>
                    <span className="text-muted-foreground block text-xs">Next</span>
                    <span className="font-medium">{next.title}</span>
                  </span>
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              ) : null}
            </nav>
          ) : null}
        </article>

        <aside className="lg:sticky lg:top-24 lg:self-start">
          <p className="text-muted-foreground text-xs font-bold tracking-[0.14em] uppercase">{category?.title}</p>
          <ul className="mt-3 space-y-1 border-l">
            {siblings.map((a) => {
              const current = a.slug === article.slug
              return (
                <li key={a.slug}>
                  <Link
                    href={`/guide/${a.slug}`}
                    aria-current={current ? "page" : undefined}
                    className={
                      current
                        ? "border-primary text-primary -ml-px block border-l-2 py-1.5 pl-4 text-sm font-semibold"
                        : "text-muted-foreground hover:text-foreground -ml-px block border-l-2 border-transparent py-1.5 pl-4 text-sm transition-colors"
                    }
                  >
                    {a.title}
                  </Link>
                </li>
              )
            })}
          </ul>
          <Link
            href="/guide"
            className="text-primary mt-6 inline-flex items-center gap-1.5 text-sm font-medium hover:underline"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            All topics
          </Link>
        </aside>
      </div>

      <GuideContactCard />
    </div>
  )
}
