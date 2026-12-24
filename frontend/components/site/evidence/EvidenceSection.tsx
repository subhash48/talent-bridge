import { EvidenceDemo } from "@/components/site/evidence/EvidenceDemo";
import { SectionIntro } from "@/components/site/SectionIntro";
import { text } from "@/lib/cms/shape";
import { usableSample, type CmsEvidenceSample } from "@/lib/evidence-demo";
import { cn } from "@/lib/utils";

/** The evidence demo's words and sample as the Marketing Studio writes them (studio/schemas/evidence.ts). */
export type CmsEvidenceDemo = CmsEvidenceSample & { eyebrow?: string; title?: string; accent?: string; intro?: string; hidden?: boolean };

export const EVIDENCE_DEFAULTS = {
  eyebrow: "Evidence, not keywords",
  title: "Read the experience.\nNot just the keywords.",
  accent: "Not just the keywords.",
  intro:
    "A keyword filter looks for a job’s exact words. Hirvello quotes what each applicant actually did, says how they used each skill, and leaves the decision to a person.",
};

/**
 * "Read the experience. Not just the keywords.": the section around the evidence demo (EvidenceDemo), opened the way
 * every approved section is. The words and the sample can come from the Marketing Studio (the home page's Evidence
 * demo, For recruiters, or an Evidence demo section on any page); every empty field shows the built-in copy, and a
 * sample that isn't usable shows the built-in one, whole.
 */
export function EvidenceSection({
  content,
  id = "evidence",
  className,
}: {
  content?: CmsEvidenceDemo | null;
  id?: string;
  className?: string;
}) {
  const title = text(content?.title, EVIDENCE_DEFAULTS.title);
  const accent = content?.title?.trim() ? content.accent : EVIDENCE_DEFAULTS.accent;
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={cn("scroll-mt-20 px-5 py-20 sm:px-8 sm:py-24 lg:px-16 lg:py-28", className)}>
      <div className="mx-auto w-full max-w-[1320px]">
        <SectionIntro id={`${id}-title`} eyebrow={text(content?.eyebrow, EVIDENCE_DEFAULTS.eyebrow)} title={title} accent={accent} intro={text(content?.intro, EVIDENCE_DEFAULTS.intro)} />
        <EvidenceDemo sample={usableSample(content)} />
      </div>
    </section>
  );
}
