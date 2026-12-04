// Walls, doors, line of sight and walls that block movement (shared/walls.ts, shared/sight.ts).
// Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyAction, reachableTiles, type Actor } from "../shared/engine.ts";
import { fogMask, isFogged } from "../shared/fog.ts";
import { newGameSettings, SWITCHES } from "../shared/gameSettings.ts";
import { cleanImportedMap, createMap, playerView } from "../shared/maps.ts";
import { unseenMask, walkSteps } from "../shared/sight.ts";
import { lineOfSightOn, wallsBlockMovementOn, type GameDoc, type TableState, type Token } from "../shared/types.ts";
import { blocksMove, cleanWall, cleanWalls, MAX_WALLS, wallAt, wallPoint, wallsAlong, type Wall } from "../shared/walls.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const p1: Actor = { uid: "p1", role: "player", displayName: "P1" };

function token(id: string, side: Token["side"], x: number, y: number, extra: Partial<Token> = {}): Token {
  return {
    id, name: id, side, x, y, color: "#fff",
    resources: { hp: 30, maxHp: 30, stagger: 20, maxStagger: 20, light: 3, maxLight: 3, sanity: 0, maxSanity: 15 },
    ...extra,
  };
}

/** A 10×6 map split by a wall down x = 5 (top to bottom), with a door in it at y 2–3. */
function table(): TableState {
  return {
    map: {
      id: "keep",
      name: "Keep",
      width: 10,
      height: 6,
      walls: [
        { id: "w1", x1: 5, y1: 0, x2: 5, y2: 2 },
        { id: "door", x1: 5, y1: 2, x2: 5, y2: 3, door: true },
        { id: "w2", x1: 5, y1: 3, x2: 5, y2: 6 },
      ],
    },
    tokens: {
      roland: token("roland", "player", 1, 2, { ownerId: "p1" }),
      rat: token("rat", "enemy", 8, 2),
    },
    log: [],
  };
}
const act = (t: TableState, a: Parameters<typeof applyAction>[1], who: Actor = gm, walls = false) => applyAction(t, a, who, { loadout: () => undefined, wallsBlockMovement: () => walls });
const game = (settings: Record<string, unknown> = {}) => ({ settings }) as unknown as GameDoc;

test("both settings are off unless the GM turns them on, and new games start with them off", () => {
  assert.equal(lineOfSightOn(game()), false);
  assert.equal(wallsBlockMovementOn(game()), false);
  assert.equal(lineOfSightOn(game({ lineOfSight: true })), true);
  assert.equal(wallsBlockMovementOn(game({ wallsBlockMovement: true })), true);
  for (const key of ["lineOfSight", "wallsBlockMovement"] as const) {
    assert.equal(SWITCHES.find((s) => s.key === key)?.defaultOn, false);
    assert.equal((newGameSettings() as Record<string, unknown>)[key], false);
  }
});

test("a map without walls, or with line of sight off, shows players the same as before", () => {
  const t = table();
  assert.deepEqual(Object.keys(playerView(t).tokens).sort(), ["rat", "roland"]);
  delete t.map.walls;
  assert.deepEqual(Object.keys(playerView(t, undefined, { lineOfSight: true }).tokens).sort(), ["rat", "roland"]);
  assert.equal(playerView(t, undefined, { lineOfSight: true }).map.fog, undefined);
});

test("with line of sight on, a closed door hides the far room; opening it shows it", () => {
  const t = table();
  const seen = (view: TableState, x: number, y: number) => !isFogged(view.map, fogMask(view.map), x, y);
  let view = playerView(t, undefined, { lineOfSight: true });
  assert.deepEqual(Object.keys(view.tokens), ["roland"], "the rat behind the wall isn't sent");
  assert.equal(seen(view, 3, 4), true);
  assert.equal(seen(view, 8, 2), false);
  // The GM's own table is untouched.
  assert.equal(t.map.fog, undefined);

  assert.equal(act(t, { type: "setDoor", wallId: "door", open: true }), true);
  view = playerView(t, undefined, { lineOfSight: true });
  assert.deepEqual(Object.keys(view.tokens).sort(), ["rat", "roland"]);
  assert.equal(seen(view, 8, 2), true);
  assert.equal(act(t, { type: "setDoor", wallId: "door", open: true }), false, "already open");
  assert.throws(() => act(t, { type: "setDoor", wallId: "w1", open: true }), /door/);
  assert.throws(() => act(t, { type: "setDoor", wallId: "door", open: false }, p1), /GM only/);
});

test("line of sight adds to the GM's fog, and players get only the walls beside what they see", () => {
  const t = table();
  t.map.walls!.push({ id: "far", x1: 7, y1: 1, x2: 9, y2: 1 });
  act(t, { type: "drawFog", x: 0, y: 0, w: 2, h: 1 });
  const view = playerView(t, undefined, { lineOfSight: true });
  const mask = fogMask(view.map)!;
  assert.equal(mask[0], true, "the GM's fog stays");
  assert.equal(mask[2 * 10 + 8], true, "and what's out of sight is added");
  const ids = (view.map.walls ?? []).map((w) => w.id).sort();
  assert.deepEqual(ids, ["door", "w1", "w2"], "the far room's wall isn't sent");
});

test("see-through walls and open doors don't block sight; a viewer sees their own tile", () => {
  const map = { width: 6, height: 3, walls: [{ id: "glass", x1: 3, y1: 0, x2: 3, y2: 3, seeThrough: true as const }] };
  assert.equal(unseenMask(map, [{ x: 0, y: 1 }]), undefined, "nothing blocks sight");
  const solid = { width: 6, height: 3, walls: [{ id: "w", x1: 3, y1: 0, x2: 3, y2: 3 }] };
  const hidden = unseenMask(solid, [{ x: 0, y: 1 }])!;
  assert.equal(hidden[1 * 6 + 0], false);
  assert.equal(hidden[1 * 6 + 2], false);
  assert.equal(hidden[1 * 6 + 3], true);
  assert.equal(hidden[1 * 6 + 5], true);
  // With walls but nobody to see, everything is hidden.
  assert.ok(unseenMask(solid, [])!.every(Boolean));
});

test("a wall with a gap lets sight through the gap, and walls meeting at a corner leave none", () => {
  // An L of two walls meeting at (3,3): the tile beyond the corner, diagonally, stays hidden.
  const corner = { width: 6, height: 6, walls: [{ id: "a", x1: 3, y1: 0, x2: 3, y2: 3 }, { id: "b", x1: 3, y1: 3, x2: 6, y2: 3 }] };
  const hidden = unseenMask(corner, [{ x: 4, y: 4 }])!;
  assert.equal(hidden[1 * 6 + 4], true, "round the corner");
  assert.equal(hidden[4 * 6 + 1], false, "the open side");
});

test("the GM adds, removes and replaces walls; each is cleaned to the map", () => {
  const t = table();
  assert.equal(act(t, { type: "addWalls", walls: [{ x1: 0, y1: 0, x2: 12, y2: -3 }, { x1: 1, y1: 1, x2: 1, y2: 1 }] }), true);
  const added = t.map.walls!.at(-1)!;
  assert.deepEqual([added.x1, added.y1, added.x2, added.y2], [0, 0, 10, 0], "pulled onto the map");
  assert.equal(t.map.walls!.length, 4, "the wall with no length is dropped");
  assert.equal(act(t, { type: "addWalls", walls: [{ x1: 1, y1: 1, x2: 1, y2: 1 }] }), false);
  assert.equal(act(t, { type: "removeWalls", wallIds: [added.id, "nope"] }), true);
  assert.equal(act(t, { type: "removeWalls", wallIds: ["nope"] }), false);
  assert.equal(act(t, { type: "setWalls", walls: [] }), true);
  assert.equal(t.map.walls, undefined, "no walls is stored as none");
  assert.throws(() => act(t, { type: "addWalls", walls: [{ x1: 0, y1: 0, x2: 1, y2: 1 }] }, p1), /GM only/);
  assert.throws(() => act(t, { type: "addWalls", walls: Array.from({ length: MAX_WALLS + 1 }, () => ({ x1: 0, y1: 0, x2: 1, y2: 0 })) }), /at most/);
});

test("walls on a map that isn't on the table, copies and imports", () => {
  const t = table();
  const other = createMap(t, { name: "Cellar", width: 4, height: 4 });
  assert.equal(act(t, { type: "addWalls", mapId: other.id, walls: [{ x1: 0, y1: 2, x2: 4, y2: 2 }] }), true);
  assert.equal(t.maps![other.id].walls!.length, 1);
  const copy = createMap(t, { name: "Copy", width: 1, height: 1, copyFrom: "keep" });
  assert.equal(copy.walls!.length, 3, "a copy keeps the walls");
  const imported = cleanImportedMap({ id: "imp", name: "Imp", width: 3, height: 3, walls: [{ id: "x", x1: 0, y1: 0, x2: 2, y2: 2.333 }, "junk"] })!;
  assert.deepEqual(imported.walls, [{ id: "x", x1: 0, y1: 0, x2: 2, y2: 2.33 }]);
  // A smaller map pulls its walls in.
  act(t, { type: "updateMap", mapId: "keep", width: 4 });
  assert.ok(t.map.walls!.every((w) => w.x1 <= 4 && w.x2 <= 4));
});

test("cleaning: kinds, ids, and Universal VTT lines", () => {
  const map = { width: 10, height: 10 };
  assert.deepEqual(cleanWall(map, { id: "d", x1: 1, y1: 1, x2: 2, y2: 1, door: true, open: true, seeThrough: true }), { id: "d", x1: 1, y1: 1, x2: 2, y2: 1, door: true, open: true });
  assert.throws(() => cleanWall(map, { x1: "a", y1: 0, x2: 1, y2: 1 }));
  const m = { ...map, name: "M", walls: [{ id: "a", x1: 0, y1: 0, x2: 1, y2: 0 }, { id: "a", x1: 0, y1: 1, x2: 1, y2: 1 }] as Wall[] };
  cleanWalls(m);
  assert.notEqual(m.walls![0].id, m.walls![1].id, "duplicate ids are renamed");
  assert.equal(wallsAlong([{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 3 }]).length, 2);
  assert.deepEqual(wallPoint({ x: 2.4, y: 7.6 }, true, map), { x: 2, y: 8 });
  assert.deepEqual(wallPoint({ x: 2.444, y: 7.6 }, false, map), { x: 2.44, y: 7.6 });
  assert.equal(wallAt(m.walls, { x: 0.5, y: 0.1 })?.id, m.walls![0].id);
  assert.equal(wallAt(m.walls, { x: 5, y: 5 }), undefined);
});

test("with Walls block movement on, players walk around walls; the GM moves anything anywhere", () => {
  const t = table();
  // Off: straight through.
  assert.equal(act(t, { type: "move", tokenId: "roland", x: 7, y: 4 }, p1), true);
  act(t, { type: "move", tokenId: "roland", x: 1, y: 2 });
  assert.throws(() => act(t, { type: "move", tokenId: "roland", x: 7, y: 4 }, p1, true), /wall is in the way/);
  act(t, { type: "setDoor", wallId: "door", open: true });
  assert.equal(act(t, { type: "move", tokenId: "roland", x: 7, y: 4 }, p1, true), true, "through the open door");
  act(t, { type: "setDoor", wallId: "door", open: false });
  assert.equal(act(t, { type: "move", tokenId: "roland", x: 1, y: 1 }, gm, true), true, "the GM isn't stopped");
  assert.equal(blocksMove({ id: "g", x1: 0, y1: 0, x2: 1, y2: 0, seeThrough: true }), true, "windows stop movement");
});

test("in combat a move costs the steps around walls", () => {
  const t = table();
  t.map.walls = [{ id: "w", x1: 3, y1: 0, x2: 3, y2: 5 }];
  // Roland at (1,2), the wall at x = 3 from the top to y = 5; the way round is through row 5.
  const steps = walkSteps(t.map, t.tokens.roland, 20, blocksMove);
  assert.equal(steps.get("4,2"), 7, "down, round the end (not diagonally past it) and back up");
  assert.equal(steps.get("2,2"), 1);
  const reach = reachableTiles(t, t.tokens.roland, 3, { walls: true });
  assert.ok(!reach.has("4,2"));
  assert.ok(reachableTiles(t, t.tokens.roland, 3).has("4,2"), "off: straight lines as before");
});
