// Copies of the same slotted Passive fold into one stack with a count (shared/passiveStacks.ts).
// Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { passiveKey, stackLabel, stackNames, stackPassives } from "../shared/passiveStacks.ts";

const bleed = (id: string) => ({ id, name: "Inflict Bleed", cost: 1, description: "Hits inflict 1 Bleed.", effectId: "fx-bleed" });

test("copies of one library Passive become one stack, in first-seen order", () => {
  const list = [bleed("a"), { id: "b", name: "Haste", cost: 2, description: "", effectId: "fx-haste" }, bleed("c"), bleed("d")];
  const s = stackPassives(list);
  assert.equal(s.length, 2);
  assert.equal(s[0].passive.id, "a");
  assert.equal(s[0].count, 3);
  assert.deepEqual(s[0].indices, [0, 2, 3]);
  assert.equal(s[1].passive.name, "Haste");
  assert.equal(s[1].count, 1);
});

test("a single copy stays a stack of 1 and the saved list is untouched", () => {
  const list = [bleed("a")];
  const before = structuredClone(list);
  assert.deepEqual(stackPassives(list).map((s) => s.count), [1]);
  assert.deepEqual(list, before);
  assert.deepEqual(stackPassives([]), []);
});

test("Passives written on the sheet only match by name, words and cost", () => {
  const a = { id: "1", name: "Grit", cost: 1, description: "Tough." };
  assert.equal(passiveKey(a), passiveKey({ ...a, id: "2", name: " grit " }));
  assert.notEqual(passiveKey(a), passiveKey({ ...a, cost: 2 }));
  assert.notEqual(passiveKey(a), passiveKey({ ...a, description: "Tougher." }));
  // A library Passive is the same Passive whatever its sheet copy says.
  assert.equal(passiveKey(bleed("x")), passiveKey({ ...bleed("y"), name: "Renamed" }));
  assert.notEqual(passiveKey(bleed("x")), passiveKey({ ...bleed("y"), effectId: undefined }));
  assert.equal(stackPassives([a, { ...a, id: "2" }, { ...a, id: "3", cost: 2 }]).map((s) => s.count).join(), "2,1");
});

test("labels and name lists show the count only past one", () => {
  assert.equal(stackLabel(1), "");
  assert.equal(stackLabel(2), "×2");
  assert.deepEqual(stackNames(["Bleed", "Haste", "Bleed"]), ["Bleed ×2", "Haste"]);
  assert.deepEqual(stackNames([]), []);
});
