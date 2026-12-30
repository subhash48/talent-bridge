// Design & Branding on the website (lib/cms/design.ts): only checked values become CSS, and the defaults change nothing.
import assert from "node:assert/strict";
import test from "node:test";

const { designCss, defaultTheme, safeColors, contrast, DEFAULT_DESIGN } = await import("../lib/cms/design.ts");

test("the approved design, or no settings at all, emits no CSS", () => {
  assert.equal(designCss(null), "");
  assert.equal(designCss({}), "");
  assert.equal(designCss({ ...DEFAULT_DESIGN }), "");
  assert.equal(defaultTheme({ ...DEFAULT_DESIGN }), null);
});

test("a document saved with the colours approved before the skyline redesign shows today's", () => {
  assert.equal(designCss({ brandColor: "#0b5d85", heroTone: "#44728c", surfaceColor: "#fbfdff", headingColor: "#0b1519", textColor: "#384e57", buttonTextColor: "#ffffff" }), "");
  assert.equal(designCss({ brandColor: "#0B5D85" }), "");
  // The teal Design & Branding started from until 2026-12-30, as production's document may have saved it.
  assert.equal(designCss({ brandColor: "#08636c", heroTone: "#477781", surfaceColor: "#fbfdfd", headingColor: "#0b1519", textColor: "#384e57", buttonTextColor: "#ffffff" }), "");
  // A colour an editor chose on purpose still applies.
  assert.match(designCss({ brandColor: "#0b5560" }), /--color-brand:#0b5560;/);
});

test("chosen tokens become CSS variables for the marketing pages", () => {
  const css = designCss({ brandColor: "#0B5560", buttonRadius: "soft", sectionSpacing: "roomy", baseSize: 16, headingWeight: 500, heroTone: "#3d6870" });
  assert.match(css, /:root:not\(\[data-theme="dark"\]\)\{--color-brand:#0b5560;/);
  assert.match(css, /--color-brand-soft:rgb\(11 85 96 \/ 0\.08\)/);
  assert.match(css, /:root\{--radius-button:8px;--section-space:7rem\}/);
  assert.match(css, /html\{font-size:100%\}/);
  assert.match(css, /\.cms-site :is\(h1,h2,h3\)\{font-weight:500\}/);
  assert.match(css, /\.hero-tone\{--color-brand:#3d6870;/);
});

test("nothing but hex colours and listed choices gets through: no CSS can be injected", () => {
  const css = designCss({
    brandColor: "red;}</style><script>alert(1)</script>",
    pageBackground: "url(https://evil.example/x.png)",
    buttonRadius: "50%;background:red",
    baseSize: 9,
    headingWeight: 900,
    sectionSpacing: "calc(100vh)",
  });
  assert.equal(css, "");
  assert.equal(defaultTheme({ defaultTheme: "light\";alert(1)//" }), null);
  assert.equal(defaultTheme({ defaultTheme: "dark" }), "dark");
});

test("a colour that would break contrast is dropped, and the approved one stays", () => {
  assert.deepEqual(safeColors({ textColor: "#c0c0c0" }), {}, "pale grey body text");
  assert.deepEqual(safeColors({ brandColor: "#a7dcf4" }), {}, "white buttons on pale sky blue");
  assert.deepEqual(safeColors({ headingColor: "#111111", textColor: "#333333" }), { headingColor: "#111111", textColor: "#333333" });
  // A dark page with pale text passes as a pair, and a pale page keeps its dark text.
  const dark = safeColors({ pageBackground: "#0b1519", headingColor: "#f4f9fa", textColor: "#d0dde1", surfaceColor: "#13252b", brandColor: "#4db8c4", buttonTextColor: "#061013" });
  assert.ok(contrast(dark.headingColor ?? "#0b1519", dark.pageBackground ?? "#f0f8ff") >= 4.5);
});

test("preview markers on settings are ignored", async () => {
  const { vercelStegaCombine } = await import("@vercel/stega");
  const marked = vercelStegaCombine("#0b5560", { origin: "sanity.io", href: "/intent/edit/id=designSettings;path=brandColor" });
  assert.match(designCss({ brandColor: marked }), /--color-brand:#0b5560;/);
});
