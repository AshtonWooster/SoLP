// How far a slider's track fills (src/components/rangeFill.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { rangeAt, rangeFill } from "../src/components/rangeFill.ts";

test("the fill is empty at the minimum and full at the maximum", () => {
  assert.equal(rangeFill(0, 0, 1), "0%");
  assert.equal(rangeFill(1, 0, 1), "100%");
  assert.equal(rangeFill(-45, -45, 45), "0%");
  assert.equal(rangeFill(45, -45, 45), "100%");
});

test("in between, the fill follows the value", () => {
  assert.equal(rangeFill(0.5, 0, 1), "50%");
  assert.equal(rangeFill(0, -45, 45), "50%");
  assert.equal(rangeFill(2, 1, 5), "25%");
});

test("values outside the range, and broken ranges, stay within the track", () => {
  assert.equal(rangeFill(2, 0, 1), "100%");
  assert.equal(rangeFill(-1, 0, 1), "0%");
  assert.equal(rangeFill(1, 1, 1), "0%");
  assert.equal(rangeFill(Number.NaN, 0, 1), "0%");
});

test("every slider in the app uses RangeInput, so all of them run edge to edge", () => {
  const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(join(dir, e.name)) : e.name.endsWith(".tsx") ? [join(dir, e.name)] : []));
  const bare = sources(fileURLToPath(new URL("../src", import.meta.url))).filter((f) => !f.endsWith("RangeInput.tsx") && readFileSync(f, "utf8").includes('type="range"'));
  assert.deepEqual(bare, [], "bare range inputs");
});

test("the thumb's place on the track: 0 at the minimum, 1 at the maximum, clamped", () => {
  assert.equal(rangeAt(0, 0, 1), 0);
  assert.equal(rangeAt(1, 0, 1), 1);
  assert.equal(rangeAt(2, 1, 5), 0.25);
  assert.equal(rangeAt(9, 1, 5), 1);
  assert.equal(rangeAt(Number.NaN, 0, 1), 0);
  assert.equal(rangeAt(1, 1, 1), 0);
});

test("the fill stops under the thumb's middle, which reaches both ends of the track", () => {
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  assert.match(css, /--stop: calc\(8px \+ \(100% - 16px\) \* var\(--t, 0\)\)/);
  assert.match(css, /input\.range \{[^}]*width: 100%/);
});
