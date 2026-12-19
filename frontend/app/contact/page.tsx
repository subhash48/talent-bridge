import type { Metadata } from "next";

import { ContactSection } from "@/components/site/ContactSection";
import { SitePage } from "@/components/site/SitePage";
import { routeMetadata } from "@/lib/cms/content";

const FALLBACK = {
  title: "Contact",
  description: "Reach Hirvello's business team or customer support, with the contact form or by email.",
};

// The SEO Manager in the Marketing Studio can override this page's title, description and sharing image.
export function generateMetadata(): Promise<Metadata> {
  return routeMetadata("/contact", FALLBACK);
}

export default function ContactPage() {
  return (
    <SitePage>
      <ContactSection />
    </SitePage>
  );
}
