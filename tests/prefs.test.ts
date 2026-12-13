import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { deltaKind, deltaLabel, diffWatched } from "../src/motion/deltas.ts";
import { DEFAULT_PREFS, prefsOf } from "../shared/prefs.ts";

test("motion preferences: round card and ambient on, reduce motion and vibration off, by default", () => {
  assert.deepEqual(DEFAULT_PREFS, { reduceMotion: false, roundCard: true, ambient: true, vibrate: false, railLabels: false, largeText: false, colorblind: false, libraryCards: false, rankUpCard: true, egoCinematics: true, mapMarks: true, clashDetails: false, ownDice: false, roundSummary: true, showEmotes: true });
  assert.deepEqual(prefsOf(undefined), DEFAULT_PREFS);
  assert.deepEqual(prefsOf("junk"), DEFAULT_PREFS);
});

test("motion preferences keep what was saved and drop anything broken", () => {
  assert.deepEqual(prefsOf({ vibrate: true, roundCard: false }), { ...DEFAULT_PREFS, vibrate: true, roundCard: false });
  assert.deepEqual(prefsOf({ reduceMotion: "yes", confetti: true }), DEFAULT_PREFS);
});

test("floating numbers: only real changes, never a first sighting", () => {
  let id = 0;
  const next = () => ++id;
  const first = diffWatched(new Map(), [{ owner: "a", key: "hp", value: 30 }], next);
  assert.deepEqual(first.deltas, []);
  const hit = diffWatched(first.seen, [{ owner: "a", key: "hp", value: 18 }, { owner: "b", key: "hp", value: 5 }], next);
  assert.deepEqual(hit.deltas.map((d) => [d.owner, d.amount]), [["a", -12]]);
  assert.equal(deltaLabel(-12), "−12");
  assert.equal(deltaLabel(5), "+5");
  assert.equal(deltaKind({ key: "hp", amount: -3 }), "damage");
  assert.equal(deltaKind({ key: "hp", amount: 3 }), "heal");
  assert.equal(deltaKind({ key: "stagger", amount: -3 }), "stagger");
  // A hidden or missing value never floats.
  assert.deepEqual(diffWatched(hit.seen, [{ owner: "a", key: "hp", value: undefined }], next).deltas, []);
});

test("the in-app Reduce motion switch stops animations like the device setting, and ambient stays off the phone", () => {
  const styles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  const themes = readFileSync(new URL("../src/themes.css", import.meta.url), "utf8");
  assert.match(styles, /:root\[data-motion="reduced"\] \*[^{]*\{\s*animation-duration: 1ms !important/);
  assert.match(themes, /body:has\(\.player-screen\)::before \{ display: none; \}/);
  for (const t of ["library", "facility", "backstreets"]) assert.match(themes, new RegExp(`data-ambient="on"\\]\\[data-theme="${t}"\\]`), t);
});

test("larger text and colourblind-friendly bars are off until chosen, and saved accounts keep their other choices", () => {
  assert.equal(DEFAULT_PREFS.largeText, false);
  assert.equal(DEFAULT_PREFS.colorblind, false);
  const saved = prefsOf({ reduceMotion: true });
  assert.equal(saved.largeText, false);
  assert.equal(saved.colorblind, false);
  assert.equal(saved.reduceMotion, true);
  assert.deepEqual(prefsOf({ largeText: true, colorblind: "yes" }), { ...DEFAULT_PREFS, largeText: true });
});

test("the Rank Up card is on unless the account turned it off", () => {
  assert.equal(prefsOf({}).rankUpCard, true);
  assert.equal(prefsOf({ rankUpCard: false }).rankUpCard, false);
  assert.equal(prefsOf({ rankUpCard: "no" }).rankUpCard, true);
});
