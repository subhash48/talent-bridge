import type { Metadata } from "next";

import { CandidatesSection } from "@/components/site/CandidatesSection";
import { Sections } from "@/components/cms/sections/Sections";
import { FaqSection } from "@/components/site/FaqSection";
import { SitePage } from "@/components/site/SitePage";
import { getCandidatesPage, getSiteSettings } from "@/lib/cms/content";
import { buildMetadata } from "@/lib/cms/metadata";

const FALLBACK = {
  title: "For candidates",
  description: "One place for every application: where it stands, what happens next and how to prepare.",
};

export async function generateMetadata(): Promise<Metadata> {
  const [page, settings] = await Promise.all([getCandidatesPage(), getSiteSettings()]);
  return buildMetadata({ path: "/for-candidates", fallback: FALLBACK, seo: page?.seo, settings });
}

// The words come from the Marketing Studio when it has them (CandidatesSection falls back to its own copy, field by field).
export default async function ForCandidatesPage() {
  const page = await getCandidatesPage();
  return (
    <SitePage previewPath="/for-candidates">
      <CandidatesSection content={page} />
      <Sections sections={page?.sections} document={{ id: "candidatesPage", type: "candidatesPage", field: "sections" }} />
      <FaqSection faqs={page?.faqs} />
    </SitePage>
  );
}
