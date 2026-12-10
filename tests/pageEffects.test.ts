// A Page's own description and On Use effects, and VFX for Dice effects. Run with `npm run test:engine`.
// Dice here have 1 side, so they always roll 1 and Final Power = 1 + Base Power.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Dice, Page } from "../shared/character.ts";
import { applyAction, type Actor, type EngineContext, type Loadout } from "../shared/engine.ts";
import { cleanPage, type EffectDef, type Rule } from "../shared/effects.ts";
import { cleanLibraryEquipment, prepareImport } from "../shared/equipmentLibrary.ts";
import { playerView } from "../shared/maps.ts";
import { cleanLibraryPage, moveDieTextToPage, pageFromLibrary, pageToLibrary } from "../shared/pageLibrary.ts";
import { blankWeapon, cleanEffectIds, cleanTemplate, MAX_PAGE_EFFECTS, MAX_PAGE_VFX } from "../shared/ruleset.ts";
import { tableForPlayers } from "../shared/secrets.ts";
import { cleanVfx, dieProcVfx, directVfxKey, newProcs, vfxByStatus, type VfxDef } from "../shared/vfx.ts";
import type { EffectProc, TableAction, TableState, Token } from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const p1: Actor = { uid: "p1", role: "player", displayName: "P1" };

let n = 0;
const die = (fp: number, extra: Partial<Dice> = {}): Dice => ({ id: `d${n++}`, kind: "slash", counter: false, sides: 1, basePower: fp - 1, ...extra });
const strike = (extra: Partial<Page> = {}): Page => ({ id: "strike", name: "Strike", kind: "basic", cost: 0, type: "melee", dice: [die(5)], effect: "", ...extra });
const def = (name: string, rules: Omit<Rule, "id">[], kind: EffectDef["kind"] = "die"): EffectDef => ({ name, kind, decay: "none", rules: rules.map((r) => ({ id: `r${n++}`, ...r })) });
const num = (k: number) => ({ kind: "number" as const, n: k });

const library: Record<string, EffectDef> = {
  charge: def("Charge", [], "status"),
  focus: def("Focus", [{ when: "use", checks: [], actions: [{ kind: "give", target: { who: "me" }, amount: num(2), effectId: "charge" }] }]),
  mark: def("Mark", [{ when: "use", checks: [], actions: [{ kind: "give", target: { who: "them" }, amount: num(1), effectId: "charge" }] }]),
  onHit: def("On Hit", [{ when: "hit", checks: [], actions: [{ kind: "extraDamage", amount: num(3) }] }]),
};

function token(id: string, side: Token["side"], x: number, extra: Partial<Token> = {}): Token {
  return {
    id, name: id, side, x, y: 2, color: "#fff",
    resources: { hp: 30, maxHp: 30, stagger: 20, maxStagger: 20, light: 3, maxLight: 5, sanity: 0, maxSanity: 15 },
    ...extra,
  };
}

/** Roland (player, first) next to a Rat (enemy), with one Page in his deck. */
function setup(pg: Page, rat: Partial<Token> = {}) {
  const table: TableState = {
    map: { name: "m", width: 16, height: 10 },
    tokens: {
      roland: token("roland", "player", 2, { ownerId: "p1", justice: 100 }),
      rat: token("rat", "enemy", 3, { justice: -100, pages: [{ ...strike(), id: "bite", name: "Bite", dice: [die(1)] }], ...rat }),
    },
    log: [],
  };
  const loadout: Loadout = { pages: { [pg.id]: pg }, deck: Array(12).fill(pg.id), aux: [], stats: { justice: 4 } };
  const ctx: EngineContext = { loadout: (id) => (id === "roland" ? loadout : undefined), effectDef: (id) => library[id] };
  const act = (a: TableAction, who: Actor = p1) => applyAction(table, a, who, ctx);
  act({ type: "startCombat", tokenIds: ["roland", "rat"] }, gm);
  const stacks = (id: string, defId: string) => (table.tokens[id].effects ?? []).filter((e) => e.defId === defId).reduce((x, e) => x + e.count, 0);
  const use = () => {
    const card = table.combat!.decks.roland.hand.find((c) => c.pageId === pg.id)!;
    act({ type: "aim", source: "hand", cardId: card.id });
    act({ type: "slot", targets: ["rat"] });
  };
  /** Roland's turn ends, then the Rat's: his next turn starts by resolving the slotted Page, where its On Use runs. */
  const resolve = () => {
    act({ type: "endTurn" }, p1);
    act({ type: "endTurn" }, gm);
  };
  return { table, act, stacks, use, resolve };
}

// ---- One description per Page ----

test("moving a die's own text into the Page description puts it at the bottom and takes it off the die", () => {
  const page = strike({ effect: "On Use: Draw 1 Page", dice: [die(4), die(5, { effect: "On Hit: Inflict 1 Bleed" })] });
  const moved = moveDieTextToPage(page, 1);
  assert.equal(moved.effect, "On Use: Draw 1 Page\nDie 2: On Hit: Inflict 1 Bleed");
  assert.equal(moved.dice[1].effect, undefined);
  assert.equal("effect" in moved.dice[1], false, "no empty field left behind");
  assert.equal(moved.dice[0], page.dice[0]);
  assert.equal(page.dice[1].effect, "On Hit: Inflict 1 Bleed", "the original isn't changed");
});

test("a one-die Page's text moves without a die number; an empty die or a missing one changes nothing", () => {
  const one = strike({ dice: [die(5, { effect: "  On Clash Win: Gain 1 Poise " })] });
  assert.equal(moveDieTextToPage(one, 0).effect, "On Clash Win: Gain 1 Poise");
  const blank = strike({ dice: [die(5)] });
  assert.equal(moveDieTextToPage(blank, 0), blank);
  assert.equal(moveDieTextToPage(blank, 3), blank);
});

test("saved Pages keep their dice's own text: nothing is moved or dropped when they're read or saved", () => {
  const old = { ...strike({ effect: "Page text", dice: [die(5, { effect: "Old die text" })] }), updatedAt: 1 };
  const clean = cleanLibraryPage(old, 2);
  assert.equal(clean.dice[0].effect, "Old die text");
  assert.equal(clean.effect, "Page text");
  assert.equal(clean.effectIds, undefined, "an older Page has no On Use effects");
  assert.equal(cleanPage(old)!.dice[0].effect, "Old die text");
});

// ---- On Use effects on the Page ----

test("cleaning On Use effects: strings only, no repeats, at most three", () => {
  assert.equal(MAX_PAGE_EFFECTS, 3);
  assert.deepEqual(cleanEffectIds(["a", "a", 4, "", "b", "c", "d"], MAX_PAGE_EFFECTS), ["a", "b", "c"]);
  assert.equal(cleanEffectIds([], 3), undefined);
  assert.equal(cleanEffectIds("a", 3), undefined);
  assert.deepEqual(cleanLibraryPage(strike({ effectIds: ["focus", "focus", "mark"] })).effectIds, ["focus", "mark"]);
  assert.deepEqual(cleanPage(strike({ effectIds: ["focus"] }))!.effectIds, ["focus"], "a Proficiency's Page keeps them");
});

test("On Use effects go with a Page to and from the Page library, and on a Tool's Page", () => {
  const lp = pageToLibrary(strike({ effectIds: ["focus"] }), 5);
  assert.deepEqual(lp.effectIds, ["focus"]);
  assert.deepEqual(pageFromLibrary(lp).effectIds, ["focus"]);
  const tool = cleanTemplate({ name: "Flare", kind: "tool", page: { cost: 1, dice: [], effect: "", effectIds: ["focus", 7] } })!;
  assert.deepEqual(tool.page!.effectIds, ["focus"]);
  const plain = cleanTemplate({ name: "Flare", kind: "tool", page: { cost: 1, dice: [], effect: "" } })!;
  assert.equal("effectIds" in plain.page!, false);
});

test("importing equipment drops On Use effects this game doesn't have", () => {
  const sword = cleanLibraryEquipment({ ...blankWeapon(), name: "Sword", pages: [strike({ effectIds: ["focus", "elsewhere"] })] }, 1);
  assert.deepEqual(prepareImport(sword, new Set(["focus"])).pages[0].effectIds, ["focus"]);
  assert.equal("effectIds" in prepareImport(sword, new Set()).pages[0], false);
});

test("a Page's On Use effects run when it's used, with no die needed", () => {
  const s = setup(strike({ type: "instant", instantRange: 6, dice: [], effectIds: ["focus", "mark"] }));
  s.use();
  assert.equal(s.stacks("roland", "charge"), 2, "Focus: me");
  assert.equal(s.stacks("rat", "charge"), 1, "Mark: the Page's target is 'them'");
  assert.ok(s.table.log.some((l) => l.includes("roland's Focus triggers")));
});

test("On Use effects run once per use, beside the dice's own Dice effects", () => {
  const s = setup(strike({ effectIds: ["focus"], dice: [die(5, { effectIds: ["focus"] })] }));
  s.use();
  assert.equal(s.stacks("roland", "charge"), 0, "not yet: slotting only pays the Light");
  s.resolve();
  assert.equal(s.stacks("roland", "charge"), 4, "once for the Page, once for the die");
});

test("a Dice effect without an On Use rule does nothing slotted on the Page", () => {
  const s = setup(strike({ effectIds: ["onHit"] }));
  const hp = s.table.tokens.rat.resources.hp;
  s.use();
  assert.equal(s.table.tokens.rat.resources.hp, hp);
  assert.equal(s.table.combat!.procs, undefined);
});

test("a Page without On Use effects plays exactly as before", () => {
  const s = setup(strike());
  s.use();
  assert.equal(s.stacks("roland", "charge"), 0);
  assert.equal(s.table.combat!.procs, undefined, "nothing went off, so no VFX are recorded");
});

// ---- VFX for Dice effects ----

test("a Dice effect going off is recorded for VFX, with who it went off against", () => {
  const s = setup(strike({ type: "instant", instantRange: 6, dice: [], effectIds: ["mark"] }));
  s.use();
  assert.deepEqual(s.table.combat!.procs, [{ id: 1, tokenId: "roland", defId: "mark", die: true, otherId: "rat" }]);
});

test("Dice effects on the dice are recorded too", () => {
  const s = setup(strike({ dice: [die(5, { effectIds: ["focus"] })] }));
  s.use();
  s.resolve();
  assert.equal(s.table.combat!.procs!.length, 1);
  assert.equal(s.table.combat!.procs![0].die, true);
});

test("players see a Dice effect's VFX even on a character whose Effects the GM keeps secret", () => {
  const s = setup(strike({ type: "instant", instantRange: 6, dice: [], effectIds: ["mark"] }));
  s.use();
  s.table.tokens.roland.secret = { effects: true };
  assert.equal(tableForPlayers(s.table).combat!.procs!.length, 1);
});

test("a hidden target isn't named to players; the VFX still plays on the owner if seen", () => {
  const s = setup(strike({ type: "instant", instantRange: 6, dice: [], effectIds: ["mark"] }));
  s.use();
  s.table.tokens.rat.hidden = true;
  const procs = playerView(s.table).combat!.procs!;
  assert.equal(procs.length, 1);
  assert.equal(procs[0].otherId, undefined);
  s.table.tokens.rat.hidden = false;
  assert.equal(playerView(s.table).combat!.procs![0].otherId, "rat");
});

const vfx = (extra: Partial<VfxDef> = {}): VfxDef => cleanVfx({ name: "Slash", layers: [{ type: "aura" }], statuses: ["mark"], play: "loop", ...extra });

test("cleaning a VFX keeps 'play on them' and nothing else there", () => {
  assert.equal(vfx({ target: "them" }).target, "them");
  assert.equal("target" in vfx(), false);
  assert.equal("target" in vfx({ target: "me" as never }), false);
});

test("a Dice effect's VFX plays once, on the die's owner or on them, whatever 'Plays' says", () => {
  const procs: EffectProc[] = [
    { id: 1, tokenId: "roland", defId: "mark", die: true, otherId: "rat" },
    { id: 2, tokenId: "roland", defId: "mark", die: true },
  ];
  const mine = dieProcVfx(procs, 0, vfxByStatus({ a: vfx() }));
  assert.deepEqual([...mine.keys()], ["roland"]);
  assert.equal(mine.get("roland")!.length, 1, "each VFX once per token");
  const theirs = dieProcVfx(procs, 0, vfxByStatus({ a: vfx({ target: "them" }) }));
  assert.deepEqual([...theirs.keys()], ["rat"], "the one with no target doesn't play");
  assert.equal(dieProcVfx(procs, 2, vfxByStatus({ a: vfx() })).size, 0, "already seen");
});

test("status 'When it goes off' VFX don't play for Dice effects, and Dice effect VFX don't play for statuses", () => {
  const procs: EffectProc[] = [
    { id: 1, tokenId: "roland", defId: "mark", die: true },
    { id: 2, tokenId: "rat", defId: "preset:burn" },
  ];
  assert.deepEqual([...newProcs(procs, 0).keys()], ["rat"]);
  assert.equal(dieProcVfx(procs, 0, vfxByStatus({ a: vfx({ statuses: ["preset:burn"] }) })).size, 0);
});

// ---- Several VFX on a Page ----

test("a Page keeps a list of up to four VFX, wherever it's saved", () => {
  assert.equal(MAX_PAGE_VFX, 4);
  assert.deepEqual(cleanLibraryPage(strike({ vfxIds: ["a", "a", "b", "c", "d", "e"] })).vfxIds, ["a", "b", "c", "d"]);
  assert.deepEqual(pageFromLibrary(pageToLibrary(strike({ vfxIds: ["a", "b"] }))).vfxIds, ["a", "b"]);
  assert.deepEqual(cleanPage(strike({ vfxIds: ["a"] }))!.vfxIds, ["a"]);
  assert.deepEqual(cleanTemplate({ name: "Flare", kind: "tool", page: { cost: 1, dice: [], effect: "", vfxIds: ["a", 3] } })!.page!.vfxIds, ["a"]);
  assert.equal("vfxIds" in cleanLibraryPage(strike()), false, "an older Page has none");
});

test("using a Page plays each of its VFX once, on its user or on its target as each VFX says", () => {
  const s = setup(strike({ type: "instant", instantRange: 6, dice: [], vfxIds: ["glow", "slash"] }));
  s.use();
  const procs = s.table.combat!.procs!;
  assert.deepEqual(procs.map((p) => p.defId), [directVfxKey("glow"), directVfxKey("slash")]);
  assert.ok(procs.every((p) => p.die && p.otherId === "rat" && p.tokenId === "roland"));
  const lookup = vfxByStatus({});
  lookup.set(directVfxKey("glow"), [{ id: "glow", def: vfx({ statuses: [] }) }]);
  lookup.set(directVfxKey("slash"), [{ id: "slash", def: vfx({ statuses: [], target: "them" }) }]);
  const played = dieProcVfx(procs, 0, lookup);
  assert.deepEqual(played.get("roland")!.map((v) => v.id), ["glow"]);
  assert.deepEqual(played.get("rat")!.map((v) => v.id), ["slash"]);
});
