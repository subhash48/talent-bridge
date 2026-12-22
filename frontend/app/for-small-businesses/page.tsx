import type { Metadata } from "next";

import { SmallBusinessSection } from "@/components/site/SmallBusinessSection";
import { Sections } from "@/components/cms/sections/Sections";
import { FaqSection } from "@/components/site/FaqSection";
import { SitePage } from "@/components/site/SitePage";
import { getSmallBusinessPage, getSiteSettings } from "@/lib/cms/content";
import { buildMetadata } from "@/lib/cms/metadata";

const FALLBACK = {
  title: "For small businesses",
  description: "Simple Hire: say who you need, typed or out loud, and Hirvello prepares the job and the messages for you to approve.",
};

export async function generateMetadata(): Promise<Metadata> {
  const [page, settings] = await Promise.all([getSmallBusinessPage(), getSiteSettings()]);
  return buildMetadata({ path: "/for-small-businesses", fallback: FALLBACK, seo: page?.seo, settings });
}

// The words come from the Marketing Studio when it has them (SmallBusinessSection falls back to its own copy, field by field).
export default async function ForSmallBusinessesPage() {
  const page = await getSmallBusinessPage();
  return (
    <SitePage previewPath="/for-small-businesses">
      <SmallBusinessSection content={page} />
      <Sections sections={page?.sections} document={{ id: "smallBusinessPage", type: "smallBusinessPage", field: "sections" }} />
      <FaqSection faqs={page?.faqs} />
    </SitePage>
  );
}
