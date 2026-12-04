// Lining up, spreading and copying several map items (shared/mapArrange.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { arrangeItems, pasteItems } from "../shared/mapArrange.ts";
import type { MapItem } from "../shared/types.ts";

const img = (id: string, x: number, y: number, w = 1, h = 1, extra: Partial<MapItem> = {}): MapItem => ({ id, kind: "image", url: "https://e.com/a.png", x, y, w, h, ...extra });

test("lining up on an edge or the middle", () => {
  const items = [img("a", 1, 1), img("b", 4, 3, 2, 2), { id: "p", kind: "pin", x: 8, y: 5 } as MapItem];
  const ids = ["a", "b", "p"];
  assert.deepEqual(arrangeItems(items, ids, "left").map((i) => i.x), [1, 1, 1]);
  assert.deepEqual(arrangeItems(items, ids, "right").map((i) => i.x), [7, 6, 8]);
  assert.deepEqual(arrangeItems(items, ids, "top").map((i) => i.y), [1, 1, 1]);
  assert.deepEqual(arrangeItems(items, ids, "middle").map((i) => i.y), [2.5, 2, 3]);
  assert.deepEqual(arrangeItems(items, ids, "centre").map((i) => i.x), [4, 3.5, 4.5]);
});

test("spreading out leaves even gaps, keeps the ends and the other axis", () => {
  const items = [img("a", 0, 2), img("b", 2, 5), img("c", 9, 7)];
  const out = arrangeItems(items, ["a", "b", "c"], "spreadX");
  assert.deepEqual(out.map((i) => i.x), [0, 4.5, 9]);
  assert.deepEqual(out.map((i) => i.y), [2, 5, 7]);
});

test("locked items and items not picked stay put; one item alone doesn't move", () => {
  const items = [img("a", 1, 1), img("b", 5, 5, 1, 1, { locked: true }), img("c", 3, 3), img("d", 9, 9)];
  const out = arrangeItems(items, ["a", "b", "c"], "left");
  assert.deepEqual(out.map((i) => i.x), [1, 5, 1, 9]);
  assert.equal(arrangeItems(items, ["a"], "right"), items);
});

test("pasting makes new ids, drops the generated mark, and nudges a copy back onto its own map", () => {
  let n = 0;
  const clip = { from: "crypt", items: [img("a", 1, 1, 1, 1, { gen: true, name: "Crate" })] };
  const same = pasteItems(clip, "crypt", 10, () => `new${n++}`);
  assert.deepEqual(same, [{ id: "new0", kind: "image", url: "https://e.com/a.png", x: 2, y: 2, w: 1, h: 1, name: "Crate" }]);
  const other = pasteItems(clip, "tower", 10, () => `new${n++}`);
  assert.equal(other[0].x, 1);
  assert.deepEqual(pasteItems({ from: "x", items: [img("a", 0, 0), img("b", 0, 0)] }, "y", 1, () => "z").length, 1, "only as many as fit");
});
