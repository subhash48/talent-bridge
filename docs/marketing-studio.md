# Hirvello Marketing Studio

The Marketing Studio is where the marketing team edits the public website (hirvello.com) and the blog
(hirvello.com/blog) without a code change or a deploy. It is a [Sanity](https://www.sanity.io) Studio in `studio/`, meant
to be served at **studio.hirvello.com** as its own Vercel project, separate from the website (Vercel, `frontend/`), the API
(Railway, `backend/`) and the database (Supabase).

The Studio only knows marketing content. It has no connection to Supabase, the API, candidates, employers, résumés,
sign-in or any API key, so nobody working in it can see or change them. The website reads the Studio's published content
through a read-only token that stays on the server.

Until a Sanity project is set up, nothing changes: with `NEXT_PUBLIC_SANITY_PROJECT_ID` empty, the website shows its
built-in copy exactly as before.

## What the team can edit

| Studio area | What's in it | Where it shows |
| --- | --- | --- |
| **Website pages** | The Home page document: Hirvello Personal's opening beside Bobby, How it works, the closing panel and FAQs (`/`), and Business HQ's The product and Who it's for (`/business`; its own opening, steps and closing stay in code). For recruiters, For candidates, For small businesses: headlines, descriptions, button labels, the three audience photos and the product photo with their alt text, FAQs attached to each page | `/`, `/business`, `/for-recruiters`, `/for-candidates`, `/for-small-businesses` |
| **SEO manager** | Site settings (organization name, default social image, social profiles), a search title, description, social image, canonical address and "hide from search engines" for every public page, plus lists of pages missing a description and pages hidden from search | `<head>` of every public page, the sitemap, structured data |
| **Questions and answers** (AEO) | FAQs written once and attached to pages and articles, with sources and the date someone last checked each answer; a list of answers not checked in six months | The FAQ section on a page and its FAQPage structured data |
| **Blog** | Articles (title, address, summary, key takeaways, cover image, rich text with headings, lists, links and images, author, categories, related articles, FAQs, SEO), authors and categories; a list of scheduled articles | `/blog`, `/blog/<slug>` |
| **Media** | Every uploaded image, searchable and taggable (`sanity-plugin-media`) | Wherever an image is used |
| **Drafts and previews** | Every document with unpublished changes | The **Preview** tool shows any page with its drafts |
| **Publishing** | Drafts waiting for review, approved, and sent back with changes requested | |
| **Content history** | Documents changed recently; each document's own history and restore is in its ⋯ menu | |

Layouts, links and what buttons do stay in code. An editor can change a button's words but not where it goes. Lists keep
the length the layout was designed for (three steps in How it works, four product features). An empty field always means
"use the built-in copy", so a half-finished document never leaves a hole in a page.

Each page in the Studio starts filled in with the website's current copy, so the first edit is a change and not a rewrite.

## How a change goes live

1. **Edit.** Changes save as a draft by themselves. Drafts are private: the website never shows them to visitors.
2. **Preview.** The **Preview** tool opens the website with the drafts in place, inside the Studio. A bar at the bottom
   says "Preview: unpublished changes are showing". Only someone signed in to the Studio can open it (see Security).
3. **Ask for review.** The editor chooses **Ask for review** in the document's actions.
4. **Approve or ask for changes.** A publisher (Editor or Administrator role) approves, or sends it back with
   **Request changes**. By default the person who asked for the review can't approve their own change.
5. **Publish.** The publisher publishes. The button stays closed until that exact version is approved: change the draft
   after approval and it needs approving again.
6. **Live.** Sanity calls the website's webhook (`/api/revalidate`), the website drops its cached copy of the content, and
   the next visitor gets the new version, usually within seconds. No commit and no deploy.

Articles with a publication date in the future are **scheduled**: they appear within about ten minutes of that time,
without anyone doing anything (the website re-reads the Studio's content at least every ten minutes).

If Sanity is unreachable, the website keeps working: pages show their built-in copy, and the error is logged
(`[cms] ... could not be loaded`). A page rebuilt during an outage can show the built-in copy for up to ten minutes after
Sanity is back, or until the next publish.

## Roles, and what each Sanity plan can enforce

Who may publish is enforced by Sanity itself, through each member's project role, not by the Studio's buttons. That depends
on the plan. As listed on sanity.io in December 2026 (check the current
[pricing](https://www.sanity.io/pricing) before choosing):

| | Free | Growth (per seat, per month) | Enterprise |
| --- | --- | --- | --- |
| Roles | Administrator, Viewer | adds Editor, Contributor, Developer | adds custom roles |
| A marketing editor who can't publish | **Not possible**: everyone who edits is an Administrator | **Contributor**: edits drafts; Sanity refuses their publish | a custom role |
| History kept | 3 days | 90 days | 365 days |

Hirvello's three groups map onto Growth's roles:

| Group | Sanity role | Can |
| --- | --- | --- |
| Marketing editors | **Contributor** | edit drafts, preview, ask for review |
| Content publishers | **Editor** | the above, approve, publish, unpublish, delete |
| Engineering admins | **Administrator** (or Developer) | the above, members, tokens, webhooks, CORS, datasets; the Vision query tool (Administrators only) |

**The Growth plan is recommended.** On the Free plan, the review step (Ask for review → Approve → Publish) still works in
the Studio, but it is a safeguard against mistakes, not a permission: every editor is an Administrator, and an
Administrator can publish through Sanity's API, create tokens and change webhooks. Use Free only if everyone who edits is
trusted with that.

The review step itself is the Studio's own (`studio/configuration/actions.tsx`, `workflow.ts`); Sanity's paid plans have
no built-in approval workflow below Enterprise. It records who asked, who decided and when, on the draft (the **Review**
field, read-only), and approves a fingerprint of the content, so what was approved is what gets published. Set
`SANITY_STUDIO_REQUIRE_SECOND_APPROVER=false` to let one person ask and approve (a team of one).

## Security

| Requirement | How it's met |
| --- | --- |
| No CMS write token in browser code | The website holds **no write token at all**. Its one token (`SANITY_API_READ_TOKEN`, a Viewer token) is read only on the server (`frontend/lib/cms/client.ts` imports `server-only`, and the name has no `NEXT_PUBLIC_` prefix). The Studio uses no token: each person signs in with their own Sanity account. The e2e run checks that neither the token nor the webhook secret appears in any page or browser bundle. |
| Preview only for authenticated, authorized people | Preview starts at `/api/draft-mode/enable`, which accepts only a one-time secret that the Studio creates for a signed-in member, stores as a private document in Sanity and that expires within an hour (`@sanity/preview-url-secret`). A guessed, expired or missing secret gets 401. "Share preview access" is turned off in the Studio, so there's no long-lived shared link. Preview ends with **Exit preview** or when the browser closes. |
| Drafts out of public APIs | Visitors' pages read only the `published` perspective. Drafts are read only in preview, with the token, on the server. In Sanity, draft ids (`drafts.…`) are private paths, readable only with a token, even in a public dataset. The e2e run checks that public pages never ask for drafts. |
| Rich content rendered safely | Article text renders through Portable Text to React elements, never as HTML. Links are allowed only for `https:`, `mailto:` and on-site paths (`javascript:` and the like render as plain text), external links open with `noopener noreferrer`, unknown block types render nothing, and structured data is escaped for the `<script>` it sits in. |
| Uploaded assets and external links validated | Images: JPEG, PNG, WebP or AVIF only (no SVG, which can carry script), at most 8 MB, alt text required. Links and canonical addresses: `https` only. Social profiles: `https` only. The website loads images only from this project's folder on `cdn.sanity.io`. |
| Webhook and revalidation protected | `/api/revalidate` accepts only POSTs signed with `SANITY_REVALIDATE_SECRET` (HMAC-SHA256), made in the last five minutes (no replays), with bodies under 64 KB. It answers 503 when no secret is set. All it can do is clear the content cache. |
| No access to candidates, employers or Supabase | The Studio has no route to them: different service, different accounts, no shared keys. |
| Studio hardening | `studio/vercel.json` refuses framing (`frame-ancestors 'none'`), sets `nosniff`, a strict referrer policy and `noindex`. |

Uploaded images are public on `cdn.sanity.io` to anyone with the address, even in a private dataset. Never upload
anything confidential to the Studio.

## How the website reads content

All of it is in `frontend/lib/cms/`:

- `config.ts` reads the environment; `client.ts` makes the two clients (published, through Sanity's CDN; preview, with
  the token).
- `queries.ts` holds every GROQ query. Each asks for named fields only.
- `fetch.ts` runs a query: in preview, uncached; otherwise cached for ten minutes under the tag `cms`, which the webhook
  clears. Any error is logged and becomes "no content", so the caller falls back.
- `content.ts` has one function per page; `shape.ts` turns what comes back into what a section can show (trimmed text,
  lists of the right length, safe links); each section keeps its built-in copy as `*_DEFAULTS` beside it.
- `metadata.ts`, `json-ld.ts` and `sitemap.ts` build titles, descriptions, canonical addresses, Open Graph and X cards,
  structured data, the sitemap and robots.txt.

Preview mode is Next.js Draft Mode. `components/cms/PreviewBar.tsx` shows the bar, and loads Sanity's visual editing (so
the Studio's Preview tool can follow clicks) only in preview.

## SEO and AEO

- **Titles and descriptions**: from the SEO manager, else the page's own. Pages are rendered on the server, with real
  headings, so what a crawler reads is what a visitor sees.
- **Canonical addresses**: every public page names itself at `NEXT_PUBLIC_SITE_URL` (hirvello.com), unless the SEO manager
  sets another.
- **Social cards**: Open Graph and X (`summary_large_image`), with the page's social image, else the site's default.
- **`/sitemap.xml`**: the public pages, the blog and each published article, without pages hidden from search.
- **`/robots.txt`**: the website is open; the portals (`/recruiter`, `/candidate`, `/hire`), sign-in and sign-up, `/api/`,
  `/start`, `/onboarding` and `/demo` aren't. Preview deployments (`VERCEL_ENV` other than `production`) disallow
  everything.
- **Structured data**: Organization and WebSite on the homepage, BlogPosting and BreadcrumbList on articles, FAQPage
  wherever FAQs are shown. FAQPage is built from the same list the page displays, so it never claims what the page
  doesn't say. There is no rating, review or claim markup anywhere, and the Studio has no field for any.
- **AEO**: questions written as people ask them (the Studio warns when one doesn't end in "?"), answers short enough to
  quote (a warning past 600 characters), sources, and a reminder list of answers not checked for six months.

**Writing rules for the team.** No invented customers, numbers, awards, reviews or rankings. An FAQ answers a question
people really ask, and says only what is true of the product today. The FAQ answer field's description repeats this, and
the made-up examples on the landing pages say they are made up.

## Setting it up

Nothing below has been done yet. Each step needs someone with access to that account.

1. **Sanity project.** Create a project at [sanity.io/manage](https://www.sanity.io/manage) (Growth plan recommended, see
   above) with a `production` dataset, private if the plan offers it. Note the project ID.
2. **Members.** Invite the team with the roles above.
3. **CORS origins** (API → CORS origins): add `https://studio.hirvello.com` and `http://localhost:3333`, both **with
   credentials** (the Studio signs people in), and `https://hirvello.com` without.
4. **Token** (API → Tokens): create a **Viewer** token named "hirvello.com preview". It goes only into the website's
   server environment (`SANITY_API_READ_TOKEN`).
5. **Studio on Vercel.** New Vercel project from this repository, **root directory `studio`** (`studio/vercel.json` sets
   the install, build and output). Environment: `SANITY_STUDIO_PROJECT_ID`, `SANITY_STUDIO_DATASET=production`,
   `SANITY_STUDIO_PREVIEW_ORIGIN=https://hirvello.com`. Add the domain `studio.hirvello.com`.
6. **DNS (Cloudflare). Not changed by this work; needs approval.** One record:

   | Type | Name | Target | Proxy |
   | --- | --- | --- | --- |
   | CNAME | `studio` | `cname.vercel-dns.com` | DNS only (grey cloud) |

   Use the exact target Vercel shows when the domain is added. hirvello.com's own records don't change.
7. **Website environment** (the existing Vercel project): `NEXT_PUBLIC_SANITY_PROJECT_ID`,
   `NEXT_PUBLIC_SANITY_DATASET=production`, `NEXT_PUBLIC_SANITY_STUDIO_URL=https://studio.hirvello.com`,
   `NEXT_PUBLIC_SITE_URL=https://hirvello.com`, `SANITY_API_READ_TOKEN`, and `SANITY_REVALIDATE_SECRET` (a long random
   string, e.g. `openssl rand -hex 32`). Redeploy once so the website picks them up.
8. **Webhook** (API → Webhooks → Create):

   | Setting | Value |
   | --- | --- |
   | URL | `https://hirvello.com/api/revalidate` |
   | Dataset | `production` |
   | Trigger on | Create, Update, Delete |
   | Filter | `_type in ["homePage", "recruitersPage", "candidatesPage", "smallBusinessPage", "siteSettings", "routeSeo", "post", "author", "category", "faq"]` |
   | Projection | `{_type, _id}` |
   | HTTP method | POST |
   | API version | `v2025-02-19` |
   | Drafts, versions | off (only publishing should clear the cache) |
   | Secret | the same value as `SANITY_REVALIDATE_SECRET` |

9. **First content.** In the Studio, open each page under **Website pages**: it starts with the current copy. Review it,
   then publish. Until a page is published, the website keeps its built-in copy.
10. **Check.** Edit a word on the homepage, preview it, have it approved and published, and see it on hirvello.com within
    a minute. Visit `/sitemap.xml` and `/robots.txt`.

If the Vercel project for the website deploys on every commit, turn on **Skip deployments when there are no changes to
the root directory** (Project → Settings → Git) on both projects, so Studio changes don't rebuild the website and the
other way round.

Hosting the Studio on Sanity instead (`npm run deploy` in `studio/`, to `<name>.sanity.studio`) also works and needs no
Vercel project, but the address is Sanity's, not studio.hirvello.com.

## Environment variables

**Website** (`frontend/.env.example`):

| Variable | Public? | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SITE_URL` | yes | The site's address for canonical links, the sitemap and cards (default `https://hirvello.com`) |
| `NEXT_PUBLIC_SANITY_PROJECT_ID` | yes | Empty: the CMS is off and the built-in copy shows |
| `NEXT_PUBLIC_SANITY_DATASET` | yes | Default `production` |
| `NEXT_PUBLIC_SANITY_STUDIO_URL` | yes | Default `https://studio.hirvello.com` |
| `SANITY_API_READ_TOKEN` | **no, server only** | Viewer token, for preview (and for reading a private dataset) |
| `SANITY_REVALIDATE_SECRET` | **no, server only** | Signs the webhook |
| `SANITY_API_HOST` | no | Tests only: points the website at the stand-in content lake |

**Studio** (`studio/.env.example`; all are built into the Studio's JavaScript and are not secrets):
`SANITY_STUDIO_PROJECT_ID`, `SANITY_STUDIO_DATASET`, `SANITY_STUDIO_PREVIEW_ORIGIN`,
`SANITY_STUDIO_REQUIRE_SECOND_APPROVER`.

## Development

```bash
cd studio && npm install && npm run dev     # http://localhost:3333, against the project in studio/.env
cd frontend && npm run dev                  # http://localhost:3000; set SANITY_STUDIO_PREVIEW_ORIGIN=http://localhost:3000
```

Checks in `studio/`: `npm run typecheck`, `npm run validate` (schema), `npm test` (the review rules), `npm run build`.
The website's CMS code is covered by `frontend/tests/cms.test.mjs`, and end to end by the `marketing` journey
(`e2e/marketing-journeys.mjs`), which plays the Studio's part with a stand-in content lake (`e2e/fake-sanity.mjs`).

The schema is in `studio/schemas/`, the Studio's sections in `studio/configuration/structure.ts`, the review step in
`studio/configuration/actions.tsx` and `workflow.ts`, the Preview tool's page map in `configuration/presentation.ts`.
Adding a field means adding it to the schema, to the query in `frontend/lib/cms/queries.ts`, to the type in `types.ts`,
and reading it in the section with a fallback.

## Not verified, and known limits

- **Not run against a real Sanity project** (none exists yet): signing in to the Studio, editing in its interface, the
  review buttons with real roles, the Preview tool inside the Studio, uploads, and Sanity calling the real webhook. The
  website's side of each was tested end to end against the stand-in content lake; the Studio was type-checked,
  schema-validated, unit-tested and built.
- The review step is enforced in the Studio. On the Free plan it is a safeguard, not a permission (see Roles).
- Sanity's **Content Releases** (scheduling several documents to publish together) aren't wired into the preview; use
  the article publication date for scheduling.
- The Studio's theme uses `buildLegacyTheme`, which Sanity marks for removal in Studio v8. Replace it when upgrading.
- The website's own pages can be framed by any site, as before; if a `frame-ancestors` policy is added later, it must
  allow `https://studio.hirvello.com` or the Preview tool stops working.
