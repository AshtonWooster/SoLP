// The game rail and phone tab bar (design/cohesion-audit): which places each role sees, which place a page
// belongs to, and where the game switcher sends you. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { gameNav, placeOfPath, PLACE_NAMES, samePlaceIn } from "../shared/gameNav.ts";

const keys = (groups: ReturnType<typeof gameNav>) => groups.map((g) => [g.label, g.places.map((p) => p.key)]);

test("a GM sees every place, grouped Play, Prep, Campaign, Game", () => {
  const nav = gameNav({ gameId: "g1", isGm: true, uid: "gm" });
  assert.deepEqual(keys(nav), [
    ["Play", ["overview", "run", "board", "remote"]],
    ["Prep", ["maps", "characters", "items", "equipment", "pages", "effects", "vfx"]],
    ["Campaign", ["library"]],
    ["Game", ["packages", "settings"]],
  ]);
  const flat = nav.flatMap((g) => g.places);
  assert.equal(flat.find((p) => p.key === "run")?.href, "/games/g1/gm");
  assert.equal(flat.find((p) => p.key === "characters")?.href, "/games/g1/npcs");
  assert.equal(flat.find((p) => p.key === "library")?.href, "/library/g1");
  // Full-screen views are marked so the rail can show they leave the shell.
  assert.deepEqual(flat.filter((p) => p.screen).map((p) => p.key), ["run", "board", "remote"]);
  // Every label comes from the one naming list.
  for (const p of flat) assert.equal(p.label, PLACE_NAMES[p.key]);
});

test("a player sees their table, character, items and effects, and the library only when the game opens it", () => {
  const closed = gameNav({ gameId: "g1", isGm: false, uid: "p1", hasCharacter: true });
  assert.deepEqual(keys(closed), [
    ["Play", ["overview", "play", "board"]],
    ["Prep", ["character", "items", "effects"]],
  ]);
  assert.equal(closed[1].places[0].href, "/games/g1/characters/p1");
  assert.equal(closed[1].places[0].label, "My character");
  const open = gameNav({ gameId: "g1", isGm: false, uid: "p1", playersReadLibrary: true, hasCharacter: false });
  assert.deepEqual(keys(open).at(-1), ["Campaign", ["library"]]);
  assert.equal(open[1].places[0].label, "Create my character");
  // No GM-only place ever reaches a player.
  const flat = open.flatMap((g) => g.places.map((p) => p.key));
  for (const k of ["run", "remote", "maps", "characters", "equipment", "pages", "vfx", "packages", "settings"]) assert.ok(!flat.includes(k as never), k);
});

test("placeOfPath marks the right place for every page", () => {
  const at = (p: string, uid?: string) => placeOfPath(p, "g1", uid);
  assert.equal(at("/games/g1"), "overview");
  assert.equal(at("/games/g1/"), "overview");
  assert.equal(at("/games/g1/gm"), "run");
  assert.equal(at("/games/g1/npcs"), "characters");
  assert.equal(at("/games/g1/enemies"), "characters");
  assert.equal(at("/games/g1/equipment"), "equipment");
  assert.equal(at("/games/g1/pages"), "pages");
  assert.equal(at("/library/g1"), "library");
  assert.equal(at("/library/g1/entry/x"), "library");
  assert.equal(at("/games/g1/characters/p1", "p1"), "character");
  assert.equal(at("/games/g1/characters/p2", "p1"), "overview");
  assert.equal(at("/games/g1/publish-character", "p1"), "character");
  // Other games and pages outside the rail mark nothing.
  assert.equal(at("/games/g10/items"), undefined);
  assert.equal(at("/library/g10"), undefined);
  assert.equal(at("/workshop"), undefined);
  assert.equal(at("/games/g1/unknown"), undefined);
});

test("the game switcher keeps you on the same page when the other game has it", () => {
  assert.equal(samePlaceIn("/games/a/items", "a", "b", true), "/games/b/items");
  assert.equal(samePlaceIn("/games/a/settings", "a", "b", true), "/games/b/settings");
  assert.equal(samePlaceIn("/library/a", "a", "b", false), "/library/b");
  // A GM page in a game you only play in opens that game's overview instead.
  assert.equal(samePlaceIn("/games/a/settings", "a", "b", false), "/games/b");
  assert.equal(samePlaceIn("/games/a/gm", "a", "b", false), "/games/b");
  // Your own sheet follows you; a page outside the rail opens the overview.
  assert.equal(samePlaceIn("/games/a/characters/p1", "a", "b", false, "p1"), "/games/b/characters/p1");
  assert.equal(samePlaceIn("/games/a/whatever", "a", "b", true), "/games/b");
});
