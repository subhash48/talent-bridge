// Light and dark (lib/theme.ts): what a stored choice means, and the script that sets the theme before the first
// paint. Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import vm from "node:vm";

import { parsePreference, resolveTheme, THEME_COLORS, THEME_SCRIPT, THEME_STORAGE_KEY } from "../lib/theme.ts";

test("a stored choice is read back safely", () => {
  assert.equal(parsePreference("light"), "light");
  assert.equal(parsePreference("dark"), "dark");
  for (const value of [null, undefined, "", "system", "DARK", "blue"]) assert.equal(parsePreference(value), "system", String(value));
});

test("system follows the device; a choice wins over it", () => {
  assert.equal(resolveTheme("system", true), "dark");
  assert.equal(resolveTheme("system", false), "light");
  assert.equal(resolveTheme("light", true), "light");
  assert.equal(resolveTheme("dark", false), "dark");
});

test("the toolbar colours match the mist by day and the canvas at night", () => {
  assert.deepEqual(THEME_COLORS, { light: "#E2F2F8", dark: "#0A1417" });
});

/** Runs the inline script against a pretend page, with what's stored and what the device prefers. */
function runScript({ stored = null, prefersDark = false, storageThrows = false } = {}) {
  const listeners = [];
  const media = { matches: prefersDark, addEventListener: (_type, fn) => listeners.push(fn) };
  const html = { dataset: {} };
  const store = new Map(stored === null ? [] : [[THEME_STORAGE_KEY, stored]]);
  const context = {
    document: { documentElement: html },
    window: { matchMedia: () => media },
    localStorage: {
      getItem: (key) => {
        if (storageThrows) throw new Error("denied");
        return store.has(key) ? store.get(key) : null;
      },
    },
  };
  vm.runInNewContext(THEME_SCRIPT, context);
  return {
    theme: () => html.dataset.theme,
    deviceChanges: (dark) => {
      media.matches = dark;
      listeners.forEach((fn) => fn());
    },
    choose: (value) => store.set(THEME_STORAGE_KEY, value),
  };
}

test("the head script applies the device theme when nothing is stored, and follows it", () => {
  const page = runScript({ prefersDark: true });
  assert.equal(page.theme(), "dark");
  page.deviceChanges(false);
  assert.equal(page.theme(), "light");
});

test("the head script applies a stored choice whatever the device says", () => {
  const page = runScript({ stored: "light", prefersDark: true });
  assert.equal(page.theme(), "light");
  page.deviceChanges(true);
  assert.equal(page.theme(), "light");
  assert.equal(runScript({ stored: "dark", prefersDark: false }).theme(), "dark");
});

test("the head script ignores a stored value it doesn't know", () => {
  assert.equal(runScript({ stored: "sepia", prefersDark: false }).theme(), "light");
});

test("the head script never throws, even when storage is refused", () => {
  assert.doesNotThrow(() => runScript({ storageThrows: true }));
});
