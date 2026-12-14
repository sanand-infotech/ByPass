import Link from "next/link"
import { ArrowRight, BookOpen, CarFront, Headset, ShieldCheck } from "lucide-react"

const AUDIENCES = [
  { icon: Headset, label: "Dispatchers", text: "Booking, assigning, will calls and tracking links." },
  { icon: ShieldCheck, label: "Admins", text: "Setup, team access, dispatch rules and driver pay." },
  { icon: CarFront, label: "Drivers", text: "First sign-in, pull-out, running trips and paperwork." },
]

/** Home-page pointer to the public Urbroute Guide (/guide). */
export function GuideTeaserSection() {
  return (
    <section id="guide" aria-labelledby="guide-teaser-heading" className="scroll-mt-20 px-4 pb-20 md:px-6 md:pb-28">
      <div className="bg-card border-border mx-auto grid max-w-6xl gap-8 rounded-[1.75rem] border p-6 sm:p-10 lg:grid-cols-[1fr_1.2fr] lg:items-center">
        <div>
          <p className="text-primary inline-flex items-center gap-2 text-xs font-bold tracking-[0.18em] uppercase">
            <BookOpen className="size-4" aria-hidden="true" />
            Urbroute Guide
          </p>
          <h2 id="guide-teaser-heading" className="mt-3 text-3xl font-extrabold tracking-tight text-balance md:text-4xl">
            Answers for every seat in the operation
          </h2>
          <p className="text-muted-foreground mt-4 text-base leading-relaxed">
            Step-by-step help for the office and the road. Open to everyone, no sign-in needed.
          </p>
          <Link
            href="/guide"
            className="bg-primary text-primary-foreground hover:bg-primary/90 mt-6 inline-flex h-11 items-center gap-2 rounded-full px-6 text-sm font-semibold transition-colors"
          >
            Browse the guide
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
        <ul className="grid gap-3">
          {AUDIENCES.map((a) => (
            <li key={a.label} className="bg-muted/50 flex items-start gap-4 rounded-2xl p-4">
              <span className="bg-primary/10 text-primary grid size-10 shrink-0 place-items-center rounded-xl">
                <a.icon className="size-5" aria-hidden="true" />
              </span>
              <span>
                <span className="block font-semibold">{a.label}</span>
                <span className="text-muted-foreground mt-0.5 block text-sm">{a.text}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
