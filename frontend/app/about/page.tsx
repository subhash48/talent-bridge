import type { Metadata } from "next";

import { AboutSection } from "@/components/site/AboutSection";
import { SitePage } from "@/components/site/SitePage";
import { routeMetadata } from "@/lib/cms/content";

const FALLBACK = {
  title: "About",
  description: "Why Hirvello exists: people apply, interview and then hear nothing back. Hirvello shows recruiters who is waiting and tells candidates what happens next.",
};

// The SEO Manager in the Marketing Studio can override this page's title, description and sharing image.
export function generateMetadata(): Promise<Metadata> {
  return routeMetadata("/about", FALLBACK);
}

export default function AboutPage() {
  return (
    <SitePage>
      <AboutSection />
    </SitePage>
  );
}
