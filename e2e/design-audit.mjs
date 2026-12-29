// Measurements of the rendered website and product, taken the same way before and after a design change, so the two
// can be compared (docs/design-system.md, "Measuring a change"). It reads what the browser painted, never the source.
//
//   type      the font family, size and weight of every visible piece of text, per page and width, and for the first
//             screen alone
//   shots     the whole page, the first screen, and the first screen blurred by 10px (what still stands out?); with
//             --grid, the first screen under the development grid overlay (the G key, `next dev` only)
//   contrast  every visible text's colour against what is actually painted behind it (the pixels, so pictures,
//             layers and a page caught mid-scroll count), with the WCAG ratio and whether it passes
//   transfer  the compressed bytes a page downloads at first, and after it has been scrolled through
//   fps       frames per second of a page left alone, then scrolled, with the machine, browser and renderer it ran on
//
// Against the e2e stack (signed-in pages need it):
//   E2E_SKIP_BUILD=1 E2E_COMMAND="node design-audit.mjs all --label before" bash e2e/run.sh
// Against any running site (public pages only):
//   node design-audit.mjs type shots --base http://localhost:3000 --only home,business --label after
//
// Options: --label <name> (default "run"), --out <folder> (default shots/design), --base <url>, --only <names>,
// --widths 1440,390, --grid, --headed (fps: a window on this machine's own graphics card), --seconds <n> (fps).
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PASSWORD = "Demo-pass-2026"; // the seeded accounts' password in the stand-in auth server only

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 && args[at + 1] && !args[at + 1].startsWith("--") ? args[at + 1] : fallback;
};
const flag = (name) => args.includes(`--${name}`);
const COMMANDS = ["type", "shots", "contrast", "transfer", "fps"];
const asked = args.filter((arg) => COMMANDS.includes(arg) || arg === "all");
const commands = new Set(asked.includes("all") ? ["type", "shots", "contrast", "transfer"] : asked);
if (!commands.size) {
  console.error(`Say what to measure: ${COMMANDS.join(", ")} or all.`);
  process.exit(2);
}

const BASE = option("base", process.env.E2E_WEB_URL ?? "http://localhost:3100").replace(/\/$/, "");
const API = process.env.E2E_API_URL ?? "http://localhost:8300/api/v1";
const LABEL = option("label", "run");
const OUT = path.resolve(option("out", path.join(HERE, "shots", "design")), LABEL);
const WIDTHS = option("widths", "1440,390").split(",").map(Number);
const HEIGHT = { 1440: 900, 390: 844 };
const only = option("only", "")
  .split(",")
  .filter(Boolean);

/** A job that is open on the board, for the pages that need one. */
let found;
async function openJob() {
  if (found !== undefined) return found;
  try {
    const response = await fetch(`${API}/careers/jobs`);
    const body = await response.json();
    const list = Array.isArray(body) ? body : (body.items ?? body.jobs ?? []);
    found = list[0]?.id ?? null;
  } catch {
    found = null;
  }
  return found;
}
const jobPage = (suffix = "") => async () => ((await openJob()) ? `/jobs/${await openJob()}${suffix}` : null);

/**
 * The pages measured. `as` signs in first (the e2e stack's seeded people); `path` may be a function of what the stack
 * holds. Add a page here and it is measured in every command.
 */
const PAGES = [
  { name: "home", path: "/" },
  { name: "business", path: "/business" },
  { name: "product", path: "/product" },
  { name: "jobs", path: "/jobs" },
  { name: "job", path: jobPage() },
  { name: "job-apply", path: jobPage("/apply") },
  { name: "candidate-home", path: "/candidate", as: "candidate", email: "sophia.martinez@example.com" },
  { name: "candidate-applications", path: "/candidate/applications", as: "candidate", email: "sophia.martinez@example.com" },
  { name: "candidate-apply", path: jobPage("/apply"), as: "candidate", email: "sophia.martinez@example.com" },
  { name: "recruiter-home", path: "/recruiter/today", as: "recruiter", email: "alex.chen@encord.example" },
  { name: "recruiter-candidates", path: "/recruiter/candidates", as: "recruiter", email: "alex.chen@encord.example" },
  { name: "recruiter-screening", path: "/recruiter/screening", as: "recruiter", email: "alex.chen@encord.example" },
];

async function signIn(page, email, as) {
  await page.goto(`${BASE}/login?as=${as}`);
  await page.fill("#email", email);
  await page.fill("#password", PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 20000 });
}

/** Everything the page loads late is in, its entrances have finished, and it is back at the top. */
async function settle(page) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(async () => {
    const step = Math.max(200, Math.floor(window.innerHeight * 0.8));
    for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((done) => setTimeout(done, 120));
    }
    window.scrollTo(0, 0);
  });
  await page.waitForTimeout(1800);
  await page.waitForLoadState("networkidle").catch(() => {});
}

/**
 * Runs in the page. Every text node that is actually on show (not hidden, not clipped away, not transparent), with the
 * font it is set in. Text is counted in blocks (a block is the nearest ancestor that isn't inline) and in characters,
 * so a headline split into letters still counts once.
 */
function collectText() {
  const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "TITLE", "OPTION", "TEXTAREA"]);
  const family = (value) =>
    value
      .split(",")[0]
      .trim()
      .replace(/^["']|["']$/g, "")
      .replace(/^__/, "")
      .replace(/_Fallback.*$/, "")
      .replace(/_[0-9a-f]{6}$/i, "");
  const visible = (element) => {
    if (typeof element.checkVisibility === "function") {
      if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true, checkOpacity: true, checkVisibilityCSS: true })) return false;
    }
    return true;
  };
  /** The part of `rect` no ancestor clips away. */
  const clipped = (element, rect) => {
    let box = { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
    for (let parent = element; parent && parent !== document.documentElement; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      const clipsX = style.overflowX !== "visible";
      const clipsY = style.overflowY !== "visible";
      const cut = style.clipPath && style.clipPath !== "none";
      if (!clipsX && !clipsY && !cut) continue;
      const bounds = parent.getBoundingClientRect();
      if (clipsX || cut) {
        box.left = Math.max(box.left, bounds.left);
        box.right = Math.min(box.right, bounds.right);
      }
      if (clipsY || cut) {
        box.top = Math.max(box.top, bounds.top);
        box.bottom = Math.min(box.bottom, bounds.bottom);
      }
      if (cut && /inset\(\s*(50%|100%)/.test(style.clipPath)) return null;
      if (box.right - box.left <= 1 || box.bottom - box.top <= 1) return null;
    }
    return box;
  };
  const blockOf = (element) => {
    let block = element;
    while (block.parentElement && getComputedStyle(block).display.startsWith("inline") && getComputedStyle(block).display !== "inline-block") block = block.parentElement;
    return block;
  };
  const pageWidth = document.documentElement.clientWidth;
  const range = document.createRange();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const blocks = new Map();
  const ids = new Map();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const value = node.nodeValue.replace(/\s+/g, " ").trim();
    if (!value) continue;
    const element = node.parentElement;
    if (!element || SKIP.has(element.tagName) || element.closest("nextjs-portal, [data-design-overlay]")) continue;
    if (!visible(element)) continue;
    const style = getComputedStyle(element);
    const alpha = /rgba?\([^)]*[,/]\s*0(\.0+)?\s*\)/.test(style.color) || style.color === "transparent";
    if (alpha) continue;
    range.selectNodeContents(node);
    let first = false;
    let shown = false;
    for (const rect of range.getClientRects()) {
      if (rect.width <= 1 || rect.height <= 1) continue;
      const box = clipped(element, rect);
      if (!box || box.right <= 0 || box.left >= pageWidth) continue;
      shown = true;
      if (box.top < window.innerHeight && box.bottom > 0) first = true;
    }
    if (!shown) continue;
    const block = blockOf(element);
    if (!ids.has(block)) ids.set(block, ids.size);
    const size = Math.round(parseFloat(style.fontSize) * 100) / 100;
    const key = [ids.get(block), family(style.fontFamily), size, style.fontWeight].join("|");
    const entry = blocks.get(key) ?? { family: family(style.fontFamily), size, weight: style.fontWeight, chars: 0, first: false, sample: "" };
    entry.chars += value.length;
    entry.first ||= first;
    if (entry.sample.length < 60) entry.sample = `${entry.sample} ${value}`.trim().slice(0, 60);
    blocks.set(key, entry);
  }
  return [...blocks.values()];
}

function tally(runs) {
  const by = (pick) => {
    const counts = {};
    for (const run of runs) {
      const key = pick(run);
      counts[key] ??= { blocks: 0, chars: 0 };
      counts[key].blocks += 1;
      counts[key].chars += run.chars;
    }
    return Object.fromEntries(Object.entries(counts).sort((a, b) => b[1].blocks - a[1].blocks));
  };
  const sizes = by((run) => `${run.size}px`);
  return {
    families: by((run) => run.family),
    sizes: Object.fromEntries(Object.entries(sizes).sort((a, b) => parseFloat(b[0]) - parseFloat(a[0]))),
    weights: by((run) => run.weight),
    combinations: by((run) => `${run.family} ${run.size}px/${run.weight}`),
    distinct: { families: new Set(runs.map((run) => run.family)).size, sizes: new Set(runs.map((run) => run.size)).size, weights: new Set(runs.map((run) => run.weight)).size },
    samples: Object.fromEntries(
      [...new Set(runs.map((run) => run.size))].sort((a, b) => b - a).map((size) => [`${size}px`, runs.find((run) => run.size === size).sample]),
    ),
  };
}

const list = (counts) =>
  Object.entries(counts)
    .map(([key, value]) => `${key} ×${value.blocks}`)
    .join(", ");

function typeMarkdown(pages) {
  const lines = [`# Typography in use: ${LABEL}`, "", `Measured ${new Date().toISOString().slice(0, 10)} at ${BASE}. Counts are blocks of visible text (a headline split into`, "letters counts once); see e2e/design-audit.mjs for the method.", ""];
  for (const page of pages) {
    lines.push(`## ${page.name} (${page.path}) at ${page.viewport}`, "");
    lines.push("| | Families | Sizes | Weights |", "| --- | --- | --- | --- |");
    for (const [title, part] of [["First screen", page.firstScreen], ["Whole page", page.all]]) {
      lines.push(`| ${title} | ${part.distinct.families}: ${list(part.families)} | ${part.distinct.sizes}: ${list(part.sizes)} | ${part.distinct.weights}: ${list(part.weights)} |`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

/**
 * Runs in the page, twice: with the text painted, then with it made transparent. `phase` "prepare" tags every visible
 * text block and reports its colour, size, weight and boxes; the caller then screenshots the page without its text and
 * reads the pixels behind each box.
 */
function contrastTargets() {
  const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "TITLE", "OPTION"]);
  const targets = [];
  const seen = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const value = node.nodeValue.replace(/\s+/g, " ").trim();
    if (!value) continue;
    const element = node.parentElement;
    if (!element || SKIP.has(element.tagName) || seen.has(element) || element.closest("nextjs-portal, [data-design-overlay]")) continue;
    if (typeof element.checkVisibility === "function" && !element.checkVisibility({ opacityProperty: true, visibilityProperty: true, checkOpacity: true, checkVisibilityCSS: true })) continue;
    range.selectNodeContents(node);
    const rect = [...range.getClientRects()].find((box) => box.width > 2 && box.height > 2 && box.bottom > 0 && box.top < window.innerHeight && box.right > 0 && box.left < window.innerWidth);
    if (!rect) continue;
    // Clipped to nothing by an ancestor (screen-reader-only text): not on show.
    let hidden = false;
    let opacity = 1;
    for (let parent = element; parent && parent !== document.documentElement; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      const bounds = parent.getBoundingClientRect();
      if ((style.overflowX !== "visible" || style.overflowY !== "visible") && (bounds.width <= 1 || bounds.height <= 1)) hidden = true;
      if (style.clipPath && /inset\(\s*(50%|100%)/.test(style.clipPath)) hidden = true;
      if ((style.overflowX !== "visible" || style.overflowY !== "visible") && (rect.right <= bounds.left || rect.left >= bounds.right || rect.bottom <= bounds.top || rect.top >= bounds.bottom)) hidden = true;
      opacity *= parseFloat(style.opacity);
    }
    if (hidden || opacity < 0.05) continue;
    seen.add(element);
    const style = getComputedStyle(element);
    const control = element.closest("button, a, [role=button], [role=tab], input, select, label");
    targets.push({
      text: value.slice(0, 48),
      color: style.color,
      opacity,
      size: parseFloat(style.fontSize),
      weight: parseInt(style.fontWeight, 10) || 400,
      box: { x: Math.max(0, rect.left), y: Math.max(0, rect.top), w: Math.min(rect.width, window.innerWidth - Math.max(0, rect.left)), h: Math.min(rect.height, window.innerHeight - Math.max(0, rect.top)) },
      tag: element.tagName.toLowerCase(),
      control: control ? control.tagName.toLowerCase() : null,
      disabled: Boolean(control && (control.disabled || control.getAttribute("aria-disabled") === "true")),
    });
  }
  return targets;
}

const luminance = ([r, g, b]) => {
  const channel = (value) => {
    const s = value / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
};
const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const hex = ([r, g, b]) => `#${[r, g, b].map((value) => Math.round(value).toString(16).padStart(2, "0")).join("")}`;
function parseColor(value) {
  const parts = value.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0];
  if (value.startsWith("color(srgb")) return { rgb: parts.slice(0, 3).map((part) => part * 255), alpha: parts[3] ?? 1 };
  return { rgb: parts.slice(0, 3), alpha: parts[3] ?? 1 };
}

/** The pixels of a PNG, decoded by the browser itself (no image library here). */
async function pixelsOf(page, png) {
  return page.evaluate(async (source) => {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.drawImage(image, 0, 0);
    window.__pixels = context.getImageData(0, 0, image.width, image.height);
    return { width: image.width, height: image.height };
  }, `data:image/png;base64,${png.toString("base64")}`);
}

/**
 * The contrast of every text on the screen as it stands. The text is made transparent and the screen captured, so
 * what is measured behind each piece is what the browser painted there: a picture, a canvas, two layers half-way
 * through a cross-fade. The worst pixel under the text counts, not the average.
 */
async function measureContrast(page, reader) {
  const targets = await page.evaluate(contrastTargets);
  const hide = await page.addStyleTag({ content: "*, *::before, *::after { color: transparent !important; text-shadow: none !important; -webkit-text-fill-color: transparent !important; caret-color: transparent !important; } *::placeholder { color: transparent !important; }" });
  const png = await page.screenshot({ animations: "disabled", caret: "hide" });
  await hide.evaluate((node) => node.remove());
  await pixelsOf(reader, png);
  const backgrounds = await reader.evaluate((boxes) => {
    const { data, width, height } = window.__pixels;
    return boxes.map((box) => {
      const x0 = Math.max(0, Math.floor(box.x));
      const y0 = Math.max(0, Math.floor(box.y));
      const x1 = Math.min(width, Math.ceil(box.x + box.w));
      const y1 = Math.min(height, Math.ceil(box.y + box.h));
      const seen = new Map();
      const stepX = Math.max(1, Math.floor((x1 - x0) / 48));
      const stepY = Math.max(1, Math.floor((y1 - y0) / 12));
      for (let y = y0; y < y1; y += stepY) {
        for (let x = x0; x < x1; x += stepX) {
          const at = (y * width + x) * 4;
          const key = `${data[at]},${data[at + 1]},${data[at + 2]}`;
          seen.set(key, (seen.get(key) ?? 0) + 1);
        }
      }
      return [...seen.entries()].sort((a, b) => b[1] - a[1]).slice(0, 24).map(([key]) => key.split(",").map(Number));
    });
  }, targets.map((target) => target.box));
  return targets.map((target, index) => {
    const { rgb, alpha } = parseColor(target.color);
    const strength = Math.min(1, alpha * target.opacity);
    let worst = null;
    for (const background of backgrounds[index]) {
      const painted = rgb.map((value, channel) => value * strength + background[channel] * (1 - strength));
      const value = ratio(painted, background);
      if (!worst || value < worst.ratio) worst = { ratio: value, background, painted };
    }
    const large = target.size >= 24 || (target.size >= 18.66 && target.weight >= 700);
    const needs = large ? 3 : 4.5;
    return { ...target, large, needs, ratio: worst ? Math.round(worst.ratio * 100) / 100 : null, foreground: worst ? hex(worst.painted) : null, background: worst ? hex(worst.background) : null, passes: target.disabled || (worst ? worst.ratio >= needs : true) };
  });
}

function contrastMarkdown(rows) {
  const lines = [`# Measured contrast: ${LABEL}`, "", `Measured ${new Date().toISOString().slice(0, 10)} at ${BASE}. Each row is one colour pair found on a page: the text's colour as painted`, "against the worst pixel actually behind it. Large text (24px and up, or 18.66px bold) needs 3:1, everything else", "4.5:1 (WCAG 2.2 AA). Disabled controls are exempt and listed as such.", ""];
  const pages = [...new Set(rows.map((row) => row.page))];
  for (const page of pages) {
    lines.push(`## ${page}`, "", "| Text colour | Behind it | Ratio | Needs | Result | State | Where | Example |", "| --- | --- | --- | --- | --- | --- | --- | --- |");
    for (const row of rows.filter((entry) => entry.page === page)) {
      lines.push(`| \`${row.foreground}\` | \`${row.background}\` | ${row.ratio}:1 | ${row.needs}:1 | ${row.disabled ? "exempt (disabled)" : row.passes ? "pass" : "**FAIL**"} | ${row.state} | ${row.control ?? row.tag}, ${Math.round(row.size)}px${row.large ? " (large)" : ""} | ${row.text.replace(/\|/g, "/")} |`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const headed = flag("headed");
  const browser = await chromium.launch({
    channel: process.env.E2E_BROWSER ?? "chrome",
    headless: !headed,
    args: commands.has("fps") ? ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11", "--disable-frame-rate-limit=false"] : [],
  });
  const reader = await (await browser.newContext()).newPage();
  const typePages = [];
  const contrastRows = [];
  const transfers = [];
  const frames = [];

  for (const width of WIDTHS) {
    const phone = width < 600;
    const viewport = { width, height: HEIGHT[width] ?? 900 };
    const sessions = new Map();
    for (const entry of PAGES) {
      if (only.length && !only.includes(entry.name)) continue;
      const where = typeof entry.path === "function" ? await entry.path() : entry.path;
      if (!where) {
        console.log(`skip  ${entry.name} (nothing to show on this stack)`);
        continue;
      }
      const key = entry.email ?? "";
      if (!sessions.has(key)) {
        const context = await browser.newContext({ viewport, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone });
        if (entry.email) {
          const page = await context.newPage();
          try {
            await signIn(page, entry.email, entry.as);
          } catch (error) {
            console.log(`skip  ${entry.name} at ${width} (sign-in failed: ${error.message.split("\n")[0]})`);
            await context.close();
            sessions.set(key, null);
            continue;
          }
          await page.close();
        }
        sessions.set(key, context);
      }
      const context = sessions.get(key);
      if (!context) continue;
      const page = await context.newPage();
      const requests = [];
      const client = await context.newCDPSession(page);
      if (commands.has("transfer")) {
        await client.send("Network.enable");
        await client.send("Network.setCacheDisabled", { cacheDisabled: true });
        const urls = new Map();
        client.on("Network.responseReceived", (event) => urls.set(event.requestId, { url: event.response.url, type: event.type }));
        client.on("Network.loadingFinished", (event) => requests.push({ ...(urls.get(event.requestId) ?? {}), bytes: event.encodedDataLength, at: Date.now() }));
      }
      const tag = `${entry.name}-${width}`;
      try {
        const response = await page.goto(`${BASE}${where}`, { waitUntil: "load" });
        if (!response || response.status() >= 400) throw new Error(`HTTP ${response?.status()}`);
        if (commands.has("transfer")) {
          await page.waitForLoadState("networkidle").catch(() => {});
          await page.waitForTimeout(2500);
          const initial = requests.length;
          const first = requests.reduce((sum, request) => sum + request.bytes, 0);
          await settle(page);
          const total = requests.reduce((sum, request) => sum + request.bytes, 0);
          const kind = (request) => (/\.(webm|mp4)(\?|$)/.test(request.url ?? "") ? "video" : /\.(ktx2|basis|webp|avif|png|jpe?g)(\?|$)|\/_next\/image/.test(request.url ?? "") ? "image" : /three|webgl|hero-scene/i.test(request.url ?? "") ? "3d script" : (request.type ?? "other").toLowerCase());
          const byKind = (items) => {
            const sums = {};
            for (const request of items) sums[kind(request)] = (sums[kind(request)] ?? 0) + request.bytes;
            return sums;
          };
          transfers.push({ name: entry.name, path: where, viewport: `${viewport.width}x${viewport.height}`, initial: { requests: initial, bytes: first, byKind: byKind(requests.slice(0, initial)) }, afterScroll: { requests: requests.length, bytes: total, byKind: byKind(requests) }, lazy: { requests: requests.length - initial, bytes: total - first, byKind: byKind(requests.slice(initial)), files: requests.slice(initial).filter((request) => request.bytes > 20000).map((request) => ({ url: (request.url ?? "").replace(BASE, ""), bytes: request.bytes })) } });
        } else {
          await settle(page);
        }

        if (commands.has("type")) {
          const runs = await page.evaluate(collectText);
          typePages.push({ name: entry.name, path: where, viewport: `${viewport.width}x${viewport.height}`, firstScreen: tally(runs.filter((run) => run.first)), all: tally(runs) });
        }
        if (commands.has("shots")) {
          await page.screenshot({ path: path.join(OUT, `${tag}-full.png`), fullPage: true });
          await page.screenshot({ path: path.join(OUT, `${tag}-first-screen.png`) });
          await page.evaluate(() => (document.documentElement.style.filter = "blur(10px)"));
          await page.screenshot({ path: path.join(OUT, `${tag}-first-screen-blur10.png`) });
          await page.evaluate(() => (document.documentElement.style.filter = ""));
          if (flag("grid")) {
            await page.keyboard.press("g");
            await page.waitForTimeout(200);
            if (await page.locator("[data-design-overlay]").count()) {
              await page.screenshot({ path: path.join(OUT, `${tag}-grid.png`) });
              await page.screenshot({ path: path.join(OUT, `${tag}-grid-full.png`), fullPage: true });
            } else console.log(`note  ${tag}: no grid overlay here (it exists in development builds only)`);
            await page.keyboard.press("g");
          }
        }
        if (commands.has("contrast")) {
          // The page at rest, then at points down the scroll (a cross-fade is caught half-way), then with each control
          // on the first screen under the pointer and under the keyboard.
          const height = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
          const stops = [...new Set([0, 0.25, 0.5, 0.75, 1, 1.5, 2, 3].map((screens) => Math.min(height, Math.round(screens * viewport.height))))];
          for (const y of stops) {
            await page.evaluate((top) => window.scrollTo(0, top), y);
            await page.waitForTimeout(350);
            for (const row of await measureContrast(page, reader)) contrastRows.push({ page: tag, state: y ? `scrolled ${y}px` : "at rest", ...row });
          }
          await page.evaluate(() => window.scrollTo(0, 0));
          await page.waitForTimeout(300);
          if (!phone) {
            const controls = await page.locator("main a:visible, main button:visible, header a:visible, header button:visible").all();
            for (const control of controls.slice(0, 24)) {
              const box = await control.boundingBox();
              if (!box || box.y > viewport.height || box.y < 0) continue;
              await control.hover({ timeout: 2000 }).catch(() => {});
              await page.waitForTimeout(260);
              const label = ((await control.textContent()) ?? "").replace(/\s+/g, " ").trim().slice(0, 48);
              for (const row of await measureContrast(page, reader)) {
                if (label && row.text.startsWith(label.slice(0, 12)) && row.control) contrastRows.push({ page: tag, state: "hover", ...row });
              }
            }
            await page.mouse.move(2, viewport.height - 2);
          }
        }
        if (commands.has("fps")) {
          const seconds = Number(option("seconds", "10"));
          const sample = async (scrolling) =>
            page.evaluate(
              async ({ length, scrolling }) => {
                const stamps = [];
                const end = performance.now() + length * 1000;
                const top = document.documentElement.scrollHeight - window.innerHeight;
                await new Promise((done) => {
                  const tick = (now) => {
                    stamps.push(now);
                    if (scrolling) window.scrollTo(0, (top * (1 - Math.cos(((now % 8000) / 8000) * 2 * Math.PI))) / 2);
                    if (now < end) requestAnimationFrame(tick);
                    else done();
                  };
                  requestAnimationFrame(tick);
                });
                const gaps = stamps.slice(1).map((stamp, index) => stamp - stamps[index]).sort((a, b) => a - b);
                const at = (share) => gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * share))];
                const seconds = (stamps.at(-1) - stamps[0]) / 1000;
                return { frames: stamps.length - 1, seconds: Math.round(seconds * 100) / 100, fps: Math.round(((stamps.length - 1) / seconds) * 10) / 10, medianFrameMs: Math.round(at(0.5) * 100) / 100, p95FrameMs: Math.round(at(0.95) * 100) / 100, p99FrameMs: Math.round(at(0.99) * 100) / 100, worstFrameMs: Math.round(gaps.at(-1) * 100) / 100, over33ms: gaps.filter((gap) => gap > 33.4).length };
              },
              { length: seconds, scrolling },
            );
          const renderer = await page.evaluate(() => {
            const gl = document.createElement("canvas").getContext("webgl2") ?? document.createElement("canvas").getContext("webgl");
            if (!gl) return "no WebGL";
            const info = gl.getExtension("WEBGL_debug_renderer_info");
            return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
          });
          await page.waitForTimeout(2500);
          frames.push({ name: entry.name, path: where, viewport: `${viewport.width}x${viewport.height}`, devicePixelRatio: await page.evaluate(() => window.devicePixelRatio), renderer, sampledSeconds: seconds, atRest: await sample(false), scrolling: await sample(true) });
        }
        console.log(`done  ${tag}`);
      } catch (error) {
        console.log(`FAIL  ${tag}: ${error.message.split("\n")[0]}`);
      }
      await page.close();
    }
    for (const context of sessions.values()) await context?.close();
  }

  if (commands.has("type")) {
    writeFileSync(path.join(OUT, "typography.json"), JSON.stringify({ label: LABEL, base: BASE, measured: new Date().toISOString(), pages: typePages }, null, 2));
    writeFileSync(path.join(OUT, "typography.md"), typeMarkdown(typePages));
  }
  if (commands.has("contrast")) {
    // One row per colour pair, state and kind of place on each page: the worst of its kind.
    const pairs = new Map();
    for (const row of contrastRows) {
      const key = [row.page, row.state === "hover" ? "hover" : "shown", row.foreground, row.background, row.large, row.control ?? "", row.disabled].join("|");
      const known = pairs.get(key);
      if (!known || row.ratio < known.ratio) pairs.set(key, { ...row, state: row.state === "hover" ? "hover" : known ? "at rest and scrolled" : row.state });
    }
    const rows = [...pairs.values()].sort((a, b) => a.page.localeCompare(b.page) || a.ratio - b.ratio);
    const failing = rows.filter((row) => !row.passes);
    writeFileSync(path.join(OUT, "contrast.json"), JSON.stringify({ label: LABEL, base: BASE, measured: new Date().toISOString(), failing: failing.length, pairs: rows }, null, 2));
    writeFileSync(path.join(OUT, "contrast.md"), contrastMarkdown(rows));
    console.log(`contrast: ${rows.length} colour pairs, ${failing.length} below AA`);
  }
  if (commands.has("transfer")) writeFileSync(path.join(OUT, "transfer.json"), JSON.stringify({ label: LABEL, base: BASE, measured: new Date().toISOString(), note: "Compressed bytes on the wire (Network.loadingFinished encodedDataLength), cache off.", pages: transfers }, null, 2));
  if (commands.has("fps")) {
    const version = browser.version();
    writeFileSync(path.join(OUT, "fps.json"), JSON.stringify({ label: LABEL, base: BASE, measured: new Date().toISOString(), browser: `Chrome ${version}`, headless: !headed, machine: { platform: `${os.type()} ${os.release()}`, cpu: os.cpus()[0]?.model, cores: os.cpus().length, memoryGb: Math.round(os.totalmem() / 2 ** 30) }, method: "requestAnimationFrame timestamps in the page, one sample per frame, for the seconds given; at rest, then scrolled top to bottom and back every 8 s", pages: frames }, null, 2));
  }
  await browser.close();
  console.log(`Written to ${OUT}`);
}

await main();
