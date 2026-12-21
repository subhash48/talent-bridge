// The photographs in "Different needs. One connected platform." (components/site/home/audience-photos.ts): each one a
// local file, 16:9 and exactly the size the page reserves for it, described for screen readers, and credited to where
// it came from. Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { AUDIENCE_PHOTOS } from "../components/site/home/audience-photos.ts";

const publicDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public");

/** A JPEG's width and height, from its start-of-frame header (baseline or progressive). */
function jpegSize(bytes) {
  assert.equal(bytes.readUInt16BE(0), 0xffd8, "not a JPEG");
  for (let at = 2; at + 9 < bytes.length; ) {
    const marker = bytes.readUInt16BE(at);
    if (marker >= 0xffc0 && marker <= 0xffcf && ![0xffc4, 0xffc8, 0xffcc].includes(marker)) {
      return { width: bytes.readUInt16BE(at + 7), height: bytes.readUInt16BE(at + 5) };
    }
    at += 2 + bytes.readUInt16BE(at + 2);
  }
  throw new Error("no start-of-frame header");
}

test("one photograph for each audience row", () => {
  assert.deepEqual(Object.keys(AUDIENCE_PHOTOS).sort(), ["candidates", "recruiters", "smallBusinesses"]);
  assert.equal(new Set(Object.values(AUDIENCE_PHOTOS).map((photo) => photo.src)).size, 3);
});

for (const [audience, photo] of Object.entries(AUDIENCE_PHOTOS)) {
  test(`${audience}: a local 16:9 file, the size the page reserves for it`, () => {
    assert.match(photo.src, /^\/images\/who-its-for\/[a-z-]+\.jpg$/);
    assert.equal(photo.width * 9, photo.height * 16);
    assert.deepEqual(jpegSize(readFileSync(path.join(publicDir, photo.src))), { width: photo.width, height: photo.height });
  });

  test(`${audience}: described for screen readers and credited to its photographer on Pexels`, () => {
    assert.ok(photo.alt.length >= 30, "alt text says what the photograph shows");
    assert.doesNotMatch(photo.alt, /^(an? )?(image|photo|picture)\b/i);
    assert.match(photo.source, /^https:\/\/www\.pexels\.com\/photo\/[a-z0-9-]+-\d+\/$/);
    assert.ok(photo.photographer.trim().length > 0);
  });
}
