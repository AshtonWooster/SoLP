// A listing that shows under more than one browse section (shared/workshop.ts sectionsOf), picked
// when publishing. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanEffect } from "../shared/effects.ts";
import { equipmentToLibrary } from "../shared/equipmentLibrary.ts";
import type { SolpPackage } from "../shared/packages.ts";
import { blankWeapon } from "../shared/ruleset.ts";
import { inSection, sectionChoices, sectionsOf } from "../shared/workshop.ts";

const pkg = (contents: SolpPackage["contents"]): SolpPackage => ({ format: "solp-package", version: 1, name: "P", createdAt: 1, contents });
const weaponPack = pkg({
  equipment: { w: equipmentToLibrary({ ...blankWeapon(), name: "Hooked Axe" }, 1) },
  effects: { p: cleanEffect({ name: "Rending", kind: "passive" }), q: cleanEffect({ name: "Cleaver", kind: "proficiency" }) },
});

test("the sections offered are the other kinds a package holds", () => {
  assert.deepEqual(sectionChoices(weaponPack, "equipment"), ["effect", "campaign"]);
  assert.deepEqual(sectionChoices(pkg({ effects: { p: cleanEffect({ name: "Rending", kind: "passive" }) } }), "effect"), ["campaign"]);
});

test("picked sections keep only ones that fit, each with the subtypes it holds", () => {
  assert.deepEqual(sectionsOf(weaponPack, "equipment", ["effect"]), ["effect", "effect:passive", "effect:proficiency"]);
  // Its own type, something it doesn't hold, a collection and junk are left out.
  assert.deepEqual(sectionsOf(weaponPack, "equipment", ["equipment", "map", "collection", 5, "effect"]), ["effect", "effect:passive", "effect:proficiency"]);
  assert.deepEqual(sectionsOf(weaponPack, "equipment", undefined), []);
  assert.deepEqual(sectionsOf(weaponPack, "equipment", "effect"), []);
});

test("browse finds a listing under its type or its extra sections, and their subtypes", () => {
  const l = { type: "equipment" as const, subtypes: ["weapon"], sections: ["effect", "effect:passive"] };
  assert.ok(inSection(l, "equipment"));
  assert.ok(inSection(l, "equipment", "weapon"));
  assert.ok(!inSection(l, "equipment", "armor"));
  assert.ok(inSection(l, "effect"));
  assert.ok(inSection(l, "effect", "passive"));
  assert.ok(!inSection(l, "effect", "die"));
  assert.ok(!inSection(l, "npc"));
  // Listings published before sections existed show only under their type, as before.
  assert.ok(!inSection({ type: "effect", subtypes: ["passive"] }, "equipment"));
});
