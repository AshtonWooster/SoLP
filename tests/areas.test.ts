// The ruler, area templates and a Mass Attack's reach (shared/areas.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyAction, type Actor } from "../shared/engine.ts";
import { areaTiles, cleanArea, massAttackArea, MAX_AREAS, tilesBetween } from "../shared/areas.ts";
import { createMap, playerView } from "../shared/maps.ts";
import type { TableState, Token } from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const p1: Actor = { uid: "p1", role: "player", displayName: "P1" };
const map = { width: 10, height: 10 };

function token(id: string, side: Token["side"], x: number, y: number, extra: Partial<Token> = {}): Token {
  return { id, name: id, side, x, y, color: "#fff", resources: { hp: 30, maxHp: 30, stagger: 20, maxStagger: 20, light: 3, maxLight: 3, sanity: 0, maxSanity: 15 }, ...extra };
}
const table = (): TableState => ({ map: { id: "m", name: "M", ...map }, tokens: { a: token("a", "player", 1, 1, { ownerId: "p1" }) }, log: [] });

test("the ruler counts tiles the way movement and range do: a diagonal step is one tile", () => {
  assert.equal(tilesBetween({ x: 0, y: 0 }, { x: 3, y: 0 }), 3);
  assert.equal(tilesBetween({ x: 0, y: 0 }, { x: 3, y: 3 }), 3);
  assert.equal(tilesBetween({ x: 2, y: 5 }, { x: 0, y: 1 }), 4);
});

test("a burst covers every tile within its size, cut to the map", () => {
  assert.equal(areaTiles(map, { id: "b", shape: "burst", x: 5, y: 5, size: 1 }).size, 9);
  assert.equal(areaTiles(map, { id: "b", shape: "burst", x: 0, y: 0, size: 2 }).size, 9, "a corner keeps only what's on the map");
});

test("a line runs its length one tile wide; a cone fans out a quarter turn", () => {
  const line = areaTiles(map, { id: "l", shape: "line", x: 1, y: 1, size: 4, tx: 9, ty: 1 });
  assert.deepEqual([...line].sort(), ["2,1", "3,1", "4,1", "5,1"]);
  const diag = areaTiles(map, { id: "l", shape: "line", x: 0, y: 0, size: 3, tx: 5, ty: 5 });
  assert.deepEqual([...diag].sort(), ["1,1", "2,2", "3,3"]);
  const cone = areaTiles(map, { id: "c", shape: "cone", x: 0, y: 5, size: 2, tx: 5, ty: 5 });
  // Facing right from (0,5): (1,4) (1,5) (1,6) at one tile, and (2,3)…(2,7) at two.
  assert.deepEqual([...cone].sort(), ["1,4", "1,5", "1,6", "2,3", "2,4", "2,5", "2,6", "2,7"]);
  assert.ok(!cone.has("0,5"), "not its own point");
});

test("templates are cleaned: shape, size, colour and direction", () => {
  assert.throws(() => cleanArea(map, { shape: "blob", x: 1, y: 1 }), /burst, line or cone/);
  assert.throws(() => cleanArea(map, { shape: "line", x: 1, y: 1, tx: 1, ty: 1 }), /which way/);
  const a = cleanArea(map, { shape: "burst", x: 40, y: -3, size: 99, color: "javascript:", label: "  Fire  " });
  assert.deepEqual({ ...a, id: "" }, { id: "", shape: "burst", x: 9, y: 0, size: 30, label: "Fire" });
});

test("only the GM puts templates down; players see them; switching maps clears them", () => {
  const t = table();
  assert.throws(() => applyAction(t, { type: "placeArea", area: { shape: "burst", x: 1, y: 1 } }, p1), /GM only/);
  assert.equal(applyAction(t, { type: "placeArea", area: { shape: "burst", x: 1, y: 1, size: 2 } }, gm), true);
  assert.equal(playerView(t).areas?.length, 1);
  for (let i = 1; i < MAX_AREAS; i++) applyAction(t, { type: "placeArea", area: { shape: "burst", x: 1, y: 1 } }, gm);
  assert.throws(() => applyAction(t, { type: "placeArea", area: { shape: "burst", x: 1, y: 1 } }, gm), /at most/);
  assert.equal(applyAction(t, { type: "removeArea", areaId: t.areas![0].id }, gm), true);
  assert.equal(t.areas!.length, MAX_AREAS - 1);
  const other = createMap(t, { name: "Other", width: 5, height: 5 });
  applyAction(t, { type: "switchMap", mapId: other.id }, gm);
  assert.equal(t.areas, undefined);
  assert.equal(applyAction(t, { type: "removeArea" }, gm), false);
});

test("a Mass Attack being aimed shades the tiles it reaches; other Pages shade nothing", () => {
  const t = table();
  t.tokens.a.pages = [
    { id: "mass", name: "Sweep", type: "massSummation", cost: 2, dice: [] },
    { id: "melee", name: "Jab", type: "melee", cost: 1, dice: [] },
  ] as never;
  t.combat = { round: 1, order: [], turn: 0, phase: "actions", movementLeft: 0, pages: {}, decks: {}, slots: [], counters: {}, aim: { tokenId: "a", pageId: "mass", source: "hand", targets: [] } };
  const area = massAttackArea(t)!;
  assert.equal(area.range, 3);
  assert.ok(area.tiles.has("4,4") && !area.tiles.has("5,1"));
  t.combat.aim!.pageId = "melee";
  assert.equal(massAttackArea(t), undefined);
  delete t.combat.aim;
  assert.equal(massAttackArea(t), undefined);
});
