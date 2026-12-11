/** Something waiting for the candidate (GET /candidate/notices). Mirrors backend/app/schemas/notices.py. */
export type PortalNotice = {
  /** Changes when there's something new to say, so a dismissed badge comes back. */
  id: string;
  kind: "question" | "gig" | "alert";
  title: string;
  description?: string;
  href: string;
  /** Someone is waiting for the candidate. */
  attention: boolean;
  applicationId?: string;
};
