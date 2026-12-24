import { Plus } from "lucide-react";
import Link from "next/link";

import { JsonLd } from "@/components/cms/JsonLd";
import { AccentText } from "@/components/site/AccentText";
import { Eyebrow, sectionTitle } from "@/components/site/SectionIntro";
import { faqJsonLd } from "@/lib/cms/json-ld";
import { paragraphs, usableFaqs } from "@/lib/cms/shape";
import type { CmsFaq } from "@/lib/cms/types";
import { reveal } from "@/lib/motion";
import { cn } from "@/lib/utils";

type Faq = { question: string; answer: string };

/**
 * Questions and answers, compact: the heading on the left, the questions on the right, each a disclosure (the answer
 * is in the page for everyone, search engines included, and opens on click, Enter or Space). The marketing team's
 * FAQs from the Studio win; a page can pass built-in ones (`fallback`) for when the Studio has none. The FAQPage
 * structured data is built from the same list, so it only ever describes what the page shows. No FAQs, no section.
 */
export function FaqSection({
  faqs,
  fallback,
  id = "faq",
  title,
  className,
}: {
  faqs?: CmsFaq[] | null;
  fallback?: readonly Faq[];
  id?: string;
  /** A headline of the page's own (a page builder FAQ section); without one, "Questions, answered." */
  title?: string | null;
  className?: string;
}) {
  const fromStudio = usableFaqs(faqs);
  const items = fromStudio.length ? fromStudio : (fallback ?? []).map((faq, index) => ({ id: `built-in-${index}`, ...faq }));
  if (!items.length) return null;
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={cn("scroll-mt-24 px-5 py-16 sm:px-8 sm:py-20 lg:px-16 lg:py-24", className)}>
      <div className="mx-auto grid w-full max-w-[1320px] gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16">
        <div>
          <Eyebrow {...reveal("rise")}>FAQ</Eyebrow>
          <h2 id={`${id}-title`} {...reveal("unveil", 1)} className={cn("mt-6", sectionTitle, "text-[clamp(2rem,3.4vw,3rem)]")}>
            {title?.trim() ? (
              <AccentText text={title} />
            ) : (
              <>
                Questions,
                <br />
                <span className="text-brand-ink">answered.</span>
              </>
            )}
          </h2>
          <p {...reveal("rise", 2)} className="mt-5 max-w-[34ch] text-[0.9375rem] leading-relaxed text-stone">
            Something else on your mind?{" "}
            <Link href="/contact" className="text-brand-ink underline decoration-brand-ink/40 underline-offset-4 hover:decoration-brand-ink">
              Write to the team
            </Link>
            .
          </p>
        </div>
        <div className="border-t border-line/60">
          {/* Each question comes in after the one above it; an answer opens smoothly where the browser can (globals.css). */}
          {items.map((faq, index) => (
            <details key={faq.id} {...reveal("rise", 1 + index)} className="faq-item group border-b border-line/60">
              <summary className="flex cursor-pointer list-none items-start justify-between gap-6 rounded-md py-5 text-[1.0625rem] leading-snug tracking-[-0.01em] text-ink transition-colors hover:text-brand-ink [&::-webkit-details-marker]:hidden">
                {faq.question}
                <Plus aria-hidden className="mt-0.5 size-5 shrink-0 text-brand-ink transition-transform duration-300 group-open:rotate-45" strokeWidth={1.6} />
              </summary>
              <div className="faq-answer flex max-w-[62ch] flex-col gap-3 pb-6 text-[0.9375rem] leading-relaxed text-pretty text-stone">
                {paragraphs(faq.answer).map((paragraph, index) => (
                  <p key={index}>{paragraph}</p>
                ))}
              </div>
            </details>
          ))}
        </div>
      </div>
      <JsonLd data={faqJsonLd(items)} />
    </section>
  );
}
