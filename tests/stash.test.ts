// The party stash (shared/stash.ts), Schematic fragments and "What am I missing" (shared/crafting.ts),
// added on top of crafting. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Inventory, InventoryItem, ItemTemplate } from "../shared/character.ts";
import { fragmentProgress } from "../shared/crafting.ts";
import { applyAction, type Actor, type EngineContext } from "../shared/engine.ts";
import { matchingPreset, newGameSettings, SETTINGS_PRESETS, switchOn, SWITCHES } from "../shared/gameSettings.ts";
import { inboxItems } from "../shared/gmInbox.ts";
import { cleanTemplate } from "../shared/ruleset.ts";
import { tableForPlayers } from "../shared/secrets.ts";
import { partyStashOn } from "../shared/stash.ts";
import type { GameDoc, TableState, Token } from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const ann: Actor = { uid: "ann", role: "player", displayName: "Ann" };
const bo: Actor = { uid: "bo", role: "player", displayName: "Bo" };
const game = (settings: Record<string, unknown> = {}) => ({ settings }) as unknown as GameDoc;
const resources = { hp: 10, maxHp: 10, stagger: 10, maxStagger: 10, light: 3, maxLight: 3, sanity: 0, maxSanity: 15 };
const token = (id: string, name: string, ownerId: string): Token => ({ id, name, side: "player", x: 0, y: 0, color: "#fff", resources, ownerId });

function world(opts: { stash?: boolean; approve?: boolean; crafting?: boolean } = {}) {
  const library: Record<string, ItemTemplate> = {
    scrap: { name: "Scrap Metal", description: "", kind: "item", stacking: true, maxStack: 9 } as ItemTemplate,
    plan: { name: "Rapier Schematic", description: "", kind: "item", stacking: false, maxStack: 1, recipe: { output: { kind: "repair", what: "any" }, materials: [], stats: ["smithing"], need: 12, fail: { lose: "none", ahn: false } } } as ItemTemplate,
    torn: { name: "Torn plans", description: "", kind: "item", stacking: true, maxStack: 9, fragmentOf: "plan", fragments: 3 } as ItemTemplate,
  };
  const item = (id: string, templateId: string, count: number): InventoryItem => ({ ...library[templateId], id, templateId, count }) as InventoryItem;
  const sheets: Record<string, { ahn: number; inventory: Inventory }> = {
    ann: { ahn: 0, inventory: { slotCount: 9, items: [item("s1", "scrap", 4), item("t1", "torn", 2)], trinket: null } },
    bo: { ahn: 0, inventory: { slotCount: 9, items: [], trinket: null } },
  };
  const ctx: EngineContext = {
    loadout: () => undefined,
    partyStash: () => opts.stash !== false,
    crafting: () => opts.crafting !== false,
    approveTransfers: () => opts.approve === true,
    sheets: {
      players: () => ["ann", "bo"],
      sheet: (uid) => sheets[uid],
      item: (id) => library[id],
      save: (uid, change) => {
        if (change.items) sheets[uid].inventory.items = change.items;
      },
    },
  };
  const table: TableState = { map: { name: "m", width: 8, height: 4 }, tokens: { a: token("a", "Mira", "ann"), b: token("b", "Dov", "bo") }, log: [] };
  const act = (a: Parameters<typeof applyAction>[1], who: Actor) => applyAction(table, a, who, ctx);
  const has = (uid: string) => sheets[uid].inventory.items.map((i) => `${i.name}×${i.count}`);
  return { table, act, sheets, has, library, item };
}

test("Party stash is a Game setting, off by default and in no preset", () => {
  const s = SWITCHES.find((x) => x.key === "partyStash")!;
  assert.equal(s.defaultOn, false);
  assert.equal(switchOn(game(), "partyStash"), false);
  assert.equal(newGameSettings().partyStash, false);
  for (const p of SETTINGS_PRESETS) assert.equal("partyStash" in p.values, false, p.id);
  assert.equal(partyStashOn(game()), false);
  assert.equal(partyStashOn(game({ partyStash: true })), true);
  assert.equal(matchingPreset(game({ partyStash: true }), "rules")?.id, matchingPreset(game(), "rules")?.id);
  const off = world({ stash: false });
  assert.throws(() => off.act({ type: "stashPut", itemId: "s1", count: 1 }, ann), /hasn't turned on the party stash/);
});

test("players put items in the stash and take them out, and everyone sees it", () => {
  const w = world();
  w.act({ type: "stashPut", itemId: "s1", count: 3 }, ann);
  assert.deepEqual(w.has("ann"), ["Scrap Metal×1", "Torn plans×2"]);
  assert.deepEqual(w.table.stash!.map((i) => `${i.name}×${i.count}`), ["Scrap Metal×3"]);
  assert.ok(w.table.log.includes("Mira puts 3 Scrap Metal in the party stash."));
  assert.equal(tableForPlayers(w.table, { viewer: "bo" }).stash?.length, 1, "the stash goes to every phone");
  const id = w.table.stash![0].id;
  w.act({ type: "stashTake", stashId: id, count: 2 }, bo);
  assert.deepEqual(w.has("bo"), ["Scrap Metal×2"]);
  assert.equal(w.table.stash![0].count, 1);
  w.act({ type: "stashTake", stashId: id, count: 1 }, bo);
  assert.equal(w.table.stash, undefined);
  assert.throws(() => w.act({ type: "stashTake", stashId: id, count: 1 }, bo), /isn't in the stash/);
  assert.throws(() => w.act({ type: "stashPut", itemId: "s1", count: 1 }, gm), /Players put items/);
});

test("with Approve item trades on, taking from the stash waits for the GM", () => {
  const w = world({ approve: true });
  w.act({ type: "stashPut", itemId: "s1", count: 2 }, ann);
  w.act({ type: "stashTake", stashId: w.table.stash![0].id, count: 1 }, bo);
  assert.deepEqual(w.has("bo"), [], "nothing moves yet");
  const item = inboxItems({ table: w.table, name: (u) => (u === "bo" ? "Dov" : u) }).find((i) => i.kind === "trade")!;
  assert.equal(item.who, "Dov");
  assert.equal(item.text, "takes Scrap Metal from the party stash");
  w.act({ type: "settleTransfer", transferId: w.table.transfers![0].id, approve: true }, gm);
  assert.deepEqual(w.has("bo"), ["Scrap Metal×1"]);
  assert.equal(w.table.stash![0].count, 1);
  assert.ok(w.table.log.some((l) => l.includes("The GM approves: Dov takes Scrap Metal from the party stash.")));
});

test("fragments combine into their Schematic once there are enough", () => {
  const w = world();
  assert.deepEqual(fragmentProgress(w.sheets.ann.inventory.items, (id) => w.library[id]), [{ schematicId: "plan", have: 2, need: 3, name: "Torn plans" }]);
  assert.throws(() => w.act({ type: "combineFragments", templateId: "plan" }, ann), /need 3 fragments and have 2/);
  w.sheets.ann.inventory.items = [...w.sheets.ann.inventory.items, w.item("t2", "torn", 2)];
  w.act({ type: "combineFragments", templateId: "plan" }, ann);
  assert.deepEqual(w.has("ann"), ["Scrap Metal×4", "Torn plans×1", "Rapier Schematic×1"]);
  assert.ok(w.table.log.includes("Mira pieces together Rapier Schematic from 3 fragments."));
  const off = world({ crafting: false });
  assert.throws(() => off.act({ type: "combineFragments", templateId: "plan" }, ann), /hasn't turned on crafting/);
  // Saved on the GM's plain Items only.
  assert.deepEqual([cleanTemplate({ name: "Torn", kind: "item", fragmentOf: "plan", fragments: 9 })!.fragments], [6]);
  assert.equal(cleanTemplate({ name: "Torn", kind: "trinket", fragmentOf: "plan" })!.fragmentOf, undefined);
  assert.equal(cleanTemplate({ name: "Torn", kind: "item", fragmentOf: "plan", createdBy: "ann" })!.fragmentOf, undefined);
});

test("asking a party member for a material goes in the log", () => {
  const w = world();
  w.act({ type: "askItem", to: "bo", name: "1 Lake-glass Lure" }, ann);
  assert.ok(w.table.log.includes("Mira asks Dov for 1 Lake-glass Lure."));
  assert.equal(w.act({ type: "askItem", to: "ann", name: "x" }, ann), false);
});
