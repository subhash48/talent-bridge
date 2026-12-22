// Films composition/ frame by frame in Chrome and hands the frames to warp.py, which fits them to the
// laptop's display and encodes the video. See README.md.
//
//   node render.mjs stills 4.2 9.9 12.8   flat stills at those story times, in out/stills/
//   node render.mjs frames [count]        every frame (or the first count), flat, as length-prefixed PNGs on stdout
import { createReadStream } from "node:fs";
import { mkdir, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright-core";

const here = dirname(fileURLToPath(import.meta.url));
const FPS = 30;
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".jpg": "image/jpeg", ".woff2": "font/woff2" };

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

async function open(scale) {
  const server = await serve();
  const browser = await chromium.launch({ channel: "chrome", args: ["--font-render-hinting=none", "--disable-lcd-text"] });
  const page = await browser.newPage({ viewport: { width: 616, height: 400 }, deviceScaleFactor: scale });
  page.on("pageerror", (error) => {
    throw error;
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/composition/index.html`);
  await page.evaluate(() => window.ready);
  const story = await page.evaluate(() => window.STORY);
  return { server, browser, page, story };
}

const [mode = "frames", ...rest] = process.argv.slice(2);

if (mode === "stills") {
  const { server, browser, page } = await open(3);
  const out = join(here, "out", "stills");
  await mkdir(out, { recursive: true });
  for (const s of rest.map(Number)) {
    await page.evaluate((time) => window.renderStory(time), s);
    await writeFile(join(out, `s-${s.toFixed(2).padStart(5, "0")}.png`), await page.screenshot());
  }
  await browser.close();
  server.close();
  console.error(`wrote ${rest.length} stills to ${out}`);
} else if (mode === "frames") {
  // Four device pixels per CSS pixel: warp.py samples the display at about twice its final size, then halves it.
  const { server, browser, page, story } = await open(4);
  const count = Number(rest[0] ?? Math.round(story.T * FPS)); // a number renders only that many, for a quick look
  console.error(`rendering ${count} frames (${story.T}s at ${FPS} fps, starting at story time ${story.OFFSET}s)`);
  const at = process.env.HERO_AT; // HERO_AT=5.9: every frame shows that story time, to try a poster
  for (let frame = 0; frame < count; frame += 1) {
    if (at) await page.evaluate((time) => window.renderStory(time), Number(at));
    else await page.evaluate((time) => window.renderAt(time), frame / FPS);
    const png = await page.screenshot();
    const header = Buffer.alloc(4);
    header.writeUInt32BE(png.length);
    if (!process.stdout.write(Buffer.concat([header, png]))) await new Promise((resolve) => process.stdout.once("drain", resolve));
    if (frame % 60 === 0) console.error(`  frame ${frame}/${count}`);
  }
  await browser.close();
  server.close();
} else {
  console.error(`unknown mode ${mode}: use stills or frames`);
  process.exit(2);
}
