// Films composition/ frame by frame in Chrome and encodes the hero's screen video. See README.md.
//
//   node render.mjs stills 0 1.6 4.6 7    stills at those times, in out/stills/
//   node render.mjs video                 every frame, then out/hero-screen.{webm,mp4} and out/hero-screen.png
import { execFileSync } from "node:child_process";
import { createReadStream } from "node:fs";
import { copyFile, mkdir, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright-core";

const here = dirname(fileURLToPath(import.meta.url));
const FPS = 30;
const SIZE = { width: 826, height: 476 }; // the display in the reference at 1920 by 1080
const SCALE = 2; // device pixels per CSS pixel: the video is 1652 by 952
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".woff2": "font/woff2" };

/** Serves media/hero-demo/ on a free local port: the composition loads its font from node_modules/. */
async function serve() {
  const server = createServer(async (request, response) => {
    const path = normalize(join(here, decodeURIComponent(new URL(request.url, "http://x").pathname)));
    try {
      if (!path.startsWith(here + sep) || !(await stat(path)).isFile()) throw new Error("not found");
      response.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream" });
      createReadStream(path).pipe(response);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server;
}

async function open() {
  const server = await serve();
  const browser = await chromium.launch({ channel: "chrome", args: ["--font-render-hinting=none", "--disable-lcd-text"] });
  const page = await browser.newPage({ viewport: SIZE, deviceScaleFactor: SCALE });
  page.on("pageerror", (error) => {
    throw error;
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/composition/index.html`);
  await page.evaluate(() => window.ready);
  const story = await page.evaluate(() => window.STORY);
  return { server, browser, page, story };
}

const ffmpeg = (...args) => execFileSync("ffmpeg", ["-v", "error", "-y", ...args], { stdio: "inherit" });
// BT.709 with the sRGB transfer, set on the frames (setparams) so browsers show the video in the picture's colours.
const TAGS = "setparams=color_primaries=bt709:color_trc=iec61966-2-1:colorspace=bt709:range=tv";

const [mode = "video", ...rest] = process.argv.slice(2);
const out = join(here, "out");

if (mode === "stills") {
  const { server, browser, page } = await open();
  await mkdir(join(out, "stills"), { recursive: true });
  for (const t of rest.map(Number)) {
    await page.evaluate((time) => window.renderAt(time), t);
    await writeFile(join(out, "stills", `s-${t.toFixed(2).padStart(5, "0")}.png`), await page.screenshot());
  }
  await browser.close();
  server.close();
  console.error(`wrote ${rest.length} stills to ${join(out, "stills")}`);
} else if (mode === "video") {
  const { server, browser, page, story } = await open();
  const frames = join(out, "frames");
  await rm(frames, { recursive: true, force: true });
  await mkdir(frames, { recursive: true });
  const count = Math.round(story.T * FPS);
  for (let frame = 0; frame < count; frame += 1) {
    await page.evaluate((time) => window.renderAt(time), frame / FPS);
    await writeFile(join(frames, `${String(frame).padStart(4, "0")}.png`), await page.screenshot());
    if (frame % 60 === 0) console.error(`  frame ${frame}/${count}`);
  }
  await browser.close();
  server.close();

  const input = ["-framerate", String(FPS), "-i", join(frames, "%04d.png")];
  const vf = `format=yuv420p,${TAGS}`;
  const webm = join(out, "hero-screen.webm");
  // VP9 in two passes, so libvpx can use alt-ref frames; the log goes to out/.
  const log = join(out, "vp9");
  const vp9 = ["-vf", vf, "-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "36", "-row-mt", "1", "-an", "-passlogfile", log];
  ffmpeg(...input, ...vp9, "-pass", "1", "-f", "webm", process.platform === "win32" ? "NUL" : "/dev/null");
  ffmpeg(...input, ...vp9, "-pass", "2", webm);
  ffmpeg(...input, "-vf", vf, "-c:v", "libx264", "-profile:v", "high", "-crf", "24", "-preset", "slow", "-movflags", "+faststart", "-an", join(out, "hero-screen.mp4"));
  // The picture: the first frame, which the page shows until the video runs (and alone, for reduced motion).
  await copyFile(join(frames, "0000.png"), join(out, "hero-screen.png"));
  console.error(`wrote hero-screen.webm, hero-screen.mp4 and hero-screen.png to ${out}`);
} else {
  console.error(`unknown mode ${mode}: use stills or video`);
  process.exit(2);
}
