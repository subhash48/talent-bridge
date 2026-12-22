import type { Metadata } from "next";

import { RecruitersSection } from "@/components/site/RecruitersSection";
import { Sections } from "@/components/cms/sections/Sections";
import { FaqSection } from "@/components/site/FaqSection";
import { SitePage } from "@/components/site/SitePage";
import { getRecruitersPage, getSiteSettings } from "@/lib/cms/content";
import { buildMetadata } from "@/lib/cms/metadata";

const FALLBACK = {
  title: "For recruiters",
  description: "A recruiting workspace that keeps every candidate informed, with an AI assistant you stay in control of.",
};

export async function generateMetadata(): Promise<Metadata> {
  const [page, settings] = await Promise.all([getRecruitersPage(), getSiteSettings()]);
  return buildMetadata({ path: "/for-recruiters", fallback: FALLBACK, seo: page?.seo, settings });
}

// The words come from the Marketing Studio when it has them (RecruitersSection falls back to its own copy, field by field).
export default async function ForRecruitersPage() {
  const page = await getRecruitersPage();
  return (
    <SitePage previewPath="/for-recruiters">
      <RecruitersSection content={page} />
      <Sections sections={page?.sections} document={{ id: "recruitersPage", type: "recruitersPage", field: "sections" }} />
      <FaqSection faqs={page?.faqs} />
    </SitePage>
  );
}
