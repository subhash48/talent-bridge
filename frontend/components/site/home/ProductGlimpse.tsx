import { ArrowRight, ListChecks, MessageSquareText, Radar, Sparkles, type LucideIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";

import { HomeSection } from "@/components/site/home/HomeSection";
import { buttonStyles } from "@/components/ui/Button";
import { hasImage, imageUrl } from "@/lib/cms/image";
import { filled, list, text } from "@/lib/cms/shape";
import type { HomePageContent } from "@/lib/cms/types";

// What the product does, in the order it happens to a hire. The icons stay with their places; the Studio edits the words.
const ICONS: LucideIcon[] = [Radar, MessageSquareText, Sparkles, ListChecks];
const FEATURES: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: Radar, title: "Communication gaps, noticed", text: "A stage change nobody mentioned, a question with no reply, an interview with no follow-up: Today shows who's waiting." },
  { icon: MessageSquareText, title: "Updates, drafted", text: "One message each, written from the candidate's own application. You review it; nothing is sent until you approve." },
  { icon: Sparkles, title: "An assistant that does the work", text: "Ask in your own words, typed or spoken. It drafts jobs, finds matches and proposes times, with the reasons shown." },
  { icon: ListChecks, title: "Every application, followed", text: "Candidates see where each application stands, what comes next, their messages and their interviews, in one portal." },
];

/*
 * The photograph: "Four coworkers smiling around laptop at table" by Jud Mackrill on Unsplash,
 * https://unsplash.com/photos/four-coworkers-smiling-around-laptop-at-table-Of_m3hMsoAA, free to use under the
 * Unsplash License (https://unsplash.com/license; not an Unsplash+ image). Stock models, not Hirvello's team or
 * customers. Downloaded on 2026-11-03 as a 1200×800 crop into public/images/product/.
 */
const PHOTO = {
  src: "/images/product/team-around-laptop.jpg",
  alt: "Four colleagues smiling around a laptop at a wooden table in a bright office",
};

/**
 * The product: a photograph of a team at work, with a small still of Today on it, beside what Hirvello does in four
 * features, straight on the home page's one sky. The
 * still is a picture, not the app: it shows the shape of Today and reads no one's data. Photo first and features
 * in one column on a phone, two columns from sm, side by side (52 / 48) from lg. On Business HQ; the words and the
 * photo can come from the Marketing Studio's Home page ("The product").
 */
export const PRODUCT_DEFAULTS = {
  eyebrow: "The product",
  title: "A hiring system that keeps its word.",
  intro: "Everything Hirvello does comes back to one promise: nobody in your hiring process is left guessing.",
  ctaLabel: "See the whole product",
};

export function ProductGlimpse({ content }: { content?: HomePageContent["product"] | null }) {
  const features = list(
    content?.features?.map((feature, index) => ({ icon: ICONS[index] ?? Sparkles, title: feature?.title ?? "", text: feature?.text ?? "" })),
    FEATURES,
    (feature) => filled(feature.title) && filled(feature.text),
    { exact: 4 },
  );
  const cmsSrc = hasImage(content?.image) ? imageUrl(content.image, 1200, 800) : null;
  const photo = cmsSrc && content?.image?.alt ? { src: cmsSrc, alt: content.image.alt.trim() } : PHOTO;
  return (
    <HomeSection
      id="product"
      size="wide"
      eyebrow={text(content?.eyebrow, PRODUCT_DEFAULTS.eyebrow)}
      title={text(content?.title, PRODUCT_DEFAULTS.title)}
      intro={text(content?.intro, PRODUCT_DEFAULTS.intro)}
    >
      <div className="mt-12 grid grid-cols-1 items-center gap-12 lg:mt-14 lg:grid-cols-[52fr_48fr] lg:gap-10 xl:gap-12">
        <figure className="reveal rounded-[22px] border border-border bg-muted p-3 sm:p-4">
          <div className="relative overflow-hidden rounded-[14px]">
            <Image
              src={photo.src}
              alt={photo.alt}
              width={1200}
              height={800}
              sizes="(min-width: 1280px) 620px, (min-width: 1024px) 50vw, 100vw"
              className="aspect-[3/2] w-full object-cover"
            />
            {/* A still of Today, over the table and clear of everyone's face: a small chip in the corner on a phone, a
                card from sm. Its corner follows the photo's (14px less the inset). Decorative: the features say it. */}
            <div
              aria-hidden
              className="absolute bottom-2 left-2 w-fit rounded-md bg-surface-raised/95 px-3 py-2 shadow-soft ring-1 ring-border sm:bottom-4 sm:left-4 sm:w-[min(15rem,60%)] sm:rounded-xl sm:px-4 sm:py-3"
            >
              <div className="flex items-center justify-between gap-3">
                <p className="text-base font-medium text-ink sm:text-lg">Today</p>
                <span className="flex items-center gap-1">
                  <span className="size-2 rounded-full bg-accent" />
                  <span className="size-2 rounded-full bg-accent-soft ring-1 ring-accent/50" />
                </span>
              </div>
              <p className="text-xs text-charcoal sm:text-sm">3 updates to review</p>
            </div>
          </div>
        </figure>

        <ul className="grid grid-cols-1 gap-x-8 gap-y-10 sm:grid-cols-2">
          {features.map(({ icon: Icon, title, text: line }, index) => (
            <li key={index} className="reveal grid grid-cols-[auto_1fr] gap-x-4">
              <span className="flex size-10 items-center justify-center rounded-[12px] bg-brand-soft text-brand-ink">
                <Icon aria-hidden className="size-5" strokeWidth={1.9} />
              </span>
              <div>
                <h3 className="pt-1.5 text-[1.1875rem] font-bold tracking-[-0.02em] text-balance text-ink">{title.trim()}</h3>
                <p className="mt-2 text-[0.9875rem] leading-relaxed text-pretty text-stone">{line.trim()}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
      <div className="mt-12 flex justify-center">
        <Link href="/product" className={buttonStyles({ variant: "secondary", size: "lg", className: "group" })}>
          {text(content?.ctaLabel, PRODUCT_DEFAULTS.ctaLabel)}
          <ArrowRight aria-hidden className="transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-x-0.5" />
        </Link>
      </div>
    </HomeSection>
  );
}
