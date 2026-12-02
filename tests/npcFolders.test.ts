// GM character creation: "Shown to players" (the inverse of the old "Hidden from players"), no more
// Enemy/Ally/Neutral pick, and color-coded folders. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { NpcTemplate } from "../shared/character.ts";
import { DEFAULT_STAT_FORMULAS } from "../shared/formulas.ts";
import {
  addNpcFolder,
  cleanNpcFolders,
  editNpcFolder,
  groupNpcs,
  inFolder,
  MAX_NPC_FOLDERS,
  NPC_FOLDER_COLORS,
  removeNpcFolder,
} from "../shared/npcFolders.ts";
import { blankNpc, normalizeNpc, npcSpawnData } from "../shared/ruleset.ts";
import { isSecret, isShown, SHEET_PARTS, showPart } from "../shared/secrets.ts";

// ---- Shown to players ----

test("a character saved before shows players exactly what it did: shown is the opposite of hidden", () => {
  const old = { ...blankNpc(), secret: { hp: true, deck: false } };
  for (const p of SHEET_PARTS) assert.equal(isShown(old, p.key), !isSecret(old, p.key), p.key);
  assert.equal(isShown(old, "hp"), false, "hidden Health stays hidden");
  assert.equal(isShown(old, "deck"), true, "a Deck the GM chose to show stays shown");
  assert.equal(isShown(old, "resistances"), false, "untouched parts keep their default");
  assert.equal(isShown(old, "stagger"), true);
});

test("a new character shows players the same parts as before", () => {
  const t = blankNpc();
  assert.deepEqual(
    SHEET_PARTS.filter((p) => isShown(t, p.key)).map((p) => p.key),
    ["hp", "stagger", "light", "sanity", "justice", "effects"],
  );
});

test("ticking a part under Shown to players stores it as not secret, and unticking hides it", () => {
  let secret = showPart(undefined, "deck", true);
  assert.deepEqual(secret, { deck: false });
  assert.equal(isShown({ side: "enemy", secret }, "deck"), true);
  secret = showPart(secret, "hp", false);
  assert.deepEqual(secret, { deck: false, hp: true });
  assert.equal(isShown({ side: "enemy", secret }, "hp"), false);
  // A copy placed on the map starts with them.
  const spawn = npcSpawnData({ ...blankNpc(), secret }, DEFAULT_STAT_FORMULAS);
  assert.deepEqual(spawn.secret, { deck: false, hp: true });
});

test("players' own characters are always fully shown", () => {
  for (const p of SHEET_PARTS) assert.equal(isShown({ side: "player", secret: { [p.key]: true } }, p.key), true);
});

// ---- No more Enemy / Ally / Neutral ----

test("a new GM character is an enemy, and one made before keeps its side", () => {
  assert.equal(blankNpc().side, "enemy");
  assert.equal(normalizeNpc({ name: "Old ally", side: "ally" }).side, "ally");
  assert.equal(normalizeNpc({ name: "Old neutral", side: "neutral" }).side, "neutral");
  assert.equal(normalizeNpc({ name: "No side" }).side, "enemy");
});

test("the character editor no longer offers the Enemy / Ally / Neutral pick", () => {
  const src = readFileSync(new URL("../src/components/npc/NpcEditor.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /aria-label="Side"/);
  assert.doesNotMatch(src, /NPC_SIDES/);
  assert.match(src, /<legend>Shown to players<\/legend>/);
  assert.doesNotMatch(src, /Hidden from players/);
});

// ---- Folders ----

test("a game made before folders lists every character at the top level", () => {
  const folders = cleanNpcFolders(undefined);
  assert.deepEqual(folders, {});
  const list: [string, NpcTemplate][] = [["a", normalizeNpc({ name: "A" })], ["b", normalizeNpc({ name: "B", folder: "gone" })]];
  const g = groupNpcs(list, folders, ([, t]) => inFolder(t, folders));
  assert.deepEqual(g.folders, []);
  assert.deepEqual(g.loose.map(([id]) => id), ["a", "b"]);
});

test("the GM makes folders that take colors in turn, renames and recolors them", () => {
  let f = addNpcFolder({}, "smoke");
  assert.deepEqual(f.smoke, { name: "New folder", color: NPC_FOLDER_COLORS[0] });
  f = addNpcFolder(f, "fixers", "  District 23 Fixers  ");
  assert.deepEqual(f.fixers, { name: "District 23 Fixers", color: NPC_FOLDER_COLORS[1] });
  f = editNpcFolder(f, "smoke", { name: "Smoke War" });
  assert.equal(f.smoke.name, "Smoke War");
  f = editNpcFolder(f, "smoke", { name: "   " });
  assert.equal(f.smoke.name, "Smoke War", "a blank rename keeps the old name");
  f = editNpcFolder(f, "smoke", { color: "#ABCDEF" });
  assert.equal(f.smoke.color, "#abcdef");
  f = editNpcFolder(f, "smoke", { color: "red" });
  assert.equal(f.smoke.color, "#abcdef", "a bad color keeps the old one");
  assert.throws(() => addNpcFolder(f, "smoke"), /already exists/);
});

test("characters sort into their folders, folders sort by name, and empty folders are listed", () => {
  let f = addNpcFolder({}, "z", "Zwei");
  f = addNpcFolder(f, "a", "Allies");
  f = addNpcFolder(f, "e", "Empty");
  const list: [string, NpcTemplate][] = [
    ["roland", normalizeNpc({ name: "Roland", folder: "a" })],
    ["thug", normalizeNpc({ name: "Thug", folder: "z" })],
    ["rat", normalizeNpc({ name: "Rat" })],
    ["thug2", normalizeNpc({ name: "Thug 2", folder: "z" })],
  ];
  const g = groupNpcs(list, f, ([, t]) => inFolder(t, f));
  assert.deepEqual(g.folders.map((x) => [x.folder.name, x.items.map(([id]) => id)]), [
    ["Allies", ["roland"]],
    ["Empty", []],
    ["Zwei", ["thug", "thug2"]],
  ]);
  assert.deepEqual(g.loose.map(([id]) => id), ["rat"]);
});

test("deleting a folder keeps its characters, which go back to the top level", () => {
  let f = addNpcFolder({}, "smoke", "Smoke War");
  const thug = normalizeNpc({ name: "Thug", folder: "smoke" });
  assert.equal(inFolder(thug, f), "smoke");
  f = removeNpcFolder(f, "smoke");
  assert.deepEqual(f, {});
  assert.equal(inFolder(thug, f), undefined);
});

test("a game can have up to 100 folders", () => {
  let f = {};
  for (let i = 0; i < MAX_NPC_FOLDERS; i++) f = addNpcFolder(f, `f${i}`);
  assert.throws(() => addNpcFolder(f, "one-more"), /up to 100/);
});

test("saved folders are cleaned: bad ids, names and colors don't get through", () => {
  const f = cleanNpcFolders({ folders: { ok: { name: " Smoke ", color: "#D9534F" }, "bad id!": { name: "x", color: "#000000" }, blank: { name: "", color: "nope" }, junk: 3 } });
  assert.deepEqual(f, { ok: { name: "Smoke", color: "#d9534f" }, blank: { name: "New folder", color: NPC_FOLDER_COLORS[0] } });
});

test("a character keeps its folder when saved, and a placed copy doesn't carry it", () => {
  const t = normalizeNpc({ name: "Thug", folder: "smoke" });
  assert.equal(t.folder, "smoke");
  assert.equal(normalizeNpc({ name: "Thug", folder: 5 }).folder, undefined);
  assert.equal("folder" in npcSpawnData(t, DEFAULT_STAT_FORMULAS), false);
});
