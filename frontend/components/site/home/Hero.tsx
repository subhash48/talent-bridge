import { ArrowRight, ArrowUpRight, Play } from "lucide-react";
import Image from "next/image";
import Link from "next/link";

import { AccentText } from "@/components/site/AccentText";
import { HeroLaptop } from "@/components/site/home/HeroLaptop";
import { DEMO_LINK, GET_STARTED_LINK, NEW_TAB, NEW_TAB_NOTE } from "@/components/site/nav";
import { text } from "@/lib/cms/shape";
import type { HomePageContent } from "@/lib/cms/types";
import type { Experience } from "@/lib/experiences";

type HeroContent = HomePageContent["hero"] | null | undefined;

/**
 * The home page's opening, as the approved skyline reference (2026-12-30): a light-blue sky over the blue New York
 * skyline, the headline centred in DM Sans with its accent words in Playfair Display Italic, one line on what
 * Hirvello does, Get started and See how it works, then a silver laptop playing the product demo with three cards
 * circling it (HeroLaptop, HeroOrbit). globals.css ("The home page's hero") lays it out in the reference's pixels from
 * lg up, and as one column on a phone or a tablet.
 *
 * The words can come from the Marketing Studio's Home page (`content`): the headline and its accent words, the line
 * under it, the two button labels, and a pill above the headline when the editor writes one (the approved hero has
 * none). Where the buttons lead stays in code. Business HQ keeps its built-in words, with Book a demo first.
 */
export function Hero({ experience, content }: { experience: Experience; content?: HeroContent }) {
  const title = text(content?.title, experience.hero.title);
  const accent = content?.title?.trim() ? content.accent : experience.hero.accent;
  const pill = content?.eyebrow?.trim();
  const business = experience.id === "business";
  return (
    <section aria-labelledby="hero-title" className="hero-tone hero-sky">
      <div className="hero-skyline">
        <Image src="/images/hero/skyline-blue.webp" alt="" fill preload sizes="(max-width: 1023px) 62rem, 100vw" className="object-cover" />
      </div>
      <div className="hero-stage">
        {pill && (
          <p className="mb-7 inline-flex items-center gap-3 rounded-full border border-brand-ink/20 bg-surface-raised/50 py-1.5 pr-4 pl-1.5 text-[0.9375rem] text-ink">
            <span className="rounded-full bg-brand px-3 py-1 text-[13px] font-medium text-on-brand">New</span>
            {pill}
          </p>
        )}
        <h1 id="hero-title" className="hero-title">
          <AccentText text={title} accent={accent} />
        </h1>
        <p className="hero-lede">{text(content?.description, experience.hero.lede)}</p>
        <div className="hero-actions">
          {business ? (
            <>
              <a href={DEMO_LINK.href} {...NEW_TAB} className="hero-button hero-button-primary group">
                {DEMO_LINK.label}
                <span className="sr-only">{NEW_TAB_NOTE}</span>
                <ArrowUpRight aria-hidden className="transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </a>
              <Link href={GET_STARTED_LINK.href} className="hero-button hero-button-secondary">
                {GET_STARTED_LINK.label}
              </Link>
            </>
          ) : (
            <>
              <Link href={GET_STARTED_LINK.href} className="hero-button hero-button-primary group">
                {text(content?.primaryCtaLabel, GET_STARTED_LINK.label)}
                <ArrowRight aria-hidden className="transition-transform duration-200 group-hover:translate-x-0.5" />
              </Link>
              <Link href="#how-it-works" className="hero-button hero-button-secondary">
                <span className="hero-play" aria-hidden>
                  <Play className="fill-current" strokeWidth={0} />
                </span>
                {text(content?.secondaryCtaLabel, "See how it works")}
              </Link>
            </>
          )}
        </div>
        <HeroLaptop className="hero-laptop" />
      </div>
    </section>
  );
}
