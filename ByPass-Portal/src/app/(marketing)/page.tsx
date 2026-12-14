import type { Metadata } from "next"

import { AppsSection } from "@/components/marketing/apps-section"
import { ContactSection } from "@/components/marketing/contact-section"
import { GuideTeaserSection } from "@/components/marketing/guide-teaser-section"
import { HeroSection } from "@/components/marketing/hero-section"
import { HowItWorksSection } from "@/components/marketing/how-it-works-section"
import { ProductSection } from "@/components/marketing/product-section"

export const metadata: Metadata = {
  title: { absolute: "ByPass by Sanand — Employee transport and everyday rides on one platform" },
  description:
    "Pick-up and drop for your employees, live driver tracking and complete trip records in one console, with the ByPass app for drivers and riders on iOS and Android.",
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
