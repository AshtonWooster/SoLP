// The Page editor's small helpers (shared/pageEditor.ts): ranges, the range bar, new dice by type, and
// reordering. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Dice } from "../shared/character.ts";
import { blankDieOf, dieBounds, moveItem, rangeBar, withRange } from "../shared/pageEditor.ts";

const d = (sides: number, basePower: number): Dice => ({ id: "d", kind: "slash", counter: false, sides, basePower });

test("a die's range is its lowest and highest Final Power", () => {
  assert.deepEqual(dieBounds(d(6, 1)), { lo: 2, hi: 7 });
  assert.deepEqual(dieBounds(d(4, -2)), { lo: -1, hi: 2 });
});

test("typing a range sets Base Power and the die size", () => {
  assert.deepEqual(withRange(d(6, 1), 3, 8), { ...d(6, 2), id: "d" });
  // A high end below the low one makes a d1 at the low end.
  const flat = withRange(d(6, 1), 5, 2);
  assert.deepEqual(dieBounds(flat), { lo: 5, hi: 5 });
  // Fractions round.
  assert.deepEqual(dieBounds(withRange(d(6, 1), 2.4, 6.6)), { lo: 2, hi: 7 });
  // The rest of the die stays.
  assert.equal(withRange({ ...d(6, 1), counter: true, effectIds: ["x"] }, 1, 4).counter, true);
});

test("the range bar runs from 1 to 20, or to a higher roll", () => {
  assert.deepEqual(rangeBar(1, 20), { left: 0, width: 100 });
  assert.deepEqual(rangeBar(2, 7), { left: 5, width: 30 });
  // Past 20 the bar stretches: 31-40 is the last quarter of 1-40.
  assert.deepEqual(rangeBar(31, 40), { left: 75, width: 25 });
  // Below 1 starts at the bar's start, and a range never vanishes.
  assert.equal(rangeBar(-3, 0).left, 0);
  assert.ok(rangeBar(-3, 0).width > 0);
  const one = rangeBar(5, 5);
  assert.ok(one.width >= 2 && one.left + one.width <= 100);
});

test("a new die of a type has the default range", () => {
  const block = blankDieOf("block");
  assert.equal(block.kind, "block");
  assert.equal(block.counter, false);
  assert.deepEqual(dieBounds(block), { lo: 3, hi: 6 });
  assert.notEqual(blankDieOf("block").id, block.id, "each gets its own id");
});

test("dice move up and down; moves off the ends change nothing", () => {
  const list = ["a", "b", "c"];
  assert.deepEqual(moveItem(list, 0, 1), ["b", "a", "c"]);
  assert.deepEqual(moveItem(list, 2, 0), ["c", "a", "b"]);
  assert.equal(moveItem(list, 0, -1), list);
  assert.equal(moveItem(list, 2, 3), list);
  assert.equal(moveItem(list, 1, 1), list);
  assert.deepEqual(list, ["a", "b", "c"], "the list itself is untouched");
});
