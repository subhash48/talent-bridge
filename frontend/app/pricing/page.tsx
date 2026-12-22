import { Info } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { Sections } from "@/components/cms/sections/Sections";
import { FaqSection } from "@/components/site/FaqSection";
import { PricingPlans } from "@/components/site/pricing/PricingPlans";
import { Section } from "@/components/site/Section";
import { SitePage } from "@/components/site/SitePage";
import { categoryFromSlug } from "@/lib/billing/catalog";
import { getPricingPage, getRouteSeo, getSiteSettings } from "@/lib/cms/content";
import { buildMetadata } from "@/lib/cms/metadata";

const FALLBACK = {
  title: "Pricing",
  description:
    "Plans for candidates, small businesses and recruiting teams. Candidates apply free, small businesses start free, and every plan shows exactly what it includes.",
};

/** Paid plans open when the owner switches payments on (NEXT_PUBLIC_PAYMENTS_LIVE=true, docs/billing.md). */
const PAYMENTS_LIVE = process.env.NEXT_PUBLIC_PAYMENTS_LIVE === "true";

const BETA_NOTICE =
  "Hirvello is in beta: every plan's features are open to everyone and nothing is charged. These prices apply once paid plans open, and we'll tell you before anything changes.";

/** The questions everyone asks about pricing. The Marketing Studio's FAQs replace these when it has some. */
const FAQS = [
  {
    question: "Do candidates ever pay to apply?",
    answer:
      "No. Finding jobs, applying and following your applications are free on every plan. Paid plans add AI help for you: résumé analysis, application drafts and interview preparation.",
  },
  {
    question: "Does paying change how employers see my application?",
    answer:
      "No. Employers never see your plan, and it plays no part in how applications are reviewed, ordered or decided. Every candidate's application is treated the same.",
  },
  {
    question: "How does annual billing work?",
    answer:
      "You pay for ten months and get twelve. Switching from monthly to annual applies straight away, and you pay the difference for the rest of the year; switching back to monthly applies at your next renewal.",
  },
  {
    question: "What happens when I upgrade or downgrade?",
    answer:
      "An upgrade applies straight away, and you pay the difference for the rest of the period. A downgrade applies at the end of the period you've paid for. Nothing you've made is deleted either way: if you're over a smaller plan's limits, everything stays and you can't add more until you're back under.",
  },
  {
    question: "Can I cancel any time?",
    answer:
      "Yes. Your plan stays until the end of the period you've paid for, then you're on the free plan (or, for recruiting teams, your workspace stays and new jobs and seats wait for a plan). Your data stays.",
  },
  {
    question: "What are AI credits?",
    answer:
      "Each AI request uses a few credits, depending on how much work it is. Your plan's credits renew on the 1st of every month. If they run out, AI features give their standard answers until they renew. There's never an extra charge.",
  },
  {
    question: "Why do recruiting teams book a demo first?",
    answer:
      "Recruiting workspaces hold candidates' information, so we verify every organization and approve its workspace before it opens. Your plan is chosen after that, from your workspace. Paying never stands in for verification.",
  },
  {
    question: "How do payments work?",
    answer:
      "Payments are handled by Stripe. Hirvello never sees or stores your card details. You can update your payment method, download invoices and cancel from your billing page.",
  },
];

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

// The Pricing page document's SEO, or else what the SEO Manager set for the /pricing route before the page had one.
export async function generateMetadata(): Promise<Metadata> {
  const [page, routeSeo, settings] = await Promise.all([getPricingPage(), getRouteSeo("/pricing"), getSiteSettings()]);
  return buildMetadata({ path: "/pricing", fallback: FALLBACK, seo: page?.seo ?? routeSeo, settings });
}

/** Pricing: one category at a time (?for=candidates | small-businesses | recruiters), monthly or annual (?billing=annual). */
export default async function PricingPage({ searchParams }: Props) {
  const [params, page] = await Promise.all([searchParams, getPricingPage()]);
  const slug = typeof params.for === "string" ? params.for : undefined;
  const interval = params.billing === "annual" ? "year" : "month";
  const notice = page?.notice?.trim() || (PAYMENTS_LIVE ? null : BETA_NOTICE);
  return (
    <SitePage previewPath="/pricing">
      <Section
        level="h1"
        id="pricing"
        eyebrow={page?.eyebrow || "Pricing"}
        title={page?.title || "Simple plans for every side of hiring."}
        accent={page?.title ? page.accent : "every side of hiring."}
        intro={
          page?.intro ||
          "Candidates apply free. Small businesses start free. Recruiting teams start with a demo. Every plan says exactly what it includes, and what's still coming."
        }
      >
        {notice && (
          <p role="note" className="mt-10 flex max-w-[70ch] gap-3 rounded-[1rem] bg-accent-soft/70 px-4 py-3 text-[0.9375rem] leading-relaxed text-charcoal ring-1 ring-brand/10">
            <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-brand-ink" />
            {notice}
          </p>
        )}
        <PricingPlans
          initialCategory={categoryFromSlug(slug)}
          initialInterval={interval}
          copy={{ candidate: page?.candidate, small_business: page?.smallBusiness, recruiter: page?.recruiter }}
          comparisonTitle={page?.comparisonTitle}
          creditsTitle={page?.creditsTitle}
          creditsIntro={page?.creditsIntro}
        />
        <p className="mt-12 text-[0.875rem] text-stone">
          Prices are in US dollars, before any tax that applies. Need several workspaces or something else?{" "}
          <Link href="/contact" className="font-medium text-brand-ink underline-offset-4 hover:underline">
            Write to us
          </Link>
          .
        </p>
      </Section>
      <Sections sections={page?.sections} document={{ id: "pricingPage", type: "pricingPage", field: "sections" }} />
      <FaqSection faqs={page?.faqs} fallback={FAQS} />
    </SitePage>
  );
}
