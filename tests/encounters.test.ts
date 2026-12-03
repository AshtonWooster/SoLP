// Prepared encounters (shared/encounters.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Inventory, InventoryItem, ItemTemplate, Page } from "../shared/character.ts";
import {
  cleanEncounter,
  encounterDifficulty,
  encounterPlacement,
  newGroup,
  spotsFor,
  threat,
  type Encounter,
  type PlaceableTemplate,
} from "../shared/encounters.ts";
import { applyAction, type Actor, type EngineContext, type Loadout } from "../shared/engine.ts";
import { newEntry, searchLibrary, sharedWithPlayer } from "../shared/library.ts";
import { popupsFor } from "../shared/popups.ts";
import type { RollTable } from "../shared/randomTables.ts";
import type { SheetAccess } from "../shared/rewards.ts";
import { tableForPlayers } from "../shared/secrets.ts";
import { type GameDoc, playersCanSeeDifficulty, type SpawnData, type TableAction, type TableState, type Token } from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const ann: Actor = { uid: "ann", role: "player", displayName: "Ann" };

const slash: Page = { id: "slash", name: "Slash", kind: "basic", cost: 1, type: "melee", dice: [{ id: "d", kind: "slash", counter: false, sides: 6, basePower: 1 }], effect: "" };

function spawn(name: string, side: SpawnData["side"] = "enemy"): SpawnData {
  return {
    name, color: "#a33", side, maxHp: 12, maxStagger: 8, maxLight: 2, maxSanity: 10, justice: 0,
    resistances: { slash: 1, pierce: 1, blunt: 1 }, staggerResistances: { slash: 1, pierce: 1, blunt: 1 },
    pages: [slash], deck: [{ pageId: "slash", copies: 20 }],
  };
}

const templates: Record<string, PlaceableTemplate> = {
  thug: { rank: 9, spawn: spawn("Thug") },
  fixer: { rank: 7, spawn: spawn("Fixer") },
};

function hero(id: string, owner: string, x: number): Token {
  return { id, name: id, side: "player", x, y: 2, color: "#fff", ownerId: owner, resources: { hp: 30, maxHp: 30, stagger: 20, maxStagger: 20, light: 5, maxLight: 5, sanity: 0, maxSanity: 15 } };
}

function setup() {
  const table: TableState = { map: { id: "street", name: "Street", width: 12, height: 8 }, tokens: { roland: hero("roland", "ann", 1) }, log: [] };
  const items: Record<string, ItemTemplate> = { bandage: { name: "Bandage", description: "", kind: "tool", stacking: true, maxStack: 10 } as ItemTemplate };
  const sheets: Record<string, { ahn: number; inventory: Inventory }> = { ann: { ahn: 0, inventory: { slotCount: 9, items: [], trinket: null } } };
  const access: SheetAccess = {
    players: () => ["ann"],
    sheet: (uid) => sheets[uid],
    item: (id) => items[id],
    save: (uid, change: { ahn?: number; items?: InventoryItem[] }) => {
      if (change.ahn !== undefined) sheets[uid].ahn = change.ahn;
      if (change.items) sheets[uid].inventory.items = change.items;
    },
  };
  const loadout: Loadout = { pages: { slash }, deck: Array(12).fill("slash"), aux: [] };
  const ctx: EngineContext = { loadout: (id) => (id === "roland" ? loadout : undefined), sheets: access, now: () => 1000 };
  const act = (a: TableAction, who: Actor = gm) => applyAction(table, a, who, ctx);
  return { table, act, sheets };
}

const ambush = (): Encounter => ({
  groups: [
    { ...newGroup("thug", "Thug"), id: "g1", count: 2, positions: [{ x: 9, y: 3 }], effects: [{ defId: "preset:burn", name: "Burn", count: 2 }] },
    { ...newGroup("fixer", "Fixer"), id: "g2", count: 1, hidden: true },
    { ...newGroup("thug", "Thug"), id: "g3", count: 1, round: 2 },
  ],
  reward: { itemId: "bandage", itemName: "Bandage", count: 2, ahn: 40 },
});

test("the difficulty guide is always the GM's alone (no longer a setting)", () => {
  assert.equal(playersCanSeeDifficulty(undefined), false);
  assert.equal(playersCanSeeDifficulty({ settings: {} } as GameDoc), false);
  // A game saved while it was a Game setting reads the same, whichever way it was set.
  assert.equal(playersCanSeeDifficulty({ settings: { playersSeeDifficulty: false } } as unknown as GameDoc), false);
  assert.equal(playersCanSeeDifficulty({ settings: { playersSeeDifficulty: true } } as unknown as GameDoc), false);
});

test("encounters are library entries that are never shared, saved clean and searchable", () => {
  const e = newEntry("encounter", { now: 1, visibility: "all" });
  assert.equal(e.name, "New encounter");
  assert.equal(e.visibility, "gm");
  assert.deepEqual(e.encounter, { groups: [] });
  // Even if one were marked shared, players don't get it.
  assert.equal(sharedWithPlayer({ ...e, visibility: "all" }, "ann"), false);
  const found = { ...e, name: "Alley ambush", encounter: ambush() };
  assert.deepEqual(searchLibrary({ a: found }, "fixer").map(([id]) => id), ["a"]);
  const c = cleanEncounter({ mapId: "bad id!", groups: [{ templateId: "thug", count: 99, positions: [{ x: -3, y: 2 }], round: 1, hidden: "yes" }, { templateId: "" }], reward: { ahn: -5 } });
  assert.equal(c.mapId, undefined);
  assert.equal(c.groups.length, 1);
  assert.deepEqual([c.groups[0].count, c.groups[0].positions, c.groups[0].round, c.groups[0].hidden], [20, [{ x: 0, y: 2 }], undefined, undefined]);
  assert.equal(c.reward, undefined);
});

test("the difficulty guide weighs Rank and dice against the party", () => {
  // Rank 9 with average dice counts 1; Rank 7 counts 3; big dice count up to double.
  assert.equal(threat({ rank: 9 }), 1);
  assert.equal(threat({ rank: 7 }), 3);
  assert.equal(threat({ rank: 9, dice: [{ sides: 20, basePower: 10 }] }), 2);
  assert.equal(threat({ rank: 9, dice: [{ sides: 1, basePower: 0 }] }), 0.5);
  const party = [{ rank: 8 }, { rank: 8 }];
  assert.equal(encounterDifficulty([{ rank: 9 }], party)!.level, "easy");
  assert.equal(encounterDifficulty([{ rank: 8 }, { rank: 8 }], party)!.level, "fair");
  assert.equal(encounterDifficulty([{ rank: 8 }, { rank: 8 }, { rank: 9 }, { rank: 9 }], party)!.level, "hard");
  assert.equal(encounterDifficulty([{ rank: 6 }, { rank: 6 }], party)!.level, "deadly");
  assert.equal(encounterDifficulty([], party), undefined);
  assert.equal(encounterDifficulty([{ rank: 9 }], []), undefined);
});

test("copies go where the GM put them, then on free tiles from the right", () => {
  const groups = [
    { ...newGroup("thug", "Thug"), count: 2, positions: [{ x: 5, y: 5 }] },
    { ...newGroup("fixer", "Fixer"), count: 1, positions: [{ x: 20, y: 20 }] },
  ];
  const spots = spotsFor(groups, 6, 6, [{ x: 4, y: 0 }]);
  assert.deepEqual(spots[0], [{ x: 5, y: 5 }, { x: 4, y: 1 }]);
  // Off the map: kept on its edge.
  assert.deepEqual(spots[1], [{ x: 5, y: 5 }]);
});

test("placing: GM only; copies, starting Effects and hidden ones; plans stay off players' screens", () => {
  const s = setup();
  const { action, missing, difficulty } = encounterPlacement({ ...ambush(), groups: [...ambush().groups, newGroup("gone", "Ghost")] }, { entryId: "amb", name: "Alley ambush", table: s.table, templates, party: [{ rank: 9 }] });
  assert.deepEqual(missing, ["Ghost"]);
  assert.equal(difficulty, "deadly");
  // Each character's starting values go once, however many copies.
  assert.deepEqual(Object.keys(action.templates).sort(), ["fixer", "thug"]);
  assert.equal(action.spawns.length, 4);
  assert.throws(() => applyAction(s.table, action, ann), /GM only/);
  assert.ok(s.act(action));
  const placed = Object.values(s.table.tokens).filter((t) => t.templateId);
  assert.deepEqual(placed.map((t) => t.name).sort(), ["Fixer", "Thug", "Thug 2"]);
  assert.deepEqual([s.table.tokens[placed.find((t) => t.name === "Thug")!.id].x, s.table.tokens[placed.find((t) => t.name === "Thug")!.id].y], [9, 3]);
  assert.deepEqual(placed.find((t) => t.name === "Thug")!.effects?.map((e) => [e.name, e.count, e.defId]), [["Burn", 2, "preset:burn"]]);
  assert.equal(placed.find((t) => t.name === "Fixer")!.hidden, true);
  // The reinforcement waits, with one copy of its starting values.
  assert.equal(s.table.encounter!.waiting.length, 1);
  assert.deepEqual(Object.keys(s.table.encounter!.templates!), ["thug"]);
  // Players get nothing of it, or only the difficulty with the setting on.
  assert.equal(tableForPlayers(s.table).encounter, undefined);
  assert.deepEqual(tableForPlayers(s.table, { difficulty: true }).encounter, { id: "", name: "", mapId: "", placedAt: 0, waiting: [], difficulty: "deadly" });
  assert.equal(s.table.encounter!.waiting.length, 1, "the GM's copy is untouched");
});

test("place and start combat: the party and the placed copies roll Speed; reinforcements join on their round", () => {
  const s = setup();
  const { action } = encounterPlacement(ambush(), { entryId: "amb", name: "Alley ambush", table: s.table, templates, party: [], startCombat: true });
  s.act(action);
  const c = s.table.combat!;
  assert.equal(c.order.length, 4);
  assert.ok(c.order.some((x) => x.tokenId === "roland"));
  // Joining combat reveals the hidden one.
  assert.equal(Object.values(s.table.tokens).find((t) => t.name === "Fixer")!.hidden, undefined);
  assert.equal(s.table.encounter!.fought, true);
  // Round 2 comes: the reinforcement arrives and joins the order.
  c.round = 2;
  s.act({ type: "saveClock", clock: { name: "Alarm", segments: 4 } } as TableAction);
  assert.equal(s.table.combat!.order.length, 5);
  assert.equal(s.table.encounter!.waiting.length, 0);
  assert.equal(s.table.encounter!.templates, undefined);
  assert.match(s.table.log.join("\n"), /Reinforcements arrive: Thug 3\./);
  // Can't start another fight on top.
  assert.throws(() => s.act(action), /already running/);
});

test("when combat ends the reward pays once, with a roll on its random table", () => {
  const s = setup();
  const tables: Record<string, { name: string; table: RollTable }> = {
    spoils: { name: "Spoils", table: { die: 4, rows: [{ id: "r", from: 1, to: 4, weight: 1, text: "A purse", ahn: 10 }] } },
  };
  const e = { ...ambush(), reward: { ...ambush().reward!, tableId: "spoils" } };
  const { action } = encounterPlacement(e, { entryId: "amb", name: "Alley ambush", table: s.table, templates, party: [], lookup: (id) => tables[id], startCombat: true });
  assert.deepEqual(Object.keys(action.rewardTables!.tables), ["spoils"]);
  s.act(action);
  s.act({ type: "endCombat" });
  assert.equal(s.table.encounter, undefined);
  assert.equal(s.sheets.ann.ahn, 50);
  assert.equal(s.sheets.ann.inventory.items.reduce((n, i) => n + i.count, 0), 2);
  assert.equal(popupsFor(s.table, "ann")[0].title, "Alley ambush: spoils");
  assert.match(s.table.log.join("\n"), /🎲 The GM rolled on Spoils \(d4\): \d → A purse/);
  // A second fight pays nothing more.
  s.act({ type: "startCombat", tokenIds: ["roland"] });
  s.act({ type: "endCombat" });
  assert.equal(s.sheets.ann.ahn, 50);
});

test("an encounter placed with no fight yet pays nothing until combat starts and ends", () => {
  const s = setup();
  s.act(encounterPlacement({ groups: [newGroup("thug", "Thug")], reward: { ahn: 5 } }, { entryId: "x", name: "Watch", table: s.table, templates, party: [] }).action);
  assert.equal(s.table.encounter!.fought, undefined);
  s.act({ type: "startCombat", tokenIds: ["roland"] });
  assert.equal(s.table.encounter!.fought, true);
  s.act({ type: "endCombat" });
  assert.equal(s.sheets.ann.ahn, 5);
});

test("placing on another map gets it ready there, without starting combat or telling players", () => {
  const s = setup();
  s.table.maps = { den: { id: "den", name: "Den", width: 8, height: 8, tokens: {} } as unknown as NonNullable<TableState["maps"]>[string] };
  const e = { mapId: "den", groups: [newGroup("thug", "Thug")] };
  assert.throws(() => s.act(encounterPlacement(e, { entryId: "x", name: "Den", table: s.table, templates, party: [], startCombat: true }).action), /Switch to the encounter's map/);
  const logBefore = s.table.log.length;
  s.act(encounterPlacement(e, { entryId: "x", name: "Den", table: s.table, templates, party: [] }).action);
  assert.equal(Object.values(s.table.maps.den.tokens).length, 1);
  assert.equal(Object.values(s.table.tokens).length, 1);
  assert.equal(s.table.log.length, logBefore);
  // The GM can drop the plan.
  assert.ok(s.act({ type: "clearEncounter" }));
  assert.equal(s.table.encounter, undefined);
});
