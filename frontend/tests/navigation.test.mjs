// Navigation and footer from the Studio (lib/cms/navigation.ts).
import assert from "node:assert/strict";
import test from "node:test";

const { headerLinksFrom, footerColumnsFrom } = await import("../lib/cms/navigation.ts");
const { navigationInitial } = await import("../../studio/configuration/initial-content.ts");

test("the Studio's starting navigation resolves to the header and footer the site has today", () => {
  assert.deepEqual(
    headerLinksFrom(navigationInitial).map((link) => [link.label, link.href]),
    [["Product", "/product"], ["How it works", "/#how-it-works"], ["Recruiters", "/for-recruiters"], ["Small Business", "/for-small-businesses"], ["Candidates", "/for-candidates"], ["Pricing", "/pricing"]],
  );
  const columns = footerColumnsFrom(navigationInitial);
  assert.deepEqual(columns.map((column) => column.title), ["Product", "Hiring", "Candidates", "Company"]);
  assert.equal(columns[1].links[2].external, true, "Book a demo opens the calendar in a new tab");
});

test("links that don't resolve are dropped, and too few fall back to the built-in navigation", () => {
  assert.equal(headerLinksFrom(null), null);
  assert.equal(headerLinksFrom({ headerLinks: [{ label: "Evil", page: "https://evil.example" }, { label: "Pricing", page: "/pricing" }] }), null);
  assert.deepEqual(
    headerLinksFrom({ headerLinks: [{ label: "Pricing", page: "/pricing" }, { label: "Blog", page: "/blog" }, { label: "x", page: "//evil" }] }).map((link) => link.href),
    ["/pricing", "/blog"],
  );
  assert.equal(footerColumnsFrom({ footerColumns: [{ title: "Empty", links: [] }, { title: "", links: [{ label: "A", page: "/about" }] }] }), null);
});
