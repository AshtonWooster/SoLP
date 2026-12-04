// What the dungeon generator puts in a map (shared/dungeonStock.ts) and its saved recipe
// (shared/dungeonRecipe.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { generateDungeon } from "../shared/dungeon.ts";
import { cleanRecipe, dungeonContents, dungeonKey, encounterInRoom, GEN_SECRET_NOTICE, roomThemes, stockRooms, type DungeonRecipe } from "../shared/dungeonStock.ts";
import { applyAction, type Actor } from "../shared/engine.ts";
import { playerView } from "../shared/maps.ts";
import type { RollTable } from "../shared/randomTables.ts";
import { PICTURE_SIZES } from "../shared/dungeonRecipe.ts";
import { STARTER_PACK, starterUrl } from "../shared/starterPack.ts";
import type { TableState } from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
let n = 0;
const newId = () => `id${n++}`;
const recipe = (extra: Partial<DungeonRecipe> = {}): DungeonRecipe => ({ options: { ...generateDungeon({ seed: 7 }), seed: 7, width: 30, height: 20, rooms: 7, minRoom: 3, maxRoom: 7, corridor: 1, loops: 0.2 } as never, style: "stone", ...extra });

const loot: RollTable = {
  die: 4,
  rows: [{ id: "r1", from: 1, to: 4, weight: 1, text: "A sack of coins", ahn: 25 }],
} as RollTable;
const lookup = (id: string) => (id === "loot" ? { name: "Loot", table: loot } : undefined);

test("a recipe is cleaned: bad values dropped, numbers clamped, and nothing extra kept", () => {
  assert.equal(cleanRecipe(undefined), undefined);
  assert.equal(cleanRecipe({ style: "stone" }), undefined);
  const r = cleanRecipe({
    options: { seed: 3, layout: "cave" },
    style: "x".repeat(50),
    props: [{ url: "javascript:alert(1)", name: "bad" }, { url: "https://e.com/crate.png", name: "Crate", place: "wall" }],
    perRoom: 40,
    themes: [{ name: " Shrine ", tableId: "loot", props: [0, 5, "x"] }, { name: "", tableId: "../bad" }],
    secretDoors: 3,
    traps: 99,
    entrance: "yes",
    floors: 9,
    floor: 0,
    extra: "dropped",
  })!;
  assert.equal(r.style, "stone", "an unknown look falls back to stone");
  assert.equal(r.options.layout, "cave");
  assert.deepEqual(r.props, [{ url: "https://e.com/crate.png", name: "Crate", place: "wall" }]);
  assert.equal(r.perRoom, 8);
  assert.deepEqual(r.themes, [{ name: "Shrine", tableId: "loot", props: [0] }, { name: "Room" }]);
  assert.equal(r.secretDoors, 1);
  assert.equal(r.traps, 12);
  assert.equal(r.entrance, undefined);
  assert.equal(r.floors, 4);
  assert.equal(r.floor, 1);
  assert.equal("extra" in r, false);
  // A plain recipe keeps only what it needs.
  assert.deepEqual(Object.keys(cleanRecipe({ options: {}, style: "cave" })!).sort(), ["options", "style"]);
});

test("everything the generator adds is marked as generated, and the same seed makes the same map", () => {
  const d = generateDungeon({ seed: 7 });
  const r = recipe({ props: [{ url: "https://e.com/crate.png", name: "Crate", place: "any" }], perRoom: 2, traps: 3, secretDoors: 0.5, themes: [{ name: "Vault", tableId: "loot" }] });
  const a = dungeonContents(d, r, 7, { newId, lookup });
  assert.ok(a.items.length > d.rooms.length);
  assert.ok(a.items.every((i) => i.gen === true));
  assert.equal(a.items.filter((i) => i.name === "Trap").length, a.traps);
  assert.ok(a.items.filter((i) => i.name === "Trap").every((i) => i.hidden && i.thing?.kind === "trap"));
  const caches = a.items.filter((i) => i.name === "Cache");
  assert.ok(caches.length > 0 && caches.every((c) => c.hidden && c.thing?.kind === "search" && c.thing.ahn === 25));
  assert.ok(a.walls.filter((w) => w.secret).every((w) => w.door && w.notice === GEN_SECRET_NOTICE));
  assert.equal(a.walls.filter((w) => w.secret).length, a.secretDoors);
  const b = dungeonContents(d, r, 7, { newId, lookup });
  const strip = (c: typeof a) => c.items.map(({ id: _id, ...rest }) => rest);
  assert.deepEqual(strip(b), strip(a));
  assert.deepEqual(b.walls, a.walls);
});

test("walls, room numbers and the entrance are only added when asked", () => {
  const d = generateDungeon({ seed: 8 });
  const none = dungeonContents(d, recipe(), 8, { newId, walls: false, numbers: false });
  assert.deepEqual(none.items, []);
  assert.deepEqual(none.walls, []);
  assert.equal(none.reveal, undefined);
  assert.deepEqual(none.arrivals, []);
  const entry = dungeonContents(d, recipe({ entrance: true }), 8, { newId });
  assert.ok(entry.reveal && entry.arrivals.length > 0);
  const r0 = d.rooms[0];
  for (const a of entry.arrivals) assert.ok(a.x >= r0.x && a.y >= r0.y && a.x < r0.x + r0.w && a.y < r0.y + r0.h);
  assert.match(entry.stock[0].label, /entrance/i);
});

test("floors get stairs pins, and the encounter's room is noted", () => {
  const d = generateDungeon({ seed: 9 });
  const c = dungeonContents(d, recipe(), 9, { newId, stairsUp: "Up to floor 1", stairsDown: "Down to floor 3", encounter: { name: "Ghouls", room: 2 } });
  assert.equal(c.items.find((i) => i.name === "Stairs up")?.note, "Up to floor 1");
  assert.equal(c.items.find((i) => i.name === "Stairs down")?.note, "Down to floor 3");
  assert.match(c.items.find((i) => i.name?.startsWith("Room 3"))?.note ?? "", /Ghouls/);
  assert.match(dungeonKey("Crypt", c.stock, { traps: 2, secretDoors: 1, encounter: { name: "Ghouls", room: 2 } }), /Ghouls[\s\S]*2 hidden traps[\s\S]*1 door is secret/);
});

test("room types spread over the rooms from the seed, and the entrance keeps room 1", () => {
  const themes = [{ name: "Shrine" }, { name: "Barracks" }];
  assert.deepEqual(roomThemes(5, themes, 1), roomThemes(5, themes, 1));
  assert.ok(roomThemes(8, themes, 1).every((t) => t === 0 || t === 1));
  const d = generateDungeon({ seed: 4 });
  const stock = stockRooms(d, { themes, entrance: true }, 4);
  assert.match(stock[0].label, /entrance/i);
});

test("an encounter copied into a room stands, hidden, on the room's floor", () => {
  const d = generateDungeon({ seed: 6, minRoom: 4 });
  const room = d.rooms[1];
  const e = encounterInRoom({ name: "Rats", groups: [{ npcId: "rat", count: 3 }] } as never, "crypt", d, room);
  assert.equal(e.mapId, "crypt");
  const g = e.groups[0] as { hidden?: boolean; positions?: { x: number; y: number }[] };
  assert.equal(g.hidden, true);
  assert.equal(g.positions?.length, 3);
  for (const p of g.positions!) assert.ok(d.floor[p.y][p.x] && p.x >= room.x && p.x < room.x + room.w);
});

test("a map keeps its recipe for the GM, players never see it, and it can be changed or cleared", () => {
  const table: TableState = { map: { id: "main", name: "Main", width: 10, height: 10 }, tokens: {}, log: [] };
  applyAction(table, { type: "createMap", id: "crypt", name: "Crypt", width: 30, height: 20, dungeon: recipe({ traps: 2 }) }, gm, {} as never);
  assert.equal(table.maps?.crypt.dungeon?.traps, 2);
  applyAction(table, { type: "updateMap", mapId: "crypt", dungeon: recipe({ traps: 5 }) }, gm, {} as never);
  assert.equal(table.maps?.crypt.dungeon?.traps, 5);
  const seen = playerView({ ...table, map: { ...table.maps!.crypt, id: "crypt" } }, "p1");
  assert.equal("dungeon" in seen.map, false);
  applyAction(table, { type: "updateMap", mapId: "crypt", dungeon: null }, gm, {} as never);
  assert.equal(table.maps?.crypt.dungeon, undefined);
  // Old maps without a recipe load as before.
  applyAction(table, { type: "createMap", id: "plain", name: "Plain", width: 10, height: 10 }, gm, {} as never);
  assert.equal("dungeon" in table.maps!.plain, false);
});

test("the generated mark survives saving, and remaking keeps what the GM added by hand", () => {
  const table: TableState = { map: { id: "main", name: "Main", width: 30, height: 20 }, tokens: {}, log: [] };
  const d = generateDungeon({ seed: 3 });
  const made = dungeonContents(d, recipe(), 3, { newId });
  applyAction(table, { type: "setMapItems", mapId: "main", items: [...made.items, { id: "mine", kind: "pin", x: 1, y: 1, name: "My note" }] }, gm, {} as never);
  assert.ok(table.map.items!.filter((i) => i.id !== "mine").every((i) => i.gen === true));
  const handMade = table.map.items!.filter((i) => !i.gen);
  assert.deepEqual(handMade.map((i) => i.id), ["mine"]);
  const again = dungeonContents(generateDungeon({ seed: 4 }), recipe(), 4, { newId });
  applyAction(table, { type: "setMapItems", mapId: "main", items: [...handMade, ...again.items] }, gm, {} as never);
  assert.ok(table.map.items!.some((i) => i.id === "mine"));
});

test("the look is kept on the recipe: detail, picture size and each room type's floor", () => {
  const r = cleanRecipe({ options: {}, style: "marble", detail: 0.55, size: "small", themes: [{ name: "Library", floor: "wood" }, { name: "Pit", floor: "lava" }] })!;
  assert.equal(r.style, "marble");
  assert.equal(r.detail, 0.55);
  assert.equal(r.size, "small");
  assert.deepEqual(r.themes, [{ name: "Library", floor: "wood" }, { name: "Pit" }]);
  const plain = cleanRecipe({ options: {}, style: "glitter", detail: 0, size: "large" })!;
  assert.equal(plain.style, "stone");
  assert.equal("detail" in plain, false);
  assert.equal("size" in plain, false, "large is the default, so it isn't written");
  assert.ok(PICTURE_SIZES.small < PICTURE_SIZES.medium && PICTURE_SIZES.medium < PICTURE_SIZES.large);
});

test("every starter pack prop is a picture that ships with the site, and can be a recipe prop", () => {
  for (const p of STARTER_PACK) {
    const svg = readFileSync(new URL(`../public/starter/${p.file}`, import.meta.url), "utf8");
    assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="0 0 128 128">/, p.file);
    assert.doesNotMatch(svg, /<script|href=/i, `${p.file} is a plain picture`);
  }
  const url = starterUrl("http://localhost:5173", "crate.svg");
  assert.deepEqual(cleanRecipe({ options: {}, style: "stone", props: [{ url, name: "Crate", place: "corner" }] })!.props, [{ url, name: "Crate", place: "corner" }]);
});
