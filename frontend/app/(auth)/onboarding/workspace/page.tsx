import type { Metadata } from "next";

import { AUDIENCE_EYEBROW, AuthCard } from "@/components/auth/AuthCard";
import { WorkspaceSetupForm } from "@/components/auth/WorkspaceSetupForm";

export const metadata: Metadata = { title: "Set up your business" };

// Where a small business owner's verification email lands, signed in: the business's details. The API makes the
// Simple Hire workspace only for a verified email, never for a candidate's, and never a recruiting workspace.
export default function WorkspaceSetupPage() {
  return (
    <AuthCard
      wide
      eyebrow={AUDIENCE_EYEBROW.business}
      title="Tell us about your business"
      description="Your business's own space on Hirvello. Nobody else's applicants are ever in it."
    >
      <WorkspaceSetupForm />
    </AuthCard>
  );
}
