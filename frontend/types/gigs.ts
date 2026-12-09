// Hirvello Gigs (camelCase; the API's shapes are backend/app/schemas/gigs.py).

export type GigCategory = "tutoring" | "academic" | "sports_coaching" | "language" | "fitness" | "design" | "video" | "web" | "admin" | "part_time" | "other";
export type GigMode = "remote" | "in_person" | "either";
export type GigUnit = "hour" | "session" | "week" | "month" | "fixed";
export type GigStatus = "draft" | "published" | "under_review" | "closed" | "removed";
export type ResponseStatus = "submitted" | "shortlisted" | "selected" | "declined" | "withdrawn";

export const GIG_CATEGORIES: { value: GigCategory; label: string }[] = [
  { value: "tutoring", label: "Tutoring" },
  { value: "academic", label: "Academic help" },
  { value: "sports_coaching", label: "Sports coaching" },
  { value: "language", label: "Language lessons" },
  { value: "fitness", label: "Personal training" },
  { value: "design", label: "Graphic design" },
  { value: "video", label: "Video editing" },
  { value: "web", label: "Website development" },
  { value: "admin", label: "Administrative help" },
  { value: "part_time", label: "Part-time help" },
  { value: "other", label: "Other" },
];

export type GigPerson = { displayName: string; memberSince: string; emailVerified: boolean; headline: string | null; skills: string[] };

export type GigFields = {
  title: string;
  category: GigCategory;
  description: string;
  mode: GigMode;
  location: string | null;
  budgetMin: number | null;
  budgetMax: number | null;
  currency: string;
  paymentUnit: GigUnit;
  recurrence: "one_time" | "recurring";
  sessionsPerWeek: number | null;
  duration: string | null;
  schedule: string | null;
  skills: string[];
  contactPreference: "in_app" | "video_call" | "phone_after_agreement";
  deadline: string | null;
};

export type GigSummary = Omit<GigFields, "description" | "duration" | "contactPreference"> & {
  id: string;
  categoryLabel: string;
  publishedAt: string | null;
  status: GigStatus;
  owner: GigPerson;
  excerpt: string;
};

export type GigDetail = GigSummary & {
  description: string;
  duration: string | null;
  contactPreference: GigFields["contactPreference"];
  responseCount: number | null;
  isOwner: boolean;
  myResponseId: string | null;
  saved: boolean;
  moderationNote: string | null;
};

export type GigPage = { items: GigSummary[]; total: number; limit: number; offset: number };

export type GigQuery = {
  q: string;
  category: GigCategory | null;
  mode: "remote" | "in_person" | null;
  location: string;
  budgetMin: string;
  recurrence: "one_time" | "recurring" | null;
  page: number;
};

export const EMPTY_GIG_QUERY: GigQuery = { q: "", category: null, mode: null, location: "", budgetMin: "", recurrence: null, page: 1 };

export type GigDraft = { fields: GigFields | null; problems: string[]; generator: "ai" | "rules" };

export type GigResponse = {
  id: string;
  gigId: string;
  gigTitle: string;
  status: ResponseStatus;
  message: string;
  proposedRate: string | null;
  availability: string | null;
  createdAt: string;
  updatedAt: string;
  responder: GigPerson | null;
  requester: GigPerson | null;
  unread: number;
  blocked: boolean;
};

export type GigThread = {
  response: GigResponse;
  messages: { id: string; mine: boolean; body: string; createdAt: string }[];
  canSend: boolean;
  note: string | null;
};

export type GigBlock = { id: string; displayName: string; createdAt: string };

const UNIT_WORDS: Record<GigUnit, string> = { hour: "an hour", session: "a session", week: "a week", month: "a month", fixed: "in total" };
const SYMBOLS: Record<string, string> = { USD: "$", GBP: "£", EUR: "€" };

/** "$15–$20 an hour", "Up to $20 an hour", "$300 in total", or null without a budget. */
export function gigBudget(gig: Pick<GigFields, "budgetMin" | "budgetMax" | "currency" | "paymentUnit">): string | null {
  const symbol = SYMBOLS[gig.currency] ?? `${gig.currency} `;
  const per = UNIT_WORDS[gig.paymentUnit];
  if (gig.budgetMin != null && gig.budgetMax != null && gig.budgetMin !== gig.budgetMax) return `${symbol}${gig.budgetMin}–${symbol}${gig.budgetMax} ${per}`;
  const value = gig.budgetMax ?? gig.budgetMin;
  if (value == null) return null;
  return gig.budgetMin == null ? `Up to ${symbol}${value} ${per}` : `${symbol}${value} ${per}`;
}

/** "Remote", "In person · Austin", "Remote or in person · Austin". */
export function gigWhere(gig: Pick<GigFields, "mode" | "location">): string {
  const mode = { remote: "Remote", in_person: "In person", either: "Remote or in person" }[gig.mode];
  return gig.mode !== "remote" && gig.location ? `${mode} · ${gig.location}` : mode;
}
