// The VFX Studio: Attack sets, outcome looks, new layer types, share codes, and where VFX play
// at the table (Weapons, items, Passives, E.G.O.). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Inventory, InventoryItem, Page } from "../shared/character.ts";
import { applyAction, type Actor, type EngineContext, type Loadout } from "../shared/engine.ts";
import { recordProc } from "../shared/combat.ts";
import { PRESET_EFFECTS } from "../shared/effects.ts";
import { blankCharacter, withWeaponRanges } from "../shared/ruleset.ts";
import { SWITCHES } from "../shared/gameSettings.ts";
import { DEFAULT_PREFS, prefsOf } from "../shared/prefs.ts";
import { studioOptions } from "../shared/vfxStudio.ts";
import type { ClashFx, FxDie, GameDoc, TableAction, TableState, Token } from "../shared/types.ts";
import {
  blankVfx,
  cleanVfx,
  dieProcVfx,
  isBoardLayer,
  isOffTokenLayer,
  LAYER_TYPES,
  MAX_DECALS,
  MAX_LAYERS,
  MAX_TEXT,
  newLayer,
  recolorVfx,
  VFX_TEMPLATES,
  type VfxDef,
} from "../shared/vfx.ts";
import {
  attackSetFor,
  bladeSet,
  cinematicFor,
  decodeVfx,
  encodeVfx,
  growScale,
  kindOf,
  stepPlays,
  variantDef,
  variantSummary,
  vfxWeight,
  VFX_CODE_PREFIX,
} from "../shared/vfxStudio.ts";

// ---- Saved VFX ----

test("every VFX saved before the Studio cleans to exactly itself", () => {
  for (const t of VFX_TEMPLATES) {
    const d = cleanVfx(t.make());
    assert.deepEqual(cleanVfx(d), d, t.name);
    assert.equal(d.kind, undefined, "no kind is added");
    assert.equal(d.variants, undefined);
  }
  const old = cleanVfx({ name: "Old", statuses: ["preset:burn"], layers: [{ type: "aura" }, { type: "travel" }] });
  assert.deepEqual(cleanVfx(JSON.parse(JSON.stringify(old))), old);
});

test("the new layer types clean their own fields and drop what they don't use", () => {
  for (const type of ["text", "area", "rain", "decal", "afterimage", "sound", "weather"] as const) {
    assert.ok(LAYER_TYPES.some((t) => t.value === type), type);
    const l = cleanVfx({ layers: [newLayer(type)] }).layers[0];
    assert.equal(l.type, type);
  }
  const text = cleanVfx({ layers: [{ type: "text", text: "x".repeat(99) }] }).layers[0];
  assert.equal(text.text!.length, MAX_TEXT);
  assert.ok(isBoardLayer({ type: "decal" }) && isBoardLayer({ type: "area" }) && isBoardLayer({ type: "text" }));
  assert.ok(!isBoardLayer({ type: "aura" }));
  assert.ok(isOffTokenLayer({ type: "sound" }) && isOffTokenLayer({ type: "weather" }));
  assert.ok(MAX_LAYERS >= 12 && MAX_DECALS <= 12);
});

test("kind, per-hit, variants, growth and the cinematic are kept and kept in range", () => {
  const d = cleanVfx({
    name: "Set",
    kind: "attack",
    perHit: true,
    grow: 99,
    layers: [{ type: "strike" }],
    variants: { blunt: { scale: 9, hue: 400, strike: "impact" }, block: { off: true }, nope: { hue: 3 } },
    cinematic: { seconds: 99, colors: ["#fff"], title: "T".repeat(200) },
  });
  assert.equal(d.kind, "attack");
  assert.equal(d.perHit, true);
  assert.equal(d.grow, 3);
  assert.deepEqual(Object.keys(d.variants!).sort(), ["block", "blunt"]);
  assert.equal(d.variants!.blunt!.scale, 4);
  assert.equal(d.variants!.blunt!.hue, 180);
  assert.equal(d.variants!.block!.off, true);
  assert.equal(d.cinematic!.seconds, 4);
  assert.ok((d.cinematic!.title ?? "").length <= 60);
  assert.equal(cleanVfx({ kind: "nonsense", layers: [] }).kind, undefined);
  assert.equal(cleanVfx({ grow: 1, layers: [] }).grow, undefined, "1× growth isn't saved");
});

test("a VFX's kind is read from its layers when it has none", () => {
  assert.equal(kindOf(blankVfx("x")), "status");
  assert.equal(kindOf({ layers: [newLayer("strike")] }), "attack");
  assert.equal(kindOf({ layers: [newLayer("weather")] }), "map");
  assert.equal(kindOf({ layers: [], cinematic: { seconds: 2 } as never }), "ego");
  assert.equal(kindOf({ layers: [newLayer("weather")], kind: "item" }), "item");
});

test("weight on phones: a few layers are light, a pile of particles is heavy", () => {
  assert.equal(vfxWeight({ layers: [newLayer("aura")] }).label, "Light");
  const heavy = Array.from({ length: 10 }, () => ({ ...newLayer("particles"), count: 48, trail: 2 }));
  assert.equal(vfxWeight({ layers: heavy }).label, "Heavy");
});

test("share codes round-trip and refuse broken ones", () => {
  const set = bladeSet();
  const code = encodeVfx(set);
  assert.ok(code.startsWith(VFX_CODE_PREFIX));
  const back = decodeVfx(code);
  assert.deepEqual(back.layers, set.layers);
  assert.deepEqual(back.variants, set.variants);
  assert.deepEqual(back.statuses, [], "linked statuses don't travel with it");
  assert.throws(() => decodeVfx("hello"));
  assert.throws(() => decodeVfx(code.slice(0, -6)));
});

// ---- Attack sets ----

test("an Attack set's variants change the base, take their own look, or turn off", () => {
  const set = bladeSet();
  assert.deepEqual(variantDef(set, "slash")!.layers, set.layers, "no variant: the base");
  const blunt = variantDef(set, "blunt")!;
  assert.equal(blunt.layers[0].strike, "impact");
  assert.equal(blunt.screen?.shake, 4);
  assert.equal(variantDef(set, "block")!.layers[0].type, "aura");
  assert.equal(variantDef({ ...set, variants: { evade: { off: true } } }, "evade"), null);
  assert.equal(variantSummary(set, "blunt").mode, "changed");
  assert.equal(variantSummary(set, "block").label, "Own look");
  assert.equal(variantSummary(set, "slash").label, "Base look");
});

test("recolor shifts every color's hue and leaves the original alone", () => {
  const set = bladeSet();
  const before = set.layers[0].color2;
  const red = recolorVfx(set, 120);
  assert.notEqual(red.layers[0].color2, before);
  assert.equal(set.layers[0].color2, before);
  assert.equal(recolorVfx(set, 0), set);
});

test("hits grow with damage up to the set's Grows with Damage", () => {
  assert.equal(growScale({}, 30), 1);
  assert.equal(growScale({ grow: 2 }, 0), 1);
  assert.equal(growScale({ grow: 2 }, 10), 1.5);
  assert.equal(growScale({ grow: 2 }, 99), 2);
});

const die = (kind: FxDie["kind"], power: number, extra: Partial<FxDie> = {}): FxDie => ({ kind, sides: 6, basePower: 0, power, ...extra });
const res = (hp: number) => ({ hp, maxHp: 30, stagger: 20, maxStagger: 20, light: 3, maxLight: 5, sanity: 0, maxSanity: 15 });

test("each landing die plays its Page's Attack set on the target, coming from the attacker", () => {
  const library: Record<string, VfxDef> = { set: bladeSet() };
  const pages: Record<string, Page> = { p1: { id: "p1", name: "Cut", kind: "basic", cost: 0, type: "melee", dice: [], effect: "", vfxIds: ["set"] } };
  const fx: ClashFx = {
    id: 7, a: "roland", b: "rat", pageA: "Cut", idA: "p1",
    before: { roland: { resources: res(30) }, rat: { resources: res(30) } },
    rounds: [
      { a: die("slash", 4), b: die("blunt", 2), result: "a", after: { roland: { resources: res(30) }, rat: { resources: res(10) } } },
      { a: die("block", 5), b: die("slash", 3), result: "a", after: { roland: { resources: res(30) }, rat: { resources: res(10), status: { staggered: true } } } },
    ],
  };
  const first = stepPlays(fx, 0, pages, library, undefined);
  assert.equal(first.length, 1);
  assert.equal(first[0].on, "rat");
  assert.equal(first[0].from, "roland");
  assert.equal(first[0].scale, growScale(library.set, 20));
  // Block plays on its owner; the Rat staggering plays the set's Staggered look first, else the game's.
  const second = stepPlays(fx, 1, pages, library, undefined);
  assert.equal(second.find((p) => p.key.includes(":d-"))!.on, "roland");
  assert.ok(second.some((p) => p.key.includes("o-stagger") && p.on === "rat"), "the set's own Staggered look");
  const noStagger = { set: { ...library.set, variants: { ...library.set.variants, stagger: undefined } } };
  assert.equal(stepPlays(fx, 1, pages, noStagger, { stagger: "boom" }).some((p) => p.key.includes("o-stagger")), false, "no 'boom' VFX in the library");
  const withBoom = stepPlays(fx, 1, pages, { ...noStagger, boom: { ...blankVfx("Boom"), layers: [newLayer("aura")] } }, { stagger: "boom" });
  assert.ok(withBoom.some((p) => p.key.includes("o-stagger") && p.on === "rat"), "the game's Staggered look");
  // A crit: the max roll.
  const crit: ClashFx = { ...fx, rounds: [{ a: die("slash", 6), result: "hit", after: fx.rounds[0].after }] };
  const outcomes = { crit: "boom" };
  const plays = stepPlays(crit, 0, pages, { ...library, boom: { ...blankVfx("Boom"), layers: [newLayer("aura")] } }, outcomes);
  assert.ok(plays.some((p) => p.key.includes("o-crit") && p.on === "rat"));
  // Without an Attack set (only an outcome) nothing but the outcome plays.
  assert.deepEqual(stepPlays(fx, 0, {}, library, undefined), []);
});

test("a Page with no VFX of its own uses its Weapon's set; the Page's own wins", () => {
  const library: Record<string, VfxDef> = { a: bladeSet("A"), b: bladeSet("B"), plain: { ...blankVfx("Plain"), layers: [newLayer("aura")] } };
  assert.equal(attackSetFor({ weaponVfx: "a" }, library)!.id, "a");
  assert.equal(attackSetFor({ vfxIds: ["b"], weaponVfx: "a" }, library)!.id, "b");
  assert.equal(attackSetFor({ vfxIds: ["plain"] }, library), undefined, "not per hit");
  assert.equal(attackSetFor({ vfxIds: ["gone"] }, library), undefined);
  const ego = cleanVfx({ name: "E", kind: "ego", layers: [newLayer("aura")], cinematic: { seconds: 2.6 } });
  assert.equal(cinematicFor({ vfxIds: ["e"] }, { e: ego })!.id, "e");
});

test("Weapons give their Pages their VFX", () => {
  const cut: Page = { id: "cut", name: "Cut", kind: "basic", cost: 0, type: "melee", dice: [], effect: "" };
  const c = { weapons: [{ id: "w", name: "Sword", pages: [cut], vfxId: "set" }] } as never;
  assert.equal(withWeaponRanges(c, [cut])[0].weaponVfx, "set");
  assert.equal(withWeaponRanges({ weapons: [{ id: "w", name: "Sword", pages: [cut] }] } as never, [cut])[0].weaponVfx, undefined);
});

test("Attack sets don't also play as a whole when the Page is used; others still do, recolored", () => {
  const set = bladeSet();
  const plain = { ...blankVfx("Plain"), layers: [{ ...newLayer("aura"), color: "#ff0000" }], play: "proc" as const, target: "them" as const };
  const byStatus = new Map([["map:set", [{ id: "set", def: set }]], ["map:plain", [{ id: "plain", def: plain }]]]);
  assert.equal(dieProcVfx([{ id: 1, tokenId: "roland", defId: "map:set", die: true, otherId: "rat" }], 0, byStatus).size, 0);
  const out = dieProcVfx([{ id: 2, tokenId: "roland", defId: "map:plain", die: true, otherId: "rat", hue: 120 }], 0, byStatus);
  const v = out.get("rat")![0];
  assert.equal(v.from, "roland");
  assert.notEqual(v.def.layers[0].color, "#ff0000");
  // Used on oneself (an item), a per-hit set still plays.
  assert.equal(dieProcVfx([{ id: 3, tokenId: "roland", defId: "map:set", die: true, self: true }], 0, byStatus).get("roland")!.length, 1);
});

// ---- At the table ----

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const p1: Actor = { uid: "p1", role: "player", displayName: "P1" };
const tok = (id: string, side: Token["side"], x: number, extra: Partial<Token> = {}): Token => ({
  id, name: id, side, x, y: 2, color: "#fff",
  resources: { hp: 10, maxHp: 30, stagger: 20, maxStagger: 20, light: 3, maxLight: 5, sanity: 0, maxSanity: 15 },
  ...extra,
});

function itemTable(items: InventoryItem[]) {
  const bite: Page = { id: "bite", name: "Bite", kind: "basic", cost: 0, type: "melee", dice: [{ id: "b1", kind: "pierce", counter: false, sides: 1, basePower: 0 }], effect: "" };
  const table: TableState = {
    map: { name: "m", width: 16, height: 10 },
    tokens: { roland: tok("roland", "player", 2, { ownerId: "p1", justice: 100 }), rat: tok("rat", "enemy", 3, { justice: -100, pages: [bite] }) },
    log: [],
  };
  const sheet = { ahn: 0, inventory: { slotCount: 9, items, trinket: null } as Inventory };
  const ctx: EngineContext = {
    loadout: (id) => (id === "roland" ? ({ pages: { bite }, deck: Array(12).fill("bite"), aux: [] } as Loadout) : undefined),
    effectDef: (id) => PRESET_EFFECTS[id],
    sheets: {
      players: () => ["p1"],
      sheet: (uid) => (uid === "p1" ? sheet : undefined),
      item: () => undefined,
      save: (_uid, change) => void (change.items && (sheet.inventory.items = change.items)),
    },
  };
  return { table, act: (a: TableAction, who: Actor = p1) => applyAction(table, a, who, ctx) };
}

test("using an item with a VFX plays it on the user in combat, and only in combat", () => {
  const item = (): InventoryItem => ({ id: "kit", name: "Flash", description: "", kind: "item", stacking: true, count: 3, maxStack: 5, usable: true, consumable: true, maxUses: 1, uses: 1, vfxId: "flash" });
  const s = itemTable([item()]);
  s.act({ type: "useItem", itemId: "kit" });
  assert.equal(s.table.combat, undefined);
  s.act({ type: "startCombat", tokenIds: ["roland", "rat"] }, gm);
  s.act({ type: "useItem", itemId: "kit" });
  const proc = s.table.combat!.procs!.at(-1)!;
  assert.equal(proc.defId, "map:flash");
  assert.equal(proc.tokenId, "roland");
  assert.equal(proc.self, true);
});

test("a proc can carry a Page's recolor", () => {
  const s = itemTable([]);
  s.act({ type: "startCombat", tokenIds: ["roland", "rat"] }, gm);
  recordProc(s.table.combat!, "roland", "map:x", { die: true, hue: 90 });
  assert.equal(s.table.combat!.procs!.at(-1)!.hue, 90);
});

test("E.G.O. cinematics and Marks on the map are each person's preference, on by default, and saved games' old fields are ignored", () => {
  for (const key of ["egoCinematics", "mapMarks"]) assert.equal(SWITCHES.some((x) => x.key === key), false, key);
  assert.equal(DEFAULT_PREFS.egoCinematics, true);
  assert.equal(DEFAULT_PREFS.mapMarks, true);
  const old = { settings: { egoCinematics: false, mapMarks: false, vfxOutcomes: { won: "w" } } } as unknown as GameDoc;
  assert.deepEqual(studioOptions(old, DEFAULT_PREFS, 0.5), { outcomes: { won: "w" }, cinematics: true, marks: true, sound: 0.5 });
  const quiet = prefsOf({ egoCinematics: false, mapMarks: false });
  const s = studioOptions({ settings: { egoCinematics: true, mapMarks: true } } as unknown as GameDoc, quiet);
  assert.equal(s.cinematics, false);
  assert.equal(s.marks, false);
});

test("a blank character still has no VFX on its gear", () => {
  const c = blankCharacter("p1", "Roland");
  assert.ok((c.weapons ?? []).every((w) => w.vfxId === undefined));
});

test("a map's weather is a VFX id the GM sets and clears; copies and imports keep it", async () => {
  const { updateMap, cleanWeather, cleanImportedMap } = await import("../shared/maps.ts");
  const table: TableState = { map: { id: "m1", name: "m", width: 8, height: 6 }, tokens: {}, log: [] };
  updateMap(table, { mapId: "m1", weather: "rainy" });
  assert.equal(table.map.weather, "rainy");
  updateMap(table, { mapId: "m1", weather: "not ok!" });
  assert.equal(table.map.weather, undefined);
  updateMap(table, { mapId: "m1", weather: "rainy" });
  updateMap(table, { mapId: "m1", weather: null });
  assert.equal(table.map.weather, undefined);
  assert.equal(cleanWeather(42), undefined);
  assert.equal(cleanImportedMap({ id: "x", name: "X", width: 5, height: 5, weather: "snow1" })!.weather, "snow1");
});

test("curves work on every layer but Motion and Sound; Rain's play on each drop, like particles", () => {
  const curves = { seconds: 1.5, opacity: [{ t: 0, v: 0 }, { t: 1, v: 1 }], scale: [{ t: 0, v: 0.5 }, { t: 1, v: 2 }] };
  for (const type of ["strike", "travel", "text", "area", "decal", "afterimage", "weather", "aura"] as const) {
    const l = cleanVfx({ layers: [{ ...newLayer(type), curves }] }).layers[0];
    assert.deepEqual(l.curves, curves, type);
  }
  const rain = cleanVfx({ layers: [{ ...newLayer("rain"), curves }] }).layers[0];
  assert.equal(rain.curves!.seconds, undefined, "over each drop's own fall");
  assert.deepEqual(rain.curves!.opacity, curves.opacity);
  assert.equal(cleanVfx({ layers: [{ ...newLayer("motion"), curves }] }).layers[0].curves, undefined);
  assert.equal(cleanVfx({ layers: [{ ...newLayer("sound"), curves }] }).layers[0].curves, undefined);
  // A map layer saved before keeps exactly what it had.
  const old = cleanVfx({ layers: [newLayer("strike"), newLayer("travel")] });
  assert.deepEqual(cleanVfx(old), old);
});

test("a die's own VFX plays as it lands, in place of its Page's Attack set look", async () => {
  const { cleanDie } = await import("../shared/pageLibrary.ts");
  const library: Record<string, VfxDef> = { set: bladeSet("Page set"), mine: bladeSet("Die set"), spark: { ...blankVfx("Spark"), layers: [newLayer("aura")] } };
  const pages: Record<string, Page> = { p1: { id: "p1", name: "Cut", kind: "basic", cost: 0, type: "melee", dice: [], effect: "", vfxIds: ["set"] } };
  const after = { roland: { resources: res(30) }, rat: { resources: res(10) } };
  const fx = (a: FxDie): ClashFx => ({ id: 9, a: "roland", b: "rat", pageA: "Cut", idA: "p1", before: { roland: { resources: res(30) }, rat: { resources: res(30) } }, rounds: [{ a, result: "hit", after }] });
  const keys = (a: FxDie) => stepPlays(fx(a), 0, pages, library, undefined).map((p) => p.key);
  // No die VFX: the Page's set.
  assert.ok(keys(die("slash", 4)).some((k) => k.includes(":d-set-slash:")));
  // A plain VFX on the die plays whole, on the target, instead of the set's look.
  const plain = stepPlays(fx(die("slash", 4, { vfx: "spark" })), 0, pages, library, undefined);
  assert.deepEqual(plain.map((p) => p.key), ["9:0:d-spark-slash:rat"]);
  assert.equal(plain[0].from, "roland");
  assert.equal(plain[0].def.name, "Spark");
  // An Attack set on the die plays its look for the die's kind.
  assert.ok(keys(die("blunt", 4, { vfx: "mine" })).some((k) => k.includes(":d-mine-blunt:")));
  // A die VFX deleted from the library falls back to the Page's set.
  assert.ok(keys(die("slash", 4, { vfx: "gone" })).some((k) => k.includes(":d-set-slash:")));
  // Even a Page with no VFX plays its die's.
  assert.equal(stepPlays(fx(die("slash", 4, { vfx: "spark" })), 0, {}, library, undefined).length, 1);
  // Saved dice: the field is kept when set, and old dice come back unchanged.
  const old = { id: "d1", kind: "slash", counter: false, sides: 6, basePower: 1 };
  assert.deepEqual(cleanDie(old), old);
  assert.equal(cleanDie({ ...old, vfxId: "spark" }).vfxId, "spark");
});
