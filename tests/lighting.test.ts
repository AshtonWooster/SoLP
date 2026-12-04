// Darkness and lights, and remembered explored areas (shared/lighting.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyAction, type Actor, type EngineContext } from "../shared/engine.ts";
import { newGameSettings, PRESET_FREE, SWITCHES } from "../shared/gameSettings.ts";
import { cleanLight, decodeTiles, encodeTiles, hiddenNow, rememberSeen } from "../shared/lighting.ts";
import { cleanItem, playerView, visibleMap } from "../shared/maps.ts";
import { lightingOn, rememberExploredOn, type GameDoc, type TableState, type Token } from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const p1: Actor = { uid: "p1", role: "player", displayName: "P1" };
const ctx: EngineContext = { loadout: () => undefined };

function token(id: string, side: Token["side"], x: number, y: number, extra: Partial<Token> = {}): Token {
  return {
    id, name: id, side, x, y, color: "#fff",
    resources: { hp: 30, maxHp: 30, stagger: 20, maxStagger: 20, light: 3, maxLight: 3, sanity: 0, maxSanity: 15 },
    ...extra,
  };
}

/** Two rooms joined by a doorway: a wall down x = 6 with a gap at y = 2. Roland stands in the west room. */
function table(): TableState {
  return {
    map: {
      id: "crypt", name: "Crypt", width: 12, height: 6,
      walls: [
        { id: "w1", x1: 6, y1: 0, x2: 6, y2: 2 },
        { id: "w2", x1: 6, y1: 3, x2: 6, y2: 6 },
      ],
    },
    tokens: { roland: token("roland", "player", 1, 4, { ownerId: "p1" }), ghoul: token("ghoul", "enemy", 9, 4) },
    log: [],
  };
}

test("both settings are off unless the GM turns them on, and no preset changes them", () => {
  assert.equal(lightingOn({ settings: {} } as unknown as GameDoc), false);
  assert.equal(rememberExploredOn({ settings: {} } as unknown as GameDoc), false);
  const fresh = newGameSettings() as Record<string, unknown>;
  assert.notEqual(fresh.lighting, true);
  assert.notEqual(fresh.rememberExplored, true);
  for (const k of ["lighting", "rememberExplored"] as const) {
    assert.ok(PRESET_FREE.includes(k));
    assert.equal(SWITCHES.find((s) => s.key === k)?.defaultOn, false);
  }
});

test("tiles round-trip through the explored bitset", () => {
  const tiles = Array.from({ length: 77 }, (_, i) => i % 3 === 0 || i === 76);
  assert.deepEqual(decodeTiles(encodeTiles(tiles), 77), tiles);
  assert.equal(decodeTiles(undefined, 4), undefined);
  assert.ok(encodeTiles(new Array(3600).fill(true)).length < 700, "a 60×60 map stays small");
});

test("on a dark map with Lighting, players see only lit tiles and those beside their character", () => {
  const t = table();
  delete t.map.walls;
  t.map.dark = true;
  // Without the setting nothing changes.
  assert.equal(playerView(t, "p1").map.fog, undefined);
  const dark = playerView(t, "p1", { lighting: true });
  assert.ok(dark.map.fog, "the dark is fogged");
  assert.equal(dark.tokens.ghoul, undefined, "the ghoul in the dark isn't sent");
  assert.ok(dark.tokens.roland);
  const hidden = hiddenNow(t.map, Object.values(t.tokens), { lighting: true })!;
  const at = (x: number, y: number) => hidden[y * t.map.width + x];
  assert.equal(at(1, 4), false);
  assert.equal(at(2, 3), false, "one tile around the character");
  assert.equal(at(4, 4), true);
  // A brazier lights the ghoul's corner.
  t.map.items = [cleanItem({ kind: "pin", x: 9.5, y: 4.5, light: { radius: 2, color: "#ff8800" } } as never)];
  assert.ok(playerView(t, "p1", { lighting: true }).tokens.ghoul);
  // A lantern carried lights the way.
  t.map.items = [];
  applyAction(t, { type: "setTokenLight", tokenId: "roland", radius: 4 }, gm, ctx);
  const lit = hiddenNow(t.map, Object.values(t.tokens), { lighting: true })!;
  assert.equal(lit[4 * 12 + 4], false);
  assert.throws(() => applyAction(t, { type: "setTokenLight", tokenId: "roland", radius: 9 }, p1, ctx));
});

test("walls stop light", () => {
  const t = table();
  t.map.dark = true;
  t.map.items = [cleanItem({ kind: "pin", x: 3.5, y: 4.5, light: { radius: 8 } } as never)];
  const hidden = hiddenNow(t.map, Object.values(t.tokens), { lighting: true })!;
  assert.equal(hidden[4 * 12 + 5], false, "lit on this side");
  assert.equal(hidden[4 * 12 + 8], true, "dark past the wall");
});

test("with remembering on, explored tiles stay dimmed and tokens there are left out", () => {
  const t = table();
  const sight = { lineOfSight: true, remember: true };
  // Roland looks through the doorway, then the ghoul walks out of sight... and Roland steps away.
  t.tokens.roland.x = 5;
  t.tokens.roland.y = 2;
  assert.equal(rememberSeen(t.map, Object.values(t.tokens), sight), true);
  assert.equal(rememberSeen(t.map, Object.values(t.tokens), sight), false, "nothing new");
  t.tokens.roland.x = 1;
  t.tokens.roland.y = 4;
  const seen = playerView(t, "p1", sight);
  assert.ok(seen.map.dim?.length, "the east room is remembered");
  assert.equal(seen.tokens.ghoul, undefined, "the ghoul isn't shown in a remembered room");
  assert.equal("explored" in seen.map, false, "the bitset stays with the GM");
  // Without remembering, the same tiles are plain fog.
  assert.equal(playerView(t, "p1", { lineOfSight: true }).map.dim, undefined);
  // The GM can make the party forget, and resizing the map starts over.
  applyAction(t, { type: "setMapLight", mapId: "crypt", forget: true }, gm, ctx);
  assert.equal(t.map.explored, undefined);
  rememberSeen(t.map, Object.values(t.tokens), sight);
  applyAction(t, { type: "updateMap", mapId: "crypt", width: 14 }, gm, ctx);
  assert.equal(t.map.explored, undefined);
});

test("the GM's fog wins over what the party remembers", () => {
  const t = table();
  const sight = { lineOfSight: true, remember: true };
  t.tokens.roland.x = 5;
  t.tokens.roland.y = 2;
  rememberSeen(t.map, Object.values(t.tokens), sight);
  t.tokens.roland.x = 1;
  t.tokens.roland.y = 4;
  applyAction(t, { type: "drawFog", mapId: "crypt", x: 7, y: 0, w: 5, h: 6 }, gm, ctx);
  const seen = playerView(t, "p1", sight);
  assert.ok(!seen.map.dim?.some((r) => r.x >= 7), "nothing under the GM's fog is dimmed in");
});

test("lights on items are cleaned, and a map's explored tiles never reach players", () => {
  assert.deepEqual(cleanLight({ radius: 99, color: "#ffaa00" }), { radius: 20, color: "#ffaa00" });
  assert.equal(cleanLight({ radius: 0 }), undefined);
  assert.equal(cleanLight({ radius: 3, color: "red" })?.color, undefined);
  const t = table();
  t.map.explored = encodeTiles(new Array(72).fill(true));
  assert.equal("explored" in visibleMap(t.map), false);
  assert.equal("explored" in playerView(t, "p1").map, false);
});
