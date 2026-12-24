// Motion on the marketing pages (lib/motion.ts): the Studio's choices, checked again, and the attributes they become.
import assert from "node:assert/strict";
import test from "node:test";

const { DEFAULT_MOTION, enter, motionAttributes, motionSettings, reveal } = await import("../lib/motion.ts");

test("no settings, or the approved ones, give the approved motion", () => {
  assert.deepEqual(motionSettings(undefined), DEFAULT_MOTION);
  assert.deepEqual(motionSettings(null), DEFAULT_MOTION);
  assert.deepEqual(motionSettings({}), DEFAULT_MOTION);
});

test("each listed choice is kept", () => {
  const chosen = motionSettings({
    motion: "off",
    motionIntensity: "expressive",
    motionSpeed: "quick",
    motionScroll: "scroll",
    motionMobile: "off",
    demoPlayback: "click",
    previewMotion: "play",
  });
  assert.deepEqual(chosen, { motion: "off", intensity: "expressive", speed: "quick", scroll: "scroll", mobile: "off", demos: "click", preview: "play" });
});

test("anything not on a list falls back to the default: no value from the CMS becomes CSS", () => {
  const chosen = motionSettings({ motion: "maybe", motionIntensity: "11", motionSpeed: "fast;}body{display:none", motionScroll: 3, motionMobile: null, demoPlayback: {}, previewMotion: ["play"] });
  assert.deepEqual(chosen, DEFAULT_MOTION);
  for (const value of Object.values(motionAttributes(chosen))) assert.match(value, /^[a-z]+$/);
});

test("preview markers on the settings are ignored", async () => {
  const { vercelStegaCombine } = await import("@vercel/stega");
  const marked = vercelStegaCombine("quick", { origin: "sanity.io", href: "/intent/edit/id=designSettings;path=motionSpeed" });
  assert.notEqual(marked, "quick");
  assert.equal(motionSettings({ motionSpeed: marked }).speed, "quick");
});

test("the page root carries the choices; off, or a still preview, turns motion and demos off", () => {
  assert.deepEqual(motionAttributes(DEFAULT_MOTION), {
    "data-motion": "on",
    "data-motion-intensity": "standard",
    "data-motion-speed": "standard",
    "data-motion-scroll": "once",
    "data-motion-mobile": "lighter",
    "data-motion-demos": "auto",
  });
  assert.equal(motionAttributes({ ...DEFAULT_MOTION, motion: "off" })["data-motion"], "off");
  assert.equal(motionAttributes({ ...DEFAULT_MOTION, motion: "off" })["data-motion-demos"], "click");
  // The Studio's Preview keeps the page still unless the editor asked to see the motion.
  assert.equal(motionAttributes(DEFAULT_MOTION, { preview: true })["data-motion"], "off");
  assert.equal(motionAttributes({ ...DEFAULT_MOTION, preview: "play" }, { preview: true })["data-motion"], "on");
  assert.equal(motionAttributes({ ...DEFAULT_MOTION, motion: "off", preview: "play" }, { preview: true })["data-motion"], "off");
});

test("a part's entrance and its place in a sequence, capped so a long list never waits long", () => {
  assert.deepEqual(reveal(), { "data-reveal": "rise" });
  assert.deepEqual(reveal("unveil", 0), { "data-reveal": "unveil" });
  assert.deepEqual(reveal("left", 2), { "data-reveal": "left", style: { "--reveal-index": 2 } });
  assert.deepEqual(reveal("fade", 40).style, { "--reveal-index": 12 });
  assert.deepEqual(enter("unveil", 1), { "data-enter": "unveil", style: { "--reveal-index": 1 } });
  assert.deepEqual(enter("settle", 1), { "data-enter": "settle", style: { "--reveal-index": 1 } });
});

test("a page's opening list: the first rows come in with the page, after its headline; the rest as they scroll in", async () => {
  const { listPart } = await import("../lib/motion.ts");
  assert.deepEqual(listPart(0), { "data-enter": "rise", style: { "--reveal-index": 3 } });
  assert.deepEqual(listPart(1), { "data-enter": "rise", style: { "--reveal-index": 4 } });
  assert.deepEqual(listPart(2), { "data-reveal": "rise" });
  assert.deepEqual(listPart(2, 3), { "data-enter": "rise", style: { "--reveal-index": 5 } });
});
