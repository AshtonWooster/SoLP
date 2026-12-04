// Areas, difficult terrain, hazards, and VFX and sounds on map items (shared/mapZones.ts).
// Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyAction, reachableTiles, type Actor, type EngineContext } from "../shared/engine.ts";
import { cleanItem, playerView } from "../shared/maps.ts";
import { cleanAreas, cleanSound, cleanZones, soundLevel, soundsHeard, stepCost } from "../shared/mapZones.ts";
import { walkSteps } from "../shared/sight.ts";
import { soundForPlayers } from "../shared/sound.ts";
import type { MapItem, TableState, Token } from "../shared/types.ts";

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
const table = (): TableState => ({
  map: { id: "cave", name: "Cave", width: 12, height: 8 },
  tokens: { roland: token("roland", "player", 1, 1, { ownerId: "p1" }) },
  log: [],
});

test("areas and zones are cleaned to whole tiles on the map, with names and capped damage", () => {
  const map = { width: 12, height: 8 };
  const areas = cleanAreas(map, [{ id: "a", name: "  Chapel ", x: 2.4, y: -3, w: 40, h: 2 }, null, { x: 1, y: 1, gen: true }]);
  assert.deepEqual(areas[0], { id: "a", name: "Chapel", x: 2, y: 0, w: 10, h: 2 });
  assert.equal(areas.length, 2);
  assert.equal(areas[1].name, "Area 2");
  assert.deepEqual({ ...areas[1], id: "" }, { id: "", name: "Area 2", x: 1, y: 1, w: 1, h: 1, gen: true });
  assert.match(areas[1].id, /^[A-Za-z0-9_-]+$/, "a missing id is made");
  const zones = cleanZones(map, [{ id: "z", kind: "hazard", name: "Lava", damage: 500, x: 3, y: 3, w: 2, h: 2 }, { kind: "swamp" }, { id: "d", kind: "difficult", damage: 4, x: 0, y: 0, w: 1, h: 1 }]);
  assert.deepEqual(zones, [
    { id: "z", kind: "hazard", x: 3, y: 3, w: 2, h: 2, name: "Lava", damage: 99 },
    { id: "d", kind: "difficult", x: 0, y: 0, w: 1, h: 1 },
  ]);
});

test("only the GM sets areas and zones; players never get areas, and see zones that aren't all under fog", () => {
  const t = table();
  assert.throws(() => applyAction(t, { type: "setAreas", mapId: "cave", areas: [{ id: "a", name: "Hall", x: 0, y: 0, w: 3, h: 3 }] }, p1, ctx));
  applyAction(t, { type: "setAreas", mapId: "cave", areas: [{ id: "a", name: "Hall", x: 0, y: 0, w: 3, h: 3 }] }, gm, ctx);
  applyAction(t, { type: "setZones", mapId: "cave", zones: [{ id: "open", kind: "difficult", x: 0, y: 0, w: 2, h: 2 }, { id: "fogged", kind: "hazard", x: 8, y: 4, w: 2, h: 2, damage: 3 }] }, gm, ctx);
  assert.equal(t.map.areas?.length, 1);
  applyAction(t, { type: "drawFog", mapId: "cave", x: 6, y: 0, w: 6, h: 8 }, gm, ctx);
  const seen = playerView(t, "p1");
  assert.equal("areas" in seen.map, false);
  assert.deepEqual(seen.map.zones?.map((z) => z.id), ["open"]);
  // Clearing them leaves the map as it was.
  applyAction(t, { type: "setAreas", mapId: "cave", areas: [] }, gm, ctx);
  applyAction(t, { type: "setZones", mapId: "cave", zones: [] }, gm, ctx);
  assert.equal("areas" in t.map, false);
  assert.equal("zones" in t.map, false);
});

test("difficult terrain costs 2 Movement a tile; a map without any counts moves as before", () => {
  const t = table();
  assert.equal(stepCost(t.map), undefined);
  const before = reachableTiles(t, t.tokens.roland, 2);
  t.map.zones = [{ id: "mud", kind: "difficult", x: 2, y: 0, w: 1, h: 8 }];
  const steps = walkSteps(t.map, t.tokens.roland, 6, () => false, stepCost(t.map));
  assert.equal(steps.get("2,1"), 2, "into the mud");
  assert.equal(steps.get("3,1"), 3, "through it and out");
  const after = reachableTiles(t, t.tokens.roland, 2);
  assert.ok(before.has("3,1") && !after.has("3,1"), "two Movement no longer crosses the mud");
  assert.ok(after.has("2,1"));
});

test("a player's character that ends a move in a hazard takes its damage, and it's logged", () => {
  const t = table();
  t.map.zones = [{ id: "lava", kind: "hazard", name: "Lava", damage: 4, x: 3, y: 1, w: 1, h: 1 }];
  applyAction(t, { type: "move", tokenId: "roland", x: 3, y: 1 }, p1, ctx);
  assert.equal(t.tokens.roland.resources.hp, 26);
  assert.match(t.log.at(-1)!, /roland takes 4 damage from Lava/);
  applyAction(t, { type: "move", tokenId: "roland", x: 4, y: 1 }, p1, ctx);
  assert.equal(t.tokens.roland.resources.hp, 26, "stepping off costs nothing");
  // Enemies aren't hurt by it (the GM moves them where they like).
  t.tokens.rat = token("rat", "enemy", 5, 5);
  applyAction(t, { type: "move", tokenId: "rat", x: 3, y: 1 }, gm, ctx);
  assert.equal(t.tokens.rat.resources.hp, 30);
});

test("items keep a VFX id and a sound loop; bad ones are dropped and empty ones clear", () => {
  const base: MapItem = { id: "fire", kind: "pin", x: 2, y: 2 };
  const on = cleanItem({ vfx: "flames-1", sound: { url: "https://example.com/fire.ogg", radius: 99, volume: 3 } }, base);
  assert.equal(on.vfx, "flames-1");
  assert.deepEqual(on.sound, { url: "https://example.com/fire.ogg", radius: 30, volume: 1 });
  const off = cleanItem({ vfx: "", sound: { url: "" } as never }, on);
  assert.equal("vfx" in off, false);
  assert.equal("sound" in off, false);
  assert.equal(cleanSound({ url: "javascript:alert(1)" }), undefined);
  assert.equal(cleanItem({ vfx: "../x" }, base).vfx, undefined);
});

test("a sound is louder closer and silent past its radius; hidden items make no sound", () => {
  const fall: MapItem = { id: "falls", kind: "pin", x: 5.5, y: 5.5, sound: { url: "https://e.com/w.ogg", radius: 4, volume: 0.8 } };
  assert.equal(soundLevel(fall, 5, 5), 0.8);
  assert.ok(soundLevel(fall, 7, 5) < 0.8 && soundLevel(fall, 7, 5) > 0);
  assert.equal(soundLevel(fall, 10, 5), 0);
  assert.deepEqual(soundsHeard({ items: [fall] }, [{ x: 10, y: 10 }, { x: 5, y: 5 }]), [{ id: "falls", url: "https://e.com/w.ogg", level: 0.8 }]);
  assert.deepEqual(soundsHeard({ items: [{ ...fall, hidden: true }] }, [{ x: 5, y: 5 }]), []);
});

test("phones without \"Play music on players' phones\" don't get map sounds", () => {
  const t = table();
  t.map.items = [{ id: "falls", kind: "pin", x: 1, y: 1, sound: { url: "https://e.com/w.ogg", radius: 4, volume: 0.8 } }];
  const deaf = structuredClone(t);
  soundForPlayers(deaf, false);
  assert.equal(deaf.map.items?.[0].sound, undefined);
  assert.ok(t.map.items[0].sound, "the table itself keeps it");
  const hear = structuredClone(t);
  soundForPlayers(hear, true);
  assert.ok(hear.map.items?.[0].sound);
});
