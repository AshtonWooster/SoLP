// Loading gear onto a player's sheet (shared/loadGear.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Armor, Weapon } from "../shared/character.ts";
import { cleanEffect } from "../shared/effects.ts";
import { cleanLibraryEquipment } from "../shared/equipmentLibrary.ts";
import { gearFromHolder, gearFromLibrary, gearInPackage, gearPackage, gearProblem, putGear, putPage } from "../shared/loadGear.ts";
import type { SolpPackage } from "../shared/packages.ts";
import { blankCharacter, blankNpc, blankPage, normalizeNpc } from "../shared/ruleset.ts";
import { SWITCHES } from "../shared/gameSettings.ts";
import { playersCanLoadLibraryGear, type GameDoc } from "../shared/types.ts";

const sword: Weapon = { id: "w1", name: "Sword", description: "", hands: 1, passives: [{ id: "p1", name: "Keen", cost: 1, description: "", effectId: "eKeen" }], pages: [{ ...blankPage("basic"), id: "pg1", name: "Cut", image: "solp-file:files/1.png" }] };
const greatsword: Weapon = { ...sword, id: "w2", name: "Greatsword", hands: 2, passives: [] };
const coat: Armor = { id: "a1", name: "Coat", description: "", passives: [], pages: [], resistances: { slash: 1, pierce: 1, blunt: 1 } } as Armor;
const pkg = (contents: SolpPackage["contents"], more: Partial<SolpPackage> = {}): SolpPackage => ({ format: "solp-package", version: 1, name: "Armory", createdAt: 1, contents, ...more });

test("the setting is off by default and has a switch on the players' side", () => {
  assert.equal(playersCanLoadLibraryGear(undefined), false);
  assert.equal(playersCanLoadLibraryGear({ settings: {} } as GameDoc), false);
  assert.equal(playersCanLoadLibraryGear({ settings: { playersLoadLibraryGear: true } } as GameDoc), true);
  const s = SWITCHES.find((x) => x.key === "playersLoadLibraryGear")!;
  assert.deepEqual([s.kind, s.defaultOn], ["players", false]);
});

test("a listing's gear: its own Weapons and Armor, then each character's and NPC's Weapons, Armor and Augment", () => {
  const roland = { ...blankCharacter("ada", "Roland"), weapons: [greatsword], armor: coat, augment: { name: "Black Silence", description: "", passives: [{ id: "x", name: "Furioso", cost: 2, description: "" }] } };
  const thug = normalizeNpc({ ...blankNpc(), name: "Thug", weapons: [sword] });
  const p = pkg({ equipment: { e1: { ...sword, kind: "weapon", updatedAt: 1 } }, characters: { ada: roland }, npcs: { t: thug } });
  const gear = gearInPackage(p);
  assert.deepEqual(
    gear.map((g) => [g.key, g.kind, g.name, g.from]),
    [
      ["equipment:e1", "weapon", "Sword", "Armory"],
      ["characters:ada:weapon:w2", "weapon", "Greatsword", "Roland"],
      ["characters:ada:armor", "armor", "Coat", "Roland"],
      ["characters:ada:augment", "augment", "Black Silence", "Roland"],
      ["npcs:t:weapon:w1", "weapon", "Sword", "Thug"],
    ],
  );
  assert.deepEqual(gear[0].passives, ["Keen"]);
  assert.deepEqual(gear[0].pages, ["Cut"]);
  assert.equal(gear[3].summary, "1 Passive");
  // A blank Augment (no name, no Passives) isn't offered.
  assert.equal(gearInPackage(pkg({ characters: { b: blankCharacter("b", "B") } })).length, 0);
});

test("cutting a listing down to one piece keeps only what it uses, followed through effects that use others", () => {
  const keen = cleanEffect({ name: "Keen", kind: "passive", description: "Uses eBleed" });
  const p = pkg(
    {
      equipment: { e1: { ...sword, kind: "weapon", updatedAt: 1 }, e2: { ...greatsword, kind: "weapon", updatedAt: 1, passives: [{ id: "q", name: "Huge", cost: 1, description: "", effectId: "eHuge" }] } },
      effects: { eKeen: { ...keen, triggers: [{ statusId: "eBleed" }] } as never, eBleed: cleanEffect({ name: "Bleed", kind: "status" }), eHuge: cleanEffect({ name: "Huge", kind: "passive" }) },
      items: { i1: { name: "Whetstone" } as never },
    },
    { requires: ["L2"], external: { eFar: "origin-far", eKeen2: "origin-k" } },
  );
  const cut = gearPackage(p, "equipment:e1")!;
  assert.equal(cut.kind, "weapon");
  assert.deepEqual(Object.keys(cut.pkg.contents).sort(), ["characters", "effects"]);
  assert.deepEqual(Object.keys(cut.pkg.contents.effects!).sort(), ["eBleed", "eKeen"]);
  assert.deepEqual(cut.pkg.contents.characters!.gear.weapons.map((w) => w.name), ["Sword"]);
  // It points at nothing from the required listing, so that isn't needed.
  assert.equal(cut.pkg.requires, undefined);
  assert.equal(cut.pkg.external, undefined);
  // One that does keep what it needs from there.
  const far = pkg({ equipment: { e1: { ...sword, kind: "weapon", updatedAt: 1, passives: [{ id: "p", name: "Far", cost: 1, description: "", effectId: "eFar" }] } } }, { requires: ["L2"], external: { eFar: "origin-far", eOther: "o" } });
  const farCut = gearPackage(far, "equipment:e1")!;
  assert.deepEqual(farCut.pkg.external, { eFar: "origin-far" });
  assert.deepEqual(farCut.pkg.requires, ["L2"]);
  assert.equal(gearPackage(p, "equipment:nope"), null);
});

test("the piece off the stand-in: fresh ids, and pictures that didn't come along dropped", () => {
  const holder = { weapons: [sword] } as never;
  const g = gearFromHolder(holder, "weapon")!;
  assert.equal(g.kind, "weapon");
  const w = g.value as Weapon;
  assert.equal(w.name, "Sword");
  assert.notEqual(w.id, "w1");
  assert.notEqual(w.pages[0].id, "pg1");
  assert.equal(w.pages[0].image, undefined);
  assert.equal(w.passives[0].effectId, "eKeen", "pointers stay as the import remapped them");
  assert.equal(gearFromHolder({ armor: null } as never, "armor"), null);
});

test("putting gear on a sheet: Weapons join while hands are free, Armor and Augments take the place of what's there", () => {
  const c = blankCharacter("p1", "Ada");
  assert.equal(gearProblem(c, { kind: "weapon", value: greatsword }), undefined);
  assert.equal(putGear(c, { kind: "weapon", value: sword }), "Sword is on your sheet.");
  assert.match(gearProblem(c, { kind: "weapon", value: greatsword })!, /both hands/);
  assert.equal(gearProblem(c, { kind: "weapon", value: sword }), undefined);
  putGear(c, { kind: "weapon", value: sword });
  assert.match(gearProblem(c, { kind: "weapon", value: sword })!, /a free hand/);
  assert.equal(putGear(c, { kind: "armor", value: coat }), "Coat is on your sheet.");
  assert.equal(putGear(c, { kind: "armor", value: { ...coat, name: "Cloak" } }), "Cloak is on your sheet, in place of Coat.");
  assert.equal(putGear(c, { kind: "augment", value: { name: "Arm", description: "", passives: [] } }), "Your Augment is now Arm.");
  assert.equal(c.weapons.length, 2);
  assert.equal(c.augment.name, "Arm");
});

test("from the libraries: a copy of the Weapon or Armor, and a library Page onto one of the sheet's Weapons", () => {
  const le = cleanLibraryEquipment({ ...sword, kind: "weapon", credit: "From the Workshop, by Ada" }, 5);
  const g = gearFromLibrary(le);
  assert.equal(g.kind, "weapon");
  assert.notEqual(g.value.id, le.id);
  assert.equal("kind" in g.value || "updatedAt" in g.value || "credit" in g.value, false);
  assert.equal(gearFromLibrary(cleanLibraryEquipment({ ...coat, kind: "armor" })).kind, "armor");

  const c = blankCharacter("p1", "Ada");
  c.weapons = [structuredClone(sword)];
  const page = { ...blankPage("special"), id: "lib1", name: "Overhead", updatedAt: 3, credit: "x" };
  assert.equal(putPage(c, "w1", page), "Overhead is on Sword.");
  assert.equal(c.weapons[0].pages.length, 2);
  const added = c.weapons[0].pages[1] as typeof page;
  assert.notEqual(added.id, "lib1");
  assert.equal(added.updatedAt, undefined);
  assert.equal(putPage(c, "nope", page), undefined);
});
