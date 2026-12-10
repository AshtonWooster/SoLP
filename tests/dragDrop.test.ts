// Dragging into folders and onto maps with a mouse or a finger (src/components/dragDrop.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { type DropSpec, edgeScroll, findDropTarget, HOLD_MS, MOUSE_SLOP, pressState, TOUCH_SLOP } from "../src/components/dragDrop.ts";

test("a mouse or pen starts dragging once it moves a few pixels, so a click stays a click", () => {
  assert.equal(pressState("mouse", 0, 0), "wait");
  assert.equal(pressState("mouse", 2000, MOUSE_SLOP - 1), "wait");
  assert.equal(pressState("mouse", 10, MOUSE_SLOP), "drag");
  assert.equal(pressState("pen", 10, 40), "drag");
});

test("a finger starts dragging after a press and hold, and a swipe before that scrolls instead", () => {
  assert.equal(pressState("touch", 0, 0), "wait");
  assert.equal(pressState("touch", HOLD_MS - 1, 3), "wait");
  assert.equal(pressState("touch", HOLD_MS, 3), "drag");
  // Moving straight away is a scroll, held or not.
  assert.equal(pressState("touch", 50, TOUCH_SLOP + 1), "cancel");
  assert.equal(pressState("touch", HOLD_MS + 50, TOUCH_SLOP + 1), "cancel");
});

// A stand-in for the page: each node knows its parent, and some are drop targets.
type Node = { name: string; parentElement: Node | null };
const node = (name: string, parent: Node | null): Node => ({ name, parentElement: parent });
const list = node("list", null);
const folder = node("folder", list);
const row = node("row", folder);
const weapon = node("weapon", null);
const specs = new Map<Node, DropSpec<string>>([
  [list, { kind: "map", drop: () => {} }],
  [folder, { kind: "map", drop: () => {}, accepts: (id) => id !== "locked" }],
  [weapon, { kind: "page", drop: () => {} }],
]);
const specOf = (n: Node) => specs.get(n) as DropSpec<never> | undefined;

test("an item lands on the innermost target under the pointer that takes it", () => {
  assert.equal(findDropTarget(row, specOf, "map", "a")?.name, "folder");
  assert.equal(findDropTarget(list, specOf, "map", "a")?.name, "list");
});

test("a target that refuses an item passes it to the one around it", () => {
  assert.equal(findDropTarget(row, specOf, "map", "locked")?.name, "list");
});

test("an item lands nowhere over targets for something else, or over nothing", () => {
  assert.equal(findDropTarget(weapon, specOf, "map", "a"), null);
  assert.equal(findDropTarget(row, specOf, "page", "a"), null);
  assert.equal(findDropTarget(null, specOf, "map", "a"), null);
});

test("a list scrolls when the pointer nears its top or bottom, faster the closer it gets", () => {
  assert.equal(edgeScroll(300, 100, 500), 0);
  assert.ok(edgeScroll(130, 100, 500) < 0);
  assert.ok(edgeScroll(470, 100, 500) > 0);
  assert.ok(edgeScroll(100, 100, 500) < edgeScroll(130, 100, 500));
  assert.ok(edgeScroll(520, 100, 500) >= edgeScroll(470, 100, 500));
  // A list too small to have edges doesn't scroll.
  assert.equal(edgeScroll(100, 100, 100), 0);
});
