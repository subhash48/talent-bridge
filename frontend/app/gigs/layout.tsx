import type { Metadata } from "next";
import type { ReactNode } from "react";

import { SitePage } from "@/components/site/SitePage";

export const metadata: Metadata = {
  description:
    "Tutoring, coaching, design and more: requests from people on Hirvello, and a way to post your own.",
};

// Hirvello Gigs, on the website's sky with its header and footer. Nothing here needs an account: proxy.ts only
// guards /recruiter, /candidate and /hire. The loading skeletons and "isn't open" page render inside this frame too.
export default function GigsLayout({ children }: { children: ReactNode }) {
  return <SitePage>{children}</SitePage>;
}
