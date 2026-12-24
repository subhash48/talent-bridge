/*
 * The evidence demo ("Read the experience, not just the keywords"): one fictional application read two ways. Pure,
 * so tests/evidence-demo.test.mjs covers it.
 *
 * A keyword filter looks for each requirement's exact words; keywordFound() really does that, on the résumé shown, so
 * the demo never claims a miss the text doesn't have. Hirvello's reading is each requirement's status, its quoted
 * passage and the context it was used in, in the product's own words (types/career.ts STATUS_LABELS, the evidence
 * engine's context labels). There is no score anywhere, as in the product.
 *
 * The built-in sample was run through the evidence engine itself (backend/app/services/evidence, hirvello-evidence-1.0,
 * December 2026): the statuses and context lines below are what it returned for this résumé and these criteria. The
 * Marketing Studio can replace the sample (an "Evidence demo"); whatever it holds falls back to this one when unusable.
 */
import { clean } from "@/lib/cms/shape";

export type DemoStatus = "evidenced" | "partially_evidenced" | "related" | "needs_verification" | "not_evidenced";
export const DEMO_STATUSES: readonly DemoStatus[] = ["evidenced", "partially_evidenced", "related", "needs_verification", "not_evidenced"];

export type DemoRequirement = {
  key: string;
  /** The requirement, as the job states it. */
  label: string;
  importance: "required" | "preferred";
  /** The words a keyword filter searches for (the requirement itself, unless the editor wrote others). */
  keyword: string;
  status: DemoStatus;
  /** What Hirvello says about it: "Led work using it.", "Listed as a skill, but not described in use." */
  note: string;
  /** The passage from the résumé that shows it (one of its lines), if any. */
  quote?: string;
  /** The words in that passage that count, highlighted: "UX research" for User research. */
  match?: string;
};

export type DemoSample = {
  role: string;
  applicant: string;
  resume: { heading: string; lines: string[] }[];
  requirements: DemoRequirement[];
};

export const BUILT_IN_SAMPLE: DemoSample = {
  role: "Product Designer",
  applicant: "Applicant A",
  resume: [
    {
      heading: "Experience",
      lines: [
        "Product Designer, Northwind Retail · 2021–present",
        "Led the design system used by four product teams.",
        "Prototyped the new checkout in Figma and shipped it; drop-off fell 18% in its first quarter.",
        "Ran UX research interviews with 30 store managers.",
      ],
    },
    { heading: "Skills", lines: ["Figma, Sketch, Prototyping"] },
  ],
  requirements: [
    {
      key: "figma",
      label: "Figma",
      importance: "required",
      keyword: "Figma",
      status: "evidenced",
      note: "Used in production.",
      quote: "Prototyped the new checkout in Figma and shipped it; drop-off fell 18% in its first quarter.",
      match: "Figma",
    },
    {
      key: "design-systems",
      label: "Design systems",
      importance: "required",
      keyword: "Design systems",
      status: "evidenced",
      note: "Led work using it.",
      quote: "Led the design system used by four product teams.",
      match: "design system",
    },
    {
      key: "user-research",
      label: "User research",
      importance: "required",
      keyword: "User research",
      status: "evidenced",
      note: "Used professionally.",
      quote: "Ran UX research interviews with 30 store managers.",
      match: "UX research",
    },
    {
      key: "prototyping",
      label: "Prototyping",
      importance: "preferred",
      keyword: "Prototyping",
      status: "partially_evidenced",
      note: "Listed as a skill, but not described in use.",
      quote: "Figma, Sketch, Prototyping",
      match: "Prototyping",
    },
    {
      key: "adobe-xd",
      label: "Adobe XD",
      importance: "preferred",
      keyword: "Adobe XD",
      status: "related",
      note: "Not shown directly. Related experience is: Figma (design tools, like Adobe XD). A person decides whether it transfers.",
      quote: "Prototyped the new checkout in Figma and shipped it; drop-off fell 18% in its first quarter.",
      match: "Figma",
    },
  ],
};

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A pattern for the keyword as a whole word or phrase, ignoring case: "design systems" doesn't match "design system". */
function keywordPattern(keyword: string): RegExp | null {
  const words = keyword.trim().split(/\s+/).filter(Boolean).map(escape);
  if (!words.length) return null;
  return new RegExp(`(?<![\\p{L}\\p{N}])${words.join("\\s+")}(?![\\p{L}\\p{N}])`, "iu");
}

/** Where the keyword appears in a line, as a keyword filter would find it: [start, end], or null. */
export function keywordIn(line: string, keyword: string): [number, number] | null {
  const match = keywordPattern(keyword)?.exec(line);
  return match ? [match.index, match.index + match[0].length] : null;
}

/** Whether a keyword filter finds the requirement's exact words anywhere in the résumé. */
export function keywordFound(sample: Pick<DemoSample, "resume">, keyword: string): boolean {
  return sample.resume.some((section) => section.lines.some((line) => keywordIn(line, keyword) !== null));
}

/** The two readings' totals: how many keywords a filter finds, and how many requirements have each status. */
export function readings(sample: DemoSample): { keywords: number; total: number; statuses: Record<DemoStatus, number> } {
  const statuses = Object.fromEntries(DEMO_STATUSES.map((status) => [status, 0])) as Record<DemoStatus, number>;
  for (const requirement of sample.requirements) statuses[requirement.status] += 1;
  return { keywords: sample.requirements.filter((requirement) => keywordFound(sample, requirement.keyword)).length, total: sample.requirements.length, statuses };
}

/** The Marketing Studio's sample fields (studio/schemas/evidence.ts). */
export type CmsEvidenceSample = {
  role?: string;
  applicant?: string;
  resume?: { heading?: string; lines?: string[] }[] | null;
  requirements?: { _key?: string; label?: string; importance?: string; keyword?: string; status?: string; note?: string; quote?: string; match?: string }[] | null;
};

/** The evidence demo's words and sample as the Marketing Studio writes them (studio/schemas/evidence.ts). */
export type CmsEvidenceDemo = CmsEvidenceSample & { eyebrow?: string; title?: string; accent?: string; intro?: string; hidden?: boolean };

const line = (value: unknown, max: number) => {
  const cleaned = clean(value);
  return typeof cleaned === "string" ? cleaned.replace(/\s+/g, " ").trim().slice(0, max) : "";
};

/**
 * The editor's sample, when it's usable: a role, one to four résumé sections with lines, and two to six requirements,
 * each with a label, a status from the product's list and a note. Otherwise the built-in sample, whole: a half-edited
 * sample never mixes with the built-in one.
 */
export function usableSample(input: CmsEvidenceSample | null | undefined): DemoSample {
  if (!input) return BUILT_IN_SAMPLE;
  const resume = (input.resume ?? [])
    .map((section) => ({ heading: line(section?.heading, 40), lines: (section?.lines ?? []).map((value) => line(value, 200)).filter(Boolean).slice(0, 8) }))
    .filter((section) => section.heading && section.lines.length)
    .slice(0, 4);
  const requirements = (input.requirements ?? []).flatMap((item, index): DemoRequirement[] => {
    const label = line(item?.label, 50);
    const status = clean(item?.status);
    const note = line(item?.note, 220);
    if (!label || !note || !(DEMO_STATUSES as readonly unknown[]).includes(status)) return [];
    const quote = line(item?.quote, 200);
    const match = line(item?.match, 60);
    return [
      {
        key: line(item?._key, 40) || `requirement-${index}`,
        label,
        importance: clean(item?.importance) === "preferred" ? "preferred" : "required",
        keyword: line(item?.keyword, 50) || label,
        status: status as DemoStatus,
        note,
        ...(quote ? { quote } : {}),
        ...(quote && match ? { match } : {}),
      },
    ];
  });
  const role = line(input.role, 60);
  if (!role || !resume.length || requirements.length < 2 || requirements.length > 6) return BUILT_IN_SAMPLE;
  return { role, applicant: line(input.applicant, 40) || "Applicant A", resume, requirements };
}

/** The home page's words around the demo (studio/configuration/initial-content.ts starts the Studio with the same). */
export const EVIDENCE_DEFAULTS = {
  eyebrow: "Evidence, not keywords",
  title: "Read the experience.\nNot just the keywords.",
  accent: "Not just the keywords.",
  intro:
    "A keyword filter looks for a job’s exact words. Hirvello quotes what each applicant actually did, says how they used each skill, and leaves the decision to a person.",
};

/** For recruiters' words, likewise. */
export const RECRUITER_EVIDENCE_DEFAULTS: typeof EVIDENCE_DEFAULTS = {
  eyebrow: "See the evidence",
  title: "Every requirement, beside\nthe line that shows it.",
  accent: "the line that shows it.",
  intro:
    "Hirvello reads each application against the requirements you set. It quotes the résumé, says how each skill was used and marks what’s worth asking about. There’s no score: your team decides.",
};
