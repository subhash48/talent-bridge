import type { ReactNode } from "react";

import { DesignTokens } from "@/components/cms/DesignTokens";
import { PreviewBar } from "@/components/cms/PreviewBar";
import { MotionRuntime } from "@/components/motion/MotionRuntime";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteHeader } from "@/components/site/SiteHeader";
import { getDesignSettings, getNavigation } from "@/lib/cms/content";
import { isPreview } from "@/lib/cms/fetch";
import { footerColumnsFrom, headerLinksFrom } from "@/lib/cms/navigation";
import { motionAttributes, motionSettings } from "@/lib/motion";

/** The first stop for a keyboard: hidden until focused, then a pill at the top left that jumps past the header. */
export function SkipLink() {
  return (
    <a
      href="#main"
      className="sr-only rounded-full bg-ink px-4 py-2 text-[0.875rem] font-medium text-canvas focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60]"
    >
      Skip to content
    </a>
  );
}

/**
 * A page of the public website: the floating header, the page (clear of the header) on the sky, the footer, and (for
 * an editor in preview mode only) the preview bar. previewPath is where Exit preview returns to. The root carries the
 * site's motion (lib/motion.ts), which MotionRuntime starts; in the Studio's Preview the page stays still.
 */
export async function SitePage({ children, previewPath }: { children: ReactNode; previewPath?: string }) {
  const [navigation, preview, design] = await Promise.all([getNavigation(), isPreview(), getDesignSettings()]);
  return (
    <div className="cms-site sky-backdrop flex min-h-dvh flex-col" {...motionAttributes(motionSettings(design), { preview })}>
      <DesignTokens />
      <MotionRuntime />
      <SkipLink />
      <SiteHeader links={headerLinksFrom(navigation)} />
      <main id="main" className="flex-1 pt-24 sm:pt-28">{children}</main>
      <SiteFooter columns={footerColumnsFrom(navigation)} tagline={navigation?.footerTagline} />
      <PreviewBar path={previewPath} />
    </div>
  );
}

type PolicyPageProps = { title: string; updated: string; summary: ReactNode; children: ReactNode };

/** Privacy and Terms: a readable column, with a plain note that it's a draft and not legal advice. */
export function PolicyPage({ title, updated, summary, children }: PolicyPageProps) {
  return (
    <SitePage>
      <article className="mx-auto w-full max-w-[52rem] px-5 py-10 sm:px-8 sm:py-14">
        <div className="sky-card rounded-[28px] px-6 py-8 sm:px-12 sm:py-12">
          <h1 className="text-[clamp(2.25rem,4vw,3.25rem)] leading-[1.04] font-normal tracking-[-0.04em] text-ink">{title}</h1>
          <p className="mt-2.5 text-sm text-faint">Last updated {updated}</p>
          <div className="mt-6 rounded-[14px] bg-caution/[0.06] px-5 py-4 text-sm leading-relaxed text-charcoal ring-1 ring-caution/20">
            {summary}
          </div>
          <div className="mt-10 flex flex-col gap-8 text-[1rem] leading-relaxed text-pretty text-charcoal [&_h2]:text-[1.375rem] [&_h2]:font-medium [&_h2]:tracking-[-0.02em] [&_h2]:text-ink [&_li]:mt-1.5 [&_ul]:mt-2 [&_ul]:list-disc [&_ul]:pl-5">
            {children}
          </div>
        </div>
      </article>
    </SitePage>
  );
}
