import { EvidenceDemo } from "@/components/site/evidence/EvidenceDemo";
import { SectionIntro } from "@/components/site/SectionIntro";
import { text } from "@/lib/cms/shape";
import { EVIDENCE_DEFAULTS, usableSample, type CmsEvidenceDemo } from "@/lib/evidence-demo";
import { cn } from "@/lib/utils";

/**
 * "Read the experience. Not just the keywords.": the section around the evidence demo (EvidenceDemo), opened the way
 * every approved section is. The words and the sample can come from the Marketing Studio (the home page's Evidence
 * demo, For recruiters, or an Evidence demo section on any page); every empty field shows the built-in copy, and a
 * sample that isn't usable shows the built-in one, whole. `inset`: inside another section's frame (For recruiters), so
 * without padding or a frame of its own.
 */
export function EvidenceSection({
  content,
  id = "evidence",
  defaults = EVIDENCE_DEFAULTS,
  inset = false,
  className,
}: {
  content?: CmsEvidenceDemo | null;
  id?: string;
  defaults?: typeof EVIDENCE_DEFAULTS;
  inset?: boolean;
  className?: string;
}) {
  const title = text(content?.title, defaults.title);
  const accent = content?.title?.trim() ? content.accent : defaults.accent;
  const body = (
    <>
      <SectionIntro id={`${id}-title`} eyebrow={text(content?.eyebrow, defaults.eyebrow)} title={title} accent={accent} intro={text(content?.intro, defaults.intro)} />
      <EvidenceDemo sample={usableSample(content)} />
    </>
  );
  if (inset) {
    return (
      <section id={id} aria-labelledby={`${id}-title`} className={cn("scroll-mt-24", className)}>
        {body}
      </section>
    );
  }
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={cn("scroll-mt-20 px-5 py-20 sm:px-8 sm:py-24 lg:px-16 lg:py-28", className)}>
      <div className="mx-auto w-full max-w-[1320px]">{body}</div>
    </section>
  );
}
