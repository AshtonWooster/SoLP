// Scenes (shared/scenes.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { encounterPlacement, newGroup } from "../shared/encounters.ts";
import { applyAction, type Actor, type EngineContext } from "../shared/engine.ts";
import { cleanScene, nextScene, scenePreview, sceneFromTable, type Scene } from "../shared/scenes.ts";
import { tableForPlayers } from "../shared/secrets.ts";
import type { SavedMap, SpawnData, TableAction, TableState, Token } from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const ann: Actor = { uid: "ann", role: "player", displayName: "Ann" };

const hero: Token = { id: "mira", name: "Mira", side: "player", ownerId: "ann", x: 1, y: 1, color: "#fff", resources: { hp: 30, maxHp: 30, stagger: 20, maxStagger: 20, light: 3, maxLight: 3, sanity: 0, maxSanity: 15 } };
const thug: SpawnData = {
  name: "Thug", color: "#a33", side: "enemy", maxHp: 12, maxStagger: 8, maxLight: 2, maxSanity: 10, justice: 0,
  resistances: { slash: 1, pierce: 1, blunt: 1 }, staggerResistances: { slash: 1, pierce: 1, blunt: 1 }, pages: [], deck: [],
};

function setup() {
  const table: TableState = {
    map: { id: "street", name: "Street", width: 10, height: 8 },
    maps: { bar: { id: "bar", name: "The bar", width: 8, height: 6, tokens: {}, positions: {} } as SavedMap },
    tokens: { mira: structuredClone(hero) },
    log: [],
    clocks: [{ id: "c1", name: "The Index finds you", segments: 6, filled: 2 }],
    sound: {
      volume: { music: 0.7, ambience: 0.5, effects: 0.8 },
      playlists: [
        { id: "calm", name: "Calm", tracks: [{ id: "t", name: "Jazz", url: "https://example.com/jazz.mp3", durationMs: 60_000 }], loop: true },
        { id: "rain", name: "Rain", tracks: [{ id: "r", name: "Rain", url: "https://example.com/rain.mp3" }], layer: "ambience" },
      ],
    },
  };
  const ctx: EngineContext = { now: () => 5000, loadout: () => undefined };
  const act = (a: TableAction, who: Actor = gm) => applyAction(table, a, who, ctx);
  return { table, act };
}

const bar: Scene = { id: "s1", name: "Arrival at the bar", mapId: "bar", fog: "cover", music: "calm", ambience: "rain", entryId: "e1", clocks: ["c1"] };

test("scenes are the GM's: saved clean, kept in order, never sent to players", () => {
  const s = setup();
  assert.throws(() => s.act({ type: "saveScene", scene: bar }, ann), /GM only/);
  s.act({ type: "saveScene", scene: bar });
  s.act({ type: "saveScene", scene: { id: "s2", name: "Ambush" } as Scene });
  s.act({ type: "saveScene", scene: { id: "s0", name: "Opening" } as Scene });
  s.act({ type: "moveScene", sceneId: "s0", to: 0 });
  assert.deepEqual(s.table.scenes!.map((x) => x.id), ["s0", "s1", "s2"]);
  assert.equal(nextScene(s.table)!.id, "s0");
  const players = tableForPlayers(s.table, { sound: true });
  assert.equal(players.scenes, undefined);
  assert.equal(players.sceneLast, undefined);
  const c = cleanScene({ name: "  x  ", mapId: "bad id!", fog: "purple", startCombat: true, clocks: ["ok", "no way"] });
  assert.deepEqual(c.name, "x");
  assert.equal(c.mapId, undefined);
  assert.equal(c.fog, undefined);
  assert.equal(c.startCombat, undefined, "combat needs an encounter");
  assert.deepEqual(c.clocks, ["ok"]);
});

test("playing a scene applies each part", () => {
  const s = setup();
  s.act({ type: "saveScene", scene: bar });
  s.act({ type: "playScene", sceneId: "s1", popup: { title: "The bar", text: "Smoke and low jazz." } });
  assert.equal(s.table.map.id, "bar");
  assert.ok(s.table.tokens.mira, "the players' characters came along");
  assert.equal(s.table.map.fog?.covered, true);
  assert.equal(s.table.sound!.music!.playlistId, "calm");
  assert.equal(s.table.sound!.ambience!.playlistId, "rain");
  assert.equal(s.table.clocks![0].shown, true);
  assert.equal(s.table.popups![0].title, "The bar");
  assert.equal(s.table.sceneAt, "s1");
  assert.deepEqual(s.table.sceneLast, { sceneId: "s1", name: "Arrival at the bar", at: 5000, canUndo: true });
});

test("missing parts are skipped with a warning", () => {
  const s = setup();
  delete s.table.maps!.bar;
  s.table.sound!.playlists = [];
  s.table.clocks = [];
  s.act({ type: "saveScene", scene: { ...bar, encounterId: "gone" } });
  // The preview says so first.
  const preview = scenePreview(s.table.scenes![0], s.table, () => undefined);
  assert.equal(preview.changes.join(" "), "Covers the map in fog.");
  assert.equal(preview.warnings.length, 6);
  s.act({ type: "playScene", sceneId: "s1" });
  assert.equal(s.table.map.id, "street");
  assert.equal(s.table.map.fog?.covered, true, "the parts still there are applied");
  assert.deepEqual(s.table.sceneLast!.warnings, [
    "Map: it was deleted, so the map stays as it is.",
    "Music: its playlist is gone or empty.",
    "Ambience: its playlist is gone or empty.",
    "Clocks: 1 was deleted.",
    "Popup: its library entry was deleted.",
    "Encounter: it was deleted.",
  ]);
});

test("playing is one step that can be undone, once", () => {
  const s = setup();
  s.act({ type: "saveScene", scene: bar });
  const before = structuredClone({ map: s.table.map, tokens: s.table.tokens, clocks: s.table.clocks, maps: s.table.maps });
  s.act({ type: "playScene", sceneId: "s1", popup: { title: "The bar", text: "Smoke." } });
  s.act({ type: "undoScene" });
  assert.deepEqual({ map: s.table.map, tokens: s.table.tokens, clocks: s.table.clocks, maps: s.table.maps }, before);
  assert.equal(s.table.sound!.music, undefined);
  assert.equal(s.table.popups, undefined);
  assert.equal(s.table.sceneAt, undefined);
  assert.match(s.table.log.at(-1)!, /GM undid the scene Arrival at the bar\./);
  assert.throws(() => s.act({ type: "undoScene" }), /nothing to undo/);
});

test("a scene can place an encounter and start combat; Save current as scene captures the table", () => {
  const s = setup();
  s.act({ type: "saveScene", scene: { id: "amb", name: "Ambush", encounterId: "enc", startCombat: true } });
  const { action } = encounterPlacement({ groups: [{ ...newGroup("thug", "Thug"), count: 2 }] }, { entryId: "enc", name: "Ambush", table: s.table, templates: { thug: { rank: 9, spawn: thug } }, party: [] });
  const { type: _t, ...encounter } = action;
  s.act({ type: "playScene", sceneId: "amb", encounter });
  assert.equal(s.table.combat!.order.length, 3);
  assert.equal(nextScene(s.table), undefined);
  // Undo takes the enemies away and ends the fight.
  s.act({ type: "undoScene" });
  assert.equal(s.table.combat, undefined);
  assert.deepEqual(Object.keys(s.table.tokens), ["mira"]);
  s.table.sound!.music = { tracks: s.table.sound!.playlists![0].tracks, order: [0], startedAt: 0, playlistId: "calm" };
  s.table.clocks![0].shown = true;
  const { id: _id, ...captured } = sceneFromTable(s.table, "Here and now");
  assert.deepEqual(captured, { name: "Here and now", mapId: "street", music: "calm", clocks: ["c1"] });
});
