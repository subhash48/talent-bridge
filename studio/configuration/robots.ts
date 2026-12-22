/*
 * robots.txt within safe limits. The Studio may keep AI crawlers out and add public paths to keep crawlers away from;
 * it can never close the whole website, never open the portals, sign-in or the API (the website always disallows
 * those), and never write raw robots.txt. The website (frontend/lib/cms/sitemap.ts) applies the same rules again.
 */

/** Crawlers that collect pages to train AI models. */
export const AI_TRAINING_CRAWLERS = ["GPTBot", "ClaudeBot", "anthropic-ai", "Google-Extended", "Applebot-Extended", "CCBot", "Bytespider", "meta-externalagent"];

/** Crawlers that fetch pages to answer someone's question in an AI assistant or AI search. */
export const AI_ANSWER_CRAWLERS = ["OAI-SearchBot", "ChatGPT-User", "Claude-SearchBot", "Claude-User", "PerplexityBot", "Perplexity-User"];

export const AI_CRAWLER_CHOICES = [
  { title: "Allow AI assistants and AI search (recommended for answer engines)", value: "allow" },
  { title: "Allow AI search and assistants, keep out AI training crawlers", value: "no-training" },
  { title: "Keep out all AI crawlers", value: "block" },
];

const PATH = /^\/[a-z0-9][a-z0-9/_-]{0,99}$/;

/** What's wrong with an extra path to keep crawlers out of, or null. */
export function robotsPathProblem(path: string | undefined): string | null {
  if (!path) return "Give a path, e.g. /pilot-terms.";
  if (path === "/" || path === "/*") return "That would hide the whole website from search engines.";
  if (!PATH.test(path)) return "A path on the website: starts with /, then lowercase letters, numbers, hyphens and slashes (no * or $).";
  return null;
}
