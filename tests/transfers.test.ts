// Item trades between players, and the Game setting "Approve item trades" (shared/transfers.ts).
// Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Inventory, InventoryItem, ItemTemplate } from "../shared/character.ts";
import { applyAction, type Actor, type EngineContext } from "../shared/engine.ts";
import { matchingPreset, newGameSettings, presetPatch, SETTINGS_PRESETS, switchOn, switchPatch, SWITCHES } from "../shared/gameSettings.ts";
import { tableForPlayers } from "../shared/secrets.ts";
import { type GameDoc, transfersNeedApproval, type TableState, type Token } from "../shared/types.ts";
import { undoable } from "../shared/usability.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const ann: Actor = { uid: "ann", role: "player", displayName: "ann1" };
const bo: Actor = { uid: "bo", role: "player", displayName: "bo1" };
const resources = { hp: 10, maxHp: 10, stagger: 5, maxStagger: 5, light: 3, maxLight: 3, sanity: 0, maxSanity: 15 };
const token = (id: string, name: string, ownerId: string): Token => ({ id, name, side: "player", x: 0, y: 0, color: "#fff", resources, ownerId });
const library: Record<string, ItemTemplate> = {
  bandage: { name: "Bandage", description: "", kind: "tool", stacking: true, maxStack: 5 } as ItemTemplate,
};
const bandages = (id: string, count: number): InventoryItem => ({ ...library.bandage, id, templateId: "bandage", count });
const sword: InventoryItem = { id: "s1", name: "Old sword", description: "Notched", kind: "item", stacking: false, maxStack: 1, count: 1 } as InventoryItem;

function world(opts: { approve?: boolean; boSlots?: number } = {}) {
  const sheets: Record<string, { ahn: number; inventory: Inventory }> = {
    ann: { ahn: 0, inventory: { slotCount: 9, items: [bandages("b1", 4), sword], trinket: null } },
    bo: { ahn: 0, inventory: { slotCount: opts.boSlots ?? 9, items: [bandages("b2", 3)], trinket: null } },
  };
  const ctx: EngineContext = {
    loadout: () => undefined,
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
  const table: TableState = { map: { name: "m", width: 8, height: 4 }, tokens: { a: token("a", "Roland", "ann"), b: token("b", "Angela", "bo") }, log: [] };
  const act = (a: Parameters<typeof applyAction>[1], who: Actor) => applyAction(table, a, who, ctx);
  const counts = (uid: string) => sheets[uid].inventory.items.map((i) => `${i.name}×${i.count}`);
  return { sheets, table, act, counts };
}

const game = (settings: Record<string, unknown> = {}) => ({ settings }) as unknown as GameDoc;

test("Approve item trades is a Game setting, off by default and in no preset", () => {
  const s = SWITCHES.find((x) => x.key === "approveTransfers")!;
  assert.equal(s.defaultOn, false);
  assert.equal(s.kind, "players");
  assert.equal(transfersNeedApproval(undefined), false);
  assert.equal(transfersNeedApproval(game()), false);
  assert.equal(switchOn(game(), "approveTransfers"), false);
  assert.equal(newGameSettings().approveTransfers, false);
  assert.deepEqual(switchPatch("approveTransfers", true), { "settings.approveTransfers": true });
  assert.equal(transfersNeedApproval(game({ approveTransfers: true })), true);
  // Presets leave it alone, so a game that matched one still does with it on or off.
  for (const p of SETTINGS_PRESETS) assert.equal("approveTransfers" in p.values, false, p.id);
  assert.equal(matchingPreset(game({ approveTransfers: true }), "rules")?.id, "classic");
  assert.equal(presetPatch(game({ approveTransfers: true }), SETTINGS_PRESETS.find((p) => p.id === "open")!)["settings.approveTransfers"], undefined);
});

test("with the setting off, a player gives an item right away and the log says so", () => {
  const w = world();
  assert.ok(w.act({ type: "giveItem", itemId: "b1", to: "bo", count: 2 }, ann));
  assert.deepEqual(w.counts("ann"), ["Bandage×2", "Old sword×1"]);
  // It joins Bo's stack.
  assert.deepEqual(w.counts("bo"), ["Bandage×5"]);
  assert.match(w.table.log.at(-1)!, /^Roland gives 2 Bandage to Angela\.$/);
  // An item not from the library moves as it is, details and all.
  assert.ok(w.act({ type: "giveItem", itemId: "s1", to: "bo" }, ann));
  const got = w.sheets.bo.inventory.items.find((i) => i.name === "Old sword")!;
  assert.equal(got.description, "Notched");
  assert.notEqual(got.id, "s1");
  assert.deepEqual(w.counts("ann"), ["Bandage×2"]);
  assert.equal(w.table.transfers, undefined);
});

test("a trade that can't happen is refused and changes nothing", () => {
  const w = world({ boSlots: 1 });
  assert.throws(() => w.act({ type: "giveItem", itemId: "s1", to: "bo" }, ann), /no room/);
  assert.throws(() => w.act({ type: "giveItem", itemId: "b1", to: "bo", count: 9 }, ann), /only 4/);
  assert.throws(() => w.act({ type: "giveItem", itemId: "b1", to: "ann" }, ann), /another player/);
  assert.throws(() => w.act({ type: "giveItem", itemId: "b1", to: "zed" }, ann), /isn't in the game/);
  assert.throws(() => w.act({ type: "giveItem", itemId: "nope", to: "bo" }, ann), /isn't in the inventory/);
  assert.throws(() => w.act({ type: "giveItem", itemId: "b1", to: "bo" }, gm), /sheets instead/);
  assert.deepEqual(w.counts("ann"), ["Bandage×4", "Old sword×1"]);
  assert.equal(w.table.log.length, 0);
});

test("with the setting on, a trade waits for the GM, who approves or declines it", () => {
  const w = world({ approve: true });
  assert.ok(w.act({ type: "giveItem", itemId: "b1", to: "bo", count: 1 }, ann));
  assert.ok(w.act({ type: "giveItem", itemId: "s1", to: "bo" }, ann));
  // Nothing moved yet.
  assert.deepEqual(w.counts("ann"), ["Bandage×4", "Old sword×1"]);
  assert.equal(w.table.transfers!.length, 2);
  assert.match(w.table.log.at(-1)!, /Roland offers Old sword to Angela; it waits for the GM's approval\./);
  // Waiting trades are the GM's alone.
  assert.equal(tableForPlayers(w.table).transfers, undefined);
  // Only the GM settles them.
  const [first, second] = w.table.transfers!;
  assert.throws(() => w.act({ type: "settleTransfer", transferId: first.id, approve: true }, bo), /GM only/);

  assert.ok(w.act({ type: "settleTransfer", transferId: first.id, approve: true }, gm));
  assert.deepEqual(w.counts("bo"), ["Bandage×4"]);
  assert.match(w.table.log.at(-1)!, /The GM approves: Roland gives Bandage to Angela\./);
  assert.ok(w.act({ type: "settleTransfer", transferId: second.id, approve: false }, gm));
  assert.deepEqual(w.counts("ann"), ["Bandage×3", "Old sword×1"]);
  assert.match(w.table.log.at(-1)!, /The GM declines Roland's offer of Old sword to Angela\./);
  assert.equal(w.table.transfers, undefined);
  assert.throws(() => w.act({ type: "settleTransfer", transferId: second.id, approve: true }, gm), /already settled/);
});

test("an approved trade is checked again: an item used up meanwhile can't move", () => {
  const w = world({ approve: true });
  w.act({ type: "giveItem", itemId: "s1", to: "bo" }, ann);
  w.sheets.ann.inventory.items = w.sheets.ann.inventory.items.filter((i) => i.id !== "s1");
  assert.throws(() => w.act({ type: "settleTransfer", transferId: w.table.transfers![0].id, approve: true }, gm), /isn't in the inventory/);
  // Still there to decline.
  assert.ok(w.act({ type: "settleTransfer", transferId: w.table.transfers![0].id, approve: false }, gm));
});

test("trades change character sheets, so the GM's undo never takes them back", () => {
  assert.equal(undoable("giveItem"), false);
  assert.equal(undoable("settleTransfer"), false);
});
