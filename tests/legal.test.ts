// The legal pages' placeholders and links. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { isPlaceholder, LEGAL, LEGAL_PAGES, missingLegalDetails } from "../shared/legal.ts";

test("placeholders in the legal details are flagged until filled in", () => {
  assert.equal(isPlaceholder("[CONTACT EMAIL]"), true);
  assert.equal(isPlaceholder("hello@example.com"), false);
  assert.equal(isPlaceholder(13), false);
  // An empty address means "don't show one", not a detail still to fill in.
  assert.equal(isPlaceholder(""), false);
  assert.deepEqual(missingLegalDetails({ operator: "Ashton", contactEmail: "[CONTACT EMAIL]", minimumAge: 13 }), ["contactEmail"]);
  // Every placeholder in the shipped details is listed, so nothing goes live half-filled by accident.
  for (const [k, v] of Object.entries(LEGAL)) assert.equal(missingLegalDetails().includes(k), isPlaceholder(v));
});

test("the footer links to a privacy policy, terms and cookie policy", () => {
  assert.deepEqual(
    LEGAL_PAGES.map((p) => p.path),
    ["/privacy", "/terms", "/cookies"],
  );
});
