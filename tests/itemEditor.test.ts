// The Weapon and Armor editor (design/item-editors): the nameplate's stat line, custom ranges, hybrid
// weapons, and card art kept through the library's checks. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Armor, Weapon } from "../shared/character.ts";
import { cleanEquipment } from "../shared/equipmentLibrary.ts";
import { armorStats, hasCustomRange, reachWords, weaponStats } from "../shared/itemEditor.ts";
import { FILE_REF } from "../shared/packages.ts";
import { blankArmor, blankPage, blankWeapon, weaponPropertyChecks, withWeaponProperty } from "../shared/ruleset.ts";

const knife = (): Weapon => ({ ...withWeaponProperty({ ...blankWeapon(), name: "Ember Knife" }, "small"), style: "offensive", offensiveType: "slash", pages: [blankPage("basic"), blankPage("basic")] });

test("a Weapon's stat line: kind, hands, reach, type, its dice, Pages; each jumps to its field", () => {
  const stats = weaponStats(knife());
  assert.deepEqual(
    stats.map((s) => s.label),
    ["Small melee", "One-handed", "Reach 1 tile", "Offensive", "Slash dice", "2 Pages"],
  );
  assert.deepEqual(
    stats.map((s) => s.field),
    ["property", "hands", "range", "style", "offensiveType", "pages"],
  );
  // Nothing picked yet: the line asks for a kind, and leaves out what isn't set.
  const blank = weaponStats(blankWeapon());
  assert.equal(blank[0].label, "Pick a kind");
  assert.ok(blank[0].warn);
  assert.ok(!blank.some((s) => s.field === "style" || s.field === "offensiveType"));
});

test("reach in words: melee, ranged, and a melee/ranged hybrid", () => {
  assert.equal(reachWords(knife()), "Reach 1 tile");
  const gun = withWeaponProperty(blankWeapon(), "lowCaliber");
  assert.equal(reachWords(gun), "Range 6 tiles");
  assert.equal(reachWords({ ...gun, meleeRange: 2 }), "Range 6 tiles · reach 2 tiles");
  assert.equal(reachWords({ ...knife(), hybrid: true, rangedRange: 4 }), "Reach 1 tile · range 4 tiles");
  assert.equal(weaponStats({ ...knife(), hybrid: true })[0].label, "Small hybrid");
});

test("a custom range opens the range editor: a changed reach or a hybrid, not the property's own", () => {
  assert.equal(hasCustomRange(knife()), false);
  assert.equal(hasCustomRange(withWeaponProperty(blankWeapon(), "highCaliber")), false);
  assert.equal(hasCustomRange({ ...knife(), meleeRange: 2 }), true);
  assert.equal(hasCustomRange({ ...knife(), rangedRange: 5 }), true);
  assert.equal(hasCustomRange({ ...withWeaponProperty(blankWeapon(), "highCaliber"), rangedRange: 8 }), true);
  assert.equal(hasCustomRange({ ...knife(), hybrid: true }), true);
  assert.equal(hasCustomRange(blankWeapon()), false);
});

test("a hybrid Melee Weapon may carry Ranged Pages; a plain one may not", () => {
  const ranged = { ...blankPage("basic"), type: "ranged" as const };
  const plain = { ...knife(), pages: [ranged] };
  assert.ok(weaponPropertyChecks(plain, "Knife").some((c) => !c.ok && /can't have Ranged Pages/.test(c.text)));
  assert.ok(!weaponPropertyChecks({ ...plain, hybrid: true }, "Knife").some((c) => /can't have Ranged Pages/.test(c.text)));
});

test("an Armor's stat line reads in words: what it endures and what's Fatal", () => {
  const coat: Armor = { ...blankArmor(), resistances: { slash: 0.5, pierce: 0.5, blunt: 1 }, staggerResistances: { slash: 1, pierce: 1, blunt: 2 }, set: "Ashen Vow", passives: [{ id: "p", name: "Thick Hide", cost: 1, description: "" }] };
  const stats = armorStats(coat);
  assert.deepEqual(
    stats.map((s) => s.label),
    ["Endures Slash and Pierce", "Fatal to Blunt stagger", "1 Passive", "Set: Ashen Vow"],
  );
  assert.ok(stats[1].warn);
  assert.equal(armorStats(blankArmor())[0].label, "Normal resistances");
});

test("card art and the hybrid flag survive the library's checks; other strings don't", () => {
  const w = cleanEquipment({ ...knife(), image: "https://example.com/a.png", hybrid: true });
  assert.equal(w.image, "https://example.com/a.png");
  assert.equal((w as Weapon).hybrid, true);
  assert.equal(cleanEquipment({ ...knife(), image: "javascript:alert(1)" }).image, undefined);
  assert.equal((cleanEquipment({ ...knife(), hybrid: "yes" }) as Weapon).hybrid, undefined);
  // Inside a .solp file the art is a file reference until it's uploaded.
  assert.equal(cleanEquipment({ ...blankArmor(), image: `${FILE_REF}files/1.png` }).image, undefined);
  assert.equal(cleanEquipment({ ...blankArmor(), image: `${FILE_REF}files/1.png` }, { fileRefs: true }).image, `${FILE_REF}files/1.png`);
});
