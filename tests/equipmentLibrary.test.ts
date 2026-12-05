// The Equipment library: every Weapon and Armor in the game, edited in place, imported and exported.
// Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { strToU8, zipSync } from "fflate";
import type { Armor, Character, NpcTemplate, Weapon } from "../shared/character.ts";
import {
  cleanEquipment,
  cleanLibraryEquipment,
  EQUIPMENT_FORMAT,
  equipmentExport,
  equipmentFromLibrary,
  equipmentInPackage,
  equipmentSummary,
  equipmentToLibrary,
  filterEquipment,
  gameEquipment,
  isEquipmentFile,
  prepareImport,
  readEquipmentFile,
  replaceOnCharacter,
} from "../shared/equipmentLibrary.ts";
import { FILE_REF, PACKAGE_FORMAT, swapStrings, type SolpPackage } from "../shared/packages.ts";
import { unpackZip } from "../shared/packageZip.ts";
import { blankArmor, blankNpc, blankPage, blankWeapon } from "../shared/ruleset.ts";

const sword = (): Weapon => ({
  ...blankWeapon(),
  name: "Ember Sword",
  rank: 7,
  property: "medium",
  category: "melee",
  hands: 2,
  passives: [{ id: "ps1", name: "Kindle", cost: 2, description: "Burn on hit", effectId: "burnOnHit" }],
  pages: [
    { id: "pg1", name: "Slash", kind: "basic", cost: 1, type: "melee", dice: [{ id: "d1", kind: "slash", counter: false, sides: 6, basePower: 2, effectIds: ["burnDie", "foreign"] }], effect: "", image: "https://x/a.png" },
  ],
});
const coat = (): Armor => ({ ...blankArmor(), name: "Fur Coat", resistances: { slash: 0.5, pierce: 1, blunt: 1.5 } });

test("clean: a weapon or armor keeps its known fields, in range, and its kind comes from its shape", () => {
  const w = cleanEquipment({ ...sword(), hands: 3, rank: 12, meleeRange: 999, junk: true, pages: Array(40).fill(sword().pages[0]) });
  assert.ok("hands" in w);
  assert.equal(w.hands, 1);
  assert.equal(w.rank, undefined);
  assert.equal((w as Weapon).meleeRange, 50);
  assert.equal(w.pages.length, 30);
  assert.equal((w as unknown as Record<string, unknown>).junk, undefined);
  const a = cleanEquipment({ ...coat(), resistances: { slash: "x", pierce: -2, blunt: 99 } });
  assert.ok("resistances" in a);
  assert.deepEqual((a as Armor).resistances, { slash: 1, pierce: 0, blunt: 10 });
  // An unnamed Page on equipment stays unnamed (the Page library would call it "New Page").
  assert.equal(cleanEquipment({ pages: [{ name: "" }] }).pages[0].name, "");
  const le = cleanLibraryEquipment({ ...coat(), credit: "From the Workshop, by Ada" }, 5);
  assert.equal(le.kind, "armor");
  assert.equal(le.updatedAt, 5);
  assert.equal(le.credit, "From the Workshop, by Ada");
  assert.equal(cleanLibraryEquipment(sword()).kind, "weapon");
});

test("library copies: onto a character with fresh ids; from a character into the library under a new id", () => {
  const le = cleanLibraryEquipment(sword(), 1);
  const copy = equipmentFromLibrary(le);
  assert.notEqual(copy.id, le.id);
  assert.notEqual(copy.pages[0].id, le.pages[0].id);
  assert.notEqual(copy.passives[0].id, le.passives[0].id);
  assert.equal((copy as unknown as Record<string, unknown>).kind, undefined);
  assert.equal((copy as unknown as Record<string, unknown>).updatedAt, undefined);
  assert.equal(copy.name, "Ember Sword");
  const back = equipmentToLibrary(copy, 2);
  assert.notEqual(back.id, copy.id);
  assert.equal(back.kind, "weapon");
});

test("every Weapon and Armor in the game: the library's, the GM's characters' and the players'", () => {
  const npc: NpcTemplate = { ...blankNpc(), name: "Thug", rank: 8, weapons: [sword()], armor: coat() };
  const player = { name: "Ada", rank: 9, weapons: [{ ...blankWeapon(), name: "Knife" }], armor: null } as Partial<Character>;
  const lib = { L1: cleanLibraryEquipment({ ...coat(), id: "L1", name: "Plate", credit: "by Bo" }) };
  const all = gameEquipment(lib, { n1: npc }, { u1: player as Character });
  assert.deepEqual(
    all.map((e) => [e.key.split(":")[0], e.kind, e.item.name]),
    [
      ["lib", "armor", "Plate"],
      ["npc", "weapon", "Ember Sword"],
      ["npc", "armor", "Fur Coat"],
      ["player", "weapon", "Knife"],
    ],
  );
  assert.equal(all[0].credit, "by Bo");
  assert.deepEqual(all[1].owner, { kind: "npc", id: "n1", name: "Thug", rank: 8 });
  // A character saved before weapons or armor existed doesn't break the list.
  assert.equal(gameEquipment(undefined, { old: { name: "Old" } as NpcTemplate }, undefined).length, 0);

  assert.deepEqual(filterEquipment(all, "", "weapon").map((e) => e.item.name), ["Ember Sword", "Knife"]);
  assert.deepEqual(filterEquipment(all, "", "all", "library").map((e) => e.item.name), ["Plate"]);
  assert.deepEqual(filterEquipment(all, "", "armor", "characters").map((e) => e.item.name), ["Fur Coat"]);
  // Search covers names, Pages, Passives and who has it.
  assert.deepEqual(filterEquipment(all, "kindle").map((e) => e.item.name), ["Ember Sword"]);
  assert.deepEqual(filterEquipment(all, "slash").map((e) => e.item.name), ["Ember Sword"]);
  assert.deepEqual(filterEquipment(all, "ada").map((e) => e.item.name), ["Knife"]);
});

test("editing on a character: only weapons, armor and deck change, and a removed Page leaves the deck", () => {
  const w = sword();
  const c = { weapons: [w, { ...blankWeapon(), id: "w2" }], armor: coat(), deck: [{ pageId: "pg1", copies: 2 }, { pageId: "other", copies: 1 }] };
  const renamed = replaceOnCharacter(c, { ...w, name: "Ash Sword" }, w.id);
  assert.equal(renamed.weapons[0].name, "Ash Sword");
  assert.equal(renamed.weapons.length, 2);
  assert.equal(renamed.armor, c.armor);
  assert.deepEqual(renamed.deck, c.deck);
  const noPage = replaceOnCharacter(c, { ...w, pages: [] }, w.id);
  assert.deepEqual(noPage.deck, [{ pageId: "other", copies: 1 }]);
  const gone = replaceOnCharacter(c, null, w.id);
  assert.deepEqual(gone.weapons.map((x) => x.id), ["w2"]);
  assert.deepEqual(gone.deck, [{ pageId: "other", copies: 1 }]);
  const armor = replaceOnCharacter(c, { ...c.armor, name: "Thick Coat" }, c.armor.id);
  assert.equal(armor.armor?.name, "Thick Coat");
  assert.equal(replaceOnCharacter(c, null, c.armor.id).armor, null);
});

test("files: the tab's own export reads back, and a newer or damaged one says so", () => {
  const file = equipmentExport([sword(), coat()], "My Game", {}, 3);
  assert.equal(file.format, EQUIPMENT_FORMAT);
  const raw = JSON.parse(JSON.stringify(file));
  assert.ok(isEquipmentFile(raw));
  assert.ok(!isEquipmentFile({ format: PACKAGE_FORMAT }));
  const found = readEquipmentFile(raw, 4);
  assert.deepEqual(found.map((f) => [f.item.kind, f.item.name, f.from]), [
    ["weapon", "Ember Sword", "My Game"],
    ["armor", "Fur Coat", "My Game"],
  ]);
  assert.throws(() => readEquipmentFile({ ...raw, version: 2 }), /newer version/);
  assert.throws(() => readEquipmentFile({ format: EQUIPMENT_FORMAT, version: 1 }), /damaged/);
  assert.throws(() => readEquipmentFile({ format: "solp-items" }), /isn't/);
});

test("files: a .solp package's characters bring their Weapons and Armor, each once, art kept by file name", () => {
  const withArt = sword();
  withArt.pages[0].image = `${FILE_REF}files/1.png`;
  const npc = { ...blankNpc(), name: "Thug", weapons: [withArt], armor: coat() };
  const twin = { ...blankNpc(), name: "Thug 2", weapons: [{ ...withArt, id: "other" }], armor: null };
  const pkg: SolpPackage = { format: PACKAGE_FORMAT, version: 1, name: "Thugs", createdAt: 1, credit: "From the Workshop, by Ada", contents: { npcs: { a: npc, b: twin } } };
  const zip = zipSync({ "package.json": strToU8(JSON.stringify(pkg)), "files/1.png": new Uint8Array([137, 80, 78, 71]) });
  const { pkg: opened, files } = unpackZip(zip);
  const found = equipmentInPackage(opened, 1);
  assert.deepEqual(found.map((f) => [f.item.name, f.from]), [
    ["Ember Sword", "Thug"],
    ["Fur Coat", "Thug"],
  ]);
  assert.equal(found[0].item.credit, "From the Workshop, by Ada");
  assert.equal(found[0].item.pages[0].image, `${FILE_REF}files/1.png`);
  assert.ok(files["files/1.png"]);
  // Once uploaded, the art points at the copy; art that didn't upload is dropped, never saved as a file ref.
  const effects = new Set(["burnOnHit", "burnDie"]);
  const uploaded = prepareImport(swapStrings(found[0].item, { [`${FILE_REF}files/1.png`]: "https://x/new.png" }), effects);
  assert.equal(uploaded.pages[0].image, "https://x/new.png");
  assert.equal(prepareImport(found[0].item, effects).pages[0].image, undefined);
});

test("importing: fresh ids, and links to effects this game doesn't have are dropped with their text kept", () => {
  const le = cleanLibraryEquipment(sword(), 1);
  const mine = prepareImport(le, new Set(["burnOnHit", "burnDie"]), 2);
  assert.notEqual(mine.id, le.id);
  assert.equal(mine.passives[0].effectId, "burnOnHit");
  assert.deepEqual(mine.pages[0].dice[0].effectIds, ["burnDie"]);
  const none = prepareImport(le, new Set(), 2);
  assert.equal(none.passives[0].effectId, undefined);
  assert.equal(none.passives[0].description, "Burn on hit");
  assert.equal(none.pages[0].dice[0].effectIds, undefined);
});

test("summary line for the list", () => {
  assert.equal(equipmentSummary(sword()), "Medium · Rank 7 · 1 Page · 1 Passive");
  assert.equal(equipmentSummary({ ...blankWeapon(), pages: [] }), "1-handed · 0 Pages");
  assert.equal(equipmentSummary(coat()), "Resist S0.5 P1 B1.5");
  // Armor has no Pages: old ones saved on it aren't counted.
  assert.equal(equipmentSummary({ ...coat(), pages: [blankPage("basic")] }), "Resist S0.5 P1 B1.5");
});
