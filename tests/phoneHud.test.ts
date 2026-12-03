// The phone's resource bars and Light pips (src/components/player/hud.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { barFill, lightPips, MAX_PIPS } from "../src/components/player/hud.ts";

test("a bar fills with the share of the maximum you have", () => {
  assert.deepEqual(barFill(42, 50), { pct: 84, negative: false });
  assert.deepEqual(barFill(50, 50), { pct: 100, negative: false });
  assert.deepEqual(barFill(0, 15), { pct: 0, negative: false });
  // Over the maximum (a buff) still reads as full.
  assert.deepEqual(barFill(60, 50), { pct: 100, negative: false });
});

test("Sanity below zero refills the bar from the left, marked negative, down to minus its maximum", () => {
  assert.deepEqual(barFill(-6, 15), { pct: 40, negative: true });
  assert.deepEqual(barFill(-15, 15), { pct: 100, negative: true });
  assert.deepEqual(barFill(-20, 15), { pct: 100, negative: true });
});

test("a bar with nothing to show stays empty instead of breaking", () => {
  assert.deepEqual(barFill(undefined, 10), { pct: 0, negative: false });
  assert.deepEqual(barFill(5, 0), { pct: 0, negative: false });
  assert.deepEqual(barFill(5, undefined), { pct: 0, negative: false });
});

test("Light shows as one pip per point, lit for what you have left", () => {
  assert.deepEqual(lightPips(3, 5), [true, true, true, false, false]);
  assert.deepEqual(lightPips(0, 3), [false, false, false]);
  assert.deepEqual(lightPips(9, 3), [true, true, true]);
  // Too many to draw: the tile falls back to a bar.
  assert.equal(lightPips(4, MAX_PIPS + 1), null);
  assert.equal(lightPips(4, 0), null);
});
