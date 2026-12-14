import type { Metadata } from "next"
import {
  Banknote,
  GraduationCap,
  Heart,
  HomeIcon,
  ShieldPlus,
  TrendingUp,
} from "lucide-react"

import { CareersForm } from "@/components/marketing/careers-form"

export const metadata: Metadata = {
  title: "Careers",
  description: "Join the Urban Route team.",
}

const BENEFITS = [
  {
    icon: ShieldPlus,
    title: "Comprehensive Health Benefits",
    description: "Full medical, dental, and vision coverage",
  },
  {
    icon: HomeIcon,
    title: "Flexible Work Environment",
    description: "Remote-first culture with flexible hours",
  },
  {
    icon: TrendingUp,
    title: "Growth Opportunities",
    description: "Professional development and career advancement",
  },
  {
    icon: Heart,
    title: "Meaningful Impact",
    description: "Help improve healthcare accessibility for everyone",
  },
  {
    icon: Banknote,
    title: "Competitive Compensation",
    description: "Competitive salary with performance bonuses",
  },
  {
    icon: GraduationCap,
    title: "Learning & Development",
    description: "Continuous learning opportunities and skill development",
  },
]

export default function CareersPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-16 md:px-6 md:py-24">
      <div className="mx-auto max-w-2xl text-center">
        <h1 className="text-4xl font-bold tracking-tight md:text-5xl">Join Our Team</h1>
        <p className="text-muted-foreground mt-4 text-lg">
          Shape the future of NEMT technology and help us build solutions that
          make a real difference in people&apos;s lives.
        </p>
      </div>

      <div className="mt-16 grid gap-12 md:grid-cols-2 md:gap-16">
        <div>
          <h2 className="text-primary text-2xl font-semibold">Why Work With Us?</h2>
          <p className="text-muted-foreground mt-6">
            At Urban Route, we&apos;re revolutionizing non-emergency medical
            transportation. Join our passionate team and help us build
            technology that makes a real difference in people&apos;s lives.
          </p>

          <div className="mt-8 grid gap-6">
            {BENEFITS.map((b) => (
              <div key={b.title} className="flex items-start gap-4">
                <span className="bg-primary/10 text-primary flex size-11 shrink-0 items-center justify-center rounded-xl">
                  <b.icon className="size-5" />
                </span>
                <div>
                  <p className="font-semibold">{b.title}</p>
                  <p className="text-muted-foreground mt-0.5 text-sm">{b.description}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <CareersForm />
      </div>
    </div>
  )
}
