// VFX for status effects (shared/vfx.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { DiceKind, Page } from "../shared/character.ts";
import { applyAction, type Actor, type EngineContext, type Loadout } from "../shared/engine.ts";
import { MAX_PROCS, recordProc } from "../shared/combat.ts";
import { tableForPlayers } from "../shared/secrets.ts";
import type { Effect, GameDoc, TableState, Token } from "../shared/types.ts";
import {
  blankVfx,
  cleanGlyph,
  cleanVfx,
  copyVfx,
  FULL_STACKS,
  gainedStatuses,
  linkStatus,
  lostStatuses,
  newProcs,
  PLAY_OPTIONS,
  vfxPlaying,
  MAX_LAYERS,
  MAX_PARTICLES,
  MAX_MOTION_SECONDS,
  MAX_SIZE,
  MAX_SPEED,
  clashTokens,
  cleanImageUrl,
  GAIN_MS,
  heldStill,
  loopSeconds,
  motionEndSeconds,
  motionRepeats,
  motionTiming,
  onceMs,
  MAX_VFX_PER_TOKEN,
  moveLayer,
  newLayer,
  particleCount,
  particleSpots,
  stackStrength,
  statusVfxOn,
  tokenVfx,
  VFX_TEMPLATES,
  vfxByStatus,
  type VfxDef,
  hasBoardLayers,
} from "../shared/vfx.ts";

const game = (settings?: GameDoc["settings"]): GameDoc => ({ name: "g", gmId: "gm", memberIds: ["gm"], members: {}, createdAt: 1, settings });
const fx = (defId: string, count: number, extra: Partial<Effect> = {}): Effect => ({ id: `${defId}-${count}`, name: defId, count, description: "", defId, ...extra });
const vfx = (name: string, statuses: string[], extra: Partial<VfxDef> = {}): VfxDef => ({ ...blankVfx(name), statuses, ...extra });

test("Status effect VFX always play (no longer a setting)", () => {
  assert.equal(statusVfxOn(undefined), true);
  assert.equal(statusVfxOn(game()), true);
  // A game saved with it off plays them too.
  assert.equal(statusVfxOn(game({ statusVfx: false } as never)), true);
});

test("a status effect with no VFX plays nothing", () => {
  const byStatus = vfxByStatus({ a: vfx("Flames", ["preset:burn"]) });
  assert.deepEqual(tokenVfx([fx("preset:poise", 3)], byStatus), []);
  assert.deepEqual(tokenVfx(undefined, byStatus), []);
  // Notes the GM tracks by hand aren't library effects.
  assert.deepEqual(tokenVfx([{ id: "n", name: "Burn", count: 2, description: "" }], byStatus), []);
  assert.deepEqual(tokenVfx([fx("preset:burn", 3)], new Map()), []);
});

test("a VFX plays on every status effect it's linked to, once per character, with the most stacks", () => {
  const byStatus = vfxByStatus({ fire: vfx("Flames", ["preset:burn", "own:scorch"]) });
  const list = tokenVfx([fx("preset:burn", 2), fx("own:scorch", 5)], byStatus);
  assert.equal(list.length, 1);
  assert.equal(list[0].id, "fire");
  assert.equal(list[0].stacks, 5);
});

test("stacks from different givers add up (Marks)", () => {
  const byStatus = vfxByStatus({ mark: vfx("Mark", ["own:mark"]) });
  const list = tokenVfx([fx("own:mark", 2, { sourceId: "a" }), fx("own:mark", 3, { sourceId: "b", id: "x" })], byStatus);
  assert.equal(list[0].stacks, 5);
});

test("a character plays at most a few VFX at once", () => {
  const lib = Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`v${i}`, vfx(`V${i}`, [`s${i}`])]));
  const list = tokenVfx(Array.from({ length: 6 }, (_, i) => fx(`s${i}`, 1)), vfxByStatus(lib));
  assert.equal(list.length, MAX_VFX_PER_TOKEN);
});

test("VFX with no layers play nothing", () => {
  const byStatus = vfxByStatus({ empty: vfx("Empty", ["preset:burn"], { layers: [] }) });
  assert.equal(byStatus.size, 0);
});

test("changing a VFX changes it everywhere it plays: status effects link to it by id", () => {
  let lib: Record<string, VfxDef> = { fire: vfx("Flames", ["preset:burn", "own:scorch"]) };
  lib = { fire: { ...lib.fire, layers: [newLayer("tint", "#0000ff")] } };
  const byStatus = vfxByStatus(lib);
  assert.equal(byStatus.get("preset:burn")![0].def.layers[0].type, "tint");
  assert.equal(byStatus.get("own:scorch")![0].def.layers[0].color, "#0000ff");
});

test("linking and unlinking status effects", () => {
  let d = vfx("Flames", []);
  d = linkStatus(d, "preset:burn", true);
  d = linkStatus(d, "preset:burn", true);
  assert.deepEqual(d.statuses, ["preset:burn"]);
  d = linkStatus(d, "own:scorch", true);
  d = linkStatus(d, "preset:burn", false);
  assert.deepEqual(d.statuses, ["own:scorch"]);
});

test("'When gained' VFX play for new Effects and added stacks, not for losing stacks", () => {
  assert.deepEqual(gainedStatuses([], [fx("preset:burn", 1)]), ["preset:burn"]);
  assert.deepEqual(gainedStatuses([fx("preset:burn", 1)], [fx("preset:burn", 3)]), ["preset:burn"]);
  assert.deepEqual(gainedStatuses([fx("preset:burn", 3)], [fx("preset:burn", 1)]), []);
  assert.deepEqual(gainedStatuses([fx("preset:burn", 3)], []), []);
  assert.deepEqual(gainedStatuses(undefined, undefined), []);
});

test("growing with stacks: weaker at 1 stack, full strength at FULL_STACKS, the same beyond", () => {
  const flat = vfx("Flat", []);
  assert.equal(stackStrength(flat, 1), 1);
  assert.equal(stackStrength(flat, 30), 1);
  const grow = { ...flat, scaleWithStacks: true };
  assert.equal(stackStrength(grow, 1), 0.4);
  assert.equal(stackStrength(grow, FULL_STACKS), 1);
  assert.equal(stackStrength(grow, 50), 1);
  assert.ok(stackStrength(grow, 5) > stackStrength(grow, 2));
  const p = { ...newLayer("particles"), count: 10 };
  assert.equal(particleCount(p, 1), 10);
  assert.equal(particleCount(p, 0.4), 4);
  assert.equal(particleCount({ ...p, count: 1 }, 0.4), 1);
});

test("particles are laid out the same every time, inside the token", () => {
  const p = { ...newLayer("particles"), id: "fixed", count: 12, color2: "#ffffff" };
  const a = particleSpots(p, 12);
  assert.deepEqual(a, particleSpots(p, 12));
  for (const s of a) {
    assert.ok(s.x >= 0 && s.x <= 1);
    assert.ok(s.delay >= 0 && s.delay < 1);
    assert.ok(s.scale >= 0.6 && s.scale <= 1.4);
  }
  assert.equal(a.filter((s) => s.alt).length, 6);
  assert.equal(particleSpots({ ...p, color2: undefined }, 4).filter((s) => s.alt).length, 0);
});

test("cleaning keeps a VFX small: known fields, numbers in range, limits on layers", () => {
  const raw = {
    name: "x".repeat(100),
    play: "sometimes",
    video: "data:video/mp4;base64,AAAA",
    statuses: ["a", "a", "", "b"],
    layers: [
      { type: "particles", color: "red", size: 99, speed: -1, opacity: 5, count: 500, shape: "glyph", glyph: "🔥🔥🔥🔥", flow: "sideways", junk: 1 },
      { type: "motion", motion: "shake" },
      { type: "motion", motion: "bob" },
      ...Array(10).fill({ type: "aura" }),
    ],
  };
  const d = cleanVfx(raw);
  assert.equal(d.name.length, 60);
  assert.equal(d.play, "loop");
  assert.ok(!("video" in d));
  assert.deepEqual(d.statuses, ["a", "b"]);
  assert.ok(d.layers.length <= MAX_LAYERS);
  assert.equal(d.layers.filter((l) => l.type === "motion").length, 1);
  const p = d.layers[0];
  assert.equal(p.color, "#ff8a3d");
  assert.equal(p.size, MAX_SIZE);
  assert.equal(p.speed, 0);
  assert.equal(p.opacity, 1);
  assert.equal(p.count, MAX_PARTICLES);
  assert.equal(p.flow, "rise");
  assert.equal(p.glyph, "🔥🔥");
  assert.ok(!("junk" in p));
  // Fields for other layer types aren't kept.
  assert.ok(!("motion" in p) && !("aura" in p));
  assert.equal(cleanVfx(null).layers.length, 0);
  assert.ok(JSON.stringify(cleanVfx(VFX_TEMPLATES[0].make())).length < 2000);
});

test("symbols keep a joined emoji whole", () => {
  assert.equal(cleanGlyph("❤️‍🔥 extra"), "❤️‍🔥");
  assert.equal(cleanGlyph(""), "✦");
  assert.equal(cleanGlyph("AB C"), "AB");
});

test("every ready-made look is valid and starts linked to nothing", () => {
  for (const t of VFX_TEMPLATES) {
    const d = t.make();
    assert.deepEqual(cleanVfx(d).layers.length, d.layers.length, t.name);
    assert.deepEqual(d.statuses, []);
    assert.equal(new Set(d.layers.map((l) => l.id)).size, d.layers.length, `${t.name}: layer ids are unique`);
  }
});

test("duplicating makes an unlinked copy with its own layer ids; moving layers changes drawing order", () => {
  const d = cleanVfx({ ...VFX_TEMPLATES[0].make(), statuses: ["preset:burn"] });
  const c = copyVfx(d);
  assert.equal(c.name, "Flames (copy)");
  assert.deepEqual(c.statuses, []);
  assert.ok(c.layers.every((l, i) => l.id !== d.layers[i].id && l.type === d.layers[i].type));
  const moved = moveLayer(d, d.layers[0].id, 1);
  assert.deepEqual(moved.layers.map((l) => l.type), [d.layers[1].type, d.layers[0].type]);
  assert.equal(moveLayer(d, d.layers[0].id, -1), d);
});

test("a VFX plays in one of five ways; anything else saved reads as 'the whole time'", () => {
  assert.deepEqual(PLAY_OPTIONS.map((p) => p.value), ["loop", "gain", "proc", "end", "clash"]);
  for (const play of ["gain", "proc", "end", "clash"] as const) assert.equal(cleanVfx({ ...vfx("x", []), play }).play, play);
  assert.equal(cleanVfx({ ...vfx("x", []), play: "sometimes" }).play, "loop");
});

test("several VFX on one status effect: looping ones play together, the others only on their moment", () => {
  const byStatus = vfxByStatus({
    flames: vfx("Flames", ["preset:burn"]),
    embers: vfx("Embers", ["preset:burn"]),
    flare: vfx("Flare", ["preset:burn"], { play: "proc" }),
    puff: vfx("Puff", ["preset:burn"], { play: "end" }),
    spark: vfx("Spark", ["preset:burn"], { play: "gain" }),
  });
  assert.deepEqual(tokenVfx([fx("preset:burn", 3)], byStatus).map((v) => v.id).sort(), ["embers", "flames"]);
  assert.deepEqual(vfxPlaying(["preset:burn"], byStatus, "proc").map((v) => v.id), ["flare"]);
  assert.deepEqual(vfxPlaying(["preset:burn"], byStatus, "end").map((v) => v.id), ["puff"]);
  assert.deepEqual(vfxPlaying(["preset:burn"], byStatus, "gain").map((v) => v.id), ["spark"]);
  assert.deepEqual(vfxPlaying(["preset:poise"], byStatus, "proc"), []);
});

test("'When it wears off' plays for Effects that came off, not ones that only lost stacks", () => {
  assert.deepEqual(lostStatuses([fx("preset:burn", 2)], []), ["preset:burn"]);
  assert.deepEqual(lostStatuses([fx("preset:burn", 2)], [fx("preset:burn", 1)]), []);
  assert.deepEqual(lostStatuses([], [fx("preset:burn", 1)]), []);
});

test("screens play only the Effects that went off since they last looked", () => {
  const procs = [
    { id: 1, tokenId: "a", defId: "preset:burn" },
    { id: 2, tokenId: "a", defId: "preset:poise" },
    { id: 3, tokenId: "b", defId: "preset:burn" },
  ];
  const fired = newProcs(procs, 1);
  assert.deepEqual([...fired.get("a")!], ["preset:poise"]);
  assert.deepEqual([...fired.get("b")!], ["preset:burn"]);
  assert.equal(newProcs(procs, 3).size, 0);
  assert.equal(newProcs(undefined, 0).size, 0);
});

// ---- Effects going off in combat ----

const gm: { uid: string; role: "gm"; displayName: string } = { uid: "gm", role: "gm", displayName: "GM" };
const p1: Actor = { uid: "p1", role: "player", displayName: "P1" };
const die = (kind: DiceKind, fp: number) => ({ id: `d${kind}${fp}`, kind, counter: false, sides: 1, basePower: fp - 1 });
const slash: Page = { id: "slash", name: "Slash", kind: "basic", cost: 0, type: "melee", dice: [die("slash", 5)], effect: "" };
const tok = (id: string, side: Token["side"], x: number, extra: Partial<Token> = {}): Token => ({
  id, name: id, side, x, y: 2, color: "#fff",
  resources: { hp: 30, maxHp: 30, stagger: 20, maxStagger: 20, light: 3, maxLight: 5, sanity: 0, maxSanity: 15 },
  ...extra,
});

function combat(roland: Partial<Token>, rat: Partial<Token> = {}) {
  const table: TableState = {
    map: { name: "m", width: 16, height: 10 },
    tokens: { roland: tok("roland", "player", 2, { ownerId: "p1", justice: 100, ...roland }), rat: tok("rat", "enemy", 3, { justice: -100, pages: [slash], ...rat }) },
    log: [],
  };
  const loadout: Loadout = { pages: { slash }, deck: Array(12).fill("slash"), aux: [], stats: { justice: 4 } } as Loadout;
  const ctx: EngineContext = { loadout: (id) => (id === "roland" ? loadout : undefined) };
  applyAction(table, { type: "startCombat", tokenIds: ["roland", "rat"] }, gm, ctx);
  return { table, endTurn: (who: Actor = gm) => applyAction(table, { type: "endTurn" }, who, ctx) };
}

test("a status Effect going off in combat is recorded for its 'When it goes off' VFX", () => {
  const s = combat({ effects: [fx("preset:burn", 5)] });
  assert.equal(s.table.combat!.procs, undefined, "nothing has gone off yet");
  s.endTurn(p1);
  assert.deepEqual(s.table.combat!.procs, [{ id: 1, tokenId: "roland", defId: "preset:burn" }]);
  assert.equal(s.table.combat!.procSeq, 1);
  s.endTurn(); // The Rat's turn: Roland's Burn doesn't go off.
  assert.equal(s.table.combat!.procs!.length, 1);
  s.endTurn(p1);
  assert.deepEqual(s.table.combat!.procs!.map((p) => p.id), [1, 2]);
});

test("only the latest Effects going off are kept", () => {
  const s = combat({});
  const c = s.table.combat!;
  for (let i = 0; i < MAX_PROCS + 4; i++) recordProc(c, "roland", "preset:burn");
  assert.equal(c.procs!.length, MAX_PROCS);
  assert.equal(c.procs!.at(-1)!.id, MAX_PROCS + 4);
  assert.equal(c.procs![0].id, 5);
});

test("players aren't told an Effect went off on a character whose Effects the GM keeps secret", () => {
  const s = combat({}, { effects: [fx("preset:burn", 5)], secret: { effects: true } } as Partial<Token>);
  s.endTurn(p1);
  s.endTurn();
  assert.ok(s.table.combat!.procs!.some((p) => p.tokenId === "rat"), "the GM's screen gets it");
  assert.ok(!tableForPlayers(s.table).combat!.procs!.some((p) => p.tokenId === "rat"));
});

// ---- Editor upgrades: wider ranges, image particles, motion duration, clash start, preview background ----

test("sliders reach their real minimums and go much higher, and old VFX keep their numbers", () => {
  const l = (extra: object) => cleanVfx({ layers: [{ type: "aura", ...extra }] }).layers[0];
  assert.equal(l({ size: 0 }).size, 0);
  assert.equal(l({ speed: 0 }).speed, 0);
  assert.equal(l({ opacity: 0 }).opacity, 0);
  assert.equal(l({ size: 8 }).size, 8);
  assert.equal(l({ speed: 9.5 }).speed, 9.5);
  assert.equal(l({ size: 1000, speed: 1000, opacity: 7 }).size, MAX_SIZE);
  assert.equal(l({ speed: 1000 }).speed, MAX_SPEED);
  assert.equal(l({ opacity: 7 }).opacity, 1);
  assert.ok(MAX_SIZE >= 10 && MAX_SPEED >= 10 && MAX_PARTICLES >= 48);
  assert.equal(cleanVfx({ layers: [{ type: "particles", count: 50 }] }).layers[0].count, 50);
  assert.equal(cleanVfx({ layers: [{ type: "particles", count: 0 }] }).layers[0].count, 1);
  // Everything saved under the old ranges reads back the same.
  for (const t of VFX_TEMPLATES) {
    const d = t.make();
    assert.deepEqual(
      cleanVfx(d).layers.map((x) => [x.size, x.speed, x.opacity, x.count]),
      d.layers.map((x) => [x.size, x.speed, x.opacity, x.count]),
      t.name,
    );
  }
});

test("speed 0 holds a layer still instead of dividing by zero", () => {
  const still = { type: "aura" as const, speed: 0 };
  assert.equal(heldStill(still), true);
  assert.equal(heldStill({ speed: 0.05 }), false);
  assert.ok(Number.isFinite(loopSeconds(still)) && loopSeconds(still) > 0);
  assert.ok(loopSeconds({ type: "aura", speed: 10 }) < loopSeconds({ type: "aura", speed: 1 }));
  // A still layer doesn't stretch how long a one-time VFX stays on.
  assert.equal(onceMs({ layers: [newLayer("aura"), { ...newLayer("tint"), speed: 0 }] }), GAIN_MS);
});

test("particles can show an uploaded image; without a usable link they fall back to dots", () => {
  const url = "https://firebasestorage.googleapis.com/v0/b/x/o/games%2Fg%2Fassets%2Fvfx%2Fa.webp?alt=media&token=t";
  const p = cleanVfx({ layers: [{ type: "particles", shape: "image", image: url, glyph: "x" }] }).layers[0];
  assert.equal(p.shape, "image");
  assert.equal(p.image, url);
  assert.ok(!("glyph" in p));
  for (const bad of [undefined, "", "http://x.test/a.png", "javascript:alert(1)", 'https://x.test/a.png") , url("https://evil', "https://x.test/a b.png", "https://x.test/" + "a".repeat(2001)]) {
    assert.equal(cleanImageUrl(bad), undefined, String(bad));
    const d = cleanVfx({ layers: [{ type: "particles", shape: "image", image: bad }] }).layers[0];
    assert.equal(d.shape, "dot");
    assert.ok(!("image" in d));
  }
  // Only image particles keep a picture.
  assert.ok(!("image" in cleanVfx({ layers: [{ type: "particles", shape: "star", image: url }] }).layers[0]));
  assert.ok(!("image" in cleanVfx({ layers: [{ type: "aura", image: url }] }).layers[0]));
});

test("motion can be set to move for a while, then hold still", () => {
  const m = (extra: object) => cleanVfx({ layers: [{ type: "motion", ...extra }] }).layers[0];
  assert.ok(!("duration" in m({})), "no duration: the whole time, as before");
  assert.ok(!("duration" in m({ duration: 0 })));
  assert.equal(m({ duration: 2.5 }).duration, 2.5);
  assert.equal(m({ duration: 999 }).duration, MAX_MOTION_SECONDS);
  assert.equal(m({ duration: 0.01 }).duration, 0.1);
  assert.ok(!("duration" in cleanVfx({ layers: [{ type: "aura", duration: 3 }] }).layers[0]));

  const shake = { ...newLayer("motion"), speed: 1 };
  // Without a duration: forever while on, a burst's worth when played once (as before).
  assert.equal(motionRepeats(shake, false), "infinite");
  assert.equal(motionRepeats(shake, true), Math.round(GAIN_MS / 1000 / loopSeconds(shake)));
  // With one: as many shakes as fit, whether looping or once.
  const timed = { ...shake, duration: 3.6 };
  assert.equal(motionRepeats(timed, false), Math.round(3.6 / loopSeconds(shake)));
  assert.equal(motionRepeats(timed, true), Math.round(3.6 / loopSeconds(shake)));
  assert.equal(motionRepeats({ ...shake, duration: 0.1 }, false), 1);
  // A one-time VFX stays on at least as long as its motion moves.
  assert.equal(onceMs({ layers: [newLayer("aura"), timed] }), 3600);
  assert.equal(onceMs({ layers: [newLayer("aura")] }), GAIN_MS);
});

test("a Motion layer's Duration is how long it moves, exactly", () => {
  const shake = { ...newLayer("motion"), speed: 1 };
  const loop = loopSeconds(shake);
  // No duration: the usual loop, forever or a burst's worth (as before).
  assert.deepEqual(motionTiming(shake, false), { seconds: loop, repeats: "infinite" });
  assert.deepEqual(motionTiming(shake, true), { seconds: loop, repeats: Math.round(GAIN_MS / 1000 / loop) });
  // Shorter than one loop: one quicker shake that lasts the duration, not a whole 0.9 s loop.
  for (const duration of [0.1, 0.4, 0.5]) {
    const t = motionTiming({ ...shake, duration }, false);
    assert.equal(t.repeats, 1);
    assert.equal(t.seconds, duration);
  }
  // Longer: the loops that fit best, ending right on time (4 s was four 0.9 s loops, 3.6 s).
  for (const duration of [1, 2.5, 4, 7.3, MAX_MOTION_SECONDS]) {
    for (const speed of [0.3, 1, 2.5]) {
      const t = motionTiming({ ...shake, speed, duration }, true);
      assert.equal(typeof t.repeats, "number");
      assert.ok(Math.abs(t.seconds * (t.repeats as number) - duration) < 0.01 * (t.repeats as number), `${duration}s at speed ${speed}`);
      // Each loop stays close to the speed's own pace (or is the whole duration, when that's shorter).
      const pace = loopSeconds({ ...shake, speed });
      if (duration < pace) assert.equal(t.seconds, duration);
      else assert.ok(t.seconds >= pace * 0.66 && t.seconds <= pace * 1.5, `${t.seconds}s per loop at speed ${speed}`);
    }
  }
  assert.equal(motionTiming({ ...shake, duration: 4 }, false).repeats, motionRepeats({ ...shake, duration: 4 }, false));
});

test("a Motion layer's end: its delay plus its duration", () => {
  const shake = newLayer("motion");
  assert.equal(motionEndSeconds({ layers: [newLayer("aura")] }), 0);
  assert.equal(motionEndSeconds({ layers: [shake] }), 0, "no duration: moves the whole time");
  assert.equal(motionEndSeconds({ layers: [{ ...shake, duration: 3 }] }), 3);
  assert.equal(motionEndSeconds({ layers: [{ ...shake, duration: 3, delay: 0.5 }] }), 3.5);
});

test("Shake and Bob move the token from its own centring, so a centred token stays centred", () => {
  const css = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");
  const vfxCss = css("../src/components/vfx/vfx.css");
  for (const kind of ["shake", "bob"]) {
    const frames = vfxCss.slice(vfxCss.indexOf(`@keyframes vfx-${kind} {`)).split(/\n}\n/)[0];
    const moves = frames.match(/translate:[^;]+;/g) ?? [];
    assert.ok(moves.length >= 2, kind);
    // Every step of the movement starts from the token's own offset (0 on the map's grid).
    for (const m of moves) assert.ok(m.includes("var(--vfx-x, 0px)") && m.includes("var(--vfx-y, 0px)"), `${kind}: ${m}`);
  }
  // Tokens centred with a translate say so in --vfx-x/--vfx-y, so the movement keeps it.
  assert.match(css("../src/components/vfx/studio/studio.css"), /\.studio-token \{[^}]*--vfx-x: -50%; --vfx-y: -50%; translate: var\(--vfx-x\) var\(--vfx-y\)/);
  assert.match(css("../src/styles.css"), /\.vfx-board-stage \.vfx-board-token \{[^}]*--vfx-x: -50%; --vfx-y: -50%; translate: var\(--vfx-x\) var\(--vfx-y\)/);
});

test("'When a clash starts' VFX play on everyone in the clash who has the status effect", () => {
  assert.deepEqual(clashTokens({ a: "roland", b: "rat" }), ["roland", "rat"]);
  assert.deepEqual(clashTokens({ a: "roland", b: "rat", targets: ["rat", "rat2"] }), ["roland", "rat", "rat2"]);
  assert.deepEqual(clashTokens({ a: "roland", b: "" }), ["roland"]);
  const byStatus = vfxByStatus({
    flash: vfx("Flash", ["preset:charge"], { play: "clash" }),
    hum: vfx("Hum", ["preset:charge"]),
  });
  // Only on its moment: not while the Effect is just on.
  assert.deepEqual(tokenVfx([fx("preset:charge", 2)], byStatus).map((v) => v.id), ["hum"]);
  const stacks = new Map([["preset:charge", 4]]);
  assert.deepEqual(vfxPlaying(stacks.keys(), byStatus, "clash", stacks).map((v) => [v.id, v.stacks]), [["flash", 4]]);
  assert.deepEqual(vfxPlaying([], byStatus, "clash"), []);
});

// ---- Keyframe curves (the editor's Advanced mode) ----
import {
  addKey,
  cleanCurves,
  CURVE_PROPS,
  curveFrames,
  curveSeconds,
  DEFAULT_CURVE_SECONDS,
  hasCurves,
  MAX_CURVE_KEYS,
  MAX_CURVE_SECONDS,
  moveKey,
  newCurve,
  sampleCurve,
} from "../shared/vfx.ts";

test("a VFX saved before curves existed cleans to exactly what it was", () => {
  for (const t of VFX_TEMPLATES) {
    const def = cleanVfx(t.make());
    for (const l of def.layers) assert.equal("curves" in l, false);
    assert.deepEqual(cleanVfx(JSON.parse(JSON.stringify(def))), def);
  }
});

test("curves are kept in order, in range, without repeats, and never on Motion layers", () => {
  const def = cleanVfx({
    ...blankVfx(),
    layers: [
      { ...newLayer("aura"), curves: { seconds: 99, opacity: [{ t: 1, v: 5 }, { t: 0, v: -1, ease: "hold" }, { t: 0, v: 0.5 }], rotate: [{ t: 0.5, v: 9999, ease: "nope" }], junk: [{ t: 0, v: 1 }] } },
      { ...newLayer("motion"), curves: { opacity: [{ t: 0, v: 0 }] } },
    ],
  });
  const [aura, motion] = def.layers;
  assert.deepEqual(aura.curves, {
    seconds: MAX_CURVE_SECONDS,
    opacity: [
      { t: 0, v: 0, ease: "hold" },
      { t: 1, v: 1 },
    ],
    rotate: [{ t: 0.5, v: 720 }],
  });
  assert.equal(motion.curves, undefined);
});

test("empty or broken curves are dropped, and a curve keeps at most MAX_CURVE_KEYS keys", () => {
  assert.equal(cleanCurves(undefined), undefined);
  assert.equal(cleanCurves({ seconds: 3 }), undefined);
  assert.equal(cleanCurves({ opacity: [] }), undefined);
  assert.equal(cleanCurves("x"), undefined);
  const many = Array.from({ length: 20 }, (_, i) => ({ t: i / 19, v: 1 }));
  assert.equal(cleanCurves({ scale: many })!.scale!.length, MAX_CURVE_KEYS);
  // Auto length (0) is left out, so it's worked out when played.
  assert.equal(cleanCurves({ scale: many, seconds: 0 })!.seconds, undefined);
  assert.equal(hasCurves({}), false);
  assert.equal(hasCurves({ curves: { x: newCurve("x") } }), true);
});

test("a new curve sits at the property's resting value", () => {
  for (const p of CURVE_PROPS) {
    const c = newCurve(p.value);
    assert.deepEqual(c.map((k) => k.v), [p.rest, p.rest]);
    assert.deepEqual(c.map((k) => k.t), [0, 1]);
  }
});

test("sampling a curve: flat outside its keys, eased between them, and held for 'hold'", () => {
  const lin = [{ t: 0.2, v: 0, ease: "linear" as const }, { t: 0.6, v: 10, ease: "linear" as const }, { t: 0.8, v: 20 }];
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);
  assert.equal(sampleCurve(lin, 0), 0);
  near(sampleCurve(lin, 0.4), 5);
  near(sampleCurve(lin, 0.7), 15);
  assert.equal(sampleCurve(lin, 1), 20);
  const smooth = [{ t: 0, v: 0 }, { t: 1, v: 1 }];
  near(sampleCurve(smooth, 0.5), 0.5);
  assert.ok(sampleCurve(smooth, 0.1) < 0.1, "smooth starts slow");
  assert.ok(sampleCurve([{ t: 0, v: 0, ease: "in" as const }, { t: 1, v: 1 }], 0.5) < 0.5);
  assert.ok(sampleCurve([{ t: 0, v: 0, ease: "out" as const }, { t: 1, v: 1 }], 0.5) > 0.5);
  const hold = [{ t: 0, v: 0, ease: "hold" as const }, { t: 0.5, v: 1 }];
  assert.equal(sampleCurve(hold, 0.49), 0);
  assert.equal(sampleCurve(hold, 0.5), 1);
  assert.equal(sampleCurve([{ t: 0.3, v: 7 }], 0.9), 7);
});

test("curve frames cover the whole pass, hit every key, and leave other properties at rest", () => {
  const frames = curveFrames({ opacity: [{ t: 0, v: 0, ease: "linear" }, { t: 0.333, v: 1 }], rotate: [{ t: 0, v: 0, ease: "hold" }, { t: 0.5, v: 90 }] });
  assert.equal(frames[0].offset, 0);
  assert.equal(frames.at(-1)!.offset, 1);
  for (let i = 1; i < frames.length; i++) assert.ok(frames[i].offset > frames[i - 1].offset);
  assert.ok(frames.some((f) => f.offset === 0.333));
  assert.equal(frames[0].opacity, 0);
  assert.equal(frames.at(-1)!.opacity, 1);
  // The hold: still 0° just before the key, 90° at it.
  const before = frames.find((f) => f.offset === 0.499)!;
  const at = frames.find((f) => f.offset === 0.5)!;
  assert.match(before.transform, /rotate\(0deg\)/);
  assert.match(at.transform, /rotate\(90deg\)/);
  assert.match(at.transform, /translate\(0%, 0%\).*scale\(1\)/);
  // No brightness curve: no filter, so a particle keeps its own blur or glow.
  assert.equal(at.filter, undefined);
  // "Up" is up on screen: a positive y moves the layer up.
  assert.match(curveFrames({ y: [{ t: 0, v: 50 }] })[0].transform, /translate\(0%, -50%\)/);
});

test("how long a pass of curves takes", () => {
  assert.equal(curveSeconds({ curves: { seconds: 4, x: newCurve("x") } }, false, 1600), 4);
  assert.equal(curveSeconds({ curves: { x: newCurve("x") } }, false, 1600), DEFAULT_CURVE_SECONDS);
  assert.equal(curveSeconds({ curves: { x: newCurve("x") } }, true, 1600), 1.6);
  // A one-time VFX plays until its longest timed curves finish.
  const def = cleanVfx({ ...blankVfx(), play: "gain", layers: [{ ...newLayer("aura"), curves: { seconds: 5, opacity: newCurve("opacity") } }] });
  assert.equal(onceMs(def), 5000);
});

test("adding and dragging keys keeps them in order and in range", () => {
  let keys = newCurve("opacity");
  keys = addKey(keys, { t: 0.5, v: 0.2 });
  assert.deepEqual(keys.map((k) => k.t), [0, 0.5, 1]);
  assert.equal(addKey(keys, { t: 0.5, v: 1 }), keys, "no two keys at one time");
  let full = keys;
  for (let i = 1; i < 20; i++) full = addKey(full, { t: i / 20, v: 0 });
  assert.equal(full.length, MAX_CURVE_KEYS);
  // Dragged past a neighbour, a key stops just short of it; values stay in range.
  const moved = moveKey(keys, 1, 2, 5, "opacity");
  assert.deepEqual(moved[1], { t: 0.99, v: 1 });
  assert.deepEqual(moveKey(keys, 0, 0.7, -3, "opacity")[0], { t: 0.49, v: 0 });
  assert.equal(moveKey(newCurve("rotate"), 0, 0, 33, "rotate")[0].v, 35);
});

// ---- Particle curves: each particle over its own life ----
import { particleJitter, particleLife } from "../shared/vfx.ts";

test("particle curves keep a spread per point and no length (each particle's life sets it)", () => {
  const def = cleanVfx({
    ...blankVfx(),
    layers: [{ ...newLayer("particles"), curves: { seconds: 4, scale: [{ t: 0, v: 1, spread: 0.5 }, { t: 1, v: 0, spread: -2 }], rotate: [{ t: 0, v: 0, spread: 99999 }] } }],
  });
  assert.deepEqual(def.layers[0].curves, {
    scale: [{ t: 0, v: 1, spread: 0.5 }, { t: 1, v: 0 }],
    rotate: [{ t: 0, v: 0, spread: 1440 }],
  });
  // A one-time VFX doesn't wait on a particle layer's (ignored) length.
  const once = cleanVfx({ ...blankVfx(), play: "gain", layers: [{ ...newLayer("particles"), curves: { seconds: 9, opacity: newCurve("opacity") } }] });
  assert.equal(onceMs(once), GAIN_MS);
});

test("a particle's life matches how it's drawn, so its curves start at its birth", () => {
  const layer = { ...newLayer("particles"), speed: 2 };
  const dur = loopSeconds(layer);
  const spot = { delay: 0.5, scale: 1 };
  assert.deepEqual(particleLife(layer, spot, false), { seconds: Math.round(dur * 1.1 * 1000) / 1000, delay: -0.5 * dur });
  assert.deepEqual(particleLife(layer, spot, true), { seconds: Math.round(dur * 1.1 * 1000) / 1000, delay: 0.5 * dur * 0.25 });
});

test("each particle strays within the spread by its own, steady amount", () => {
  const layer = newLayer("particles");
  const a = particleJitter(layer, 0);
  assert.deepEqual(particleJitter(layer, 0), a, "the same every time it's drawn");
  assert.notDeepEqual(particleJitter(layer, 1), a, "particles differ");
  for (const v of Object.values(a)) assert.ok(v >= -1 && v <= 1);
  const curves = { scale: [{ t: 0, v: 1, spread: 0.5 }, { t: 1, v: 1, spread: 0.5 }] };
  assert.match(curveFrames(curves, { jitter: { scale: 1 } })[0].transform, /scale\(1\.5\)/);
  assert.match(curveFrames(curves, { jitter: { scale: -1 } })[0].transform, /scale\(0\.5\)/);
  assert.match(curveFrames(curves)[0].transform, /scale\(1\)/);
  // Spread never pushes a value out of range.
  assert.equal(curveFrames({ opacity: [{ t: 0, v: 0.9, spread: 0.5 }] }, { jitter: { opacity: 1 } })[0].opacity, 1);
});

test("particle frames move in shares of the token and keep the particle's own filter", () => {
  const f = curveFrames({ x: [{ t: 0, v: 30 }], brightness: [{ t: 0, v: 2 }] }, { move: "cqmin", baseFilter: "blur(2px)" })[0];
  assert.match(f.transform, /translate\(30cqmin, 0cqmin\)/);
  assert.equal(f.filter, "brightness(2) blur(2px)");
  assert.equal(curveFrames({ brightness: [{ t: 0, v: 2 }] }, { baseFilter: "none" })[0].filter, "brightness(2)");
});

// ---- Color over life, emitter, trails, layer timing, screen shake and flash, copy/paste and presets ----
import {
  cleanClip,
  cleanColors,
  cleanEmitter,
  cleanPreset,
  cleanScreen,
  colorFrames,
  CURVE_PRESETS,
  DEFAULT_SIZE_VAR,
  GRAVITY_CQMIN,
  MAX_COLOR_KEYS,
  MAX_FLASH,
  MAX_LAYER_SECONDS,
  MAX_SHAKE,
  MAX_TRAIL,
  PARTICLE_FLOWS,
  particleFrames,
  pasteCurves,
  sampleColor,
} from "../shared/vfx.ts";

const parts = (extra: Record<string, unknown> = {}) => cleanVfx({ name: "P", play: "proc", statuses: [], layers: [{ ...newLayer("particles"), id: "p1", ...extra }] }).layers[0];
/** The screen move a particle's frame makes, turned back by the particle's own turn (as the browser draws it). */
const onScreen = (translate: string, deg: number) => {
  const [lx, ly] = translate.split(" ").map((s) => parseFloat(s));
  const a = (deg * Math.PI) / 180;
  return [Math.round((lx * Math.cos(a) - ly * Math.sin(a)) * 100) / 100 + 0, Math.round((lx * Math.sin(a) + ly * Math.cos(a)) * 100) / 100 + 0];
};

test("templates and VFX saved before these settings clean with none of them", () => {
  // The status looks from before; the board looks (tests/boardFx.test.ts) use shake, trails and timing on purpose.
  for (const t of VFX_TEMPLATES.filter((x) => !hasBoardLayers(x.make()))) {
    const def = cleanVfx(t.make());
    assert.equal("screen" in def, false);
    for (const l of def.layers) for (const k of ["colors", "emitter", "trail", "delay", "length"]) assert.equal(k in l, false, `${t.key} ${k}`);
  }
});

test("'Custom' movement: particles hold still at the token's center for their curves to move", () => {
  assert.ok(PARTICLE_FLOWS.some((f) => f.value === "custom"));
  const l = parts({ flow: "custom", count: 6 });
  assert.equal(l.flow, "custom");
  for (const s of particleSpots(l, 6)) assert.equal(s.x, 0.5);
  // The emitter can spread where they start.
  const wide = parts({ flow: "custom", count: 6, emitter: { width: 1 } });
  assert.ok(particleSpots(wide, 6).some((s) => s.x !== 0.5));
});

test("'Move up/down' is straight up and down on screen for every shape and movement", () => {
  for (const flow of ["rise", "fall", "swirl", "burst", "orbit", "custom"]) {
    for (const shape of ["dot", "flame", "drop", "spark"]) {
      const l = parts({ flow, shape, curves: { y: [{ t: 0, v: 0 }, { t: 1, v: 40 }] } });
      const spots = particleSpots(l, particleCount(l));
      spots.forEach((spot, i) => {
        const frames = particleFrames(l, i, spot)!;
        const last = frames[frames.length - 1];
        assert.equal(/translate/.test(last.transform), false, "the move is kept out of the turn and size");
        const turn = flow === "burst" ? spot.angle : flow === "orbit" ? spot.angle + 360 : 0;
        assert.deepEqual(onScreen(last.translate!, turn), [0, -40], `${flow} ${shape}`);
      });
    }
  }
  // Part-way round an orbit, too.
  const orbit = parts({ flow: "orbit", curves: { y: [{ t: 0, v: 20 }] } });
  const spot = particleSpots(orbit, 8)[3];
  const mid = particleFrames(orbit, 3, spot)!.find((f) => f.offset === 0.5)!;
  assert.deepEqual(onScreen(mid.translate!, spot.angle + 180), [0, -20]);
});

test("gravity and spin animate particles even without curves; with none of them there's nothing to animate", () => {
  const plain = parts();
  assert.equal(particleFrames(plain, 0, particleSpots(plain, 8)[0]), null);
  const heavy = parts({ emitter: { gravity: 2 } });
  const f = particleFrames(heavy, 0, particleSpots(heavy, 8)[0])!;
  assert.equal(f[0].translate, "0cqmin 0cqmin");
  assert.equal(f[f.length - 1].translate, `0cqmin ${2 * GRAVITY_CQMIN}cqmin`);
  const spun = parts({ emitter: { spin: 1 } });
  const spot = particleSpots(spun, 8)[0];
  assert.ok(spot.spin! >= 0.6 && spot.spin! <= 1.4);
  const g = particleFrames(spun, 0, spot)!;
  assert.match(g[g.length - 1].transform, new RegExp(`rotate\\(${Math.round(spot.spin! * 360 * 1000) / 1000}deg\\)`));
});

test("emitter: the layout without one is unchanged, and each setting does what it says", () => {
  const plain = parts({ count: 10 });
  const base = particleSpots(plain, 10);
  // Gravity and spin don't move where particles start.
  const pulled = particleSpots(parts({ count: 10, emitter: { gravity: 1, spin: 1 } }), 10);
  assert.deepEqual(pulled.map(({ x, delay, scale, angle }) => [x, delay, scale, angle]), base.map(({ x, delay, scale, angle }) => [x, delay, scale, angle]));
  // A burst cone keeps every particle inside it.
  const cone = particleSpots(parts({ flow: "burst", count: 10, emitter: { dir: 90, cone: 60 } }), 10);
  for (const s of cone) assert.ok(s.angle >= -40 && s.angle <= 40, `${s.angle}`);
  // Size randomness 0: all the same size; speed randomness gives each its own life.
  for (const s of particleSpots(parts({ emitter: { sizeVar: 0 } }), 8)) assert.equal(s.scale, 1);
  const lives = particleSpots(parts({ emitter: { lifeVar: 1 } }), 8);
  assert.ok(new Set(lives.map((s) => s.life)).size > 1);
  const l = parts({ emitter: { lifeVar: 1 } });
  assert.equal(particleLife(l, lives[0], false).seconds, Math.round(loopSeconds(l) * lives[0].life! * 1000) / 1000);
  // Start width 0: from one spot.
  for (const s of particleSpots(parts({ emitter: { width: 0 } }), 8)) assert.equal(s.x, 0.5);
});

test("emitter settings are cleaned: in range, and ones that change nothing are dropped", () => {
  assert.equal(cleanEmitter({}), undefined);
  assert.equal(cleanEmitter({ gravity: 0, spin: 0 }), undefined);
  assert.equal(cleanEmitter("x"), undefined);
  assert.deepEqual(cleanEmitter({ gravity: 99, spin: -99, sizeVar: 3, lifeVar: -1, width: 9 }), { gravity: 5, spin: -5, sizeVar: 1, lifeVar: 0, width: 2 });
  assert.deepEqual(cleanEmitter({ dir: 450, cone: 400 }), { dir: 90, cone: 360 });
  assert.equal(DEFAULT_SIZE_VAR, 0.4);
  assert.equal("emitter" in cleanVfx({ layers: [{ type: "aura", emitter: { gravity: 1 } }] }).layers[0], false, "only particles have one");
});

test("color over life: 2 to MAX_COLOR_KEYS good colors in time order, never on image particles or Motion", () => {
  assert.equal(cleanColors([{ t: 0, c: "#fff" }]), undefined);
  assert.equal(cleanColors([{ t: 0, c: "#ffffff" }]), undefined, "one color is no change");
  assert.deepEqual(cleanColors([{ t: 1, c: "#FF0000" }, { t: 0, c: "#ffffff" }, { t: 0.5, c: "red" }, { t: 0, c: "#000000" }]), [{ t: 0, c: "#ffffff" }, { t: 1, c: "#ff0000" }]);
  const many = Array.from({ length: 10 }, (_, i) => ({ t: i / 10, c: "#123456" }));
  assert.equal(cleanColors(many)!.length, MAX_COLOR_KEYS);
  const colors = [{ t: 0, c: "#ffffff" }, { t: 1, c: "#000000" }];
  assert.deepEqual(parts({ colors }).colors, colors);
  assert.deepEqual(cleanVfx({ layers: [{ type: "aura", colors }] }).layers[0].colors, colors);
  assert.equal("colors" in cleanVfx({ layers: [{ type: "motion", colors }] }).layers[0], false);
  assert.equal("colors" in parts({ shape: "image", image: "https://example.com/a.png", colors }), false);
});

test("sampling color over life blends between keys; frames cover the whole life", () => {
  const keys = [{ t: 0, c: "#000000" }, { t: 1, c: "#ffffff" }];
  assert.equal(sampleColor(keys, 0.5), "#808080");
  assert.equal(sampleColor(keys, -1), "#000000");
  assert.equal(sampleColor(keys, 2), "#ffffff");
  const f = colorFrames([{ t: 0.2, c: "#ff0000" }, { t: 0.6, c: "#0000ff" }]);
  assert.deepEqual(f.map((x) => x.offset), [0, 0.2, 0.6, 1]);
  assert.equal(f[0]["--vc"], "#ff0000");
  assert.equal(f[3]["--vc"], "#0000ff");
});

test("spark trails: only on sparks, kept in range", () => {
  assert.equal(parts({ shape: "spark", trail: 2 }).trail, 2);
  assert.equal(parts({ shape: "spark", trail: 99 }).trail, MAX_TRAIL);
  assert.equal("trail" in parts({ shape: "spark", trail: 0 }), false);
  assert.equal("trail" in parts({ shape: "dot", trail: 2 }), false);
});

test("layer timing: a delay and a length, kept in range; Motion keeps its delay and its own duration", () => {
  const l = parts({ delay: 0.5, length: 99 });
  assert.equal(l.delay, 0.5);
  assert.equal(l.length, MAX_LAYER_SECONDS);
  const p = parts({ delay: 0, length: -1 });
  assert.equal("delay" in p, false);
  assert.equal("length" in p, false);
  const m = cleanVfx({ layers: [{ type: "motion", delay: 1, length: 2 }] }).layers[0];
  assert.equal(m.delay, 1);
  assert.equal("length" in m, false);
  // A one-time VFX plays long enough for its last timed layer to finish.
  const def = cleanVfx({ play: "proc", layers: [{ type: "aura" }, { type: "aura", delay: 3, length: 1 }] });
  assert.equal(onceMs(def), 4000);
  const untimed = cleanVfx({ play: "proc", layers: [{ type: "aura" }] });
  assert.equal(onceMs(untimed), GAIN_MS);
  assert.equal(onceMs(cleanVfx({ play: "proc", layers: [{ type: "aura", delay: 2 }] })), 2000 + GAIN_MS);
});

test("screen shake and flash: in range, a flash never fully solid, and dropped when there's neither", () => {
  assert.equal(cleanScreen({}), undefined);
  assert.equal(cleanScreen({ shake: 0, flash: "white" }), undefined);
  assert.deepEqual(cleanScreen({ shake: 99 }), { shake: MAX_SHAKE });
  assert.deepEqual(cleanScreen({ flash: "#FFFFFF", flashOpacity: 1 }), { flash: "#ffffff", flashOpacity: MAX_FLASH });
  assert.deepEqual(cleanScreen({ flash: "#ffffff" }), { flash: "#ffffff", flashOpacity: 0.4 });
  assert.deepEqual(cleanVfx({ layers: [], screen: { shake: 3, extra: 1 } }).screen, { shake: 3 });
  assert.equal("screen" in cleanVfx({ layers: [], screen: "big" }), false);
});

test("copying and pasting curves, and curve presets", () => {
  const curves = { seconds: 2, opacity: [{ t: 0, v: 0 }, { t: 1, v: 1 }] };
  // One curve goes onto the open property, kept in its range.
  const pasted = pasteCurves(curves, "scale", { kind: "one", prop: "rotate", keys: [{ t: 0, v: -90 }, { t: 1, v: 90 }] })!;
  assert.deepEqual(pasted.scale, [{ t: 0, v: 0 }, { t: 1, v: 4 }]);
  assert.deepEqual(pasted.opacity, curves.opacity, "the layer's other curves stay");
  // All curves replace the layer's; particle layers keep no length.
  assert.deepEqual(pasteCurves(undefined, "opacity", { kind: "all", curves }), curves);
  assert.equal("seconds" in pasteCurves(undefined, "opacity", { kind: "all", curves }, true)!, false);
  // What comes back from storage is cleaned; broken ones are ignored.
  assert.equal(cleanClip(null), undefined);
  assert.equal(cleanClip({ kind: "one", prop: "nope", keys: [] }), undefined);
  assert.deepEqual(cleanClip({ kind: "all", curves }), { kind: "all", curves });
  assert.deepEqual(cleanClip({ kind: "one", prop: "y", keys: [{ t: 0, v: 9999 }] }), { kind: "one", prop: "y", keys: [{ t: 0, v: 200 }] });
  assert.equal(cleanPreset({ name: "x", prop: "opacity", keys: "no" }), undefined);
  assert.equal(cleanPreset({ name: "  ", prop: "opacity", keys: [{ t: 0, v: 1 }] })!.name, "Preset");
  // Every ready-made preset is already clean, and every property has some.
  for (const p of CURVE_PRESETS) assert.deepEqual(cleanPreset(p), p, p.name);
  for (const prop of ["opacity", "scale", "rotate", "x", "y", "brightness"]) assert.ok(CURVE_PRESETS.some((p) => p.prop === prop), prop);
});

// ---- Variance on every curve (not only particles) ----
import { curveJitter, hasSpread } from "../shared/vfx.ts";

test("every layer type keeps a variance on its curve points", () => {
  for (const type of ["strike", "aura", "tint", "icon", "travel", "text", "area", "afterimage", "decal", "weather"] as const) {
    const def = cleanVfx({ ...blankVfx(), play: "gain", layers: [{ ...newLayer(type), curves: { rotate: [{ t: 0, v: 0, spread: 45 }] } }] });
    assert.deepEqual(def.layers[0].curves?.rotate, [{ t: 0, v: 0, spread: 45 }], type);
  }
});

test("a layer's variance rolls per play: seeded plays match on every screen, unseeded ones differ", () => {
  assert.deepEqual(curveJitter("play1strike"), curveJitter("play1strike"));
  assert.notDeepEqual(curveJitter("play1strike"), curveJitter("play2strike"));
  const rolls = new Set(Array.from({ length: 10 }, () => JSON.stringify(curveJitter())));
  assert.ok(rolls.size > 1, "fresh rolls differ");
  for (const v of Object.values(curveJitter())) assert.ok(v >= -1 && v <= 1);
  // A slash's rotation, ±90°: each play lands somewhere in that range.
  const curves = { rotate: [{ t: 0, v: 0, spread: 90 }] };
  const angles = ["a", "b", "c", "d", "e"].map((s) => Number(/rotate\((-?[\d.]+)deg\)/.exec(curveFrames(curves, { jitter: curveJitter(s) })[0].transform)![1]));
  for (const a of angles) assert.ok(a >= -90 && a <= 90);
  assert.ok(new Set(angles).size > 1, "different plays, different angles");
});

test("hasSpread is only true when a point has a variance, so curves without one play as before", () => {
  assert.equal(hasSpread(undefined), false);
  assert.equal(hasSpread({ scale: [{ t: 0, v: 1 }] }), false);
  assert.equal(hasSpread({ scale: [{ t: 0, v: 1 }], rotate: [{ t: 1, v: 0, spread: 5 }] }), true);
});
