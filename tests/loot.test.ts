// Quest and encounter rewards to chosen players, and loot piles the party splits (shared/loot.ts).
// Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Inventory, InventoryItem, ItemTemplate } from "../shared/character.ts";
import { afterAction, cleanEncounter, placedRecord } from "../shared/encounters.ts";
import { applyAction, type Actor, type EngineContext } from "../shared/engine.ts";
import { lootSummary } from "../shared/loot.ts";
import { popupsFor } from "../shared/popups.ts";
import { cleanReward, publicQuest, newQuest, rewardSummary } from "../shared/quests.ts";
import type { SheetAccess } from "../shared/rewards.ts";
import { tableForPlayers } from "../shared/secrets.ts";
import type { TableState, Token } from "../shared/types.ts";
import { undoable } from "../shared/usability.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const ann: Actor = { uid: "ann", role: "player", displayName: "ann1" };
const bo: Actor = { uid: "bo", role: "player", displayName: "bo1" };
const cy: Actor = { uid: "cy", role: "player", displayName: "cy1" };
const resources = { hp: 10, maxHp: 10, stagger: 5, maxStagger: 5, light: 3, maxLight: 3, sanity: 0, maxSanity: 15 };
const token = (id: string, name: string, ownerId: string): Token => ({ id, name, side: "player", x: 0, y: 0, color: "#fff", resources, ownerId });
const tmpl = (name: string, extra: Partial<ItemTemplate> = {}): ItemTemplate => ({ name, description: "", kind: "item", stacking: false, maxStack: 1, ...extra });
const library: Record<string, ItemTemplate> = { sword: tmpl("Sword"), bandage: tmpl("Bandage", { stacking: true, maxStack: 10 }), gem: tmpl("Gem") };

function world(slots = 9) {
  const blank = (ahn: number) => ({ ahn, inventory: { slotCount: slots, items: [] as InventoryItem[], trinket: null } as Inventory });
  const sheets: Record<string, { ahn: number; inventory: Inventory }> = { ann: blank(0), bo: blank(0), cy: blank(0) };
  const access: SheetAccess = {
    players: () => ["ann", "bo", "cy"],
    sheet: (uid) => sheets[uid],
    item: (id) => library[id],
    save: (uid, change) => {
      if (change.ahn !== undefined) sheets[uid].ahn = change.ahn;
      if (change.items) sheets[uid].inventory.items = change.items;
    },
  };
  const ctx: EngineContext = { loadout: () => ({ pages: {}, deck: [], aux: [], stats: { insight: 0 } }), sheets: access };
  const table: TableState = { map: { name: "m", width: 8, height: 4 }, tokens: { a: token("a", "Roland", "ann"), b: token("b", "Angela", "bo") }, log: [] };
  const held = (uid: string, id: string) => sheets[uid].inventory.items.filter((i) => i.templateId === id).reduce((n, i) => n + i.count, 0);
  const act = (a: Parameters<typeof applyAction>[1], who: Actor = gm) => applyAction(table, a, who, ctx);
  return { sheets, table, ctx, held, act };
}

const reward = { itemId: "bandage", itemName: "Bandage", count: 3, ahn: 100, more: [{ itemId: "sword", itemName: "Sword", count: 1 }] };

test("a quest reward can hold more than one item, saved clean and shown to players in words", () => {
  assert.deepEqual(cleanReward(reward), reward);
  // Extra items with no first item move up; bad ones are dropped.
  assert.deepEqual(cleanReward({ more: [{ itemId: "gem", count: 2 }, { itemId: "bad id!" }] }), { itemId: "gem", itemName: "Item", count: 2 });
  assert.equal(rewardSummary(reward), "3 Bandage, Sword and 100 Ahn");
  assert.equal(publicQuest({ ...newQuest(1), reward }).reward, "3 Bandage, Sword and 100 Ahn");
  // A reward saved before extra items reads as it did.
  assert.equal(rewardSummary({ itemId: "bandage", itemName: "Bandage", count: 2, ahn: 50 }), "2 Bandage and 50 Ahn");
  assert.equal(lootSummary([], 5), "5 Ahn");
});

test("paying a quest to chosen players: only they get it, every item each", () => {
  const w = world();
  assert.ok(w.act({ type: "payQuest", questId: "q1", title: "Errand", reward, to: ["ann", "bo"] }));
  for (const uid of ["ann", "bo"]) {
    assert.equal(w.held(uid, "bandage"), 3);
    assert.equal(w.held(uid, "sword"), 1);
    assert.equal(w.sheets[uid].ahn, 100);
  }
  assert.equal(w.held("cy", "bandage"), 0);
  assert.equal(w.sheets.cy.ahn, 0);
  assert.equal(popupsFor(w.table, "cy").length, 0);
  // It still pays only once.
  assert.throws(() => w.act({ type: "payQuest", questId: "q1", title: "Errand", reward }), /already been paid/);
});

test("a quest paid as a loot pile: Ahn is split evenly, items wait for players to take them", () => {
  const w = world();
  assert.ok(w.act({ type: "payQuest", questId: "q2", title: "Heist", reward, pile: true, to: ["ann", "bo", "cy"] }));
  // 100 Ahn between three: 33 each.
  assert.deepEqual([w.sheets.ann.ahn, w.sheets.bo.ahn, w.sheets.cy.ahn], [33, 33, 33]);
  assert.equal(w.held("ann", "bandage"), 0);
  const [p] = popupsFor(w.table, "ann");
  assert.equal(p.title, "Quest complete: Heist");
  assert.deepEqual(p.loot, { items: [{ itemId: "bandage", itemName: "Bandage", count: 3, left: 3 }, { itemId: "sword", itemName: "Sword", count: 1, left: 1 }], ahnEach: 33 });
  assert.equal(p.deal, undefined);

  assert.ok(w.act({ type: "takeLoot", popupId: p.id, itemId: "sword" }, ann));
  assert.ok(w.act({ type: "takeLoot", popupId: p.id, itemId: "bandage" }, bo));
  assert.ok(w.act({ type: "takeLoot", popupId: p.id, itemId: "bandage" }, bo));
  assert.equal(w.held("ann", "sword"), 1);
  assert.equal(w.held("bo", "bandage"), 2);
  // The last Sword is gone.
  assert.throws(() => w.act({ type: "takeLoot", popupId: p.id, itemId: "sword" }, cy), /last one/);
  // Each player's screen shows what's left and what they took.
  assert.deepEqual(popupsFor(w.table, "bo")[0].loot!.mine, { bandage: 2 });
  assert.equal(popupsFor(w.table, "bo")[0].loot!.items[0].left, 1);
  // The log says who took what, by character name.
  assert.match(w.table.log.join("\n"), /Roland takes Sword from Quest complete: Heist\./);
  assert.match(w.table.log.join("\n"), /Angela takes Bandage/);
  // Piles never reach the shared table.
  assert.equal(tableForPlayers(w.table).popups, undefined);
});

test("only the players a pile is for can take from it, and the GM can't", () => {
  const w = world();
  w.act({ type: "payQuest", questId: "q3", title: "Side job", reward: { itemId: "gem", itemName: "Gem", count: 2 }, pile: true, to: ["ann"] });
  const id = w.table.popups![0].id;
  assert.throws(() => w.act({ type: "takeLoot", popupId: id, itemId: "gem" }, bo), /isn't for you/);
  assert.throws(() => w.act({ type: "takeLoot", popupId: id, itemId: "gem" }, gm), /themselves/);
  assert.throws(() => w.act({ type: "takeLoot", popupId: id, itemId: "nope" }, ann), /last one/);
  // Taking from a pile is the player's own action: never on the GM's undo list.
  assert.equal(undoable("takeLoot"), false);
});

test("a full inventory can't take from the pile, and the item stays for the others", () => {
  const w = world(0);
  w.act({ type: "payQuest", questId: "q4", title: "Cache", reward: { itemId: "gem", itemName: "Gem", count: 1 }, pile: true });
  const id = w.table.popups![0].id;
  assert.throws(() => w.act({ type: "takeLoot", popupId: id, itemId: "gem" }, ann), /No room/);
  assert.equal(w.table.popups![0].loot!.items[0].left, 1);
});

test("an empty pile, or one for nobody, is refused", () => {
  const w = world();
  assert.throws(() => w.act({ type: "payQuest", questId: "q5", title: "x", reward: { itemId: "gone", itemName: "Gone" }, pile: true }), /empty/);
});

test("an encounter's spoils go to the players picked when it was placed, as a pile when asked", () => {
  const w = world();
  w.table.encounter = { ...placedRecord({ encounterId: "e1", name: "Ambush", mapId: "", waiting: [], templates: {}, reward: { itemId: "gem", itemName: "Gem", count: 2, ahn: 10, pile: true }, rewardTo: ["ann", "bo", 5] }, 1), fought: true };
  assert.deepEqual(w.table.encounter.to, ["ann", "bo"]);
  assert.equal(w.table.encounter.reward!.pile, true);
  const piles: unknown[] = [];
  afterAction(w.table, { combat: true, round: 1 }, { spawn: () => undefined, payReward: () => assert.fail("not each"), payPile: (...a) => piles.push(a), postRoll: () => {} });
  assert.deepEqual(piles, [["Ambush: spoils", [{ itemId: "gem", itemName: "Gem", count: 2 }], 10, "", ["ann", "bo"]]]);
});

test("through the engine, ending combat pays the encounter's pile to the players it's for", () => {
  const w = world();
  w.table.encounter = { ...placedRecord({ encounterId: "e2", name: "Raid", mapId: "", waiting: [], templates: {}, reward: { itemId: "bandage", itemName: "Bandage", count: 4, ahn: 9, pile: true }, rewardTo: ["ann", "bo"] }, 1) };
  w.act({ type: "startCombat", tokenIds: ["a", "b"] });
  w.act({ type: "endCombat" });
  assert.equal(w.sheets.ann.ahn, 4);
  assert.equal(w.sheets.cy.ahn, 0);
  assert.equal(popupsFor(w.table, "cy").length, 0);
  assert.equal(popupsFor(w.table, "ann")[0].loot!.items[0].left, 4);
});

test("an encounter saved before loot piles pays each player, as before", () => {
  const e = cleanEncounter({ groups: [], reward: { ahn: 5 } });
  assert.equal(e.reward!.pile, undefined);
  // A pile with nothing in it is no reward at all.
  assert.equal(cleanEncounter({ groups: [], reward: { pile: true } }).reward, undefined);
  const w = world();
  w.table.encounter = { ...placedRecord({ encounterId: "e3", name: "Old", mapId: "", waiting: [], templates: {}, reward: e.reward }, 1) };
  w.act({ type: "startCombat", tokenIds: ["a"] });
  w.act({ type: "endCombat" });
  assert.deepEqual([w.sheets.ann.ahn, w.sheets.bo.ahn, w.sheets.cy.ahn], [5, 5, 5]);
});

test("an objective can carry a reward and a handout, saved clean and shown to players in words", async () => {
  const { cleanQuest, objectivePays, questChanges } = await import("../shared/quests.ts");
  const q = cleanQuest({ title: "Q", objectives: [{ id: "o1", text: "Find the ledger", done: false, reward: { ahn: 20 }, handout: "letter1" }, { id: "o2", text: "Plain", done: false, handout: "bad id!" }] });
  assert.deepEqual(q.objectives[0].reward, { ahn: 20 });
  assert.equal(q.objectives[0].handout, "letter1");
  assert.equal(q.objectives[1].handout, undefined);
  assert.equal(objectivePays(q.objectives[0]), true);
  assert.equal(objectivePays(q.objectives[1]), false);
  assert.equal(objectivePays({ ...q.objectives[0], paidAt: 5 }), false);
  // Players read the reward in words, never which entry the handout is.
  const pub = publicQuest(q).objectives[0];
  assert.deepEqual(pub, { id: "o1", text: "Find the ledger", done: false, reward: "20 Ahn" });
  // Handing it out goes in the quest's history.
  const after = { ...q, objectives: [{ ...q.objectives[0], done: true, paidAt: 9 }, q.objectives[1]] };
  assert.match(questChanges(q, after, 9).map((l) => l.text).join("\n"), /Handed out for "Find the ledger": 20 Ahn and a handout/);
  // An objective saved before rewards reads as it did.
  assert.deepEqual(cleanQuest({ objectives: [{ id: "o", text: "x", done: true }] }).objectives[0], { id: "o", text: "x", done: true });
});

test("an objective's reward pays once, apart from the quest's own", () => {
  const w = world();
  const pay = { type: "payQuest" as const, questId: "q9", title: "Heist", reward: { ahn: 10 }, objectiveId: "o1", objective: "Case the bank", to: ["ann"] };
  assert.ok(w.act(pay));
  assert.equal(w.sheets.ann.ahn, 10);
  assert.equal(w.sheets.bo.ahn, 0);
  assert.equal(popupsFor(w.table, "ann")[0].title, "Objective done: Heist: Case the bank");
  assert.throws(() => w.act(pay), /objective's reward has already been paid/);
  // Another objective, and the quest itself, still pay.
  assert.ok(w.act({ ...pay, objectiveId: "o2" }));
  assert.ok(w.act({ type: "payQuest", questId: "q9", title: "Heist", reward: { ahn: 1 } }));
  assert.equal(w.sheets.ann.ahn, 21);
  assert.throws(() => w.act({ ...pay, objectiveId: "../x" }), /objective is gone/);
});

test("a handout is shared with the players it went to, never narrowing who could read it", async () => {
  const { sharingWith } = await import("../shared/library.ts");
  assert.deepEqual(sharingWith({ visibility: "gm", sharedWith: [] }, []), { visibility: "all", sharedWith: [] });
  assert.deepEqual(sharingWith({ visibility: "gm", sharedWith: [] }, ["ann"]), { visibility: "some", sharedWith: ["ann"] });
  assert.deepEqual(sharingWith({ visibility: "some", sharedWith: ["bo"] }, ["ann"]), { visibility: "some", sharedWith: ["bo", "ann"] });
  assert.equal(sharingWith({ visibility: "some", sharedWith: ["ann", "bo"] }, ["ann"]), undefined);
  assert.equal(sharingWith({ visibility: "all", sharedWith: [] }, ["ann"]), undefined);
});
