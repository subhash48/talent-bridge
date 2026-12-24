# Hirvello Marketing Studio

The Marketing Studio is where the marketing team builds and edits the public website (www.hirvello.com) and the blog
without a code change or a deploy. It is a [Sanity](https://www.sanity.io) Studio in `studio/`, served at
**studio.hirvello.com** as its own Vercel project, separate from the website (Vercel, `frontend/`), the API (Railway,
`backend/`) and the database (Supabase).

The Studio controls public marketing pages only. It has no connection to Supabase, the API, candidates, recruiters,
employers, résumés, sign-in, billing or any secret, so nobody working in it can see or change them. Prices and plans come
from the billing catalog, never from the Studio. The website reads the Studio's published content through a read-only
token that stays on its server.

Until a Sanity project is set up, nothing changes: with `NEXT_PUBLIC_SANITY_PROJECT_ID` empty, the website shows its
built-in copy exactly as before.

## The Studio's sections

| Section | What's in it |
| --- | --- |
| **Website Builder** | **Website pages** (Home, For recruiters, For candidates, For small businesses, Pricing), **Landing pages**, **Reusable sections**, **Navigation and footer**, **Testimonials**; then **Design & Branding**, **SEO settings and redirects**, **Questions, answers and definitions (AEO)**, **Blog & Resources** (articles, authors, categories) and **Publishing** (drafts, waiting for review, approved, changes requested, recently changed) |
| **Preview** | The website with the drafts in place, inside the Studio: click any text to open the field it comes from. Each page also has a **Devices** view beside its form: desktop, tablet and phone widths side by side |
| **Media Library** | Every uploaded image, searchable and taggable (`sanity-plugin-media`) |
| **SEO Manager** | A checklist for every page and article, with search-result previews |
| **AEO Manager** | A checklist for questions, definitions, articles and the organization, with the structured data the site publishes |
| **Administration** | Whether the Studio is set up: its project, the website's documents (and **Create missing documents** from the live copy), who may do what, and the publish webhook's last deliveries |
| **Vision** | Sanity's query playground, for Administrators only |

Each page starts filled in with the website's current copy, so the first edit is a change and not a rewrite. An empty
field always means "use the built-in copy", so a half-finished document never leaves a hole in a page.

## Building pages

**Sections.** Pages are built from approved sections only: Hero, Features, Picture or video, Text, Gallery, Questions and
answers, Pricing, Call to action, Testimonials, Definitions, Comparison and Evidence demo. Each has an **appearance**
chosen from fixed options: background (page, surface, tint, brand), alignment (left, centre), width (narrow, standard,
wide) and how it comes in (see [Motion](#motion)). There is no section, field or setting for HTML, scripts, CSS or
animation code.

- **Home page**: its **Page layout** lists the sections under the hero. Drag to reorder, switch one off with **Hidden**,
  set one to **Still** (no entrance, no demonstration), or add page builder sections between the approved ones. An
  approved section left out of the layout isn't shown; with no layout, the page keeps its approved order. A section
  added to the website after a layout was saved (the **Evidence demo**, December 2026) shows after the section it
  follows (How it works) until the layout lists it; to take it off, hide it in the layout.
- **For recruiters, For candidates, For small businesses, Pricing**: extra sections after the page's own. For recruiters
  also has its own **Evidence demo** under the feature groups, with a switch to hide it.
- **Landing pages** at `www.hirvello.com/<address>`: built entirely from sections. The first should be a Hero, whose
  headline becomes the page's main heading. Addresses the website already uses (blog, jobs, login and the like) are
  refused.
- **Reusable sections**: written once, placed on several pages; a change reaches every page that uses it.
- **Pricing sections** show the plans from the billing catalog (`backend/app/billing/catalog.py`, the one checkout
  charges); the Studio refuses any text that states an amount.
- **Testimonials** show only when the person's permission to quote them is recorded.
- **Picture or video** sections can have a separate **picture for phones**. With autoplay on, a video plays only while
  it's on screen, has a pause button, and shows its picture instead when the visitor prefers reduced motion.
- **Evidence demo** (Home page, For recruiters, or a section on any page): one fictional application, read first by a
  keyword filter and then by Hirvello. Edit its words, or its whole sample: the job, a fictional résumé (one to four parts),
  and two to six requirements, each with the product's own status (Shown, Partly shown, Related experience, Worth
  clarifying, Not shown), one line on what the résumé shows and, optionally, the résumé line that shows it. The Studio
  refuses a note that reads like a score, rank or rating, and a quoted passage that isn't one of the résumé's lines. The
  website works out what the keyword filter finds by itself, from the résumé. Leave the sample empty to keep the built-in
  one, which was checked against Hirvello's evidence engine; a sample that isn't complete shows the built-in one, whole.
  Never use a real person's résumé.
- **Buttons and links** (sections, header and footer) go only to approved destinations: the website's public pages, a
  landing page, a live article, or the demo booking. An editor chooses the destination, never types an address.

## Design & Branding

Colours (brand, hero tone, page background, surfaces, headings, body text, button text), text size (15, 16 or 17 px),
heading weight, button shape, section spacing and the default theme. Colours are six-digit hex values; every other
setting is one of a fixed list. The Studio checks each colour pair for WCAG AA contrast as it's chosen, and the website
checks again: anything invalid or unreadable falls back to the approved design, so a bad value can't break a page or
inject CSS. The typeface stays the website's own.

Only Administrators can edit Design & Branding (the form is read-only for everyone else). Because it reaches every
marketing page, approving it starts with the list of pages it affects (below).

## Motion

The marketing pages move in one consistent way, written in code (`frontend/lib/motion.ts`,
`frontend/components/motion/`, the motion block of `frontend/app/globals.css`). Editors choose from presets; nobody types
a duration, a curve or any code.

**Design & Branding → Motion** (the whole website):

| Setting | Choices (the default first) | What it does |
| --- | --- | --- |
| Animate the website | On; Off | Off: every part is simply there, and demonstrations wait for a click |
| Intensity | Standard; Subtle; Expressive | How far parts travel as they come in, and how closely one part follows another |
| Speed | Standard; Relaxed; Quick | How long an entrance takes |
| Scrolling | Once, as each part comes into view; With the scroll | With the scroll ties entrances to the scroll, both ways, where the browser supports it; other browsers get Once |
| On phones | Lighter; The same as on a computer; None | For screens under 768 px. Lighter means shorter moves |
| Product demonstrations | Play by themselves when on screen; Wait for a click | The hero's laptop demo, the evidence demo, Meet Bobby's first conversation, videos set to autoplay |
| In Preview | Keep the page still; Play the motion | The Studio's preview only. Still lets you click any text without it moving away |

**Each section's appearance** (page builder): **Animation** None, Move in, Fade in, Zoom in or Unveil the headline; for
Move in, **Comes in from** (below, the left, the right); **Its parts come in** (one after another, or all together); and
**Intensity** (the site's, or subtle, standard or expressive for this section only). A section saved before these
choices keeps its meaning: move in from below, one part after another.

**Always, whatever the settings:**

- Nothing is hidden until the page's motion script is running. Without JavaScript, in print, and for visitors who
  prefer reduced motion, every part is simply there and demonstrations rest on their finished state.
- A page's own opening comes in as it loads. Its largest text is never wiped in, so it's painted at once.
- Demonstrations play only on screen, pause when the tab is hidden, and can always be replayed or paused by hand.
- There's no scroll hijacking: the page always scrolls at the visitor's pace.
- Changing the words changes nothing about the motion: entrances follow the parts, however many there are.

**For the marketing team: common tasks**

1. *Calmer site*: Design & Branding → Motion → Intensity **Subtle** (and Speed **Relaxed** for slower). Publish; every
   marketing page follows.
2. *No motion at all for a campaign*: Animate the website **Off**. Content and layout stay the same.
3. *One section still* (a long legal text, a pricing table): its Appearance → Animation **None**. On the Home page, set
   the layout item's Animation to **Still**.
4. *Demonstrations only on request* (a page shown on a stand, say): Product demonstrations **Wait for a click**.
5. *A different evidence sample* (for a campaign aimed at one trade): open the Evidence demo, fill in the job, the
   résumé and its requirements, preview, then publish. Keep it fictional and say only what the résumé shows.
6. *See the motion while editing*: In Preview **Play the motion**; set it back to still when done.

## SEO

Every page, landing page and article has an **SEO** group: search title, description, sharing title and description,
social image (with alt text), the kind of page for structured data (web page, about, contact, collection), a canonical
address and **Hide from search engines**. Pages the Studio doesn't build have entries under **SEO for other pages**.

| Feature | What it does |
| --- | --- |
| Metadata | Titles, descriptions, canonical addresses, Open Graph and X cards, rendered on the server |
| Sitemap (`/sitemap.xml`) | The public pages, the blog, live articles and published landing pages, without those hidden from search |
| robots.txt | Site settings → **Robots**: AI crawlers allowed, AI training crawlers kept out, or all AI crawlers kept out; extra public paths to keep crawlers away from. It can never close the whole website, and the portals, sign-in and the API are always off limits |
| Redirects | An old landing page or article address (`/old` or `/blog/old`) sent on to a landing page, a live article or an approved page, for good (308) or for now (307). Never to another site, never over a live page, never in a loop |
| Structured data | Organization and WebSite on the home page, BlogPosting and BreadcrumbList on articles, FAQPage where questions are shown, DefinedTermSet where definitions are shown. Built from what the page displays; no rating, review or claim markup, and no field for any |
| **SEO Manager** | Checks titles and descriptions (missing, too long, too short, duplicated), alternative text, heading order, a page without a main heading, broken internal links, hidden pages, canonical addresses elsewhere; shows how each page could look in Google on desktop and phone |

The SEO Manager's checks are common practice, not a score from Google. Search engines decide what they show and where,
and nothing in the Studio predicts or promises a ranking.

## AEO (answer engines)

Answer engines (AI assistants and AI search) quote content that is clear, current, sourced and attributable. The Studio
asks for exactly that:

- **Questions and answers** written once and placed on pages, landing pages and articles, each with a **short answer**
  (one quotable sentence, shown first), sources, who checked it and when.
- **Definitions** (term, one-sentence definition, more detail, sources), shown by a Definitions section.
- **Comparisons**: a table of 2 to 4 columns and up to 15 rows, with sources.
- **Articles** with key takeaways, a named author, sources (given to search engines as citations) and a review date
  shown on the article ("Reviewed … by …").
- **`/llms.txt`**: the public website in brief for AI assistants (pages, landing pages, articles, definitions,
  questions), built from published content only. It disappears when site settings keep all AI crawlers out.
- **AEO Manager**: flags figures without a source, promises ("guaranteed", "#1", "cited by ChatGPT"), answers never
  checked or not checked for six months, answers without a quotable first sentence, questions that aren't placed or are
  asked twice, articles without takeaways, author or review date, and missing organization details.

**Writing rules for the team.** No invented customers, numbers, awards, reviews or rankings, and no promise of a ranking
or of being cited by AI. An answer says only what is true of the product today. The Studio can't make anyone quote
Hirvello, and says so.

## How a change goes live

1. **Edit.** Changes save as a draft by themselves. Drafts are private: the website never shows them to visitors.
2. **Preview.** **Preview** (or a page's **Devices** view) shows the website with the drafts in place, with a bar that
   says "Preview: unpublished changes are showing". Only someone signed in to the Studio can open it.
3. **Ask for review** in the document's ⋯ menu.
4. **Approve or request changes.** A publisher (Editor or Administrator) approves, or sends it back. By default the person
   who asked can't approve their own change. A site-wide change (Design & Branding, navigation, site settings, a reusable
   section) shows the pages it affects, each with a preview link, and is approved only once someone confirms they've
   looked.
5. **Publish.** Publish stays closed until that exact version is approved: change the draft after approval and it needs
   approving again. An approval publishes once.
6. **Live.** Sanity calls the website's webhook (`/api/revalidate`), the website drops its cached copy, and the next
   visitor gets the new version, usually within seconds. No commit and no deploy.
7. **Restore.** A document's ⋯ menu → **History** lists its published versions; **Revert to revision** brings one back
   as a draft. A restored version goes through review again before it can be published.

Articles with a publication date in the future are **scheduled**: they appear within about ten minutes of that time.
If Sanity is unreachable, the website keeps working with its built-in copy and logs `[cms] ... could not be loaded`.

## Roles, and what each Sanity plan can enforce

Who may publish is enforced by Sanity itself, through each member's project role, not by the Studio's buttons. That depends
on the plan. As listed on sanity.io in December 2026 (check the current [pricing](https://www.sanity.io/pricing) before
choosing):

| | Free | Growth (per seat, per month) | Enterprise |
| --- | --- | --- | --- |
| Roles | Administrator, Viewer | adds Editor, Contributor, Developer | adds custom roles |
| A marketing editor who can't publish | **Not possible**: everyone who edits is an Administrator | **Contributor**: edits drafts; Sanity refuses their publish | a custom role |
| History kept | 3 days | 90 days | 365 days |

| Group | Sanity role | Can |
| --- | --- | --- |
| Marketing editors | **Contributor** | edit drafts, preview, ask for review |
| Content publishers | **Editor** | the above, approve, publish, unpublish, delete, restore |
| Engineering admins | **Administrator** | the above, Design & Branding, Create missing documents, Vision, members, tokens, webhooks, CORS |
| Read only | **Viewer** | look; every change is refused |

**The Growth plan is recommended.** On the Free plan the review step still works in the Studio, but it is a safeguard
against mistakes, not a permission: every editor is an Administrator, and an Administrator can publish through Sanity's
API, create tokens and change webhooks.

The review step is the Studio's own (`studio/configuration/actions.tsx`, `workflow.ts`). It records who asked, who
decided and when on the draft (the read-only **Review** field), approves a fingerprint of the content and the published
version it was given against, so what was approved is what gets published, once. Two rules are kept by the Studio, not
by Sanity's API: Design & Branding for Administrators only, and Publish waiting for an approval (an Editor could publish
through the API directly). Set `SANITY_STUDIO_REQUIRE_SECOND_APPROVER=false` to let one person ask and approve.

## Security

| Requirement | How it's met |
| --- | --- |
| No CMS write token in browser code | The website holds **no write token**. Its one token (`SANITY_API_READ_TOKEN`, a Viewer token) is read only on the server (`frontend/lib/cms/client.ts` imports `server-only`; no `NEXT_PUBLIC_` prefix). The Studio uses no token: each person signs in with their own Sanity account. The e2e run checks that no token or secret appears in any page, website bundle or Studio build. |
| Preview only for signed-in members | `/api/draft-mode/enable` accepts only a secret the Studio creates for a signed-in member, stored privately in Sanity and expiring within an hour. A guessed, expired or missing secret gets 401. Preview ends with **Exit preview** or when the browser closes. |
| Drafts out of public pages | Visitors' pages read only the `published` perspective; drafts are read only in preview, with the token, on the server. Draft ids (`drafts.…`) are private in Sanity, even in a public dataset. Click-to-edit markers exist only in preview. |
| No arbitrary code | No HTML, script or CSS field anywhere. Sections and appearances are fixed lists; design values are checked twice; rich text renders through Portable Text to React elements, unknown blocks render nothing, links are `https:`, `mailto:` or on-site only, and structured data is escaped. |
| Assets and links validated | Images: JPEG, PNG, WebP or AVIF only (no SVG), at most 8 MB, alt text required. External links, sources, canonical addresses and profiles: `https` only. The website loads images only from this project's folder on `cdn.sanity.io`. |
| Webhook protected | `/api/revalidate` accepts only POSTs signed with `SANITY_REVALIDATE_SECRET` (HMAC-SHA256), made in the last five minutes, under 64 KB. It answers 503 when no secret is set. All it can do is clear the content cache. |
| Framing | The website may be framed only by itself and the Studio (`frame-ancestors 'self' https://studio.hirvello.com`); the Studio refuses framing (`studio/vercel.json`), with `nosniff`, a strict referrer policy and `noindex`. |
| No access to private data | The Studio has no route to Supabase, the API, candidates, recruiters, sign-in, billing, GitHub or infrastructure: different service, different accounts, no shared keys. |

Uploaded images are public on `cdn.sanity.io` to anyone with the address, even in a private dataset. Never upload
anything confidential to the Studio.

## How the website reads content

All of it is in `frontend/lib/cms/`: `config.ts` (environment), `client.ts` (published and preview clients),
`queries.ts` (every GROQ query, named fields only), `fetch.ts` (cached ten minutes under the tag `cms`, which the webhook
clears; errors become "no content"), `content.ts` (one function per document), `shape.ts`, `sections.ts` (the page
builder's sections, the home layout), `design.ts` (tokens), `navigation.ts` and `destinations.ts` (approved links),
`redirects.ts`, `metadata.ts`, `json-ld.ts`, `sitemap.ts` (sitemap and robots.txt) and `llms.ts`. Sections render in
`components/cms/sections/Sections.tsx`; each built-in section keeps its copy beside it as the fallback.

## Setting it up

The Sanity project, the Studio's Vercel project and its domain exist already: studio.hirvello.com serves the Studio. Check
each step against the live project and finish what's missing; each needs someone with access to that account, and none
was changed by this work. DNS, the website's environment and the webhook need the owner's approval.

1. **Sanity project** at [sanity.io/manage](https://www.sanity.io/manage) (Growth recommended) with a `production`
   dataset, private if the plan offers it.
2. **Members**, with the roles above.
3. **CORS origins** (API → CORS origins): `https://studio.hirvello.com` and `http://localhost:3333` **with credentials**;
   `https://www.hirvello.com` without.
4. **Token** (API → Tokens): a **Viewer** token named "hirvello.com preview", for the website's server only
   (`SANITY_API_READ_TOKEN`).
5. **Studio on Vercel**: a new project from this repository with **root directory `studio`**. Environment:
   `SANITY_STUDIO_PROJECT_ID`, `SANITY_STUDIO_DATASET=production`, `SANITY_STUDIO_PREVIEW_ORIGIN=https://www.hirvello.com`.
   Add the domain `studio.hirvello.com`.
6. **DNS (Cloudflare)**: a CNAME `studio` → the target Vercel shows (usually `cname.vercel-dns.com`), DNS only (grey
   cloud). The website's own records don't change.
7. **Website environment** (the existing Vercel project): `NEXT_PUBLIC_SANITY_PROJECT_ID`,
   `NEXT_PUBLIC_SANITY_DATASET=production`, `NEXT_PUBLIC_SANITY_STUDIO_URL=https://studio.hirvello.com`,
   `NEXT_PUBLIC_SITE_URL=https://www.hirvello.com`, `SANITY_API_READ_TOKEN`, and `SANITY_REVALIDATE_SECRET` (e.g.
   `openssl rand -hex 32`). Redeploy once.
8. **Webhook** (API → Webhooks → Create):

   | Setting | Value |
   | --- | --- |
   | URL | `https://www.hirvello.com/api/revalidate` |
   | Dataset | `production` |
   | Trigger on | Create, Update, Delete |
   | Filter | `_type in ["homePage", "recruitersPage", "candidatesPage", "smallBusinessPage", "pricingPage", "landingPage", "sectionBlock", "navigation", "testimonial", "designSettings", "siteSettings", "routeSeo", "redirect", "faq", "definition", "post", "author", "category"]` |
   | Projection | `{_type, _id}` |
   | HTTP method | POST |
   | API version | `v2025-02-19` |
   | Drafts, versions | off (only publishing should clear the cache) |
   | Secret | the same value as `SANITY_REVALIDATE_SECRET` |

9. **First content**: **Administration** → **Create missing documents** (an Administrator) fills each page with the
   current copy. Review it, then publish. Until a page is published, the website keeps its built-in copy.
10. **Check**: Administration shows the project, documents and webhook in order. Edit a word on the home page, preview
    it, have it approved and published, and see it on www.hirvello.com within a minute; Administration then lists the
    webhook's delivery. Visit `/sitemap.xml`, `/robots.txt` and `/llms.txt`.

On both Vercel projects, turn on **Skip deployments when there are no changes to the root directory** (Project →
Settings → Git), so Studio changes don't rebuild the website and the other way round.

## Environment variables

**Website** (`frontend/.env.example`):

| Variable | Public? | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SITE_URL` | yes | The site's address for canonical links, the sitemap, llms.txt and cards (default `https://www.hirvello.com`) |
| `NEXT_PUBLIC_SANITY_PROJECT_ID` | yes | Empty: the CMS is off and the built-in copy shows |
| `NEXT_PUBLIC_SANITY_DATASET` | yes | Default `production` |
| `NEXT_PUBLIC_SANITY_STUDIO_URL` | yes | Default `https://studio.hirvello.com`; also the one origin allowed to frame the site |
| `SANITY_API_READ_TOKEN` | **no, server only** | Viewer token, for preview (and for reading a private dataset) |
| `SANITY_REVALIDATE_SECRET` | **no, server only** | Signs the webhook |
| `SANITY_API_HOST` | no | Tests only: points the website at the stand-in content lake |

**Studio** (`studio/.env.example`; all are built into the Studio's JavaScript and are not secrets):
`SANITY_STUDIO_PROJECT_ID`, `SANITY_STUDIO_DATASET`, `SANITY_STUDIO_PREVIEW_ORIGIN`,
`SANITY_STUDIO_REQUIRE_SECOND_APPROVER`, and for tests only `SANITY_STUDIO_API_HOST` (a loopback address; anything else
is ignored).

## Development and tests

```bash
cd studio && npm install && npm run dev     # http://localhost:3333, against the project in studio/.env
cd frontend && npm run dev                  # http://localhost:3000; set SANITY_STUDIO_PREVIEW_ORIGIN=http://localhost:3000
```

Checks in `studio/`: `npm run typecheck`, `npm run validate` (schema), `npm test` (review rules, design, slugs, impact,
the SEO and AEO checks), `npm run build`. The website's CMS code is covered by `frontend/tests/` (cms, sections, design,
redirects, robots, llms). End to end (`e2e/run.sh`), against a stand-in Sanity project (`e2e/fake-sanity.mjs`):

- `studio`: the real Studio, built and signed in as one synthetic person per role: documents created, edit, preview,
  review, approval, publish, the webhook, a restore, a design change with its affected pages, the SEO and AEO Managers,
  and what each role is refused by the Studio and by the API.
- `siteBuilder`: sections, definitions, comparisons, design tokens, landing pages, redirects, robots.txt, llms.txt and
  the sitemap on the website.
- `marketing`: drafts, preview, the webhook, metadata, structured data, the blog, an outage, secrets.

Adding a field means adding it to the schema (`studio/schemas/`), the query (`frontend/lib/cms/queries.ts`), the type
(`types.ts`), and reading it on the website with a fallback.

## Not verified, and known limits

- **Motion** was checked in Chromium-based browsers (Edge and Chrome on Windows) at desktop and phone widths, with
  reduced motion, without JavaScript and in the e2e suite. Safari's ::details-content (smooth FAQ answers) and scroll
  timelines (Follow the scroll, the blog's reading line) depend on its version; where missing, answers simply open and
  the reading line isn't shown.
- **Not run against the live Sanity project.** Tests never sign in to it or write to it. The Studio was run end to end in
  a browser against the stand-in, which plays Sanity's API, roles, history and webhook; signing in with real Sanity
  accounts, real uploads and Sanity's own webhook delivery are untested. The stand-in can't restore a draft's very first
  revision, so the restore test brings back an earlier published version.
- Design & Branding for Administrators only, and Publish waiting for an approval, are kept by the Studio; on the Free
  plan every editor is an Administrator (see Roles).
- The Administration tool can read the webhook's deliveries only for someone allowed to manage the project's webhooks.
- The typeface isn't editable; the website keeps its one family.
- Sanity's **Content Releases** aren't wired into the preview; use an article's publication date for scheduling.
- The Studio's theme uses `buildLegacyTheme`, which Sanity marks for removal in Studio v8.
