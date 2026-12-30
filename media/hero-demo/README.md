# The home page hero's product demo

The 10-second loop that plays on the laptop's display in the home page hero (`frontend/components/site/home/HeroLaptop.tsx`),
made to match the owner's reference video, `Hirvello-Skyline-Blue.mp4` (2026-12-30, 1920 × 1080, 30 fps; kept out of
Git). Everything here is source: the demo is one HTML page filmed frame by frame in Chrome and encoded with ffmpeg.
Nothing in this folder is deployed; the outputs are copied into `frontend/public/`.

| File | What it is |
| --- | --- |
| `composition/` | The demo as one HTML page: `index.html` (the screen), `styles.css` (its layout, in the reference's pixels) and `timeline.js` (every frame is a pure function of time: `window.renderAt(t)`) |
| `render.mjs` | Films `composition/` in Chrome: stills to check by eye, or all 300 frames, encoded |
| `out/` | Renders, not in Git: `frames/`, `stills/`, `hero-screen.webm`, `hero-screen.mp4`, `hero-screen.png` |

The laptop is not a picture: it is drawn in CSS (`.laptop` in `frontend/app/globals.css`), so it stays sharp at every
size and the video only has to fill its display.

## What the demo shows

The reference's story, timed to its frames. The screen is 826 × 476 CSS pixels, the display's size in the reference at
1920 × 1080; the video is filmed at twice that.

| Time | What happens |
| --- | --- |
| 0–1.2s | The Product Designer job's pipeline: Applied 48, Shortlisted 12, Interviews 4, six candidates. The pointer goes to Maya Chen's card |
| 1.2–2.0s | Maya's card is lifted and dragged into Shortlisted ("Move to shortlist"); the cards below make room, then close up |
| 2.3s | The counts change (Applied 47, Shortlisted 13) and an **Interview** button appears on Maya's card |
| 3.0–3.5s | Interview is pressed; the page dims and **Schedule interview** opens: Maya Chen · Product Designer, Tuesday, January 12 |
| 4.5–5.0s | 10:00 AM is chosen; **Send invitation** becomes ready |
| 6.8–7.4s | Send invitation is pressed; the dialog turns into **Interview scheduled**, Tue, Jan 12 · 10:00 AM, with a tick drawn in |
| 8.15–8.5s | The board as it began fades back in over everything: the loop has no seam |

The three cards that circle the laptop (94% match, Shortlisted, Interview set) are not in the video: they are page
elements (`frontend/components/site/home/HeroOrbit.tsx`) that read the video's time, so they come out of the screen
as Maya is shortlisted (0.8, 1.2 and 1.7 s), circle while her interview is scheduled and go back in from 8.35 s.

**Illustrative, from the reference, not the product as it is.** The board's "% match" scores, the Applied /
Shortlisted / Interviews columns and the drag to shortlist are the reference video's; Hirvello itself shows evidence,
never a score (`docs/design-system.md`, Honesty). The people are initials with invented names, applying for an example
job: they are not Hirvello's customers or users.

## Render it again

Needs Node 20+, Google Chrome and `ffmpeg` with `libvpx-vp9` and `libx264`. From this folder:

```bash
npm ci
node render.mjs stills 1.5 4.23 7.23 8.6   # stills at those times, in out/stills/, to check by eye
node render.mjs video                      # all 300 frames, then the videos and the picture: about 2 minutes
```

Then copy `out/hero-screen.webm` and `out/hero-screen.mp4` to `frontend/public/videos/`, and `out/hero-screen.png` to
`frontend/public/images/hero/`.

How it's encoded, and why:

- Each frame is 1652 × 952 (826 × 476 at a device pixel ratio of 2), 30 fps, silent. VP9 in WebM (two passes, CRF
  36) is offered first; H.264 in MP4 (High profile, CRF 24, `+faststart`) is the fallback for browsers that can't play
  VP9 in WebM, such as older Safari. About 0.5 MB each.
- Both are tagged BT.709 with the sRGB transfer, through `setparams` (recent ffmpeg takes the tags from the frames;
  output options alone leave them unknown). Browsers then show the video in the picture's colours, so the switch from
  picture to video can't be seen.
- The picture is the first frame, as a PNG (`next/image` serves it as WebP or AVIF). It is what shows before the video
  loads, and all that shows with reduced motion or Save-Data.

## Checking it

`node render.mjs stills …` at the reference's frame times, side by side with the reference's frames
(`ffmpeg -ss <t> -i Hirvello-Skyline-Blue.mp4 -frames:v 1 ref.png`), is the quickest check. The e2e journeys
(`e2e/journeys.mjs`) check that the video plays muted and looping, fills the display over its picture in its own
proportions, that the button pauses it, that the cards never cover the headline or the buttons, and that reduced motion
shows only the picture.

## Credits

- DM Sans (SIL Open Font License), from `@fontsource-variable/dm-sans`, as on the website.
- The H mark is Hirvello's own (`frontend/components/shared/HirvelloLogo.tsx`).
