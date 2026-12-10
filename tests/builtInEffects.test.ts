// New games start without the built-in statuses (Burn, Bleed…), which now come from the Workshop;
// older games keep them, and ids like "preset:burn" saved anywhere keep working. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { NpcTemplate } from "../shared/character.ts";
import { blankAction, blankCheck, builtInEffectsOn, cleanEffect, effectLibrary, PRESET_EFFECTS, withLibraryStatuses, type EffectDef } from "../shared/effects.ts";
import { parseNewGame } from "../shared/newGame.ts";
import { builtInsNamed, planImport, type SolpPackage } from "../shared/packages.ts";
import { blankNpc, normalizeNpc } from "../shared/ruleset.ts";
import type { GameDoc } from "../shared/types.ts";

const own: Record<string, EffectDef> = {
  eHaste: cleanEffect({ name: "Haste", kind: "status", rules: [] }),
  eAgile: cleanEffect({ name: "Agile", kind: "status", rules: [] }),
};

test("a game saved before has no builtInEffects and keeps the built-in statuses; a new game is saved without them", () => {
  assert.equal(builtInEffectsOn(undefined), true);
  assert.equal(builtInEffectsOn({ settings: {} } as GameDoc), true, "an older game: nothing saved");
  const made = parseNewGame({ name: "G" });
  assert.equal(made.settings.builtInEffects, false);
  assert.equal(builtInEffectsOn({ settings: made.settings }), false);
  assert.equal(parseNewGame({ name: "G", switches: { builtInEffects: true } }).settings.builtInEffects, false, "not a switch the popup can set");
});

test("the library lists the built-ins only when the game has them", () => {
  const old = effectLibrary(own);
  for (const id of Object.keys(PRESET_EFFECTS)) assert.ok(old[id], `${id} in an older game`);
  assert.deepEqual(Object.keys(effectLibrary(own, true)).sort(), Object.keys(old).sort(), "true is the default");
  const fresh = effectLibrary(own, false);
  assert.deepEqual(Object.keys(fresh).sort(), ["eAgile", "eHaste"]);
  assert.deepEqual(effectLibrary(undefined, false), {});
});

test("a new rule piece names one of the library's statuses, not a built-in it doesn't have", () => {
  const lib = effectLibrary(own, false);
  assert.equal(withLibraryStatuses(blankAction("give"), lib).effectId, "eAgile", "the first by name");
  assert.equal(withLibraryStatuses(blankCheck("effect"), lib).effectId, "eAgile");
  assert.deepEqual(withLibraryStatuses(blankAction("giveRandom"), lib).effectIds, ["eAgile"]);
  assert.deepEqual(withLibraryStatuses({ effectIds: ["preset:burn", "eHaste"] }, lib).effectIds, ["eHaste"]);
  // An older game, or one with no statuses yet: unchanged.
  assert.equal(withLibraryStatuses(blankAction("give"), effectLibrary(own)).effectId, "preset:burn");
  assert.equal(withLibraryStatuses(blankAction("give"), {}).effectId, "preset:burn");
  assert.equal(withLibraryStatuses({ effectId: "eHaste" }, lib).effectId, "eHaste");
});

/** A package from an older game: a character whose Page gives the built-in Burn and Strength. */
function oldPackage(effects: Record<string, EffectDef> = {}): SolpPackage {
  const npc: NpcTemplate = normalizeNpc({
    ...blankNpc(),
    name: "Thumb Soldato",
    pages: [{ id: "pg", name: "Ignite", cost: 1, type: "melee", dice: [], effects: [{ id: "x", effectId: "preset:burn", count: 2 }, { id: "y", effectId: "preset:strength", count: 1 }] } as never],
  });
  return { format: "solp", version: 1, name: "Old", exportedAt: 1, contents: { npcs: { nThug: npc }, ...(Object.keys(effects).length ? { effects } : {}) } } as SolpPackage;
}

let n = 0;
const opts = { newId: () => `new${++n}`, now: 5, by: "gm" };

test("importing an older package into a game with the built-ins changes nothing", () => {
  const pkg = oldPackage();
  assert.deepEqual(builtInsNamed(pkg).map(([id]) => id), ["preset:burn", "preset:strength"]);
  for (const plan of [planImport(pkg, {}, {}, opts), planImport(pkg, {}, {}, { ...opts, builtIns: true })]) {
    assert.deepEqual(plan.writes.map((w) => w.kind), ["npcs"]);
    assert.match(JSON.stringify(plan.writes[0].doc), /"preset:burn"/);
  }
});

test("into a game without them, each built-in it names becomes the game's status of that name, or a copy", () => {
  const workshopBurn = cleanEffect({ name: "Burn", kind: "status", rules: [] });
  const plan = planImport(oldPackage(), { effects: { eBurn: workshopBurn } }, {}, { ...opts, builtIns: false });
  assert.equal(plan.ids["preset:burn"], "eBurn", "the game's own Burn (from the Workshop)");
  const strength = plan.writes.find((w) => w.kind === "effects");
  assert.ok(strength, "Strength is copied in");
  assert.equal(plan.ids["preset:strength"], strength.id);
  assert.equal((strength.doc as unknown as EffectDef).name, "Strength");
  assert.deepEqual((strength.doc as unknown as EffectDef).rules, PRESET_EFFECTS["preset:strength"].rules);
  const npc = JSON.stringify(plan.writes.find((w) => w.kind === "npcs")!.doc);
  assert.ok(!npc.includes("preset:"), "the character points at the game's effects");
  assert.ok(npc.includes('"eBurn"') && npc.includes(`"${strength.id}"`));
});

test("a Burn the package brings itself is used before a copy", () => {
  const theirs = cleanEffect({ name: "burn ", kind: "status", rules: [] });
  const plan = planImport(oldPackage({ eTheirBurn: theirs }), {}, {}, { ...opts, builtIns: false });
  assert.equal(plan.ids["preset:burn"], plan.ids.eTheirBurn);
  assert.deepEqual(
    plan.writes.filter((w) => w.kind === "effects").map((w) => (w.doc as unknown as EffectDef).name).sort(),
    ["Strength", "burn "],
  );
});
