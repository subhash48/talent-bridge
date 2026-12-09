// Links that leave Hirvello: an employer's own job page or application form, a learning resource. Every one goes
// through safeExternalUrl, so only an https address with a real host and no embedded credentials is ever rendered
// as a link (never javascript:, data:, http: or a lookalike such as https://user@evil.example). The link itself
// opens in a new tab without telling the other site where it came from (EXTERNAL_LINK_PROPS).

/** The address if it's safe to link to from Hirvello, else null. */
export function safeExternalUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !url.hostname.includes(".") || url.username || url.password) return null;
  return url.href;
}

/** The host to show next to an external link ("boards.greenhouse.io"), so people see where it goes. */
export function externalHost(value: string | null | undefined): string | null {
  const safe = safeExternalUrl(value);
  return safe ? new URL(safe).hostname.replace(/^www\./, "") : null;
}

/** For an <a> that leaves Hirvello: a new tab, no window.opener, no referrer, and no endorsement for search engines. */
export const EXTERNAL_LINK_PROPS = { target: "_blank", rel: "noopener noreferrer nofollow" } as const;
