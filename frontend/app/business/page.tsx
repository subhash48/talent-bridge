import type { Metadata } from "next";

import { HomePage } from "@/components/site/home/HomePage";
import { EXPERIENCES } from "@/lib/experiences";

const { meta } = EXPERIENCES.business;

export const metadata: Metadata = {
  title: { absolute: meta.title },
  description: meta.description,
  alternates: { canonical: "/business" },
  openGraph: { title: meta.title, description: meta.description, url: "/business" },
};

// Hirvello Business HQ: Bobby for anyone hiring, from a café to a recruiting team. Open to everyone, signed in or
// not (unlike /, which takes a signed-in person to their own workspace).
export default function Business() {
  return <HomePage experience="business" />;
}
