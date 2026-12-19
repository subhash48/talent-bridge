import { ChevronDown } from "lucide-react";

import { JsonLd } from "@/components/cms/JsonLd";
import { faqJsonLd } from "@/lib/cms/json-ld";
import { paragraphs, usableFaqs } from "@/lib/cms/shape";
import type { CmsFaq } from "@/lib/cms/types";
import { cn } from "@/lib/utils";

/**
 * Questions and answers the marketing team attached to a page in the Studio, each one a disclosure (the answer is in
 * the page for everyone, search engines included, and opens on click). The FAQPage structured data is built from the
 * same list, so it only ever describes what the page shows. No FAQs attached, no section.
 */
export function FaqSection({ faqs, id = "faq", className }: { faqs?: CmsFaq[] | null; id?: string; className?: string }) {
  const items = usableFaqs(faqs);
  if (!items.length) return null;
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={cn("scroll-mt-28 px-5 py-10 sm:px-8 sm:py-14", className)}>
      <div className="mx-auto w-full max-w-[880px]">
        <h2 id={`${id}-title`} className="text-[clamp(1.625rem,2.8vw,2.25rem)] leading-[1.15] font-semibold tracking-[-0.02em] text-balance text-ink">
          Questions and answers
        </h2>
        <div className="mt-6 divide-y divide-ink/[0.1] border-y border-ink/[0.1]">
          {items.map((faq) => (
            <details key={faq.id} className="group py-1">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-md py-4 text-[1.0625rem] font-semibold text-ink [&::-webkit-details-marker]:hidden">
                {faq.question}
                <ChevronDown aria-hidden className="size-5 shrink-0 text-brand-ink transition-transform duration-200 group-open:rotate-180" />
              </summary>
              <div className="flex flex-col gap-3 pb-5 text-[1rem] leading-relaxed text-pretty text-charcoal">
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
