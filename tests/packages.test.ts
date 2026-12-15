// Packages (shared/packages.ts, shared/packageZip.ts, shared/packageTable.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyAction, type Actor } from "../shared/engine.ts";
import { cleanEffect } from "../shared/effects.ts";
import { newEncounter, newGroup } from "../shared/encounters.ts";
import { newEntry } from "../shared/library.ts";
import {
  buildPackage,
  findClashes,
  matchPackage,
  importPath,
  isAudioFileUrl,
  packageFiles,
  packageSummary,
  planImport,
  upgradePackage,
  type GameAssets,
  type ImportPlan,
  type SolpPackage,
} from "../shared/packages.ts";
import { packZip, unpackZip } from "../shared/packageZip.ts";
import { blankNpc, cleanTemplate, normalizeNpc } from "../shared/ruleset.ts";
import type { NpcTemplate, ItemTemplate } from "../shared/character.ts";
import type { SavedMap, TableState } from "../shared/types.ts";

const IMG = "https://firebasestorage.googleapis.com/v0/b/demo.appspot.com/o/games%2Fg1%2Fassets%2Fmaps%2Fbg.png?alt=media&token=x";

let n = 0;
const fresh = () => `new${++n}`;

/** A small game: an encounter with a character whose Passive is an effect, a scene on a map with music. */
function sourceGame(): GameAssets {
  const burn = cleanEffect({ name: "Burn", kind: "status", decay: "halve", rules: [] });
  const charge = cleanEffect({ name: "Charge", kind: "passive", rules: [] });
  const thug: NpcTemplate = normalizeNpc({ ...blankNpc(), name: "Thumb Soldato", passives: [{ id: "p1", name: "Charged", cost: 1, description: "", effectId: "eCharge" }] });
  const boss: NpcTemplate = normalizeNpc({ ...blankNpc(), name: "Capo" });
  const knife = cleanTemplate({ name: "Knife", kind: "item", description: "" })!;
  const enc = newEntry("encounter", { name: "Ambush", now: 1, encounter: { ...newEncounter(), mapId: "mWarehouse", groups: [{ ...newGroup("nThug", "Thumb Soldato"), effects: [{ defId: "eBurn", name: "Burn", count: 2 }] }] } });
  const folder = newEntry("folder", { name: "Act 1", now: 1 });
  const lore = { ...newEntry("doc", { name: "The Smoking Barrel", now: 1, body: "Smoke and jazz.", parent: "fAct1" }), visibility: "some" as const, sharedWith: ["ann"] };
  const warehouse: SavedMap = { id: "mWarehouse", name: "Warehouse", width: 12, height: 8, background: IMG, tokens: { t1: { id: "t1" } as never }, positions: { ann: { x: 1, y: 1 } } };
  return {
    effects: { eBurn: burn, eCharge: charge },
    npcs: { nThug: thug, nCapo: boss },
    items: { iKnife: knife },
    library: { lAmbush: enc, fAct1: folder, lBarrel: lore },
    maps: { mWarehouse: warehouse, mDen: { id: "mDen", name: "Den", width: 8, height: 6, tokens: {}, positions: {} } },
    scenes: { sArrive: { id: "sArrive", name: "Arrival", mapId: "mWarehouse", music: "plJazz", entryId: "lBarrel" } },
    playlists: { plJazz: { id: "plJazz", name: "Jazz", tracks: [{ id: "t", name: "Night", url: "https://example.com/a.mp3" }] } },
  };
}

/** Applies an import plan to a game's assets, as the client and host would. */
function applyTo(game: GameAssets, plan: ImportPlan): GameAssets {
  const out = structuredClone(game);
  for (const w of plan.writes) ((out[w.kind] ??= {}) as Record<string, unknown>)[w.id] = w.doc;
  for (const m of plan.table.maps ?? []) (out.maps ??= {})[m.id] = m;
  for (const s of plan.table.scenes ?? []) (out.scenes ??= {})[s.id] = s;
  for (const p of plan.table.playlists ?? []) (out.playlists ??= {})[p.id] = p;
  return out;
}

const opts = { newId: fresh, now: 5, by: "gm2" };

test("dependencies come along: an encounter brings its characters, their effects and its map; a scene its map, music and handout", () => {
  const g = sourceGame();
  const { pkg, added } = buildPackage(g, [{ kind: "library", id: "lAmbush" }], { name: "Ambush", now: 1 });
  assert.deepEqual(Object.keys(pkg.contents.npcs ?? {}), ["nThug"]);
  assert.deepEqual(Object.keys(pkg.contents.effects ?? {}).sort(), ["eBurn", "eCharge"]);
  assert.deepEqual(Object.keys(pkg.contents.maps ?? {}), ["mWarehouse"]);
  assert.equal(pkg.contents.items, undefined, "nothing unrelated");
  assert.equal(added.length, 4);
  // Maps travel without the tokens on them, and who stood where.
  assert.deepEqual(pkg.contents.maps!.mWarehouse.tokens, {});
  assert.deepEqual(pkg.contents.maps!.mWarehouse.positions, {});
  const scene = buildPackage(g, [{ kind: "scenes", id: "sArrive" }], { name: "Scene", now: 1 }).pkg;
  assert.equal(packageSummary(scene), "1 map, 2 library entries, 1 scene, 1 playlist", "the handout's folder comes too");
});

test("export then import into an empty game gives an identical copy, with new ids", () => {
  const g = sourceGame();
  const all = (assets: GameAssets) =>
    (["maps", "npcs", "items", "effects", "vfx", "library", "scenes", "playlists"] as const).flatMap((kind) => Object.keys(assets[kind] ?? {}).map((id) => ({ kind, id })));
  const { pkg } = buildPackage(g, all(g), { name: "Everything", now: 1 });
  const plan = planImport(pkg, {}, {}, opts);
  assert.equal(plan.counts.added, 12);
  const copy = applyTo({}, plan);
  for (const id of Object.values(plan.ids)) assert.match(id, /^new\d+$/);
  // Back to the original ids, the copy is the original (less what's left out on purpose).
  const back = Object.fromEntries(Object.entries(plan.ids).map(([o, nu]) => [nu, o]));
  const { pkg: again } = buildPackage(copy, all(copy), { name: "Everything", now: 1 });
  const normal = (p: SolpPackage) => {
    const c = JSON.parse(JSON.stringify(p.contents, (k, v) => (["updatedAt", "createdBy", "editedBy"].includes(k) ? undefined : typeof v === "string" && back[v] ? back[v] : v)));
    for (const kind of Object.keys(c)) c[kind] = Object.fromEntries(Object.entries(c[kind]).map(([id, d]) => [back[id] ?? id, d]));
    return c;
  };
  const expected = JSON.parse(JSON.stringify(pkg.contents, (k, v) => (["updatedAt", "createdBy", "editedBy"].includes(k) ? undefined : v)));
  // A handout shared with players by name is the GM's alone in a new game.
  expected.library.lBarrel.visibility = "gm";
  expected.library.lBarrel.sharedWith = [];
  assert.deepEqual(normal(again), expected);
});

test("importing the same package again reuses what the game has; real clashes are Keep both, Replace or Skip", () => {
  const g = sourceGame();
  const { pkg } = buildPackage(g, [{ kind: "library", id: "lAmbush" }], { name: "Ambush", now: 1 });
  const once = applyTo({}, planImport(pkg, {}, {}, opts));
  // The same things again: the character, its effects and the encounter are the game's already.
  const same = matchPackage(pkg, once);
  assert.deepEqual(same.reused.map((r) => r.kind).sort(), ["effects", "effects", "library", "npcs"]);
  assert.deepEqual(same.clashes.map((c) => c.kind), ["maps"], "maps go through the table, by name as before");
  const again = planImport(pkg, once, {}, opts);
  assert.equal(again.counts.reused, 4);
  const twice = applyTo(once, again);
  assert.equal(Object.keys(twice.npcs!).length, 1);
  assert.equal(Object.keys(twice.effects!).length, 2);
  assert.equal(Object.keys(twice.library!).length, 1, "the encounter, once");
  // A changed character by the same name is a real clash.
  const changed = structuredClone(pkg);
  changed.contents.npcs!.nThug.passives[0].cost = 3;
  const clashes = findClashes(changed, once);
  assert.deepEqual(clashes.map((c) => [c.kind, c.suggest]).sort(), [["library", "both"], ["maps", "both"], ["npcs", "both"]], "the encounter points at the changed character, so it differs too");
  // Keep both (the default): new ids again.
  const both = applyTo(once, planImport(changed, once, {}, opts));
  assert.equal(Object.keys(both.npcs!).length, 2);
  // Replace the character, skip the rest: the encounter still points at the one in the game.
  const thugId = clashes.find((c) => c.kind === "npcs")!.existingId;
  const choices = Object.fromEntries(clashes.map((c) => [c.id, c.kind === "npcs" ? "replace" : "skip"] as const));
  const plan = planImport(changed, once, choices, opts);
  assert.deepEqual(plan.counts, { added: 0, replaced: 1, skipped: 2, reused: 2 });
  assert.deepEqual(plan.writes.map((w) => [w.kind, w.id]), [["npcs", thugId]]);
});

test("library entries keep their folder, merging into one of the same name", () => {
  const g = sourceGame();
  const { pkg } = buildPackage(g, [{ kind: "library", id: "lBarrel" }], { name: "Lore", now: 1 });
  assert.ok(pkg.contents.library!.fAct1, "its folder came along");
  const dest: GameAssets = { library: { myAct1: newEntry("folder", { name: "act 1", now: 1 }) } };
  const plan = planImport(pkg, dest, {}, opts);
  const doc = plan.writes.find((w) => w.kind === "library")!;
  assert.equal(doc.doc.parent, "myAct1");
  assert.equal(plan.writes.filter((w) => w.kind === "library").length, 1, "no second Act 1 folder");
  assert.equal(doc.doc.createdBy, "gm2");
});

test("the host merges an import's maps, scenes and playlists into the table", () => {
  const g = sourceGame();
  const { pkg } = buildPackage(g, [{ kind: "scenes", id: "sArrive" }], { name: "Arrival", now: 1 });
  const plan = planImport(pkg, {}, {}, opts);
  const table: TableState = { map: { id: "m0", name: "Street", width: 10, height: 8 }, tokens: {}, log: [] };
  const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
  assert.throws(() => applyAction(table, { type: "importTableParts", parts: plan.table }, { ...gm, role: "player" }), /GM only/);
  applyAction(table, { type: "importTableParts", parts: plan.table, from: "Arrival" }, gm);
  const mapId = plan.ids.mWarehouse;
  assert.equal(table.maps![mapId].name, "Warehouse");
  assert.equal(table.maps![mapId].background, IMG);
  assert.equal(table.scenes![0].mapId, mapId, "the scene points at the new map");
  assert.equal(table.scenes![0].music, plan.ids.plJazz);
  assert.equal(table.sound!.playlists![0].name, "Jazz");
  assert.match(table.log.at(-1)!, /GM imported Arrival: 1 map, 1 scene, 1 playlist\./);
});

test("a .solp zip carries its images, and old export files still import", () => {
  const g = sourceGame();
  const { pkg } = buildPackage(g, [{ kind: "maps", id: "mWarehouse" }], { name: "Warehouse", now: 1 });
  assert.deepEqual(packageFiles(pkg), [IMG]);
  const png = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
  const zip = packZip(pkg, new Map([[IMG, { bytes: png, contentType: "image/png" }]]));
  const { pkg: opened, files } = unpackZip(zip);
  assert.equal(opened.contents.maps!.mWarehouse.background, "solp-file:files/1.png");
  assert.deepEqual([...files["files/1.png"].bytes], [...png]);
  assert.equal(files["files/1.png"].contentType, "image/png");
  // The item library's and Characters page's export files from before packages.
  const items = upgradePackage({ format: "solp-items", version: 1, game: "Old", items: [{ name: "Bandage", kind: "item" } as ItemTemplate] });
  assert.equal(packageSummary(items), "1 item");
  const chars = unpackZip(new TextEncoder().encode(JSON.stringify({ format: "solp-characters", version: 1, characters: [{ name: "Thug" }] }))).pkg;
  assert.equal(planImport(chars, {}, {}, opts).writes[0].doc.name, "Thug");
  assert.throws(() => upgradePackage({ format: "solp-package", version: 99, contents: {} }), /newer version/);
  assert.throws(() => unpackZip(new TextEncoder().encode("hello")), /isn't a SoLP package/);
});

const AUDIO = "https://firebasestorage.googleapis.com/v0/b/demo.appspot.com/o/games%2Fg1%2Flibrary%2Ftheme.mp3?alt=media&token=y";

test("audio stays a link: it isn't packed into a .solp, and an older package's audio files aren't uploaded", () => {
  assert.equal(isAudioFileUrl(AUDIO), true);
  assert.equal(isAudioFileUrl(IMG), false);
  assert.equal(isAudioFileUrl("https://example.com/a.mp3"), false, "only Storage files are packed at all");
  const g = sourceGame();
  g.library!.lTheme = newEntry("audio", { name: "Theme", url: AUDIO, now: 1 });
  const { pkg } = buildPackage(g, [{ kind: "library", id: "lTheme" }, { kind: "maps", id: "mWarehouse" }], { name: "Both", now: 1 });
  assert.deepEqual(packageFiles(pkg), [IMG], "the map's image is packed, the track isn't");
  assert.equal(importPath("g2", "files/1.mp3", "x"), undefined);
  assert.equal(importPath("g2", "files/2.pdf", "x"), "games/g2/library/imports/x.pdf");
  assert.equal(importPath("g2", "files/3.png", "x"), "games/g2/assets/imports/x.png");
});

test("an import leaves out library audio, images and PDFs whose file didn't come along, and audio that isn't a secure link", () => {
  const g = sourceGame();
  g.library = {
    lOld: newEntry("audio", { name: "Left out", url: "", now: 1 }),
    lHttp: newEntry("audio", { name: "Insecure", url: "http://example.com/a.mp3", now: 1 }),
    lLink: newEntry("audio", { name: "Rain", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", now: 1 }),
    lPic: newEntry("image", { name: "No picture", now: 1 }),
    lDoc: newEntry("doc", { name: "Notes", now: 1 }),
  };
  const { pkg } = buildPackage(g, Object.keys(g.library).map((id) => ({ kind: "library" as const, id })), { name: "Lib", now: 1 });
  const plan = planImport(pkg, {}, {}, opts);
  const names = plan.writes.filter((w) => w.kind === "library").map((w) => w.doc.name).sort();
  assert.deepEqual(names, ["Notes", "Rain"]);
});
