// Secrets and things on the map: secret, locked and breakable doors, searchable objects, handouts,
// traps, levers, portals and passive notice (shared/mapThings.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyAction, type Actor, type EngineContext } from "../shared/engine.ts";
import { newGameSettings, PRESET_FREE, SWITCHES } from "../shared/gameSettings.ts";
import { cleanItem, playerView } from "../shared/maps.ts";
import { cleanThing, nearbyFor, noticeChecks } from "../shared/mapThings.ts";
import { popupsFor } from "../shared/popups.ts";
import { playersUseMapOn, type GameDoc, type MapItem, type TableState, type Token } from "../shared/types.ts";
import { cleanWall, wallFlags } from "../shared/walls.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const p1: Actor = { uid: "p1", role: "player", displayName: "P1" };

function token(id: string, side: Token["side"], x: number, y: number, extra: Partial<Token> = {}): Token {
  return {
    id, name: id, side, x, y, color: "#fff",
    resources: { hp: 30, maxHp: 30, stagger: 20, maxStagger: 20, light: 3, maxLight: 3, sanity: 0, maxSanity: 15 },
    ...extra,
  };
}

/** A 10×6 room. Roland stands at (1, 2). */
function table(items: MapItem[] = [], walls: TableState["map"]["walls"] = []): TableState {
  return {
    map: { id: "keep", name: "Keep", width: 10, height: 6, items, ...(walls.length ? { walls } : {}) },
    tokens: { roland: token("roland", "player", 1, 2, { ownerId: "p1" }), rat: token("rat", "enemy", 8, 2) },
    log: [],
  };
}

const keyHolder = (names: string[]) => ({
  players: () => ["p1"],
  sheet: () => ({ ahn: 0, inventory: { items: names.map((name, i) => ({ id: `i${i}`, name, description: "", kind: "item" as const, stacking: false, count: 1, maxStack: 1 })) } }) as never,
  item: () => undefined,
  save: () => {},
});

function ctx(opts: { use?: boolean; keys?: string[] } = {}): EngineContext {
  return { loadout: () => undefined, playersUseMap: () => opts.use === true, sheets: keyHolder(opts.keys ?? []) };
}
const act = (t: TableState, a: Parameters<typeof applyAction>[1], who: Actor = gm, c: EngineContext = ctx()) => applyAction(t, a, who, c);
const game = (settings: Record<string, unknown> = {}) => ({ settings }) as unknown as GameDoc;

const chest = (thing: Partial<MapItem["thing"]> & object, extra: Partial<MapItem> = {}): MapItem => ({
  id: "chest", kind: "image", url: "https://example.com/chest.png", x: 2, y: 2, w: 1, h: 1, name: "Chest", thing: { kind: "search", ...thing } as MapItem["thing"], ...extra,
});

test("the setting is off unless the GM turns it on, new games start with it off, and no preset changes it", () => {
  assert.equal(playersUseMapOn(game()), false);
  assert.equal(playersUseMapOn(game({ playersUseMap: true })), true);
  assert.equal(SWITCHES.find((s) => s.key === "playersUseMap")?.defaultOn, false);
  assert.equal((newGameSettings() as Record<string, unknown>).playersUseMap, false);
  assert.ok(PRESET_FREE.includes("playersUseMap"));
});

test("with the setting off, players can't use things or open doors; the GM still can", () => {
  const t = table([chest({ text: "A rusty key." })], [{ id: "d", x1: 2, y1: 1, x2: 2, y2: 2, door: true }]);
  assert.throws(() => act(t, { type: "useThing", itemId: "chest" }, p1), /can't use things/);
  assert.throws(() => act(t, { type: "setDoor", wallId: "d", open: true }, p1), /GM only/);
  assert.equal(act(t, { type: "setDoor", wallId: "d", open: true }), true);
  assert.equal(act(t, { type: "useThing", itemId: "chest" }), true);
});

test("walls and things keep their new fields through cleaning, and old ones read the same", () => {
  const map = { width: 10, height: 6 };
  assert.deepEqual(cleanWall(map, { id: "a", x1: 0, y1: 0, x2: 1, y2: 0 }), { id: "a", x1: 0, y1: 0, x2: 1, y2: 0 });
  assert.deepEqual(cleanWall(map, { id: "a", x1: 0, y1: 0, x2: 1, y2: 0, door: true, secret: true, notice: 14, locked: true, key: " Iron key ", hp: 20 }), {
    id: "a", x1: 0, y1: 0, x2: 1, y2: 0, door: true, secret: true, locked: true, key: "Iron key", notice: 14, hp: 20,
  });
  // Only doors are secret or locked; an open door isn't secret.
  assert.deepEqual(cleanWall(map, { id: "a", x1: 0, y1: 0, x2: 1, y2: 0, secret: true, locked: true }), { id: "a", x1: 0, y1: 0, x2: 1, y2: 0 });
  assert.equal(cleanWall(map, { id: "a", x1: 0, y1: 0, x2: 1, y2: 0, door: true, open: true, secret: true }).secret, undefined);
  assert.deepEqual(wallFlags("secret"), { door: true, secret: true });
  const item = cleanItem({ ...chest({ stat: "insight", need: 12, ahn: 30, links: ["x", "bad id!"], locked: true, key: "Key" }), hidden: true, notice: 13, hp: 8 });
  assert.deepEqual(item.thing, { kind: "search", stat: "insight", need: 12, ahn: 30, links: ["x"], locked: true, key: "Key" });
  assert.equal(item.notice, 13);
  assert.equal(item.hp, 8);
  assert.equal(cleanThing({ kind: "nonsense" }), undefined);
  // A notice total means nothing on something players can already see.
  assert.equal(cleanItem({ ...chest({}), notice: 13 }).notice, undefined);
});

test("players never get a thing's details, a secret door, a key or a notice total", () => {
  const t = table(
    [chest({ text: "Gold!", stat: "insight", need: 15, ahn: 50 }, { hp: 5 }), { id: "hid", kind: "pin", x: 3.5, y: 3.5, hidden: true, notice: 12, name: "Loose stone" }],
    [
      { id: "s", x1: 5, y1: 0, x2: 5, y2: 2, door: true, secret: true, notice: 14 },
      { id: "l", x1: 5, y1: 2, x2: 5, y2: 3, door: true, locked: true, key: "Iron key", hp: 10 },
    ],
  );
  const view = playerView(t, "p1");
  assert.deepEqual(view.map.items, [{ id: "chest", kind: "image", url: "https://example.com/chest.png", x: 2, y: 2, w: 1, h: 1, name: "Chest", thing: { kind: "search" } }]);
  assert.deepEqual(view.map.walls, [
    { id: "s", x1: 5, y1: 0, x2: 5, y2: 2 },
    { id: "l", x1: 5, y1: 2, x2: 5, y2: 3, door: true, locked: true },
  ]);
  assert.ok(!JSON.stringify(view).includes("Gold!"));
});

test("a search with no roll finds it at once and reveals what it's linked to; it can't be searched twice", () => {
  const t = table([chest({ text: "A map of the sewers.", links: ["hid", "s"] }), { id: "hid", kind: "pin", x: 4.5, y: 4.5, hidden: true }], [{ id: "s", x1: 5, y1: 0, x2: 5, y2: 2, door: true, secret: true }]);
  assert.equal(act(t, { type: "useThing", itemId: "chest" }, p1, ctx({ use: true })), true);
  assert.equal(t.map.items![0].thing!.done, true);
  assert.equal(t.map.items![1].hidden, undefined);
  assert.equal(t.map.walls![0].secret, undefined);
  assert.deepEqual(popupsFor(t, "p1").map((p) => p.text), ["A map of the sewers."]);
  assert.throws(() => act(t, { type: "useThing", itemId: "chest" }, p1, ctx({ use: true })), /searched already/);
});

test("a search with a roll asks the player, and only a pass finds it", () => {
  const fail = table([chest({ text: "Coins.", stat: "insight", need: 99 })]);
  act(fail, { type: "useThing", itemId: "chest" }, p1, ctx({ use: true }));
  const [p] = popupsFor(fail, "p1");
  assert.deepEqual(p.roll, { stat: "insight" });
  assert.ok(!("thing" in p), "the popup players get says nothing of the need");
  act(fail, { type: "popupRoll", popupId: p.id }, p1, ctx({ use: true }));
  assert.equal(fail.map.items![0].thing!.done, undefined);
  assert.ok(fail.log.some((l) => /found nothing/.test(l)));

  const pass = table([chest({ text: "Coins.", stat: "insight", need: 1 })]);
  act(pass, { type: "useThing", itemId: "chest" }, p1, ctx({ use: true }));
  act(pass, { type: "popupRoll", popupId: popupsFor(pass, "p1")[0].id }, p1, ctx({ use: true }));
  assert.equal(pass.map.items![0].thing!.done, true);
  assert.ok(popupsFor(pass, "p1").some((x) => x.text === "Coins."));
});

test("a player must stand next to a thing to use it, and can't use hidden ones", () => {
  const t = table([chest({ text: "x" }, { x: 6, y: 4 })]);
  assert.throws(() => act(t, { type: "useThing", itemId: "chest" }, p1, ctx({ use: true })), /next to it/);
  t.map.items![0] = chest({ text: "x" }, { hidden: true });
  assert.throws(() => act(t, { type: "useThing", itemId: "chest" }, p1, ctx({ use: true })), /isn't on the map/);
});

test("locked things and doors open only with their key", () => {
  const t = table([chest({ text: "x", locked: true, key: "Iron key" })], [{ id: "d", x1: 2, y1: 1, x2: 2, y2: 2, door: true, locked: true, key: "iron KEY" }]);
  assert.throws(() => act(t, { type: "useThing", itemId: "chest" }, p1, ctx({ use: true })), /locked/);
  assert.throws(() => act(t, { type: "setDoor", wallId: "d", open: true }, p1, ctx({ use: true })), /locked/);
  assert.equal(act(t, { type: "setDoor", wallId: "d", open: true }, p1, ctx({ use: true, keys: ["Iron Key"] })), true);
  assert.equal(t.map.walls![0].locked, undefined);
  assert.equal(t.map.walls![0].open, true);
  assert.equal(act(t, { type: "useThing", itemId: "chest" }, p1, ctx({ use: true, keys: ["Iron key"] })), true);
  assert.equal(t.map.items![0].thing!.locked, undefined);
  // The GM's own buttons lock and unlock.
  act(t, { type: "setLocked", wallId: "d", locked: true });
  assert.equal(t.map.walls![0].locked, true);
  assert.equal(t.map.walls![0].open, undefined, "locking closes it");
});

test("players can't open a secret door until it's found, or a door they aren't beside", () => {
  const t = table([], [{ id: "s", x1: 2, y1: 1, x2: 2, y2: 2, door: true, secret: true }, { id: "far", x1: 8, y1: 5, x2: 9, y2: 5, door: true }]);
  assert.throws(() => act(t, { type: "setDoor", wallId: "s", open: true }, p1, ctx({ use: true })), /isn't on the map/);
  assert.throws(() => act(t, { type: "setDoor", wallId: "far", open: true }, p1, ctx({ use: true })), /next to the door/);
  assert.deepEqual(nearbyFor(t, "p1").doors, []);
  // The GM opening it finds it.
  act(t, { type: "setDoor", wallId: "s", open: true });
  assert.equal(t.map.walls![0].secret, undefined);
  assert.deepEqual(nearbyFor(t, "p1").doors.map((w) => w.id), ["s"]);
});

test("a trap goes off when a player's character steps on it, once, with a save", () => {
  const trap: MapItem = { id: "trap", kind: "pin", x: 3.5, y: 2.5, hidden: true, name: "Pit", thing: { kind: "trap", stat: "insight", need: 99, damage: 7, text: "The floor gives way." } };
  const t = table([trap]);
  act(t, { type: "move", tokenId: "rat", x: 3, y: 2 }, gm);
  assert.equal(t.map.items![0].thing!.done, undefined, "enemies don't set off traps");
  act(t, { type: "move", tokenId: "rat", x: 8, y: 2 }, gm);
  act(t, { type: "move", tokenId: "roland", x: 3, y: 2 }, p1);
  assert.equal(t.map.items![0].thing!.done, true);
  assert.equal(t.map.items![0].hidden, undefined, "a sprung trap shows");
  const [save] = popupsFor(t, "p1");
  assert.equal(save.text, "The floor gives way.");
  act(t, { type: "popupRoll", popupId: save.id }, p1);
  assert.equal(t.tokens.roland.resources.hp, 23);
  // Spent: stepping on it again does nothing.
  act(t, { type: "move", tokenId: "roland", x: 1, y: 2 }, p1);
  act(t, { type: "move", tokenId: "roland", x: 3, y: 2 }, p1);
  assert.equal(t.tokens.roland.resources.hp, 23);
});

test("a trap with no save hurts at once; a visible one can be disarmed", () => {
  const t = table([{ id: "spikes", kind: "pin", x: 2.5, y: 2.5, thing: { kind: "trap", damage: 4 } }]);
  act(t, { type: "move", tokenId: "roland", x: 2, y: 2 }, p1);
  assert.equal(t.tokens.roland.resources.hp, 26);
  const d = table([{ id: "wire", kind: "pin", x: 2.5, y: 2.5, thing: { kind: "trap", stat: "insight", need: 1, damage: 4 } }]);
  act(d, { type: "useThing", itemId: "wire" }, p1, ctx({ use: true }));
  act(d, { type: "popupRoll", popupId: popupsFor(d, "p1")[0].id }, p1, ctx({ use: true }));
  assert.equal(d.map.items![0].thing!.done, true);
  assert.equal(d.tokens.roland.resources.hp, 30);
});

test("a lever opens its doors (finding secret ones) and closes them again", () => {
  const t = table([{ id: "lever", kind: "pin", x: 1.5, y: 3.5, thing: { kind: "lever", links: ["s"] } }], [{ id: "s", x1: 5, y1: 0, x2: 5, y2: 2, door: true, secret: true, locked: true }]);
  act(t, { type: "useThing", itemId: "lever" }, p1, ctx({ use: true }));
  assert.deepEqual(t.map.walls![0], { id: "s", x1: 5, y1: 0, x2: 5, y2: 2, door: true, open: true });
  act(t, { type: "useThing", itemId: "lever" }, p1, ctx({ use: true }));
  assert.equal(t.map.walls![0].open, undefined);
});

test("a portal moves whoever steps through it", () => {
  const t = table([{ id: "gate", kind: "pin", x: 1.5, y: 3.5, thing: { kind: "portal", to: { x: 7, y: 4 } } }]);
  act(t, { type: "useThing", itemId: "gate" }, p1, ctx({ use: true }));
  assert.deepEqual([t.tokens.roland.x, t.tokens.roland.y], [7, 4]);
  assert.throws(() => act(t, { type: "useThing", itemId: "gate" }), /Pick the token/);
  act(t, { type: "useThing", itemId: "gate", tokenId: "rat" });
  assert.deepEqual([t.tokens.rat.x, t.tokens.rat.y], [7, 4]);
});

test("a handout shows its text to the player who reads it", () => {
  const t = table([{ id: "note", kind: "pin", x: 1.5, y: 1.5, name: "Letter", thing: { kind: "read", text: "Meet me at midnight." } }]);
  act(t, { type: "useThing", itemId: "note" }, p1, ctx({ use: true }));
  assert.deepEqual(popupsFor(t, "p1").map((p) => [p.title, p.text]), [["Letter", "Meet me at midnight."]]);
});

test("passive notice: the GM is offered a roll when someone comes near, and a pass reveals it", () => {
  const t = table([{ id: "hid", kind: "pin", x: 3.5, y: 2.5, hidden: true, notice: 1, name: "Loose stone" }], [{ id: "s", x1: 9, y1: 0, x2: 9, y2: 1, door: true, secret: true, notice: 99 }]);
  assert.deepEqual(noticeChecks(t).map((c) => c.itemId ?? c.wallId), ["hid"]);
  act(t, { type: "noticeRoll", tokenId: "roland", itemId: "hid" });
  assert.equal(t.map.items![0].hidden, undefined);
  assert.ok(popupsFor(t, "p1").some((p) => /notices Loose stone/.test(p.text ?? "")));
  t.tokens.roland.x = 8;
  t.tokens.roland.y = 1;
  act(t, { type: "noticeRoll", tokenId: "roland", wallId: "s" });
  assert.equal(t.map.walls![0].secret, true, "a miss shows nothing");
  assert.throws(() => act(t, { type: "noticeRoll", tokenId: "roland", wallId: "s" }, p1), /GM only/);
});

test("breakable walls and objects fall at 0 Health, and a broken chest spills its contents", () => {
  const t = table([chest({ text: "Silver." }, { hp: 6 })], [{ id: "w", x1: 5, y1: 0, x2: 5, y2: 6, hp: 10 }]);
  act(t, { type: "damageThing", wallId: "w", amount: 4 });
  assert.equal(t.map.walls![0].hp, 6);
  act(t, { type: "damageThing", wallId: "w", amount: 6 });
  assert.equal(t.map.walls, undefined);
  act(t, { type: "damageThing", itemId: "chest", amount: 10 });
  assert.equal(t.map.items!.length, 0);
  assert.ok(popupsFor(t, "p1").some((p) => p.text === "Silver."));
  assert.throws(() => act(t, { type: "damageThing", wallId: "nope", amount: 1 }), /isn't on the map/);
});

test("the GM changes a wall's settings with updateWall, and false or 0 clear them", () => {
  const t = table([], [{ id: "d", x1: 2, y1: 1, x2: 2, y2: 2, door: true }]);
  act(t, { type: "updateWall", wallId: "d", patch: { secret: true, notice: 12, hp: 9 } });
  assert.deepEqual(t.map.walls![0], { id: "d", x1: 2, y1: 1, x2: 2, y2: 2, door: true, secret: true, notice: 12, hp: 9 });
  act(t, { type: "updateWall", wallId: "d", patch: { secret: false, notice: 0, hp: 0 } });
  assert.deepEqual(t.map.walls![0], { id: "d", x1: 2, y1: 1, x2: 2, y2: 2, door: true });
  assert.throws(() => act(t, { type: "updateWall", wallId: "d", patch: { secret: true } }, p1), /GM only/);
});
