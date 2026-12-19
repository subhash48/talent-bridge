import type { Metadata } from "next";

import { HomePage } from "@/components/site/home/HomePage";
import { getHomePage, getRouteSeo, getSiteSettings } from "@/lib/cms/content";
import { buildMetadata } from "@/lib/cms/metadata";
import { EXPERIENCES } from "@/lib/experiences";

const { meta } = EXPERIENCES.business;

// The SEO Manager in the Marketing Studio can override this page's title, description and sharing image.
export async function generateMetadata(): Promise<Metadata> {
  const [seo, settings] = await Promise.all([getRouteSeo("/business"), getSiteSettings()]);
  return buildMetadata({ path: "/business", fallback: { absoluteTitle: meta.title, description: meta.description }, seo, settings });
}

// Hirvello Business HQ: Bobby for anyone hiring, from a café to a recruiting team. Open to everyone, signed in or
// not (unlike /, which takes a signed-in person to their own workspace).
export default async function Business() {
  const [home, settings] = await Promise.all([getHomePage(), getSiteSettings()]);
  return <HomePage experience="business" home={home} settings={settings} />;
}
