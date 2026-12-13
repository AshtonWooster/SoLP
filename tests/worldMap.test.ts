// The GM's world map (shared/worldMap.ts) and exits between maps (portals with `map`,
// shared/mapThings.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyAction, type Actor, type EngineContext } from "../shared/engine.ts";
import { cleanItem, playerView } from "../shared/maps.ts";
import { cleanThing, nearbyFor } from "../shared/mapThings.ts";
import type { MapItem, SavedMap, TableState, Token } from "../shared/types.ts";
import { CARD_W, exitsOf, neighbours, stepsFrom, worldGraph, worldLayout } from "../shared/worldMap.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const p1: Actor = { uid: "p1", role: "player", displayName: "P1" };
const ctx = (use = false): EngineContext => ({ loadout: () => undefined, playersUseMap: () => use });
const act = (t: TableState, a: Parameters<typeof applyAction>[1], who: Actor = gm, c: EngineContext = ctx()) => applyAction(t, a, who, c);

function token(id: string, side: Token["side"], x: number, y: number, extra: Partial<Token> = {}): Token {
  return {
    id, name: id, side, x, y, color: "#fff",
    resources: { hp: 30, maxHp: 30, stagger: 20, maxStagger: 20, light: 3, maxLight: 3, sanity: 0, maxSanity: 15 },
    ...extra,
  };
}

const exit = (id: string, to: string, x: number, y: number, extra: Partial<MapItem> = {}): MapItem => ({
  id, kind: "pin", x, y, name: `Door ${id}`, thing: { kind: "portal", map: to, to: { x: 3, y: 2 } }, ...extra,
});

const saved = (id: string, name: string, extra: Partial<SavedMap> = {}): SavedMap => ({ id, name, width: 12, height: 8, tokens: {}, positions: {}, ...extra });

/** The party on the Square; a tavern, a cellar, a gate and a road waiting. */
function world(): TableState {
  return {
    map: { id: "square", name: "Square", width: 10, height: 6, items: [exit("toTavern", "tavern", 1.5, 1.5), exit("toGate", "gate", 8.5, 3.5)] },
    tokens: {
      roland: token("roland", "player", 1, 1, { ownerId: "p1" }),
      angelica: token("angelica", "player", 2, 1, { ownerId: "p2" }),
      guard: token("guard", "enemy", 5, 5),
    },
    maps: {
      tavern: saved("tavern", "Tavern", { items: [exit("toSquare", "square", 0.5, 0.5), exit("trapdoor", "cellar", 4.5, 4.5, { hidden: true })], tokens: { barkeep: token("barkeep", "neutral", 6, 5) } }),
      cellar: saved("cellar", "Cellar"),
      gate: saved("gate", "Gate", { items: [exit("toRoad", "road", 0.5, 0.5)] }),
      road: saved("road", "Road"),
      dream: saved("dream", "Dream"),
    },
    log: [],
  };
}

test("an exit keeps the map it leads to through cleaning; a plain portal reads as before", () => {
  assert.deepEqual(cleanThing({ kind: "portal", to: { x: 7, y: 4 } }), { kind: "portal", to: { x: 7, y: 4 } });
  assert.deepEqual(cleanThing({ kind: "portal", to: { x: 7, y: 4 }, map: "tavern" }), { kind: "portal", to: { x: 7, y: 4 }, map: "tavern" });
  assert.deepEqual(cleanThing({ kind: "portal", map: "bad id!" }), { kind: "portal" });
  // Only portals lead to maps.
  assert.deepEqual(cleanThing({ kind: "lever", map: "tavern" }), { kind: "lever" });
  assert.equal(cleanItem(exit("e", "tavern", 1, 1)).thing?.map, "tavern");
});

test("players never see where an exit leads", () => {
  const t = world();
  const seen = playerView(t, "p1").map.items!.find((i) => i.id === "toTavern")!;
  assert.deepEqual(seen.thing, { kind: "portal" });
});

test("the GM uses an exit: the whole party moves to the other map, together at the arrival tile", () => {
  const t = world();
  assert.equal(act(t, { type: "useThing", itemId: "toTavern" }), true);
  assert.equal(t.map.id, "tavern");
  assert.ok(t.tokens.barkeep, "the tavern's own tokens come onto the table");
  assert.equal(t.tokens.guard, undefined, "the square's guard stays behind");
  assert.ok(t.maps!.square.tokens.guard);
  const spots = [t.tokens.roland, t.tokens.angelica].map((x) => `${x.x},${x.y}`);
  assert.ok(spots.includes("3,2"), "one stands on the arrival tile");
  assert.equal(new Set(spots).size, 2, "the other beside them, not on top");
  assert.ok(t.log.some((l) => /went through Door toTavern to Tavern/.test(typeof l === "string" ? l : JSON.stringify(l))));
});

test("an exit refuses during combat, and to a map that was deleted", () => {
  const t = world();
  t.combat = { round: 1 } as TableState["combat"];
  assert.throws(() => act(t, { type: "useThing", itemId: "toTavern" }), /Finish the fight/);
  delete t.combat;
  delete t.maps!.gate;
  assert.throws(() => act(t, { type: "useThing", itemId: "toGate" }), /deleted/);
  assert.equal(t.map.id, "square");
});

test("a player beside an exit uses it only with Players use things on the map on", () => {
  const t = world();
  assert.throws(() => act(t, { type: "useThing", itemId: "toTavern" }, p1, ctx(false)), /can't use things/);
  assert.ok(nearbyFor(t, "p1").items.some((i) => i.id === "toTavern"));
  assert.throws(() => act(t, { type: "useThing", itemId: "toGate" }, p1, ctx(true)), /next to it/);
  assert.equal(act(t, { type: "useThing", itemId: "toTavern" }, p1, ctx(true)), true);
  assert.equal(t.map.id, "tavern");
  assert.ok(t.log.some((l) => /roland led the party/.test(typeof l === "string" ? l : JSON.stringify(l))));
});

test("a portal on the same map still moves only who steps through", () => {
  const t = world();
  t.map.items!.push({ id: "hop", kind: "pin", x: 1.5, y: 1.5, thing: { kind: "portal", to: { x: 7, y: 4 }, map: "square" } });
  assert.equal(act(t, { type: "useThing", itemId: "hop", tokenId: "roland" }), true);
  assert.equal(t.map.id, "square");
  assert.deepEqual([t.tokens.roland.x, t.tokens.roland.y], [7, 4]);
});

test("the world graph: exits (two-way merged), hidden exits, and maps that are left loose", () => {
  const g = worldGraph(world());
  const exits = g.links.filter((l) => l.kind === "exit");
  const tavern = exits.find((l) => [l.from, l.to].sort().join() === "square,tavern")!;
  assert.equal(tavern.twoWay, true);
  assert.equal(exits.filter((l) => [l.from, l.to].sort().join() === "square,tavern").length, 1);
  assert.equal(exits.find((l) => l.to === "cellar")?.hidden, true);
  assert.equal(g.nodes.find((n) => n.id === "square")?.current, true);
  const layout = worldLayout(g);
  assert.deepEqual(layout.loose, ["dream"]);
  assert.ok(layout.spots.square && layout.spots.road && !layout.spots.dream);
});

test("links to a deleted map are left out", () => {
  const t = world();
  delete t.maps!.road;
  assert.ok(!worldGraph(t).links.some((l) => l.to === "road"));
  assert.deepEqual(neighbours(t, "gate").out, []);
});

test("dungeon floors in one folder link in order; scenes link in running order", () => {
  const t = world();
  t.mapFolders = { mine: { name: "Old Mine" } };
  const level = (floor: number) => ({ floor, floors: 3, options: {}, style: "stone" }) as unknown as SavedMap["dungeon"];
  t.maps!.f1 = saved("f1", "Mine 1", { folder: "mine", dungeon: level(1) });
  t.maps!.f2 = saved("f2", "Mine 2", { folder: "mine", dungeon: level(2) });
  t.maps!.f3 = saved("f3", "Mine 3", { folder: "mine", dungeon: level(3) });
  t.scenes = [
    { id: "a", name: "Arrive", mapId: "square" },
    { id: "b", name: "Again", mapId: "square" },
    { id: "c", name: "Dream", mapId: "dream" },
    { id: "d", name: "Gone", mapId: "nowhere" },
  ];
  const g = worldGraph(t);
  const floors = g.links.filter((l) => l.kind === "floor").map((l) => `${l.from}>${l.to}`);
  assert.deepEqual(floors, ["f1>f2", "f2>f3"]);
  const scenes = g.links.filter((l) => l.kind === "scene");
  assert.deepEqual(scenes.map((l) => `${l.from}>${l.to}`), ["square>dream"]);
  assert.equal(scenes[0].label, "scene 2 → 3");
  const layout = worldLayout(g, t.mapFolders);
  assert.equal(layout.loose.length, 0, "the dream is tied in by its scene now");
  const mine = layout.regions.find((r) => r.id === "mine")!;
  assert.equal(mine.dungeon, true);
  assert.equal(mine.name, "Old Mine");
  // Floors read left to right.
  assert.ok(layout.spots.f1.x < layout.spots.f2.x && layout.spots.f2.x < layout.spots.f3.x);
});

test("steps from the party's map, and the layout is the same every time and doesn't overlap", () => {
  const t = world();
  const g = worldGraph(t);
  const steps = stepsFrom(g, "square");
  assert.equal(steps.get("tavern"), 1);
  assert.equal(steps.get("road"), 2);
  assert.equal(steps.get("cellar"), 2);
  assert.equal(steps.has("dream"), false);
  const a = worldLayout(g);
  assert.deepEqual(worldLayout(worldGraph(world())), a);
  const boxes = Object.values(a.spots);
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) assert.ok(Math.abs(boxes[i].x - boxes[j].x) >= CARD_W || Math.abs(boxes[i].y - boxes[j].y) > 100, "cards don't overlap");
  // The party's map comes first, at the left.
  assert.equal(Math.min(...boxes.map((b) => b.x)), a.spots.square.x);
});

test("neighbours lists where a map's exits go and which maps lead to it", () => {
  const t = world();
  const n = neighbours(t, "tavern");
  assert.deepEqual(n.out.map((o) => o.to.id).sort(), ["cellar", "square"]);
  assert.deepEqual(n.in.map((m) => m.id), ["square"]);
  assert.deepEqual(exitsOf(t.map).map((i) => i.id), ["toTavern", "toGate"]);
});

test("a table with no exits, folders or scenes looks the same: every map is loose and nothing is linked", () => {
  const t: TableState = { map: { id: "one", name: "One", width: 8, height: 8 }, tokens: {}, maps: { two: saved("two", "Two") }, log: [] };
  const g = worldGraph(t);
  assert.equal(g.links.length, 0);
  assert.deepEqual(worldLayout(g).loose, ["one", "two"]);
  assert.deepEqual(neighbours(t, "one").out, []);
});
