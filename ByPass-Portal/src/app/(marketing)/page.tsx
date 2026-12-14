import type { Metadata } from "next"

import { AppsSection } from "@/components/marketing/apps-section"
import { ContactSection } from "@/components/marketing/contact-section"
import { GuideTeaserSection } from "@/components/marketing/guide-teaser-section"
import { HeroSection } from "@/components/marketing/hero-section"
import { HowItWorksSection } from "@/components/marketing/how-it-works-section"
import { ProductSection } from "@/components/marketing/product-section"

export const metadata: Metadata = {
  title: { absolute: "Urbroute — Dispatch & fleet software for NEMT" },
  description:
    "Booking, dispatch, live driver tracking and payer-ready trip records in one console, with a driver app for iOS and Android. Urban Route handles the technical stuff, so you can focus on your business.",
}

export default function MarketingHomePage() {
  return (
    <>
      <HeroSection />
      <ProductSection />
      <HowItWorksSection />
      <AppsSection />
      <GuideTeaserSection />
      <ContactSection />
    </>
  )
}
