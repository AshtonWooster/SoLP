// How far a slider's track fills (src/components/rangeFill.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { rangeFill } from "../src/components/rangeFill.ts";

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

test("every slider in the app uses RangeInput, so all of them fill edge to edge", () => {
  for (const file of ["src/components/ImageEditor.tsx", "src/screens/Vfx.tsx"]) {
    const src = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.ok(!src.includes('type="range"'), `${file} still has a bare range input`);
    assert.ok(src.includes("<RangeInput"), `${file} uses RangeInput`);
  }
});
