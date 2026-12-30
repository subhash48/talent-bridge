"use client";

import { ArrowUpRight } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useId, useRef, useState, type KeyboardEvent } from "react";

import { HirvelloMark } from "@/components/shared/HirvelloLogo";
import { AUDIENCE_PHOTOS, type AudiencePhoto } from "@/components/site/home/audience-photos";
import { CANDIDATES_LINK, RECRUITERS_LINK, SMALL_BUSINESS_LINK } from "@/components/site/nav";
import { panelLabel, SectionIntro } from "@/components/site/SectionIntro";
import { text } from "@/lib/cms/shape";
import type { HomePageContent } from "@/lib/cms/types";
import { reveal } from "@/lib/motion";
import { cn } from "@/lib/utils";

type Audience = {
  key: "recruiters" | "smallBusinesses" | "candidates";
  name: string;
  href: string;
  line: string;
  /** The row's photograph, between its words and its round arrow (audience-photos.ts). */
  photo: AudiencePhoto;
  /** Where this audience works in Hirvello: the diagram's right-hand node. */
  destination: { title: string; detail: string };
  /** The diagram's foot while this audience is chosen. */
  outcome: { title: string; facets: string; link: string };
};

const AUDIENCES: Audience[] = [
  {
    key: "recruiters",
    name: "Recruiters",
    href: RECRUITERS_LINK.href,
    line: "See the evidence behind each candidate. Manage your pipeline and keep hiring moving.",
    photo: AUDIENCE_PHOTOS.recruiters,
    destination: { title: "Hiring pipeline", detail: "Review • coordinate" },
    outcome: { title: "More context. Better hiring decisions.", facets: "Candidate evidence · Pipeline · Communication", link: "Explore recruiters" },
  },
  {
    key: "smallBusinesses",
    name: "Small Business",
    href: SMALL_BUSINESS_LINK.href,
    line: "Describe who you need. Turn a conversation into a job post and manage applicants in one place.",
    photo: AUDIENCE_PHOTOS.smallBusinesses,
    destination: { title: "Simple Hire", detail: "Post • manage" },
    outcome: { title: "Hiring without a recruiting team.", facets: "Job drafts · Applicants · Messages", link: "Explore small business" },
  },
  {
    key: "candidates",
    name: "Candidates",
    href: CANDIDATES_LINK.href,
    line: "Discover relevant roles, compare requirements with your résumé and follow your applications.",
    photo: AUDIENCE_PHOTOS.candidates,
    destination: { title: "Career workspace", detail: "Discover • track" },
    outcome: { title: "Know where you stand.", facets: "Job discovery · Résumé evidence · Updates", link: "Explore candidates" },
  },
];

// The connectors from the three nodes to the mark, on a 100 by 100 box stretched over the column of nodes (whose
// centres sit at 11%, 50% and 89% of its height: three 2.4rem nodes with 1.7rem gaps).
const PATHS = [
  "M0 11 H38 C50 11 50 11 50 22 V40 C50 50 50 50 62 50 H100",
  "M0 50 H100",
  "M0 89 H38 C50 89 50 89 50 78 V60 C50 50 50 50 62 50 H100",
];

const pad = (value: number) => String(value).padStart(2, "0");

/**
 * Who it's built for, as approved: three audience rows on the left (Recruiters, Small Business, Candidates) and the
 * Hirvello ecosystem on the right. Choosing a row lights its path into the Hirvello mark, names where that audience
 * works and what they get, and links to its page. The rows are tabs (arrow keys, Home and End); each row's round arrow
 * goes straight to that audience's page. Each row carries a photograph of its audience between its words and its arrow.
 *
 * The home page's label, headline, intro and the three rows' lines can come from the Marketing Studio's Home page.
 */
export function Ecosystem({ content }: { content?: HomePageContent["audiences"] | null }) {
  const [index, setIndex] = useState(0);
  const base = useId();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const audiences = AUDIENCES.map((audience) => ({ ...audience, line: text(content?.[audience.key]?.line, audience.line) }));
  const chosen = audiences[index];
  const title = text(content?.title, "Different needs.\nOne connected platform.");
  const accent = content?.title?.trim() ? null : "One connected platform.";

  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, number> = { ArrowDown: index + 1, ArrowRight: index + 1, ArrowUp: index - 1, ArrowLeft: index - 1, Home: 0, End: 2 };
    if (!(event.key in moves)) return;
    event.preventDefault();
    const next = (moves[event.key] + 3) % 3;
    setIndex(next);
    tabs.current[next]?.focus();
  };

  return (
    <section id="who-its-for" aria-labelledby="who-its-for-title" className="scroll-mt-20 px-5 py-20 sm:px-8 sm:py-24 lg:px-16 lg:py-28">
      <div className="mx-auto w-full max-w-[1320px]">
        <SectionIntro
          id="who-its-for-title"
          eyebrow={text(content?.eyebrow, "Who it’s built for")}
          title={title}
          accent={accent}
          intro={text(content?.intro, "From the first job post to the next career move, Hirvello brings both sides of hiring closer together.")}
        />

        <div className="mt-14 grid gap-10 lg:mt-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-12">
          <div>
            {/* The tabs and the round links to each audience's page share three rows (a subgrid), so the tablist holds
                only its tabs while each link sits at the end of its own row. */}
            <div className="grid grid-cols-[minmax(0,1fr)_auto] grid-rows-[repeat(3,auto)] border-t border-line/60">
              <div
                role="tablist"
                aria-label="Who Hirvello is for"
                aria-orientation="vertical"
                onKeyDown={onKey}
                className="col-span-2 col-start-1 row-span-3 row-start-1 grid grid-cols-subgrid grid-rows-subgrid"
              >
                {audiences.map((audience, position) => {
                  const selected = position === index;
                  return (
                    <button
                      key={audience.key}
                      ref={(node) => {
                        tabs.current[position] = node;
                      }}
                      type="button"
                      role="tab"
                      id={`${base}-tab-${position}`}
                      aria-selected={selected}
                      aria-controls={`${base}-panel`}
                      tabIndex={selected ? 0 : -1}
                      onClick={() => setIndex(position)}
                      {...reveal("rise", position)}
                      className={cn(
                        "group col-span-2 block w-full cursor-pointer border-b border-line/60 py-6 pr-16 pl-2 text-left transition-colors duration-300 sm:pl-3",
                        selected && "bg-surface-raised/45",
                      )}
                    >
                      <span className="flex gap-4 sm:gap-6">
                        <span className="pt-2 text-[12px] whitespace-nowrap text-brand-ink tabular-nums">{pad(position + 1)} /</span>
                        {/* The words and the photograph side by side when the row has room for both (a container query, so it
                            follows the row's own width); on a phone, and in the narrow two columns just above lg, the
                            photograph goes under the words instead of shrinking to a thumbnail. */}
                        <span className="@container min-w-0 flex-1">
                          <span className="flex flex-col gap-4 @[26rem]:flex-row @[26rem]:gap-6">
                            <span className="min-w-0 @[26rem]:flex-1">
                              <span
                                className={cn(
                                  "block text-[clamp(1.5rem,2.2vw,1.875rem)] leading-tight tracking-[-0.03em] transition-colors",
                                  selected ? "text-brand-ink" : "text-ink group-hover:text-brand-ink",
                                )}
                              >
                                {audience.name}
                              </span>
                              <span className="mt-2 block max-w-[42ch] text-[0.9375rem] leading-relaxed text-stone">{audience.line}</span>
                            </span>
                            {/* Lazy, sized from its 16:9 box before it loads, and served at the width it's shown (at most
                                270px, under the words). Beside the words, its margin leaves the same 1.5rem before the
                                round arrow as after the words. */}
                            <Image
                              src={audience.photo.src}
                              alt={audience.photo.alt}
                              width={audience.photo.width}
                              height={audience.photo.height}
                              sizes="270px"
                              className="aspect-video h-auto w-full max-w-[18rem] shrink-0 self-start rounded-[10px] object-cover @[26rem]:mr-2 @[26rem]:w-[40%] @[26rem]:max-w-[15rem]"
                            />
                          </span>
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
              {audiences.map((audience, position) => (
                <Link
                  key={audience.key}
                  href={audience.href}
                  aria-label={`Hirvello for ${audience.name.toLowerCase()}`}
                  style={{ gridRow: position + 1 }}
                  className={cn(
                    "relative col-start-2 mt-6 mr-2 grid size-9 place-items-center self-start rounded-full border transition-colors duration-300 sm:mr-3",
                    position === index ? "border-brand bg-brand text-on-brand hover:bg-brand-hover" : "border-border-strong text-ink hover:border-brand-ink hover:text-brand-ink",
                  )}
                >
                  <ArrowUpRight aria-hidden className="size-4" />
                </Link>
              ))}
            </div>
            <p className="mt-6 text-[12px] text-stone">Three perspectives. A shared hiring experience.</p>
          </div>

          {/* The diagram comes in, then the chosen audience's path draws into the mark, and again at each choice. */}
          <div {...reveal("zoom", 1)}>
            <div
              id={`${base}-panel`}
              role="tabpanel"
              aria-labelledby={`${base}-tab-${index}`}
              className="overflow-hidden rounded-[18px] border border-surface-raised/80 bg-surface/45 shadow-[0_30px_60px_-44px_rgb(11_45_70/0.35)]"
            >
              <div className="dot-grid relative px-5 pt-5 pb-8 sm:px-6">
                <div className="flex items-center justify-between text-stone">
                  <p className={panelLabel}>The Hirvello ecosystem</p>
                  <p className="text-[11px] tracking-[0.08em] tabular-nums">
                    {pad(index + 1)} / 03
                  </p>
                </div>

                {/* The diagram: the three audiences, their paths into the mark, and where the chosen one works. */}
                <div className="mt-8 grid grid-cols-[auto_minmax(1.25rem,1fr)_auto_minmax(1rem,2.5rem)_minmax(0,auto)] items-center sm:mt-10">
                  <ul className="flex flex-col gap-[1.7rem]" aria-label="Audiences">
                    {audiences.map((audience, position) => (
                      <li
                        key={audience.key}
                        aria-current={position === index ? "true" : undefined}
                        className={cn(
                          "flex h-[2.4rem] items-center gap-2 rounded-[8px] border bg-surface-raised px-3 text-[12px] whitespace-nowrap transition-[border-color,color,box-shadow] duration-300",
                          position === index ? "border-brand-ink/70 text-ink shadow-[0_6px_16px_-10px_rgb(11_93_133/0.5)]" : "border-border text-stone",
                        )}
                      >
                        <span aria-hidden className={cn("size-1.5 rounded-full transition-colors", position === index ? "bg-brand-ink" : "bg-line")} />
                        {audience.name}
                      </li>
                    ))}
                  </ul>
                  {/* The connectors: absolutely placed, so the column of nodes alone sets the row's height. */}
                  <div aria-hidden className="relative self-stretch">
                    <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
                      {PATHS.map((d, position) =>
                        position === index ? null : <path key={d} d={d} fill="none" className="stroke-line/70" strokeWidth={1} vectorEffect="non-scaling-stroke" />,
                      )}
                      <path key={index} d={PATHS[index]} fill="none" className="ecosystem-path stroke-brand-ink" strokeWidth={1.6} vectorEffect="non-scaling-stroke" />
                    </svg>
                    <span className="absolute top-1/2 left-[62%] size-2 -translate-1/2 rounded-full bg-brand-ink" />
                  </div>
                  <span className="grid size-[4.25rem] place-items-center rounded-[16px] border border-border bg-surface-raised shadow-[0_16px_30px_-18px_rgb(11_45_70/0.45)] sm:size-[4.75rem]">
                    <HirvelloMark className="h-8 sm:h-9" />
                  </span>
                  <span aria-hidden className="h-[1.6px] w-full bg-brand-ink" />
                  <div key={chosen.key} className="animate-pop-in rounded-[8px] border border-border bg-surface-raised px-3 py-2">
                    <p className="text-[12px] text-brand-ink">{chosen.destination.title}</p>
                    <p className="mt-0.5 text-[10.5px] text-stone">{chosen.destination.detail}</p>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-3 border-t border-border bg-surface/60 px-5 py-4 sm:flex-row sm:items-end sm:justify-between sm:px-6">
                <div key={chosen.key} className="animate-fade-in">
                  <p className="text-[1rem] tracking-[-0.01em] text-ink">{chosen.outcome.title}</p>
                  <p className="mt-1 text-[12px] text-stone">{chosen.outcome.facets}</p>
                </div>
                <Link
                  href={chosen.href}
                  className="group inline-flex w-fit shrink-0 items-center gap-1 border-b border-brand-ink/50 pb-0.5 text-[13px] text-brand-ink transition-colors hover:border-brand-ink"
                >
                  {chosen.outcome.link}
                  <ArrowUpRight aria-hidden className="size-3.5 transition-transform group-hover:translate-x-px group-hover:-translate-y-px" />
                </Link>
              </div>
            </div>
            <p className="mt-6 text-right text-[12px] text-brand-ink">Hirvello / Platform</p>
          </div>
        </div>
      </div>
    </section>
  );
}
