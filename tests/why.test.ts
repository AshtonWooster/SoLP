// "Why?" breakdowns (shared/why.ts): when effects change a die's Power or a hit's damage, the log
// gets a line listing each change by name, which screens show as a "Why?" button. Run with
// `npm run test:engine`. Dice here have 1 side, so Final Power = 1 + Base Power.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Dice, DiceKind, Page } from "../shared/character.ts";
import { applyAction, type Actor, type EngineContext, type Loadout } from "../shared/engine.ts";
import type { Action, EffectDef, Rule } from "../shared/effects.ts";
import { tableForPlayers } from "../shared/secrets.ts";
import type { Effect, TableAction, TableState, Token } from "../shared/types.ts";
import { phoneLog } from "../shared/usability.ts";
import { damageWhyLine, isWhyLine, parseWhy, powerWhyLine, withWhy } from "../shared/why.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const p1: Actor = { uid: "p1", role: "player", displayName: "P1" };

let n = 0;
const die = (kind: DiceKind, fp: number): Dice => ({ id: `d${n++}`, kind, counter: false, sides: 1, basePower: fp - 1 });
const slash = (fp: number): Page => ({ id: "slash", name: "Slash", kind: "basic", cost: 0, type: "melee", dice: [die("slash", fp)], effect: "" });
/** A 2-10 die: 1d9 + 1. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const _twoToTen = (): Page => ({ ...slash(1), dice: [{ id: `d${n++}`, kind: "slash", counter: false, sides: 9, basePower: 1 }] });
const status = (defId: string, count: number): Effect => ({ id: `e${n++}`, defId, name: defId, count, description: "" });
const rule = (r: Omit<Rule, "id">): Rule => ({ id: `r${n++}`, ...r });
const passive = (rules: Omit<Rule, "id">[], extra: Partial<EffectDef> = {}): EffectDef => ({ name: "P", kind: "passive", decay: "none", cost: 1, rules: rules.map(rule), ...extra });
const onRoll = (...actions: Action[]) => passive([{ when: "roll", checks: [], actions }]);
const onUse = (...actions: Action[]) => passive([{ when: "use", checks: [], actions }]);
const num = (k: number) => ({ kind: "number" as const, n: k });
const mark: EffectDef = { name: "Mark", kind: "status", decay: "none", rules: [] };
const res = (hp: number): Token["resources"] => ({ hp, maxHp: 30, stagger: 20, maxStagger: 20, light: 3, maxLight: 5, sanity: 0, maxSanity: 15 });

function token(id: string, side: Token["side"], x: number, extra: Partial<Token> = {}): Token {
  return { id, name: id, side, x, y: 2, color: "#fff", resources: res(30), ...extra };
}

/** Roland (player, always first) next to a Rat (enemy). */
function setup(opts: { roland?: Partial<Token>; rat?: Partial<Token>; page?: Page; library?: Record<string, EffectDef>; passives?: string[] } = {}) {
  const page = opts.page ?? slash(5);
  const table: TableState = {
    map: { name: "m", width: 16, height: 10 },
    tokens: {
      roland: token("roland", "player", 2, { ownerId: "p1", justice: 100, ...opts.roland }),
      rat: token("rat", "enemy", 3, { justice: -100, pages: [{ ...slash(1), id: "bite", name: "Bite" }], ...opts.rat }),
    },
    log: [],
  };
  const library = { mark, ...opts.library };
  const loadout: Loadout = { pages: { [page.id]: page }, deck: Array(12).fill(page.id), aux: [], passiveEffects: opts.passives, stats: { justice: 4 } };
  const ctx: EngineContext = { loadout: (id) => (id === "roland" ? loadout : undefined), effectDef: (id) => library[id as keyof typeof library] };
  const act = (a: TableAction, who: Actor = p1) => applyAction(table, a, who, ctx);
  act({ type: "startCombat", tokenIds: ["roland", "rat"] }, gm);
  const t = (id: string) => table.tokens[id];
  return {
    table,
    act,
    t,
    hp: (id: string) => t(id).resources.hp,
    stagger: (id: string) => t(id).resources.stagger,
    stacks: (id: string, defId: string) => (t(id).effects ?? []).filter((e) => e.defId === defId).reduce((x, e) => x + e.count, 0),
    /** Roland's Page hits the Rat One-Sided: slotted now, it lands at the start of his next turn. */
    land() {
      const card = table.combat!.decks.roland.hand.find((c) => c.pageId === page.id)!;
      act({ type: "aim", source: "hand", cardId: card.id });
      act({ type: "slot", targets: ["rat"] });
      act({ type: "endTurn" }, p1);
      act({ type: "endTurn" }, gm);
    },
  };
}


const plus = (k: number): Action => ({ kind: "addPower", amount: num(k) });

test("a die changed by a Passive gets a breakdown line before the hit it explains", () => {
  const w = setup({ library: { p: { ...onRoll(plus(3)), name: "Sharp Eye" } }, passives: ["p"] });
  w.land();
  assert.equal(w.hp("rat"), 30 - 8);
  const line = w.table.log.find(isWhyLine)!;
  assert.ok(line, "there is a breakdown");
  const view = parseWhy(line)!;
  assert.equal(view.title, "roland's die is 8");
  assert.deepEqual(view.parts, ["rolled 5 (5–5)", "Sharp Eye +3"]);
  // It rides on the next ordinary line: the hit.
  const grouped = withWhy(w.table.log);
  const withIt = grouped.find((g) => g.why)!;
  assert.match(withIt.line, /hits rat/);
  // The phone's log carries it the same way, newest first.
  assert.ok(phoneLog(w.table.log).some((l) => l.why?.[0].title === "roland's die is 8"));
});

test("no breakdown when nothing changed the die", () => {
  const w = setup();
  w.land();
  assert.equal(w.table.log.filter(isWhyLine).length, 0);
});

test("a hidden enemy Passive stays hidden from players in the breakdown", () => {
  const curse: EffectDef = { ...passive([{ when: "theyRoll", checks: [], actions: [{ kind: "lowerPower", amount: num(2) }] }]), name: "Dread Aura" };
  const w = setup({ library: { curse }, rat: { passiveEffects: ["curse"] } });
  w.land();
  assert.equal(w.hp("rat"), 30 - 3);
  const gmLine = w.table.log.find(isWhyLine)!;
  assert.match(gmLine, /Dread Aura/);
  const players = tableForPlayers(w.table, { viewer: "p1" });
  assert.ok(!players.log.some((l) => l.includes("Dread Aura")));
});

test("the formatters: power and damage", () => {
  assert.equal(powerWhyLine({ who: "Mira", final: 6, rolled: 6, range: [4, 8] }), undefined);
  const p = powerWhyLine({ who: "Mira", final: 9, rolled: 6, range: [4, 8], mine: [{ label: "Strength 2", power: 2 }], theirs: [{ label: "Feeble 1", power: -1 }], theirName: "Rook", onUse: 2 })!;
  assert.deepEqual(parseWhy(p)!.parts, ["rolled 6 (4–8)", "Strength 2 +2", "Feeble 1 (Rook) −1", "When used +2"]);
  assert.equal(damageWhyLine({ who: "Rook", final: 9, power: 9, resist: 1, kind: "Slash" }), undefined);
  const d = damageWhyLine({ who: "Rook", final: 17, power: 9, hit: [{ label: "Poise 3", damage: 2 }], hitterName: "Mira", resist: 1.5, kind: "Slash", after: 1 })!;
  assert.deepEqual(parseWhy(d), { title: "Rook takes 17", parts: ["9 Power", "Poise 3 (Mira) +2", "× 1.5 Slash Resistance", "+1 after Resistance"] });
  // Breakdowns with nothing after them yet go on the last line.
  assert.deepEqual(withWhy(["a", p]).map((g) => g.why?.length ?? 0), [1]);
});
