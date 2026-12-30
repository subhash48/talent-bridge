# Handoff: the skyline hero, and its blues and type across the site (2026-12-30)

The owner asked for two things:

1. The home page hero redesigned to match their reference video, `Hirvello-Skyline-Blue.mp4` (10 s, 1920 × 1080,
   untracked in the repository root), with their skyline picture as the background.
2. The reference's colours and fonts (DM Sans, with Playfair Display Italic for accent words) across the whole site.

The rest of the Dec 24 site stays as it is: its text, sections and their order.

**State.** Built on `feat/skyline-hero` (on top of the unreleased `feat/video-applications-classic-design`), then
released on its own at the owner's request: branch `feat/skyline-hero-site` is `origin/main` (7f3e0a9) plus the
website-only blue recolour from that branch (e9996d6..e56aace, cherry-picked) and these commits. The video
applications and the model router are not in it and stay on their branch, with migrations 031 and 032 still unapplied.
No migration, no backend change, no AI request, nothing charged or emailed. `www.hirvello.com` is the separate
Cloudflare waitlist site and is unchanged; this updates the app's Vercel production.

## What changed

| Area | Where | What |
| --- | --- | --- |
| Hero | `components/site/home/Hero.tsx`, the hero block at the end of `app/globals.css` | Centred: headline, line, Get started (royal blue pill) and See how it works (translucent pill with a play icon), over the laptop. The sky (`hero-sky`) fades into the owner's skyline (`public/images/hero/skyline-blue.webp`, used exactly as supplied). No cup, no split layout. From 1024 px up, every measure is in the reference's own pixels (`--ref-px`), so the hero is the reference at any desktop size; below that it is one column in rem |
| Laptop | `HeroLaptop.tsx`, `.laptop*` in `globals.css` | Drawn in CSS (lid, bezel, notch, silver base, shadow), so it is sharp at every size. Its display shows the demo's first frame, then the video over it, filling it exactly |
| Demo | `media/hero-demo/` (README), `public/videos/hero-screen.{webm,mp4}`, `public/images/hero/hero-screen.png` | 10 s, retimed to the reference frame by frame: drag Maya Chen to Shortlisted, Interview, Schedule interview, 10:00 AM, Send invitation, Interview scheduled, back to the start. About 0.5 MB per format |
| Cards | `HeroOrbit.tsx` (`motion`, already a dependency) | 94% match, Shortlisted, Interview set: out of the screen at 0.8, 1.2 and 1.7 s, clockwise around the laptop on an ellipse, back in from 8.35 s. They read the video's clock, so they stay in step with it and stop when it is paused. Upright, with depth (scale, z-order, shadow). On narrow screens the ellipse narrows to the window |
| Header | `SiteHeader.tsx`, `HirvelloLogo.tsx` | Same links and behaviour; the reference's proportions from 1024 px up, links in navy, My Hirvello / Get started as a deep navy pill |
| Palette | the tokens at the top of `globals.css` | The reference's blues and navies, light and dark (`docs/design-system.md`, Colour). No green or teal anywhere in the tokens. The Meet Bobby panel, the closing panel and the section labels on dark lost their teal tints |
| Type | `app/fonts.ts`, `AccentText.tsx` | DM Sans everywhere; accent words in Playfair Display Italic, steel blue. The FAQ's "answered." and the footer's "starts here." now use the same accent |
| Icon, social card | `app/icon.svg`, `manifest.ts`, `opengraph-image.tsx`, `lib/theme.ts` | Blue H, the new mist and canvas as the browser's toolbar colours; the social card shows the new headline |
| Marketing Studio | `lib/cms/design.ts`, `studio/configuration/design.ts`, `theme.ts`, `initial-content.ts`, schemas | Design & Branding's defaults are the new colours. A document saved with the old defaults (the Studio's starting values) now means "the approved design", so it doesn't paint the site teal again. "Words in teal" fields are now "Words in blue italics". The Studio still edits the hero's headline, accent words, line and button labels, and every SEO field |

The headline is the reference's: **The hiring agent that finds real ones.** (was "finds the real ones."). Search
titles, descriptions, the manifest and the footer's tagline keep the Dec 24 wording; the Studio can change any of them.

## Decisions to confirm

- **"% match" on the home page.** The reference shows match scores (the board's chips and the 94% match card), and the
  brief asks for that card. Hirvello's rule has been evidence, never a score. They are shown as an illustrative screen
  (the alt text says so) and recorded as the one exception in `docs/design-system.md` (Honesty). The demo's Applied /
  Shortlisted / Interviews board is also the reference's, not the product's stage names.
- **Bobby is still teal.** His orb is a picture (`public/bobby/`), so the closing panel, Meet Bobby and the concierge
  still show a teal orb. Recolouring it to the blues is a small change if wanted.
- **A live Design & Branding document** that set colours of its own (other than the old defaults) still overrides the
  new ones: check it in the Studio once this is live.

## How it was checked

Frame by frame against the reference at 1920 × 1080 (1.5, 4.23, 7.23 and 8.6 s), and at 1440, 1280, 768 and 390 px
wide, light and dark. At every size the cards stay clear of the headline, the line and the buttons (the e2e journey now
checks six moments of the loop).

Local checks on the release branch `feat/skyline-hero-site` (e7b88ef, 2026-12-30): `npm run lint` and
`npm run typecheck` passed ("0 new migrations since origin/main"); `npm run test:unit` passed (website 159/159, Studio
61/61, backend 1062 passed and 20 skipped); `npm run test:e2e` (the critical journeys, on a throwaway Postgres) passed
736/736 checks. Its production build matched the approved preview pixel for pixel (the hero at 4.23 s at 1920 × 1080,
the whole home page and /product at 1440). Earlier, on `feat/skyline-hero` (9b55d99), the same gates passed with the
unreleased features in (unit 211/61/1428, e2e 993/993). Not run: the integration, database and security suites (no
backend, database or auth change), Firefox and WebKit, actionlint and gitleaks.
