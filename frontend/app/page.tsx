import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { HomePage } from "@/components/site/home/HomePage";
import { homePath } from "@/lib/auth";
import { getHomePage, getSiteSettings } from "@/lib/cms/content";
import { buildMetadata } from "@/lib/cms/metadata";
import { EXPERIENCES } from "@/lib/experiences";
import { getSignedInUser } from "@/lib/session";

const { meta } = EXPERIENCES.personal;

// The SEO comes from the Marketing Studio's Home page when it has some, else Hirvello Personal's own.
export async function generateMetadata(): Promise<Metadata> {
  const [home, settings] = await Promise.all([getHomePage(), getSiteSettings()]);
  return buildMetadata({ path: "/", fallback: { absoluteTitle: meta.title, description: meta.description }, seo: home?.seo, settings });
}

// Signed in: straight to your workspace, by the role the API has on record. Signed out: Hirvello Personal, Bobby
// for people looking for work, in the words the Marketing Studio has for it. Business HQ is at /business.
export default async function Home() {
  const user = await getSignedInUser();
  if (user) redirect(homePath(user));

  const [home, settings] = await Promise.all([getHomePage(), getSiteSettings()]);
  return <HomePage experience="personal" home={home} settings={settings} />;
}
