import { ArrowRight } from "lucide-react";
import Image from "next/image";
import Link from "next/link";

import { AUDIENCE_PHOTOS } from "@/components/site/home/audience-photos";
import { HomeSection } from "@/components/site/home/HomeSection";
import { SOLUTIONS } from "@/components/site/nav";
import { hasImage, imageUrl } from "@/lib/cms/image";
import { text } from "@/lib/cms/shape";
import type { HomePageContent } from "@/lib/cms/types";

// What each audience gets from Hirvello, in one line.
const LINES: Record<string, string> = {
  "/for-recruiters": "Run a clearer hiring process.",
  "/for-candidates": "Know what happens next.",
  "/for-small-businesses": "Hire without the complexity.",
};

export const AUDIENCES_DEFAULTS = {
  eyebrow: "Who it's for",
  title: "One product. Three ways in.",
  intro: "The right workspace for every side of hiring.",
};

// Which of the Studio's three audience entries belongs to which page. The pages, names and links stay in code.
const CMS_KEYS = { "/for-recruiters": "recruiters", "/for-candidates": "candidates", "/for-small-businesses": "smallBusinesses" } as const;

/**
 * The three ways in: recruiters, candidates and small businesses. Each is a photograph in the same soft-blue frame
 * as How it works' pictures, then its name, one line and Learn more (its page), straight on the home page's one
 * sky rather than in a card. Side by side from lg, stacked (no wider than 520px) below it. On Business HQ; the
 * words and photos can come from the Marketing Studio's Home page ("Who it's for").
 */
export function Audiences({ content }: { content?: HomePageContent["audiences"] | null }) {
  return (
    <HomeSection
      id="solutions"
      size="wide"
      eyebrow={text(content?.eyebrow, AUDIENCES_DEFAULTS.eyebrow)}
      title={text(content?.title, AUDIENCES_DEFAULTS.title)}
      intro={text(content?.intro, AUDIENCES_DEFAULTS.intro)}
    >
      <ul className="mt-12 grid grid-cols-1 gap-12 lg:mt-14 lg:grid-cols-3 lg:gap-6 xl:gap-8">
        {SOLUTIONS.map(({ href, short }) => {
          const entry = content?.[CMS_KEYS[href as keyof typeof CMS_KEYS]];
          const cmsSrc = hasImage(entry?.image) ? imageUrl(entry.image, 1200, 800) : null;
          const photo = cmsSrc && entry?.image?.alt ? { src: cmsSrc, alt: entry.image.alt.trim() } : AUDIENCE_PHOTOS[href];
          return (
            <li key={href} className="reveal mx-auto w-full max-w-[520px] lg:max-w-none">
              <div className="rounded-[22px] border border-border bg-muted p-3 sm:p-3.5">
                <Image
                  src={photo.src}
                  alt={photo.alt}
                  width={1200}
                  height={800}
                  sizes="(min-width: 1280px) 400px, (min-width: 1024px) 31vw, (min-width: 560px) 520px, 100vw"
                  className="aspect-[3/2] w-full rounded-[14px] object-cover"
                />
              </div>
              <h3 className="mt-6 px-1 text-[clamp(1.25rem,1.6vw,1.5rem)] leading-tight font-bold tracking-[-0.03em] text-ink">{short}</h3>
              <p className="mt-2 px-1 text-[1rem] leading-relaxed text-stone">{text(entry?.line, LINES[href])}</p>
              <Link
                href={href}
                className="group mt-3 ml-1 inline-flex items-center gap-1.5 rounded-md text-[1rem] font-semibold text-brand-ink transition-colors duration-200 hover:text-ink"
              >
                Learn more
                <span className="sr-only"> about Hirvello for {short.toLowerCase()}</span>
                <ArrowRight aria-hidden className="size-4 transition-transform duration-200 group-hover:translate-x-0.5" />
              </Link>
            </li>
          );
        })}
      </ul>
    </HomeSection>
  );
}
