// Weapons and Armor on the Workshop, effects split by kind, and publishing from an uploaded file
// (shared/packages.ts, shared/workshop.ts, shared/workshopPreview.ts, shared/packageZip.ts,
// shared/equipmentLibrary.ts). Run with `npm run test:engine`. The functions' side is in
// tests/workshopFn.test.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { strToU8, zipSync } from "fflate";
import { cleanEffect } from "../shared/effects.ts";
import { cleanLibraryEquipment, equipmentExport, equipmentInPackage, type LibraryEquipment } from "../shared/equipmentLibrary.ts";
import { buildPackage, findClashes, packageSummary, planImport, type GameAssets, type SolpPackage } from "../shared/packages.ts";
import { packageFromFile } from "../shared/packageZip.ts";
import { blankArmor, blankDice, blankWeapon } from "../shared/ruleset.ts";
import { contentLines, contentProblems, guessType, SUBTYPES, subtypesOf, typeFits, WORKSHOP_TYPES } from "../shared/workshop.ts";
import { listingPreview, readPreview } from "../shared/workshopPreview.ts";

const pkg = (contents: SolpPackage["contents"]): SolpPackage => ({ format: "solp-package", version: 1, name: "P", createdAt: 1, contents });
const sword = (): LibraryEquipment =>
  cleanLibraryEquipment(
    {
      ...blankWeapon(),
      id: "sw",
      name: "Zweihander",
      rank: 7,
      hands: 2,
      passives: [{ id: "pa", name: "Charged", cost: 1, description: "", effectId: "eCharge" }],
      pages: [{ id: "pg", name: "Cleave", kind: "basic", cost: 2, type: "melee", effect: "", dice: [{ ...blankDice(), kind: "slash", sides: 6, basePower: 3 }] }],
    },
    5,
  );
const coat = (): LibraryEquipment => cleanLibraryEquipment({ ...blankArmor(), id: "ar", name: "Fixer Coat", resistances: { slash: 0.5, pierce: 1, blunt: 2 } }, 5);
const charge = cleanEffect({ name: "Charge", kind: "passive" });

test("Weapons and Armor are a package kind: exported with the effects they use, imported as new library equipment", () => {
  const assets: GameAssets = { equipment: { sw: sword(), ar: coat() }, effects: { eCharge: charge } };
  const { pkg: p, added } = buildPackage(assets, [{ kind: "equipment", id: "sw" }], { name: "Sword", now: 1 });
  assert.deepEqual(Object.keys(p.contents.equipment ?? {}), ["sw"]);
  assert.deepEqual(Object.keys(p.contents.effects ?? {}), ["eCharge"], "the Passive's effect comes along");
  assert.deepEqual(added, [{ kind: "effects", id: "eCharge" }]);
  assert.match(packageSummary(p), /1 weapon or armor/);

  // Into another game: fresh ids, the doc's own id matches (firestore.rules), the effect link follows.
  let n = 0;
  const plan = planImport({ ...p, credit: "From the Workshop, by Ada" }, {}, {}, { newId: () => `new${++n}`, now: 9, by: "gm" });
  const eq = plan.writes.find((w) => w.kind === "equipment")!;
  const ef = plan.writes.find((w) => w.kind === "effects")!;
  assert.equal(eq.doc.id, eq.id);
  assert.equal(eq.doc.kind, "weapon");
  assert.equal(eq.doc.updatedAt, 9);
  assert.equal(eq.doc.credit, "From the Workshop, by Ada");
  assert.equal((eq.doc.passives as { effectId: string }[])[0].effectId, ef.id);

  // Same name in the game: a clash like any other kind.
  assert.deepEqual(
    findClashes(p, { equipment: { mine: { ...sword(), id: "mine" } } }).map((c) => c.kind),
    ["equipment"],
  );
});

test("a Weapons & Armor listing: its type, a drawn preview, and subtypes for browse", () => {
  const p = pkg({ equipment: { sw: sword(), ar: coat() }, effects: { eCharge: charge } });
  assert.ok(WORKSHOP_TYPES.some((t) => t.key === "equipment"));
  assert.equal(guessType(p), "equipment");
  assert.ok(typeFits("equipment", p));
  assert.ok(!typeFits("equipment", pkg({ effects: { eCharge: charge } })));
  assert.deepEqual(contentProblems(p, "equipment"), []);
  assert.deepEqual(subtypesOf(p, "equipment"), ["weapon", "armor"]);
  assert.deepEqual(subtypesOf(pkg({ equipment: { ar: coat() } }), "equipment"), ["armor"]);
  assert.ok(contentLines(p).some((l) => l.kind === "equipment" && l.name === "Zweihander"));

  const preview = listingPreview(p, "equipment");
  assert.equal(preview?.kind, "equipment");
  if (preview?.kind !== "equipment") return;
  assert.deepEqual(
    preview.gear.map((g) => [g.name, g.kind, g.hands]),
    [
      ["Zweihander", "weapon", 2],
      ["Fixer Coat", "armor", undefined],
    ],
  );
  assert.equal(preview.gear[0].pages[0].name, "Cleave");
  assert.deepEqual(preview.gear[1].resistances, { slash: 0.5, pierce: 1, blunt: 2 });
  assert.deepEqual(readPreview(JSON.parse(JSON.stringify(preview))), preview);
});

test("effects listings say which kinds of effect they hold, in the order browse shows them", () => {
  const p = pkg({
    effects: {
      a: cleanEffect({ name: "Burn", kind: "status" }),
      b: cleanEffect({ name: "Glimpse", kind: "die" }),
      c: cleanEffect({ name: "Steady", kind: "passive" }),
      d: cleanEffect({ name: "Swordplay", kind: "proficiency" }),
    },
  });
  assert.deepEqual(
    SUBTYPES.effect!.map((s) => s.label),
    ["Status effects", "Passives", "Proficiencies", "Dice effects"],
  );
  assert.deepEqual(subtypesOf(p, "effect"), ["status", "passive", "proficiency", "die"]);
  assert.deepEqual(subtypesOf(pkg({ effects: { c: cleanEffect({ name: "Steady", kind: "passive" }) } }), "effect"), ["passive"]);
  // Other types have none.
  assert.deepEqual(subtypesOf(p, "campaign"), []);
});

test("a file uploaded on the Workshop page: a .solp package with its pictures, or the Equipment library's export", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  const p = pkg({ equipment: { sw: { ...sword(), pages: [{ ...sword().pages[0], image: "solp-file:files/1.png" }] } } });
  const zip = zipSync({ "package.json": strToU8(JSON.stringify({ ...p, name: "Package" })), "files/1.png": png });
  const opened = packageFromFile(zip, "Greatswords.solp");
  assert.equal(opened.pkg.name, "Greatswords", "an unnamed package takes the file's name");
  assert.deepEqual(Object.keys(opened.files), ["files/1.png"]);
  assert.equal(opened.pkg.contents.equipment?.sw.pages[0].image, "solp-file:files/1.png");

  const file = equipmentExport([sword(), coat()], "My game");
  const fromJson = packageFromFile(strToU8(JSON.stringify(file)), "gear.json", 3);
  assert.equal(fromJson.pkg.name, "gear");
  assert.deepEqual(
    Object.values(fromJson.pkg.contents.equipment ?? {}).map((e) => e.name),
    ["Zweihander", "Fixer Coat"],
  );
  assert.equal(guessType(fromJson.pkg), "equipment");
  assert.throws(() => packageFromFile(strToU8('{"format":"nope"}'), "x.json"), /isn't a SoLP package/);
  assert.throws(() => packageFromFile(strToU8(JSON.stringify({ ...file, equipment: [] })), "x.json"), /empty/);
});

test("the Equipment library's import finds a package's own Weapons and Armor, not only those on characters", () => {
  const found = equipmentInPackage({ ...pkg({ equipment: { sw: sword() } }), name: "Gear", credit: "From the Workshop, by Ada" });
  assert.deepEqual(
    found.map((f) => [f.item.name, f.from, f.item.credit]),
    [["Zweihander", "Gear", "From the Workshop, by Ada"]],
  );
});
