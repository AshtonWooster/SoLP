// Crafting and Equipment can break (shared/crafting.ts, shared/recipe.ts), both Game settings off by
// default. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Armor, Character, Inventory, InventoryItem, ItemTemplate, Weapon } from "../shared/character.ts";
import type { Loadout } from "../shared/combat.ts";
import { applyAction, type Actor, type EngineContext } from "../shared/engine.ts";
import { blankRecipe, cleanRecipe, craftingOn, craftResult, equipmentBreaksOn, missingFor, withoutBrokenPassives, type Recipe } from "../shared/crafting.ts";
import { matchingPreset, newGameSettings, SETTINGS_PRESETS, switchOn, SWITCHES } from "../shared/gameSettings.ts";
import { characterLoadout } from "../shared/plannerData.ts";
import { blankCharacter, cleanTemplate, linkItem, addFromLibrary } from "../shared/ruleset.ts";
import { tableForPlayers } from "../shared/secrets.ts";
import type { GameDoc, TableState, Token } from "../shared/types.ts";
import { undoable } from "../shared/usability.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const ann: Actor = { uid: "ann", role: "player", displayName: "ann1" };
const bo: Actor = { uid: "bo", role: "player", displayName: "bo1" };
const resources = { hp: 10, maxHp: 10, stagger: 5, maxStagger: 5, light: 3, maxLight: 3, sanity: 0, maxSanity: 15 };
const token = (id: string, name: string, ownerId: string): Token => ({ id, name, side: "player", x: 0, y: 0, color: "#fff", resources, ownerId });
const game = (settings: Record<string, unknown> = {}) => ({ settings }) as unknown as GameDoc;

const harpoon: Weapon = { id: "w-lib", name: "Hookline Harpoon", description: "", passives: [{ id: "p1", name: "Barbed", cost: 1, description: "" }], pages: [], hands: 1 };
const recipe = (over: Partial<Recipe> = {}): Recipe =>
  cleanRecipe({
    output: { kind: "item", itemId: "smoke", name: "Smoke Canister", count: 2 },
    materials: [
      { itemId: "scrap", name: "Scrap Metal", count: 3 },
      { tag: "Rope", name: "Rope", count: 1 },
      { itemId: "lure", name: "Lure", count: 1, keep: true },
    ],
    ahn: 100,
    stats: ["smithing", "insight"],
    need: 12,
    mixedFrom: 10,
    mixed: { makes: "flawed", lose: "all", ahn: true },
    masterworkFrom: 20,
    masterwork: { extra: 1 },
    flawed: { itemId: "dud", itemName: "Dud Canister" },
    fail: { lose: "half", ahn: false },
    ...over,
  })!;

function world(opts: { crafting?: boolean; face?: number; recipe?: Recipe; ahn?: number; rank?: number; smithing?: number } = {}) {
  const library: Record<string, ItemTemplate> = {
    scrap: { name: "Scrap Metal", description: "", kind: "item", stacking: true, maxStack: 9 } as ItemTemplate,
    hemp: { name: "Hemp Rope", description: "", kind: "item", stacking: true, maxStack: 9, tags: ["Rope"] } as ItemTemplate,
    lure: { name: "Lure", description: "", kind: "item", stacking: false, maxStack: 1 } as ItemTemplate,
    smoke: { name: "Smoke Canister", description: "", kind: "item", stacking: true, maxStack: 9 } as ItemTemplate,
    dud: { name: "Dud Canister", description: "", kind: "item", stacking: true, maxStack: 9 } as ItemTemplate,
    plan: { name: "Smoke Schematic", description: "", kind: "item", stacking: false, maxStack: 1, recipe: opts.recipe ?? recipe() } as ItemTemplate,
    sneaky: { name: "Player plan", description: "", kind: "item", stacking: false, maxStack: 1, createdBy: "ann", recipe: recipe() } as ItemTemplate,
  };
  const item = (id: string, templateId: string, count: number): InventoryItem => ({ ...library[templateId], id, templateId, count }) as InventoryItem;
  const sheets: Record<string, { ahn: number; inventory: Inventory; gear: { weapons: Weapon[]; armor: Armor | null } }> = {
    ann: {
      ahn: opts.ahn ?? 150,
      inventory: { slotCount: 9, items: [item("s1", "scrap", 4), item("r1", "hemp", 1), item("l1", "lure", 1), item("plan1", "plan", 1), item("x1", "sneaky", 1)], trinket: null },
      gear: { weapons: [{ ...harpoon, id: "w1", name: "Old Sword", broken: true }], armor: null },
    },
    bo: { ahn: 0, inventory: { slotCount: 9, items: [], trinket: null }, gear: { weapons: [], armor: null } },
  };
  const saves: string[] = [];
  const loadout = { stats: { smithing: opts.smithing ?? 2, insight: 0 }, rank: opts.rank ?? 9 } as unknown as Loadout;
  const ctx: EngineContext = {
    loadout: () => loadout,
    crafting: () => opts.crafting !== false,
    roll: (sides, _o, purpose) => (purpose === "story" && sides === 20 ? (opts.face ?? 10) : undefined),
    sheets: {
      players: () => ["ann", "bo"],
      sheet: (uid) => sheets[uid],
      item: (id) => library[id],
      save: (uid, change) => {
        saves.push(uid);
        if (change.items) sheets[uid].inventory.items = change.items;
        if (change.ahn !== undefined) sheets[uid].ahn = change.ahn;
        if (change.weapons) sheets[uid].gear.weapons = change.weapons;
        if (change.armor !== undefined) sheets[uid].gear.armor = change.armor;
      },
    },
  };
  const table: TableState = { map: { name: "m", width: 8, height: 4 }, tokens: { a: token("a", "Mira", "ann"), b: token("b", "Dov", "bo") }, log: [] };
  const act = (a: Parameters<typeof applyAction>[1], who: Actor) => applyAction(table, a, who, ctx);
  const counts = () => sheets.ann.inventory.items.map((i) => `${i.name}×${i.count}`);
  /** Ask, approve, roll: the request's id. */
  const craft = (stat = "smithing", approve: { need?: number; bonus?: number } = {}) => {
    act({ type: "requestCraft", itemId: "plan1" }, ann);
    const id = table.crafts!.at(-1)!.id;
    act({ type: "approveCraft", craftId: id, ...approve }, gm);
    act({ type: "rollCraft", craftId: id, stat }, ann);
    return table.crafts!.find((c) => c.id === id)!;
  };
  return { sheets, table, act, counts, craft, saves, library };
}

test("Crafting and Equipment can break are Game settings, off by default and in no preset", () => {
  for (const key of ["crafting", "equipmentBreaks"] as const) {
    const s = SWITCHES.find((x) => x.key === key)!;
    assert.equal(s.defaultOn, false, key);
    assert.equal(s.kind, "rules", key);
    assert.equal(switchOn(game(), key), false, key);
    assert.equal(newGameSettings()[key], false, key);
    for (const p of SETTINGS_PRESETS) assert.equal(key in p.values, false, `${p.id} ${key}`);
  }
  assert.equal(craftingOn(undefined), false);
  assert.equal(craftingOn(game()), false);
  assert.equal(craftingOn(game({ crafting: true })), true);
  assert.equal(equipmentBreaksOn(game()), false);
  assert.equal(equipmentBreaksOn(game({ equipmentBreaks: true })), true);
  // Turning them on doesn't change which preset a game matches.
  assert.equal(matchingPreset(game({ crafting: true, equipmentBreaks: true }), "rules")?.id, matchingPreset(game(), "rules")?.id);
});

test("with Crafting off, players can't ask to craft or roll", () => {
  const w = world({ crafting: false });
  assert.throws(() => w.act({ type: "requestCraft", itemId: "plan1" }, ann), /hasn't turned on crafting/);
  assert.equal(w.table.crafts, undefined);
});

test("a request waits for the GM before the player can roll, and nothing is spent until then", () => {
  const w = world({ face: 10 });
  assert.ok(w.act({ type: "requestCraft", itemId: "plan1" }, ann));
  const c = w.table.crafts![0];
  assert.equal(c.state, "asked");
  assert.equal(c.name, "2 Smoke Canister");
  assert.match(w.table.log.at(-1)!, /Mira asks to craft 2 Smoke Canister from Smoke Schematic/);
  assert.throws(() => w.act({ type: "rollCraft", craftId: c.id, stat: "smithing" }, ann), /Wait for your GM/);
  assert.throws(() => w.act({ type: "requestCraft", itemId: "plan1" }, ann), /already asked/);
  assert.throws(() => w.act({ type: "approveCraft", craftId: c.id }, ann), /GM/);
  assert.equal(w.saves.length, 0);
  // Crafting doesn't go through Undo: it changes sheets.
  assert.equal(undoable("rollCraft"), false);
  assert.equal(undoable("approveCraft"), false);
});

test("a Success spends the materials and Ahn, keeps kept ones, and adds what it makes", () => {
  const w = world({ face: 10 });
  const c = w.craft();
  assert.equal(c.state, "done");
  assert.equal(c.total, 12);
  assert.equal(c.result, "success");
  assert.deepEqual(w.counts(), ["Scrap Metal×1", "Lure×1", "Smoke Schematic×1", "Player plan×1", "Smoke Canister×2"]);
  assert.equal(w.sheets.ann.ahn, 50);
  assert.equal(w.saves.length, 1, "one sheet write");
  assert.match(c.outcome!, /^Made 2 Smoke Canister; spent the materials and 100 Ahn\.$/);
  assert.match(w.table.log.at(-1)!, /Mira's crafting \(Success\)/);
});

test("a Fail loses what the GM set; a Mixed result makes the Flawed item; a Masterwork adds the extra", () => {
  const fail = world({ face: 5 });
  assert.equal(fail.craft().result, "fail");
  // Half of each used-up material, rounded up: 2 of 3 Scrap and the 1 Rope. No Ahn.
  assert.deepEqual(fail.counts(), ["Scrap Metal×2", "Lure×1", "Smoke Schematic×1", "Player plan×1"]);
  assert.equal(fail.sheets.ann.ahn, 150);

  const mixed = world({ face: 8 });
  assert.equal(mixed.craft().result, "mixed");
  assert.ok(mixed.counts().includes("Dud Canister×2"));
  assert.equal(mixed.sheets.ann.ahn, 50);

  const mw = world({ face: 18 });
  assert.equal(mw.craft().result, "masterwork");
  assert.ok(mw.counts().includes("Smoke Canister×3"));

  // A Fail that loses nothing and refunds nothing leaves the sheet alone.
  const kind = world({ face: 1, recipe: recipe({ fail: { lose: "none", ahn: false } }) });
  kind.craft();
  assert.deepEqual(kind.counts(), ["Scrap Metal×4", "Hemp Rope×1", "Lure×1", "Smoke Schematic×1", "Player plan×1"]);
});

test("the GM's target and bonus change the result; a weaker Rank rolls with the Contest penalty", () => {
  // 10 + 2 = 12 would succeed, but the GM asked for 14: the Mixed band moves with it.
  assert.equal(world({ face: 10 }).craft("smithing", { need: 14 }).result, "mixed");
  assert.equal(world({ face: 7 }).craft("smithing", { bonus: 3 }).result, "success");
  // A Rank 7 recipe for a Rank 9 character: −2.
  assert.equal(world({ face: 10, recipe: recipe({ rank: 7 }) }).craft().total, 10);
  // Only the recipe's Stats.
  const w = world();
  w.act({ type: "requestCraft", itemId: "plan1" }, ann);
  const id = w.table.crafts![0].id;
  w.act({ type: "approveCraft", craftId: id }, gm);
  assert.throws(() => w.act({ type: "rollCraft", craftId: id, stat: "charisma" }, ann), /Roll Smithing or Insight/);
  assert.throws(() => w.act({ type: "rollCraft", craftId: id, stat: "smithing" }, bo), /isn't your request/);
});

test("missing materials or Ahn stop a request, and a player's own item is never a Schematic", () => {
  const poor = world({ ahn: 10 });
  assert.throws(() => poor.act({ type: "requestCraft", itemId: "plan1" }, ann), /100 Ahn \(you have 10\)/);
  const w = world();
  w.sheets.ann.inventory.items = w.sheets.ann.inventory.items.filter((i) => i.templateId !== "hemp");
  assert.throws(() => w.act({ type: "requestCraft", itemId: "plan1" }, ann), /Rope 0\/1/);
  assert.throws(() => w.act({ type: "requestCraft", itemId: "x1" }, ann), /isn't a Schematic your GM made/);
  assert.deepEqual(missingFor(recipe(), { ahn: 0, inventory: { slotCount: 9, items: [], trinket: null } }, () => undefined), ["Scrap Metal 0/3", "Rope 0/1", "Lure 0/1", "100 Ahn (you have 0)"]);
});

test("a declined request settles nothing; the player clears it, and the GM can clear any", () => {
  const w = world();
  w.act({ type: "requestCraft", itemId: "plan1" }, ann);
  const id = w.table.crafts![0].id;
  w.act({ type: "declineCraft", craftId: id, note: "Not in a moving train." }, gm);
  assert.equal(w.table.crafts![0].state, "declined");
  assert.equal(w.table.crafts![0].note, "Not in a moving train.");
  assert.throws(() => w.act({ type: "rollCraft", craftId: id, stat: "smithing" }, ann), /already rolled/);
  assert.throws(() => w.act({ type: "dismissCraft", craftId: id }, bo), /isn't your request/);
  assert.ok(w.act({ type: "dismissCraft", craftId: id }, ann));
  assert.equal(w.table.crafts, undefined);
  assert.equal(w.saves.length, 0);
});

test("a phone gets only its player's requests; the board gets none", () => {
  const w = world();
  w.act({ type: "requestCraft", itemId: "plan1" }, ann);
  assert.equal(tableForPlayers(w.table, { viewer: "ann" }).crafts!.length, 1);
  assert.equal(tableForPlayers(w.table, { viewer: "bo" }).crafts, undefined);
  assert.equal(tableForPlayers(w.table).crafts, undefined);
});

test("a Weapon recipe adds a fresh copy; Flawed and Masterwork add their Passive", () => {
  const r = recipe({
    output: { kind: "weapon", weapon: harpoon },
    flawed: { passive: { id: "n", name: "Brittle", cost: -1, description: "" } },
    masterwork: { passive: { id: "m", name: "Long Line", cost: 1, description: "" } },
    oneUse: true,
  });
  const ok = world({ face: 10, recipe: r });
  ok.craft();
  const made = ok.sheets.ann.gear.weapons.at(-1)!;
  assert.equal(made.name, "Hookline Harpoon");
  assert.notEqual(made.id, "w-lib");
  assert.deepEqual(made.passives.map((p) => p.name), ["Barbed"]);
  // One use: the Schematic is gone.
  assert.ok(!ok.counts().includes("Smoke Schematic×1"));

  const flawed = world({ face: 8, recipe: r });
  flawed.craft();
  assert.equal(flawed.sheets.ann.gear.weapons.at(-1)!.name, "Hookline Harpoon (Flawed)");
  assert.deepEqual(flawed.sheets.ann.gear.weapons.at(-1)!.passives.map((p) => [p.name, p.cost]), [["Barbed", 1], ["Brittle", -1]]);

  const mw = world({ face: 18, recipe: r });
  mw.craft();
  assert.deepEqual(mw.sheets.ann.gear.weapons.at(-1)!.passives.map((p) => p.name), ["Barbed", "Long Line"]);

  // A Fail makes nothing, and keeps the one-use Schematic.
  const fail = world({ face: 1, recipe: r });
  fail.craft();
  assert.equal(fail.sheets.ann.gear.weapons.length, 1);
  assert.ok(fail.counts().includes("Smoke Schematic×1"));
});

test("a repair recipe fixes a Broken Weapon", () => {
  const r = recipe({ output: { kind: "repair", what: "weapon" }, materials: [{ itemId: "scrap", name: "Scrap Metal", count: 1 }], ahn: 0 });
  const w = world({ face: 10, recipe: r });
  const c = w.craft();
  assert.equal(c.name, "Repair Old Sword");
  assert.equal(c.repairId, "w1");
  assert.equal(w.sheets.ann.gear.weapons[0].broken, false);
  assert.match(c.outcome!, /^Old Sword is repaired; spent the materials\.$/);
  // Nothing Broken: nothing to repair.
  assert.throws(() => w.act({ type: "requestCraft", itemId: "plan1" }, ann), /Nothing of yours that this repairs is Broken/);
});

test("results follow the recipe's bands", () => {
  const r = recipe();
  assert.equal(craftResult(r, 9), "fail");
  assert.equal(craftResult(r, 10), "mixed");
  assert.equal(craftResult(r, 12), "success");
  assert.equal(craftResult(r, 20), "masterwork");
  const plain = cleanRecipe({ output: { kind: "item", itemId: "x" }, stats: ["smithing"] })!;
  assert.equal(craftResult(plain, 11), "fail");
  assert.equal(craftResult(plain, 30), "success");
});

test("recipes are cleaned with the item library, and never copied into inventories", () => {
  const t = cleanTemplate({ name: "Plan", kind: "item", tags: ["Metal", " Metal ", ""], recipe: { output: { kind: "item", itemId: "x", count: 99 }, stats: ["SMITHING", "bad key!"], need: 0, mixedFrom: 50 } })!;
  assert.deepEqual(t.tags, ["Metal"]);
  assert.equal(t.recipe!.output.kind === "item" && t.recipe!.output.count, 20);
  assert.deepEqual(t.recipe!.stats, ["smithing"]);
  assert.equal(t.recipe!.need, 1);
  assert.equal(t.recipe!.mixedFrom, undefined);
  // A player's item keeps no recipe.
  assert.equal(cleanTemplate({ name: "Plan", kind: "item", createdBy: "ann", recipe: { output: { kind: "item", itemId: "x" } } })!.recipe, undefined);
  // An item with no recipe reads exactly as before.
  assert.equal("recipe" in cleanTemplate({ name: "Rope", kind: "item" })!, false);
  const added = addFromLibrary({ slotCount: 9, items: [], trinket: null }, "plan", t);
  assert.ok("items" in added && !("recipe" in added.items[0]));
  assert.equal("recipe" in linkItem({ id: "i", templateId: "plan", name: "", description: "", kind: "item", stacking: false, maxStack: 1, count: 1 }, { plan: t }), false);
  assert.equal(blankRecipe({ kind: "item", itemId: "x", name: "X", count: 1 }).need, 12);
});

test("with Equipment can break on, a Broken Weapon's and Armor's Passives do nothing; off, they work", () => {
  const c: Character = {
    ...blankCharacter("ann", "Mira"),
    weapons: [{ ...harpoon, broken: true, passives: [{ id: "a", name: "A", cost: 1, description: "", effectId: "fxA" }] }, { ...harpoon, id: "w2", passives: [{ id: "b", name: "B", cost: 1, description: "", effectId: "fxB" }] }],
    armor: { id: "ar", name: "Coat", description: "", pages: [], passives: [{ id: "c", name: "C", cost: 1, description: "", effectId: "fxC" }], resistances: { slash: 1, pierce: 1, blunt: 1 }, staggerResistances: { slash: 1, pierce: 1, blunt: 1 }, broken: true },
  };
  assert.deepEqual(characterLoadout(c, {}).passiveEffects, ["fxA", "fxB", "fxC"]);
  assert.deepEqual(characterLoadout(c, {}, { equipmentBreaks: true }).passiveEffects, ["fxB"]);
  // Nothing Broken: the same character back.
  const fine = { ...c, weapons: [c.weapons[1]], armor: { ...c.armor!, broken: false } };
  assert.equal(withoutBrokenPassives(fine), fine);
});
