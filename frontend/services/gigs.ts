import { camelize, snakeize } from "@/lib/case";
import { USE_MOCK_API, ApiError, apiFetch } from "@/services/api";
import type { GigBlock, GigDetail, GigDraft, GigFields, GigPage, GigQuery, GigResponse, GigSummary, GigThread } from "@/types/gigs";
import { GIG_CATEGORIES } from "@/types/gigs";

// Hirvello Gigs. Discovery is public; everything else acts as the signed-in candidate, and the API checks that
// every request, response and conversation is theirs.

const send = (method: string, body?: unknown): RequestInit => ({ method, ...(body === undefined ? {} : { body: JSON.stringify(snakeize(body)) }) });

const PAGE = 20;

/** The board's state from its URL, defensively: anything unknown is dropped. */
export function parseGigQuery(params: URLSearchParams): GigQuery {
  const category = params.get("category");
  const mode = params.get("mode");
  const recurrence = params.get("recurrence");
  const page = Number(params.get("page"));
  const budget = (params.get("budget") ?? "").replace(/\D/g, "").slice(0, 6);
  return {
    q: (params.get("q") ?? "").trim().slice(0, 100),
    category: GIG_CATEGORIES.some((item) => item.value === category) ? (category as GigQuery["category"]) : null,
    mode: mode === "remote" || mode === "in_person" ? mode : null,
    location: (params.get("location") ?? "").trim().slice(0, 100),
    budgetMin: budget,
    recurrence: recurrence === "one_time" || recurrence === "recurring" ? recurrence : null,
    page: Number.isInteger(page) && page >= 1 && page <= 500 ? page : 1,
  };
}

/** The board's URL query for a state (no "?"); equal states give equal URLs. */
export function gigSearch(query: GigQuery): string {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.category) params.set("category", query.category);
  if (query.mode) params.set("mode", query.mode);
  if (query.location) params.set("location", query.location);
  if (query.budgetMin) params.set("budget", query.budgetMin);
  if (query.recurrence) params.set("recurrence", query.recurrence);
  if (query.page > 1) params.set("page", String(query.page));
  return params.toString();
}

function apiParams(query: GigQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.category) params.set("category", query.category);
  if (query.mode) params.set("mode", query.mode);
  if (query.location) params.set("location", query.location);
  if (query.budgetMin) params.set("budget_min", query.budgetMin);
  if (query.recurrence) params.set("recurrence", query.recurrence);
  params.set("limit", String(PAGE));
  params.set("offset", String((query.page - 1) * PAGE));
  return params;
}

export async function findGigs(query: GigQuery, signedIn = false): Promise<GigPage> {
  if (USE_MOCK_API) return { items: [], total: 0, limit: PAGE, offset: 0 };
  return camelize(await apiFetch(`${signedIn ? "/candidate/gigs/browse" : "/gigs"}?${apiParams(query)}`));
}

/** A request; null when it isn't listed (or isn't yours). */
export async function getGig(id: string, signedIn = false): Promise<GigDetail | null> {
  if (USE_MOCK_API) return null;
  try {
    return camelize(await apiFetch(`${signedIn ? "/candidate/gigs" : "/gigs"}/${encodeURIComponent(id)}`));
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 422)) return null;
    throw error;
  }
}

export async function draftGig(text: string): Promise<GigDraft> {
  return camelize(await apiFetch("/candidate/gigs/draft", send("POST", { text })));
}

export async function myGigs(): Promise<GigDetail[]> {
  return camelize(await apiFetch("/candidate/gigs"));
}

export async function createGig(fields: GigFields): Promise<GigDetail> {
  return camelize(await apiFetch("/candidate/gigs", send("POST", fields)));
}

export async function updateGig(id: string, fields: Partial<GigFields>): Promise<GigDetail> {
  return camelize(await apiFetch(`/candidate/gigs/${id}`, send("PATCH", fields)));
}

export async function publishGig(id: string): Promise<GigDetail> {
  return camelize(await apiFetch(`/candidate/gigs/${id}/publish`, send("POST")));
}

export async function closeGig(id: string, reason: "filled" | "no_longer_needed" | "other"): Promise<GigDetail> {
  return camelize(await apiFetch(`/candidate/gigs/${id}/close`, send("POST", { reason })));
}

export async function responsesTo(gigId: string): Promise<GigResponse[]> {
  return camelize(await apiFetch(`/candidate/gigs/${gigId}/responses`));
}

export async function respondToGig(gigId: string, input: { message: string; proposedRate?: string | null; availability?: string | null }): Promise<GigResponse> {
  return camelize(await apiFetch(`/candidate/gigs/${gigId}/responses`, send("POST", input)));
}

export async function myResponses(): Promise<GigResponse[]> {
  return camelize(await apiFetch("/candidate/gig-responses"));
}

export async function setResponseStatus(responseId: string, status: "shortlisted" | "selected" | "declined"): Promise<GigResponse> {
  return camelize(await apiFetch(`/candidate/gig-responses/${responseId}`, send("PATCH", { status })));
}

export async function withdrawResponse(responseId: string): Promise<GigResponse> {
  return camelize(await apiFetch(`/candidate/gig-responses/${responseId}/withdraw`, send("POST")));
}

export async function gigThread(responseId: string): Promise<GigThread> {
  return camelize(await apiFetch(`/candidate/gig-responses/${responseId}/messages`));
}

export async function sendGigMessage(responseId: string, body: string): Promise<GigThread> {
  return camelize(await apiFetch(`/candidate/gig-responses/${responseId}/messages`, send("POST", { body })));
}

export async function reportGig(target: { gigId?: string; responseId?: string }, reason: string, details?: string): Promise<string> {
  return (await apiFetch<{ status: string }>("/candidate/gig-reports", send("POST", { ...target, reason, details: details || null }))).status;
}

export async function blockPerson(responseId: string): Promise<GigBlock[]> {
  return camelize(await apiFetch("/candidate/gig-blocks", send("POST", { responseId })));
}

export async function myBlocks(): Promise<GigBlock[]> {
  return camelize(await apiFetch("/candidate/gig-blocks"));
}

export async function unblock(blockId: string): Promise<GigBlock[]> {
  return camelize(await apiFetch(`/candidate/gig-blocks/${blockId}`, send("DELETE")));
}

export async function savedGigs(): Promise<GigSummary[]> {
  return camelize(await apiFetch("/candidate/saved-gigs"));
}

export async function saveGig(gigId: string, saved: boolean): Promise<void> {
  await apiFetch(`/candidate/saved-gigs/${gigId}`, send(saved ? "PUT" : "DELETE"));
}
