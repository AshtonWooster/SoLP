// Effect and item library entries the GM hides from players (shared/hiddenLibrary.ts). Run with
// `npm run test:engine`. The rules side is in tests/rules.test.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { hideMove, isHidden, libraryCollection, mayHide, mergeHidden, withoutMark } from "../shared/hiddenLibrary.ts";
import { addFromLibrary, blankTemplate, linkItem } from "../shared/ruleset.ts";
import type { ItemTemplate } from "../shared/character.ts";

test("hidden entries live in the GM-only collection", () => {
  assert.equal(libraryCollection("items", false), "items");
  assert.equal(libraryCollection("items", true), "itemsGm");
  assert.equal(libraryCollection("effects", true), "effectsGm");
  assert.deepEqual(hideMove("effects", true), { from: "effects", to: "effectsGm" });
  assert.deepEqual(hideMove("items", false), { from: "itemsGm", to: "items" });
});

test("the GM's library is both parts, hidden ones marked; nothing is hidden by default", () => {
  const open = { a: { name: "Potion" }, b: { name: "Rope" } };
  assert.equal(mergeHidden(open, undefined), undefined, "waits for the hidden part");
  assert.equal(mergeHidden(undefined, {}), undefined);
  const plain = mergeHidden(open, {})!;
  assert.deepEqual(plain, open, "an existing game with nothing hidden looks the same");
  assert.ok(Object.values(plain).every((e) => !isHidden(e)));
  const both = mergeHidden(open, { c: { name: "Boss key" } })!;
  assert.equal(isHidden(both.c), true);
  assert.equal(isHidden(both.a), false);
  assert.equal(Object.keys(both).length, 3);
});

test("an entry cut off halfway through a move counts as hidden", () => {
  const both = mergeHidden({ a: { name: "Old words" } }, { a: { name: "Secret words" } })!;
  assert.equal(both.a.name, "Secret words");
  assert.equal(isHidden(both.a), true);
});

test("the mark is never saved", () => {
  const marked = { name: "Boss key", gmOnly: true as const };
  assert.deepEqual(withoutMark(marked), { name: "Boss key" });
  // Giving or refreshing a hidden item in an inventory doesn't copy the mark onto the sheet.
  const t: ItemTemplate & { gmOnly: true } = { ...blankTemplate("item"), name: "Boss key", gmOnly: true };
  const added = addFromLibrary({ items: [], slotCount: 9, trinket: null } as never, "key", t);
  assert.ok("items" in added);
  assert.equal("gmOnly" in added.items[0], false);
  const linked = linkItem(added.items[0], { key: t });
  assert.equal("gmOnly" in linked, false);
  assert.equal(linked.name, "Boss key");
});

test("an item the player holds keeps its details when its library entry is hidden", () => {
  const t: ItemTemplate = { ...blankTemplate("item"), name: "Boss key", description: "Opens the vault." };
  const added = addFromLibrary({ items: [], slotCount: 9, trinket: null } as never, "key", t);
  assert.ok("items" in added);
  // Players' screens don't get the hidden entry: the copy on the sheet is what they see.
  const seen = linkItem(added.items[0], {});
  assert.equal(seen.name, "Boss key");
  assert.equal(seen.description, "Opens the vault.");
});

test("only the GM's own entries can be hidden", () => {
  assert.equal(mayHide({}), true);
  assert.equal(mayHide({ createdBy: "p1" }), false);
  assert.equal(mayHide(undefined), false);
});
