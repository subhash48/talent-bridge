# The home page hero's product demo

The 20-second loop that plays on the laptop in the home page hero (`frontend/components/site/home/HeroLaptop.tsx`),
and the laptop picture it plays on. Everything here is source: the demo is an HTML page filmed frame by frame in
Chrome, then fitted to the laptop's display. Nothing in this folder is deployed; the outputs are copied into
`frontend/public/`.

| File | What it is |
| --- | --- |
| `composition/` | The demo as one HTML page: `index.html`, `styles.css`, `timeline.js` (every frame is a function of time), `icons.js` (Lucide icons, written by `tools/icons.mjs`) and `avatars/` (the applicants' portraits) |
| `render.mjs` | Films `composition/` in Chrome: stills to check by eye, or every frame for `warp.py` |
| `warp.py` | Fits each frame to the laptop's display in perspective, encodes the videos and composes the picture |
| `laptop/` | The laptop and cup cut out of the approved reference (`laptop.png`), the display's corners (`geometry.json`) and the scripts that made them |
| `tools/` | `icons.mjs` (the icons from the frontend's `lucide-react`) and `avatars.py` (face-centred square crops) |
| `out/` | Renders, not in Git: `master.mkv` (lossless), the videos, the picture, `check-fit.png`, `video-box.json`, stills |

## What the demo shows

A recruiter at work, as Hirvello's recruiter workspace does it today. Every screen, label and message is the real one;
each step maps to the code below. The video starts at story time 5.97s, on the new job's pipeline with its five
applicants, so its first frame (the page's picture, and the whole of it with reduced motion) is the clearest one.

| Time in the story | What happens | Where it lives |
| --- | --- | --- |
| 0.0–3.4s | Jobs: **Create job**, the **Create a job** dialog (Product Designer, Design, London, UK), then the toast **Product Designer is open** / It's on the Hirvello job board now. The new job joins the list | `app/recruiter/jobs`, `components/recruiter/JobsBoard.tsx`, `CreateJobDialog.tsx` |
| 3.9–6.0s | The job's pipeline (Sourced, Screening, Interview, …); five applications arrive in Sourced, newest first | `components/recruiter/JobPipeline.tsx` |
| 6.4–9.0s | Screening: **Screen all** reads each application against the job's criteria; the toast says **Screened 5 applications** / Evidence only: nobody was moved or rejected | `components/screening/ScreeningWorkspace.tsx` |
| 9.5–11.6s | Laura Park's evidence for each criterion; the recruiter chooses **Advance**, writes why and **Record decision**. The decision is a note with their name: it moves nothing | `components/screening/ActionsPanel.tsx` |
| 12.3–14.7s | Candidates, Laura's detail panel, ⋮ → **Move to stage** → Interview; toast **Laura moved to Interview** | `components/recruiter/CandidateDetail.tsx`, `CandidateActionsMenu.tsx`, `CandidatePipeline.tsx` |
| 15.2–16.6s | **Schedule interview**: Portfolio review, tomorrow at 10:00, video call; toast **Portfolio review scheduled** / Tomorrow · 10:00 AM; the panel's Next step shows it. No calendar invitation is claimed (none is sent) | `components/recruiter/ScheduleInterviewDialog.tsx`, `CandidateOverview.tsx` |
| 17.2–18.6s | ⋮ → Move to stage → **Hired**: every step done; toast **Laura moved to Hired** | `CandidateActionsMenu.tsx`, `CandidatePipeline.tsx` |
| 19.4–20.0s | The panel closes and Jobs comes back as it began: the loop has no seam | |

Simplified for a small screen, not invented: the sidebar (`RecruiterSidebar.tsx`) is shown as its icons with a filled
pill on the current page, and some secondary buttons are left out. Screen all's spinner and the evidence dots filling
in stand for the work it does while it runs. The people are stock portraits (below) with made-up names, applying for
an example job: they are not Hirvello's customers or users.

## Render it again

Needs Node 20+, Google Chrome, Python 3 with `numpy` and `opencv-python-headless`, and `ffmpeg` with `libvpx-vp9` and
`libx264`. From this folder:

```bash
npm ci
npm run icons                              # after lucide-react changes: reads frontend/node_modules
node render.mjs stills 1.5 5.9 9.9 16.9   # flat stills at those story times, in out/stills/, to check by eye
node render.mjs frames | python warp.py    # all 600 frames: about 6 minutes
python warp.py --encode                    # only the videos again, from out/master.mkv
python warp.py --picture                   # only the picture again, from out/master.mkv's first frame
```

Then copy `out/hero-demo.webm` and `out/hero-demo.mp4` to `frontend/public/videos/`, and `out/hero-laptop.png` to
`frontend/public/images/hero/`. If `out/video-box.json` changed, update the picture's size and the video's box in
`HeroLaptop.tsx` (the e2e journeys check the box against the same numbers).

What `warp.py` does, and why:

- Each frame is drawn at 616 × 400 CSS pixels, four device pixels each, and warped onto the display's four corners
  (`laptop/geometry.json`) at twice the video's size, then halved: straight edges and crisp text in perspective. The
  display's rounded corners and the bezel around it are filled with the bezel's colour, so the video can be clipped a
  little outside the display and its edge never shows.
- The video is the display's bounding box, 1166 × 868, 30 fps, silent. VP9 in WebM (two passes, so libvpx can use
  alt-ref frames, CRF 40) is offered first; H.264 in MP4 (CRF 26, `+faststart`) is the fallback for browsers that
  can't play VP9 in WebM, such as older Safari. About 1.1 MB each.
- Both are tagged BT.709 with the sRGB transfer, through `setparams` (recent ffmpeg, 9 here, takes the tags from the
  frames; output options alone leave them unknown). Browsers then show the video in the picture's colours: measured
  in Chrome, within 3 of 255 on every channel, so the switch from picture to video can't be seen.
- The picture is the laptop with the video's first frame on its display, cropped to the laptop, the cup and their
  shadow, as a lossless PNG with transparency. `next/image` serves it as WebP; a WebP source would reach browsers
  without WebP (old Safari) as a JPEG on black.

## Checking the fit

`out/check-fit.png` outlines the display's measured corners on the picture. In a browser, the video sits on the
display to within about a device pixel: measured at 2× by comparing the paused first frame with the picture alone,
corner by corner, the largest offset was 1.05 device pixels (half a CSS pixel). It is clipped 2.5 picture pixels out
into the bezel, which is the same near-black in both, so no edge shows. The e2e journeys (`e2e/journeys.mjs`) check
that the video plays muted and looping, that its box is the display's, that the button pauses it and that reduced
motion shows only the picture.

## The laptop

From the approved hero reference (not in this repository). `laptop/find_screen.py` finds the display's corners to a
fraction of a pixel; `laptop/screen_pose.py` recovers the display's true proportions from them (the composition's 616 ×
400 follows); `laptop/extract_laptop.py` crops the laptop and cup, doubles their size with OpenCV's EDSR model
(`EDSR_x2.pb` from the opencv_contrib `dnn_superres` models), mattes them with real transparency (a shadow layer that
darkens whatever page is behind, edges cleaned of the old background, so the dark theme works too) and blacks out the
old screen. `geometry.json` holds its display corners and the bezel's colour, sampled beside the display.

## Credits

- Applicants' portraits, from Pexels under the Pexels License (https://www.pexels.com/license/), face-centred and cut
  to 160 px squares by `tools/avatars.py`: Maya Chen, photo by Christina Morillo (https://www.pexels.com/photo/1181690/);
  Ethan Brooks, Andrea Piacquadio (https://www.pexels.com/photo/3785079/); Jordan Mills, Justin Shaifer
  (https://www.pexels.com/photo/1222271/); Laura Park, Andrea Piacquadio (https://www.pexels.com/photo/762020/); Sofia
  Reyes, Andrea Piacquadio (https://www.pexels.com/photo/774909/). The names are invented; the people are models, never
  presented as Hirvello's customers, users or staff.
- Inter (SIL Open Font License), from `@fontsource-variable/inter`, as on the website.
- Icons from Lucide (ISC License), the same set the frontend uses.
