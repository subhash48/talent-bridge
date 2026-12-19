import type { Metadata } from "next";

import { ProductSection } from "@/components/site/ProductSection";
import { SitePage } from "@/components/site/SitePage";
import { routeMetadata } from "@/lib/cms/content";

const FALLBACK = {
  title: "Product",
  description:
    "What Hirvello does: it notices which candidates are waiting, drafts the update for a recruiter to approve, shows candidates where they stand, helps them prepare, and gives small businesses Simple Hire.",
};

// The SEO Manager in the Marketing Studio can override this page's title, description and sharing image.
export function generateMetadata(): Promise<Metadata> {
  return routeMetadata("/product", FALLBACK);
}

export default function ProductPage() {
  return (
    <SitePage>
      <ProductSection />
    </SitePage>
  );
}
