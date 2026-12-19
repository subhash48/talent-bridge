import type { Metadata } from "next";

import { CompanyCareersSection } from "@/components/site/CompanyCareersSection";
import { SitePage } from "@/components/site/SitePage";
import { routeMetadata } from "@/lib/cms/content";

const FALLBACK = {
  title: "Careers",
  description: "Working at Hirvello, a beta working on one problem: people who apply, interview and then hear nothing back.",
};

// The SEO Manager in the Marketing Studio can override this page's title, description and sharing image.
export function generateMetadata(): Promise<Metadata> {
  return routeMetadata("/about/careers", FALLBACK);
}

// Working at Hirvello. The job board, the open roles of the companies hiring with Hirvello, is /jobs.
export default function CompanyCareersPage() {
  return (
    <SitePage>
      <CompanyCareersSection />
    </SitePage>
  );
}
