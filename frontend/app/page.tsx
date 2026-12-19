import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { HomePage } from "@/components/site/home/HomePage";
import { homePath } from "@/lib/auth";
import { EXPERIENCES } from "@/lib/experiences";
import { getSignedInUser } from "@/lib/session";

const { meta } = EXPERIENCES.personal;

export const metadata: Metadata = {
  title: { absolute: meta.title },
  description: meta.description,
  alternates: { canonical: "/" },
  openGraph: { title: meta.title, description: meta.description, url: "/" },
};

// Signed in: straight to your workspace, by the role the API has on record. Signed out: Hirvello Personal, Bobby
// for people looking for work. Business HQ is at /business.
export default async function Home() {
  const user = await getSignedInUser();
  if (user) redirect(homePath(user));

  return <HomePage experience="personal" />;
}
