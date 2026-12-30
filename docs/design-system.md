# Hirvello design system

The December 2026 approved designs (the "Hirvello Approved Designs" handoff) are the source of truth: the homepage's
five sections, the Application Journey, and the implementation contract. This page describes how the codebase carries
that design to every route: the website, sign-in, the candidate portal, the recruiter workspace, Simple Hire, the job
and gig boards, Bobby, and the Marketing Studio.

Everything below lives in code. Change it there, not per page:

| What | Where |
| --- | --- |
| Colour, shadow and motion tokens, light and dark | `frontend/app/globals.css` |
| Typeface | `frontend/app/fonts.ts` |
| Logo (the slanted H) | `frontend/components/shared/HirvelloLogo.tsx`, `frontend/app/icon.svg` |
| Bobby (the glossy teal orb) | `frontend/components/bobby/` and `frontend/public/bobby/` |
| Buttons | `frontend/components/ui/Button.tsx` |
| Website section anatomy | `frontend/components/site/SectionIntro.tsx` |
| Drawn product screens (illustrative) | `frontend/components/site/home/walkthrough/AppWindow.tsx` |
| Status colours (stages, jobs, interviews) | `frontend/lib/stages.ts` |

## Colour

The approved palette, as tokens: since 2026-12-30 the owner's light-blue palette (#F0F8FF, #CAE9F5, #AFDCEB,
#ADD8E6, #86C5D8) for pages, tints and highlights, with a deep blue of the same hue for actions and emphasis. Components use the token names (`bg-brand`, `text-ink`, `border-border`…), never hex
values, so the dark theme and any future change follow automatically.

| Token | Light | Use |
| --- | --- | --- |
| `mist` | `#E3F2FA` | The website's page colour (pale blue). Not for product screens. |
| `mist-deep` | `#CAE9F5` | A tinted frame on the mist (the walkthrough's window frame). |
| `ice` | `#F0F8FF` | The home page's page colour: a lighter mist (`home-sky`). At night, the same as the mist. |
| `canvas` | `#F2F7FA` | Product screens' page: portals, workspaces, dashboards. Neutral on purpose. |
| `surface`, `surface-raised`, `overlay` | `#FBFDFF`, `#FDFEFF` | Cards, panels, menus and dialogs. Never pure white over large areas. |
| `ink` | `#0B1519` | Primary text, headlines. |
| `charcoal` | `#384E57` | Secondary text, body copy on the website. |
| `stone` | `#4C626C` | Supporting text (5.6:1 on the mist). |
| `faint` | `#56707C` | The quietest readable label (4.6:1 on the mist). |
| `slate` | `#657E95` | Icons and large type only (3.7:1: too faint for small text). |
| `line` | `#98ADB5` | Fine rules, inactive progress dashes. Never text. |
| `brand` | `#0B5D85` | Deep blue: primary buttons and fills. White on it is 7.2:1. |
| `brand-ink` | `#0B5D85` | Blue text: links, a headline's second line, numbers, eyebrows. |
| `brand-deep` | `#0B3349` | The one deep blue panel a section may have (Meet Bobby's activity panel, the closing call to action). |
| `accent`, `accent-soft` | `#0B5D85`, `#D8ECF7` | Focus rings, selected states, pale blue tints. |
| `hero-tone` (a scope) | `#44728C`; `brand-ink` `#3F6C85` | The muted blue for the home page's header and hero: `brand`, `accent` and `brand-ink` inside it. White on it is 5.2:1; `brand-ink` is 5.3:1 on the ice. Light theme only. |
| `sky`, `sky-deep` | `#ADD8E6`, `#86C5D8` | Secondary blue: tints, diagram accents, the closing panel's accent text. |
| `border`, `border-strong` | ink at 10% / 18% | Hairlines. |
| `success`, `caution`, `danger` | `#176E4D`, `#875300`, `#B42A27` | Status, always paired with words; 4.5:1 or better on a tint of itself up to 15%. |
| `highlight` | `#C8502A` | Unread or urgent, as a dot or a small badge. |

Rules:

- **Website pages sit on the mist** (`sky-backdrop`), the home page on the ice (`home-sky`, which turns the mist to ice
  inside it, so the header's bar matches). **Product screens sit on the canvas** (`app-backdrop`) with near-white
  surfaces: dense work reads better without a coloured page.
- **One deep blue panel per section at most.** No full-page gradients. The only gradients are `brand-backdrop` (sign-in
  panel, closing call to action), Bobby's orb, and the primary button's faint top light.
- Small text that has to be read uses `ink`, `charcoal`, `stone` or `faint`; all meet WCAG AA on the mist, the canvas
  and surfaces, in both themes.
- Dark mode is the same tokens re-mixed (`[data-theme="dark"]`). Don't hard-code colours that must change at night; if a
  panel is deliberately dark in both themes (Meet Bobby's), its text colours may be fixed.

## Type

Inter, variable, with the optical-size axis: large headlines get Inter's display cut automatically. One family
everywhere.

- **Regular weight (400) for headlines**, tracked tight: hero `-0.036em`, section headlines `-0.04em`. Medium (500) for
  buttons, nav and emphasis in product screens. Semibold sparingly in dense product UI; never bold display type on
  the website.
- The root is **15px** (`html { font-size: 93.75% }`). Write sizes in **rem** (`text-[1.0625rem]`) so they follow it;
  labels of 13px and below stay in px (`text-[12px]`) so they never shrink below what's readable. 12px is the floor.
- Website scale (at 1440px): hero 80px, section headline 58px (`sectionTitle`), FAQ / footer invitation 45px, lede
  20px, intro paragraphs 16px, body 15px, eyebrows 13px, panel labels 11px capitals tracked `0.14em`.
- Product screens: page titles 22–30px, body 14–15px, table text 13–14px.

## Layout

- Website container: `max-w-[1320px]` inside `px-5 sm:px-8 lg:px-16` (60px margins at 1440). The header and hero use
  the same edges (`max-w-[1440px]` with `lg:px-[3.5rem]`).
- Sections: `py-20 sm:py-24 lg:py-28`, separated by space, not by boxes.
- Fine dividers (`border-line/60` on the website, `border-border` in product screens) instead of card grids.

## Section anatomy (website)

Every approved section opens the same way; use `SectionIntro` (`components/site/SectionIntro.tsx`):

1. `Eyebrow`: a blue dot and a short label ("How it works").
2. A two-line headline, regular weight; the second line in blue (`accent`).
3. One short paragraph to the right of the headline from `lg`, settling on its last line.

Then one strong piece of content: a product window, a list of rows with numbers ("01 /") and fine dividers, a
diagram on a dotted field (`dot-grid`), or a single deep blue panel. Avoid repeating card grids and icon tiles.

Inside panels and windows, labels use `panelLabel` (11px capitals, tracked).

## Components

- **Buttons** (`Button`, `buttonStyles`): pill-shaped, medium weight. `primary` is deep blue with a soft blue shadow;
  `secondary` is a near-white pill with a hairline; `ghost`, `ai`, `danger`, `glass` as named. Sizes `sm` 32px, `md`
  36px, `lg` 44px; the website hero's buttons are 54px.
- **Links** in copy: `text-brand-ink` with an underline or a bottom border at 40–50% that strengthens on hover; an
  outbound link ends with ↗ and says "(opens in a new tab)" to screen readers (`NEW_TAB`, `NEW_TAB_NOTE`).
- **Tabs** for anything selectable in place (the walkthrough steps, audiences, Bobby's samples, principles): a
  `role="tablist"` of `role="tab"` buttons with `aria-selected`, roving `tabIndex`, arrow keys plus Home and End, and a
  `role="tabpanel"`. The active tab is marked by a 2px blue line on its top edge (or left edge on a phone).
- **Product windows** (`AppWindow`): a drawing of a Hirvello screen for the website, with sample content. Always say
  it's illustrative next to it ("Illustrative preview", "Sample conversation · no real actions taken") and read it out
  as one picture with a description (`role="img"` + `aria-label`).
- **Status** comes from `lib/stages.ts` (stage badges, job and interview statuses): neutral early, blue while
  interviewing, green for offer or hire, red for rejection, amber for waiting. Always with words.
- **Focus**: a 2px blue outline with a soft halo (global `:focus-visible`). Don't remove it.

## Motion

Short and purposeful: 180–300ms for UI, up to 650ms for the walkthrough's slide, ease-out (`cubic-bezier(0.22,1,0.36,1)`).
Bobby floats and blinks. `prefers-reduced-motion` stops every loop and turns transitions into cuts (global rule in
`globals.css`); Meet Bobby skips its typing.

**The marketing pages' motion system** (`lib/motion.ts`, `components/motion/`, the motion block of `globals.css`). It is
CSS first. The marketing root (`.cms-site`) carries Design & Branding's settings as data attributes: `data-motion`,
`-intensity`, `-speed`, `-scroll`, `-mobile`, `-demos`. Each part says how it comes in:

- `reveal(kind, index)` as it scrolls into view, `enter(kind, index)` as the page loads, and `listPart(index)` for the
  rows under a page's opening (the first rows with the page, the rest on scroll). Kinds: `rise`, `fade`, `left`,
  `right`, `zoom`, `unveil` (a headline wiped in from the top). `index` is its place in a sequence, capped at 12.
- `SectionIntro` brings its three parts in on its own: label, headline (unveil), paragraph. On a page's own opening
  (h1) the label rises in as the page loads, and the headline and paragraph, the page's largest text, are there at the
  first paint and only settle into place (`enter("settle")`), so a fade never holds back the largest paint (LCP).
  Headline accents (`data-accent`) light up from the headline's colour (`--accent-from` on dark panels).
- `MotionRuntime` (one per page) hides nothing until it runs. It marks parts already on screen as there at once, so
  there's no flash, and brings the rest in once with an IntersectionObserver. Chosen "With the scroll", supporting
  browsers use `animation-timeline: view()` instead.
- `data-still` on a wrapper keeps everything inside still (a section set to no motion, a home layout item set to Still,
  the Studio's preview by default).
- Demonstrations (the evidence demo, Meet Bobby's first conversation, page builder videos set to play on their own) ask
  `demosMayPlay()` first: not with reduced motion, inside `data-still`, or with demonstrations set to wait for a click.
  They play only on screen (`useOnScreen`), pause with the tab hidden, and always have a way to replay or pause.
- Small pieces built on the same rules: How it works' screen rows build in (`data-build`), the ecosystem path and the
  closing orbits draw, FAQ answers open to their height (`::details-content`, `interpolate-size`), the header link
  underline, the phone menu unfolding, marketing buttons' one-pixel lift (`ui-button`, inside `.cms-site` only), pricing's
  sliding period switch, the blog's reading line (`animation-timeline: scroll()`).

Rules: only `opacity`, `transform`, `clip-path` and stroke offsets move (no layout shift); a card (`sky-card`) fades in
where it stands, since moving whole cards as a page loads blocked it in the lab; no scroll hijacking, no
parallax on text, no new loops (Bobby and the hero's demo are the only ones); every motion has a still equivalent; content changes
never need a motion change.

**The evidence demo** (`components/site/evidence/`, `lib/evidence-demo.ts`) is the site's signature piece. One
fictional application is read first by a keyword filter, which the site runs on the résumé itself and which finds two of
five words. Hirvello's reading follows: it quotes the résumé lines, uses the product's own status words and notes (the
built-in sample was run through the backend's evidence engine), and never shows a score. It plays once when seen, then
rests on Hirvello's reading. With reduced motion it simply shows that reading.

The home page hero's laptop plays a 20-second product demo on its display, and only the display moves: the laptop,
the cup and the page stay still, and nothing in the hero animates in. The demo shows the recruiter workspace as it is
(each step is mapped to its code in `media/hero-demo/README.md`, which also says how to render it). It is silent and
looping, fetched only after the page has loaded and when the laptop is in view, paused off screen, and the button
under the laptop pauses it until it's played again (WCAG 2.2.2). With reduced motion or Save-Data there is no video at
all: the picture of its first frame stays.

## Photography

Real photographs, never generated people, and only where the approved design has them. Today that's the three audience
rows of "Different needs. One connected platform." (`components/site/home/audience-photos.ts`) and the five applicants'
portraits in the hero's product demo, as sample people with invented names (`media/hero-demo/README.md`).

- Licensed for commercial use (the Pexels License; the Unsplash License, never Unsplash+), saved under
  `frontend/public/images/`, never hot-linked. Record each one's source page and photographer beside where it's used.
- Natural light and colour: no filters, overlays, borders or shadows. Cropped to the frame the design gives (16:9 in the
  audience rows) with `object-cover` and a small radius (10px).
- `next/image` with its width and height, so its box is reserved before it loads; `sizes` as wide as it's shown; lazy
  below the fold.
- Alt text says what the photograph shows. The people in stock photographs are models or strangers: never present them
  as customers, users or staff, or as endorsing Hirvello (the licences forbid it, and so does Honesty below).

## Honesty

- Demos are labelled illustrative. Sample people are "Applicant A" or role-only, never invented customers. The evidence
  demo's sample is fictional and says only what the résumé shows, in the product's own words.
- No invented prices, metrics, scores, testimonials or logos. Hirvello is free during the beta; say so, nothing more.
- Bobby never acts on his own in any copy: a person approves every post, message and decision.

## Bobby

The glossy teal orb (`public/bobby/bobby-{96,160,480}.webp`, recoloured from the original orb) with two glowing eyes
drawn in CSS. `Bobby` for a large Bobby (the closing panel), `BobbyAvatar` beside his words. States: idle,
thinking, speaking. Decorative unless given a `label`.
