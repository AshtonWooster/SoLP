// Stamp brushes in the Map editor. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanItem, MAX_ITEMS } from "../shared/maps.ts";
import { cleanBrush, DEFAULT_BRUSH, pointsAlong, seededRandom, stampItems } from "../shared/stamps.ts";

let n = 0;
const ids = () => `s${n++}`;
const crate = { url: "https://x/crate.png", name: "Crate" };
const rock = { url: "https://x/rock.png", name: "Rock" };

test("stamps go every `spacing` tiles along the drag, starting where it began", () => {
  assert.deepEqual(pointsAlong([{ x: 0, y: 0 }, { x: 3, y: 0 }], 1), [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 2, y: 0 },
    { x: 3, y: 0 },
  ]);
  // Around a corner, distance is counted along the path.
  const pts = pointsAlong([{ x: 0, y: 0 }, { x: 1.5, y: 0 }, { x: 1.5, y: 1.5 }], 1);
  assert.equal(pts.length, 4);
  assert.deepEqual(pts[2], { x: 1.5, y: 0.5 });
  // A click is one stamp; an empty path none.
  assert.equal(pointsAlong([{ x: 2, y: 2 }], 1).length, 1);
  assert.equal(pointsAlong([], 1).length, 0);
});

test("a straight brush places plain, centred assets that pass the map's checks", () => {
  const brush = cleanBrush({ images: [crate], size: 2, spacing: 1, rotate: false, sizeJitter: 0, scatter: 0 });
  const items = stampItems([{ x: 5, y: 5 }], brush, { random: seededRandom(1), newId: ids });
  assert.equal(items.length, 1);
  assert.deepEqual({ ...items[0], id: undefined }, { id: undefined, kind: "image", url: crate.url, x: 4, y: 4, w: 2, h: 2, name: "Crate" });
  // Every stamp is an ordinary asset.
  assert.doesNotThrow(() => cleanItem(items[0]));
});

test("the picture's shape is kept, and jitter, scatter, rotation and hidden apply", () => {
  const brush = cleanBrush({ images: [crate], size: 2, rotate: true, sizeJitter: 0.5, scatter: 1, hidden: true });
  const items = stampItems(pointsAlong([{ x: 0, y: 0 }, { x: 10, y: 0 }], 1), brush, { random: seededRandom(7), newId: ids, aspect: () => 2 });
  assert.equal(items.length, 11);
  for (const i of items) {
    assert.equal(i.hidden, true);
    assert.ok(Math.abs(i.w! / i.h! - 2) < 0.05, "keeps a 2:1 shape");
    assert.ok(i.w! >= 1 - 0.01 && i.w! <= 3 + 0.01, "size varies by at most half");
  }
  assert.ok(new Set(items.map((i) => i.rotation ?? 0)).size > 1, "turned different ways");
});

test("the same seed gives the same stroke, so the preview matches what's placed", () => {
  const brush = cleanBrush({ images: [crate, rock] });
  const pts = pointsAlong([{ x: 0, y: 0 }, { x: 6, y: 2 }], 1);
  let a = 0;
  let b = 0;
  const one = stampItems(pts, brush, { random: seededRandom(42), newId: () => `a${a++}` });
  const two = stampItems(pts, brush, { random: seededRandom(42), newId: () => `a${b++}` });
  assert.deepEqual(one, two);
  // Two images mix.
  assert.equal(new Set(one.map((i) => i.url)).size, 2);
});

test("a stroke stops where the map is full, and no images means no stamps", () => {
  const brush = cleanBrush({ images: [crate] });
  const pts = pointsAlong([{ x: 0, y: 0 }, { x: 20, y: 0 }], 1);
  assert.equal(stampItems(pts, brush, { random: Math.random, newId: ids, room: 5 }).length, 5);
  assert.equal(stampItems(pts, brush, { random: Math.random, newId: ids, room: 0 }).length, 0);
  assert.equal(stampItems(pts, cleanBrush({}), { random: Math.random, newId: ids }).length, 0);
  assert.ok(MAX_ITEMS >= 300);
});

test("a saved brush is cleaned: numbers in range, only web images, at most 8", () => {
  assert.deepEqual(cleanBrush(undefined), DEFAULT_BRUSH);
  const b = cleanBrush({ size: 99, spacing: -1, sizeJitter: 3, scatter: Number.NaN, images: [{ url: "javascript:x", name: "x" }, ...Array.from({ length: 12 }, (_, i) => ({ url: `https://x/${i}`, name: `${i}` }))] });
  assert.equal(b.size, 10);
  assert.equal(b.spacing, 0.25);
  assert.equal(b.sizeJitter, 0.5);
  assert.equal(b.scatter, DEFAULT_BRUSH.scatter);
  assert.equal(b.images.length, 8);
  assert.ok(b.images.every((i) => i.url.startsWith("https://")));
});

test("tile painting lays one square per tile the drag crosses, lined up with the grid", () => {
  const brush = cleanBrush({ images: [crate], tiles: true, rotate: true, sizeJitter: 0.5, scatter: 2, size: 4 });
  assert.equal(brush.tiles, true);
  assert.equal(cleanBrush({ images: [crate] }).tiles, undefined, "off unless asked");
  const pts = pointsAlong([{ x: 0.5, y: 0.5 }, { x: 3.2, y: 0.5 }], 0.25);
  const items = stampItems(pts, brush, { random: seededRandom(3), newId: ids });
  assert.deepEqual(items.map((i) => [i.x, i.y, i.w, i.h]), [[0, 0, 1, 1], [1, 0, 1, 1], [2, 0, 1, 1], [3, 0, 1, 1]]);
  assert.ok(items.every((i) => i.rotation === undefined), "no turning");
  // The map's room still caps a stroke.
  assert.equal(stampItems(pts, brush, { random: seededRandom(3), newId: ids, room: 2 }).length, 2);
  assert.doesNotThrow(() => cleanItem(items[0]));
});
