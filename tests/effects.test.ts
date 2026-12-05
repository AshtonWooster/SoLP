// Automated Effects and Passives (shared/effects.ts) running in combat. Run with `npm run test:engine`.
// Dice here have 1 side, so they always roll 1 and Final Power = 1 + Base Power.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Character, Dice, DiceKind, Page } from "../shared/character.ts";
import { applyAction, type Actor, type EngineContext, type Loadout } from "../shared/engine.ts";
import {
  ACTION_OPTIONS,
  alphabetical,
  AMOUNT_OPTIONS,
  blankEffect,
  CHECK_OPTIONS,
  DIE_WHEN_OPTIONS,
  cleanEffect,
  copyEffect,
  describeEffect,
  effectLibrary,
  effectWarnings,
  linkLibrary,
  passiveFits,
  PRESET_EFFECTS,
  slotPassive,
  slotProficiency,
  WHEN_OPTIONS,
  type EffectDef,
  type Rule,
} from "../shared/effects.ts";
import { tryEffect } from "../shared/effects-try.ts";
import { linkedEffects } from "../shared/ruleset.ts";
import type { Effect, TableAction, TableState, Token } from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const p1: Actor = { uid: "p1", role: "player", displayName: "P1" };

let n = 0;
const die = (kind: DiceKind, fp: number): Dice => ({ id: `d${n++}`, kind, counter: false, sides: 1, basePower: fp - 1 });
const slash = (fp: number): Page => ({ id: "slash", name: "Slash", kind: "basic", cost: 0, type: "melee", dice: [die("slash", fp)], effect: "" });
const status = (defId: string, count: number): Effect => ({ id: `e${n++}`, defId, name: defId, count, description: "" });

function token(id: string, side: Token["side"], x: number, extra: Partial<Token> = {}): Token {
  return {
    id, name: id, side, x, y: 2, color: "#fff",
    resources: { hp: 30, maxHp: 30, stagger: 20, maxStagger: 20, light: 3, maxLight: 5, sanity: 0, maxSanity: 15 },
    ...extra,
  };
}

/** Roland (player, always first) next to a Rat (enemy), with whatever effects and Passives they start with. */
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
  const loadout: Loadout = { pages: { [page.id]: page }, deck: Array(12).fill(page.id), aux: [], passiveEffects: opts.passives, stats: { justice: 4 } };
  const ctx: EngineContext = { loadout: (id) => (id === "roland" ? loadout : undefined), effectDef: (id) => opts.library?.[id] };
  const act = (a: TableAction, who: Actor = p1) => applyAction(table, a, who, ctx);
  act({ type: "startCombat", tokenIds: ["roland", "rat"] }, gm);
  const t = (id: string) => table.tokens[id];
  return {
    table,
    act,
    t,
    hp: (id: string) => t(id).resources.hp,
    stacks: (id: string, defId: string) => t(id).effects?.find((e) => e.defId === defId)?.count ?? 0,
    /** Roland slots his Page on the Rat; it hits One-Sided at the start of his next turn. */
    attack: () => {
      const card = table.combat!.decks.roland.hand.find((c) => c.pageId === page.id)!;
      act({ type: "aim", source: "hand", cardId: card.id });
      act({ type: "slot", targets: ["rat"] });
    },
    endTurn: (who: Actor = gm) => act({ type: "endTurn" }, who),
  };
}

const rule = (r: Omit<Rule, "id">): Rule => ({ id: `r${n++}`, ...r });

test("Burn: at the end of my turn, 1 damage per stack, then lose half the stacks", () => {
  const s = setup({ roland: { effects: [status("preset:burn", 5)] } });
  s.endTurn(p1);
  assert.equal(s.hp("roland"), 25);
  assert.equal(s.stacks("roland", "preset:burn"), 2);
  s.endTurn(); // The Rat's turn ends: Roland's Burn doesn't tick.
  assert.equal(s.hp("roland"), 25);
  s.endTurn(p1);
  assert.equal(s.hp("roland"), 23);
  assert.equal(s.stacks("roland", "preset:burn"), 1);
  s.endTurn();
  s.endTurn(p1);
  assert.equal(s.hp("roland"), 22);
  assert.equal(s.stacks("roland", "preset:burn"), 0);
  assert.deepEqual(s.t("roland").effects, [], "an effect at 0 stacks comes off");
  assert.ok(s.table.log.some((l) => l.includes("roland's Burn 5 triggers")));
});

test("Rupture: when hit, 1 damage per stack, then lose all the stacks", () => {
  const s = setup({ rat: { effects: [status("preset:rupture", 3)] } });
  s.attack();
  s.endTurn(p1);
  s.endTurn();
  assert.equal(s.hp("rat"), 30 - 5 - 3);
  assert.equal(s.stacks("rat", "preset:rupture"), 0);
});

test("Poise: when I hit, roll a d10; at or under my Poise, deal another roll of the die as extra damage", () => {
  // 10 Poise: the d10 always passes, and the 1-sided die rolls 5 again.
  const s = setup({ roland: { effects: [status("preset:poise", 10)] } });
  s.attack();
  s.endTurn(p1);
  s.endTurn();
  assert.equal(s.hp("rat"), 30 - 5 - 5);
  assert.equal(s.stacks("roland", "preset:poise"), 10);
});

test("a roll that misses its check does nothing", () => {
  const never: EffectDef = { name: "Never", kind: "status", decay: "none", rules: [rule({ when: "hit", checks: [{ kind: "roll", sides: 4, cmp: "atMost", amount: { kind: "number", n: 0 } }], actions: [{ kind: "extraDamage", amount: { kind: "number", n: 9 } }] })] };
  const s = setup({ roland: { effects: [status("never", 1)] }, library: { never } });
  s.attack();
  s.endTurn(p1);
  s.endTurn();
  assert.equal(s.hp("rat"), 25);
});

test("Strength adds Power to Offensive dice, and wears off at the end of the turn", () => {
  const s = setup({ roland: { effects: [status("preset:strength", 2)] } });
  s.attack();
  s.endTurn(p1);
  assert.equal(s.stacks("roland", "preset:strength"), 0);
  // Give it again just before the Page resolves.
  s.act({ type: "setEffects", tokenId: "roland", effects: [status("preset:strength", 2)] }, gm);
  s.endTurn();
  assert.equal(s.hp("rat"), 30 - 7);
});

test("an effect can give another: when I hit, they gain 2 Burn", () => {
  const igniting: EffectDef = {
    name: "Igniting", kind: "passive", decay: "none",
    rules: [rule({ when: "hit", checks: [], actions: [{ kind: "give", target: { who: "them" }, amount: { kind: "number", n: 2 }, effectId: "preset:burn" }] })],
  };
  const s = setup({ library: { igniting }, passives: ["igniting"] });
  s.attack();
  s.endTurn(p1);
  s.endTurn();
  assert.equal(s.stacks("rat", "preset:burn"), 2);
  const burn = s.t("rat").effects!.find((e) => e.defId === "preset:burn")!;
  assert.equal(burn.name, "Burn");
  assert.match(burn.description, /At the end of my turn, I take 1 damage per stack/);
  s.endTurn(p1);
  s.endTurn(); // The Rat's turn ends: Burn ticks.
  assert.equal(s.hp("rat"), 30 - 5 - 2);
});

test("a player's Passive linked to a library effect runs; Stats count", () => {
  const second: EffectDef = {
    name: "Second Wind", kind: "passive", decay: "none",
    rules: [rule({ when: "turnStart", checks: [{ kind: "health", cmp: "atMost", n: 50 }], actions: [{ kind: "heal", target: { who: "me" }, amount: { kind: "stat", stat: "justice" } }] })],
  };
  const s = setup({ roland: { resources: { hp: 10, maxHp: 30, stagger: 20, maxStagger: 20, light: 3, maxLight: 5, sanity: 0, maxSanity: 15 } }, library: { second }, passives: ["second"] });
  // Roland's first turn already started: healed by his Justice (4).
  assert.equal(s.hp("roland"), 14);
  s.endTurn(p1);
  s.endTurn();
  assert.equal(s.hp("roland"), 18);
});

test("enemies' Passives come from their token; area targets reach enemies in range only", () => {
  const aura: EffectDef = {
    name: "Searing Aura", kind: "passive", decay: "none",
    rules: [rule({ when: "turnEnd", checks: [], actions: [{ kind: "damage", target: { who: "enemiesNear", range: 1 }, amount: { kind: "number", n: 3 } }] })],
  };
  const s = setup({ rat: { passiveEffects: ["aura"] }, library: { aura } });
  s.endTurn(p1);
  s.endTurn();
  assert.equal(s.hp("roland"), 27);
  assert.equal(s.hp("rat"), 30);
});

test("a player's effect does nothing until the GM approves it", () => {
  const def = (approved: boolean): EffectDef => ({
    name: "Mine", kind: "status", decay: "none", createdBy: "p1", approved,
    rules: [rule({ when: "turnEnd", checks: [], actions: [{ kind: "damage", target: { who: "me" }, amount: { kind: "number", n: 4 } }] })],
  });
  const off = setup({ roland: { effects: [status("mine", 1)] }, library: { mine: def(false) } });
  off.endTurn(p1);
  assert.equal(off.hp("roland"), 30);
  const on = setup({ roland: { effects: [status("mine", 1)] }, library: { mine: def(true) } });
  on.endTurn(p1);
  assert.equal(on.hp("roland"), 26);
});

test("Effects without a library effect are notes the GM tracks by hand, as before", () => {
  const s = setup({ roland: { effects: [{ id: "x", name: "Burn", count: 5, description: "Take damage" }] } });
  s.endTurn(p1);
  assert.equal(s.hp("roland"), 30);
  assert.equal(s.t("roland").effects![0].count, 5);
});

test("damage from effects can Knock Out", () => {
  const s = setup({ roland: { effects: [status("preset:burn", 40)] } });
  s.endTurn(p1);
  assert.equal(s.hp("roland"), 0);
  assert.ok(s.t("roland").status?.knockedOut);
});

test("setEffects keeps the library link; stacks stay within the max", () => {
  const capped: EffectDef = { name: "Capped", kind: "status", decay: "none", maxStacks: 3, rules: [rule({ when: "turnStart", checks: [], actions: [{ kind: "gainStacks", amount: { kind: "number", n: 5 } }] })] };
  const s = setup({ library: { capped } });
  s.act({ type: "setEffects", tokenId: "roland", effects: [status("capped", 1)] }, gm);
  assert.equal(s.t("roland").effects![0].defId, "capped");
  s.endTurn(p1);
  s.endTurn();
  assert.equal(s.stacks("roland", "capped"), 3);
});

test("card text is written from the pieces", () => {
  assert.equal(describeEffect(PRESET_EFFECTS["preset:burn"]), "At the end of my turn, I take 1 damage per stack. At the end of my turn, lose half the stacks (rounded down).");
  assert.equal(describeEffect(PRESET_EFFECTS["preset:rupture"]), "When I'm hit, I take 1 damage per stack. Lose all the stacks after it triggers.");
  assert.equal(describeEffect(PRESET_EFFECTS["preset:poise"]), "When I hit someone, if a d10 roll is at most my stacks, deal extra damage equal to another roll of this die.");
});

test("cleanEffect keeps only known pieces and sensible numbers", () => {
  const dirty = {
    name: "x".repeat(200),
    kind: "status",
    decay: "explode",
    maxStacks: 5000,
    approved: true,
    rules: [{ when: "always", checks: [{ kind: "roll", sides: 7, cmp: "?" }], actions: [{ kind: "eval", amount: { kind: "number", n: 1e9 } }, { kind: "give", amount: { kind: "perStack", n: -3 }, effectId: "preset:burn" }] }],
  };
  const d = cleanEffect(dirty);
  assert.equal(d.name.length, 60);
  assert.equal(d.decay, "none");
  assert.equal(d.maxStacks, 99);
  assert.equal(d.approved, undefined, "only a player's effect carries approval");
  assert.equal(d.rules[0].when, "turnEnd");
  assert.deepEqual(d.rules[0].checks[0], { kind: "roll", sides: 10, cmp: "atMost", amount: { kind: "number", n: 1 } });
  assert.equal(d.rules[0].actions[0].kind, "damage");
  // Up to 999, for "recover 100 HP" (Guts) and "100% less damage" (The Blue Reverberation).
  assert.equal(d.rules[0].actions[0].amount.n, 999);
  assert.deepEqual(d.rules[0].actions[1].amount, { kind: "perStack", n: 1 });
  assert.deepEqual(cleanEffect(d), d, "cleaning twice changes nothing");
});

test("warnings in plain English, and copies drop who made it", () => {
  const def = blankEffect();
  def.decay = "none";
  def.rules[0].when = "turnEnd";
  def.rules[0].actions = [{ kind: "extraDamage", amount: { kind: "number", n: 1 } }, { kind: "damage", target: { who: "them" }, amount: { kind: "number", n: 1 } }];
  const w = effectWarnings(def);
  assert.ok(w.includes("Give it a name."));
  assert.ok(w.some((x) => x.includes('"Deal extra damage" only works with "When I hit someone"')));
  assert.ok(w.some((x) => x.includes("there's no \"they\"")));
  assert.ok(w.includes("It never loses stacks on its own. Is that on purpose?"));
  assert.deepEqual(effectWarnings(PRESET_EFFECTS["preset:burn"]), []);
  const copy = copyEffect({ ...PRESET_EFFECTS["preset:burn"], createdBy: "p1", approved: true }, "Hellfire");
  assert.equal(copy.name, "Hellfire");
  assert.equal(copy.createdBy, undefined);
  assert.equal(copy.approved, undefined);
});

test("linkedEffects collects Passives and Proficiencies linked to library effects", () => {
  const p = (effectId?: string) => ({ id: "p", name: "p", cost: 1, description: "", ...(effectId ? { effectId } : {}) });
  const ids = linkedEffects({
    augment: { name: "", description: "", passives: [p("a"), p()] },
    weapons: [{ id: "w", name: "w", description: "", hands: 1, passives: [p("b")], pages: [] }],
    armor: null,
    proficiencies: [{ id: "x", name: "x", description: "", effectId: "c" }],
  });
  assert.deepEqual(ids, ["a", "b", "c"]);
});

test("Clash wins and losses trigger for each side", () => {
  const winner: EffectDef = { name: "Momentum", kind: "passive", decay: "none", rules: [rule({ when: "clashWin", checks: [], actions: [{ kind: "gainSanity", target: { who: "me" }, amount: { kind: "number", n: 2 } }] })] };
  const loser: EffectDef = { name: "Rattled", kind: "passive", decay: "none", rules: [rule({ when: "clashLose", checks: [], actions: [{ kind: "staggerDamage", target: { who: "me" }, amount: { kind: "number", n: 4 } }] })] };
  const s = setup({ page: slash(6), rat: { pages: [{ ...slash(4), id: "bite", name: "Bite" }], passiveEffects: ["loser"] }, library: { winner, loser }, passives: ["winner"] });
  s.endTurn(p1);
  const bite = s.table.combat!.decks.rat.hand.find((c) => c.pageId === "bite")!;
  s.act({ type: "aim", source: "hand", cardId: bite.id }, gm);
  s.act({ type: "slot", targets: ["roland"] }, gm);
  s.endTurn();
  s.attack(); // Roland slots against the Rat's die: Clash, resolved on the Rat's turn.
  s.endTurn(p1);
  assert.equal(s.hp("rat"), 24);
  assert.equal(s.t("roland").resources.sanity, 1 + 2, "+1 for winning the Clash, +2 from the effect");
  assert.equal(s.t("rat").resources.stagger, 20 - 6 - 4);
});

test("Try it runs an effect on two dummies with the real rules", () => {
  const r = tryEffect({ ...PRESET_EFFECTS["preset:burn"], name: "Draft Burn", createdBy: "p1" }, PRESET_EFFECTS, 4);
  assert.ok(r.log.some((l) => l.includes("You's Draft Burn 4 triggers.")), "unapproved drafts still run in Try it");
  assert.ok(r.log.some((l) => l.includes("You takes 4 damage")));
  assert.ok(r.log.some((l) => l.includes("Draft Burn: 4 → 2")));
  assert.ok(r.log.some((l) => /takes \d+ slash damage/.test(l)), "they trade Strikes");
  const passive = tryEffect({ name: "Thorns", kind: "passive", decay: "none", rules: [rule({ when: "wasHit", checks: [], actions: [{ kind: "damage", target: { who: "them" }, amount: { kind: "number", n: 2 } }] })] }, PRESET_EFFECTS);
  assert.ok(passive.log.some((l) => l.includes("You's Thorns triggers.")));
  assert.ok(passive.log.some((l) => l.includes("Dummy takes 2 damage")));
});

test("a Dice effect runs only for the die it's slotted on", () => {
  const searing: EffectDef = {
    name: "Searing", kind: "die", decay: "none",
    rules: [rule({ when: "hit", checks: [], actions: [{ kind: "give", target: { who: "them" }, amount: { kind: "number", n: 2 }, effectId: "preset:burn" }] })],
  };
  const page: Page = { ...slash(5), dice: [{ ...die("slash", 5), effectIds: ["searing"] }] };
  const s = setup({ page, library: { searing } });
  s.attack();
  s.endTurn(p1);
  s.endTurn();
  assert.equal(s.stacks("rat", "preset:burn"), 2);

  // The same entry as a Passive does nothing: Dice effects live on dice.
  const other = setup({ library: { searing }, passives: ["searing"] });
  other.attack();
  other.endTurn(p1);
  other.endTurn();
  assert.equal(other.stacks("rat", "preset:burn"), 0);
});

test("a Dice effect on my die never runs for the one it hits", () => {
  const backlash: EffectDef = {
    name: "Backlash", kind: "die", decay: "none",
    rules: [rule({ when: "wasHit", checks: [], actions: [{ kind: "damage", target: { who: "me" }, amount: { kind: "number", n: 7 } }] })],
  };
  const page: Page = { ...slash(5), dice: [{ ...die("slash", 5), effectIds: ["backlash"] }] };
  const s = setup({ page, library: { backlash } });
  s.attack();
  s.endTurn(p1);
  s.endTurn();
  assert.equal(s.hp("rat"), 30 - 5);
  assert.equal(s.hp("roland"), 30);
});

test("Proficiencies run like Passives; Status effects don't run as Passives", () => {
  const drilled: EffectDef = {
    name: "Drilled", kind: "proficiency", decay: "none",
    rules: [rule({ when: "hit", checks: [], actions: [{ kind: "extraDamage", amount: { kind: "number", n: 3 } }] })],
  };
  const s = setup({ library: { drilled, burnish: { ...drilled, name: "Burnish", kind: "status" } }, passives: ["drilled", "burnish"] });
  s.attack();
  s.endTurn(p1);
  s.endTurn();
  assert.equal(s.hp("rat"), 30 - 5 - 3);
});

test("cleanEffect knows the four kinds: cost for Passives, stacks for Status effects, die triggers for Dice effects", () => {
  const passive = cleanEffect({ name: "Big", kind: "passive", cost: 99, decay: "halfAtTurnEnd", note: "x".repeat(2000), rules: [] });
  assert.equal(passive.cost, 20);
  assert.equal(passive.decay, "none");
  assert.equal(passive.note!.length, 1000);
  assert.equal(cleanEffect({ name: "Odd", kind: "weird", decay: "none", rules: [] }).kind, "status");
  const die = cleanEffect({ name: "D", kind: "die", decay: "none", rules: [{ id: "r", when: "turnEnd", checks: [], actions: [] }] });
  assert.notEqual(die.rules[0].when, "turnEnd", "Dice effects only trigger on die events");
  assert.equal(blankEffect("passive").rules.length, 0);
  assert.equal(blankEffect("proficiency").rules.length, 0);
  assert.equal(blankEffect("die").rules[0].when, "hit");
  assert.deepEqual(effectWarnings({ ...blankEffect("passive", "augment"), name: "Calm", note: "Stay calm" }), []);
  assert.ok(effectWarnings({ ...blankEffect("passive"), name: "Calm" }).length > 0, "a Passive needs words or rules");
  assert.match(describeEffect(die, {}), /die/i);
});

test("slotted Passives and Proficiencies copy the library entry and follow its changes", () => {
  const library: Record<string, EffectDef> = {
    steady: { name: "Steady", kind: "passive", cost: 2, note: "Gain 1 Poise each turn", decay: "none", rules: [] },
    swords: { name: "Swords", kind: "proficiency", note: "Trained with blades", decay: "none", rules: [] },
  };
  const p = slotPassive("steady", library);
  assert.equal(p.name, "Steady");
  assert.equal(p.cost, 2);
  assert.equal(p.effectId, "steady");
  assert.match(p.description, /Gain 1 Poise/);
  const prof = slotProficiency("swords", library);
  assert.equal(prof.name, "Swords");
  const c = { augment: { name: "", description: "", passives: [p, { id: "old", name: "Typed", cost: 1, description: "By hand" }] }, weapons: [], armor: null, proficiencies: [prof] } as unknown as Character;
  const renamed = { ...library, steady: { ...library.steady, name: "Steadfast", cost: 3 } };
  const linked = linkLibrary(c, renamed);
  assert.equal(linked.augment.passives[0].name, "Steadfast");
  assert.equal(linked.augment.passives[0].cost, 3);
  assert.equal(linked.augment.passives[1].name, "Typed", "Passives typed before the library stay as they were");
  assert.equal(linked.proficiencies[0].name, "Swords");
  // An entry deleted from the library keeps its last words.
  assert.equal(linkLibrary(c, {}).augment.passives[0].name, "Steady");
});

test("Try it runs a Dice effect on your Strike's die", () => {
  const r = tryEffect({ name: "Searing", kind: "die", decay: "none", rules: [rule({ when: "hit", checks: [], actions: [{ kind: "damage", target: { who: "them" }, amount: { kind: "number", n: 2 } }] })] }, PRESET_EFFECTS);
  assert.ok(r.log.some((l) => l.includes("You's Searing triggers.")));
});

test("the library cleans what it reads, so a broken entry can't crash a screen", () => {
  const lib = effectLibrary({ odd: { name: "Odd", kind: "proficiency", decay: "none", rules: [{ id: "r", when: "roll", checks: [], actions: [{ kind: "power" }] }] } as unknown as EffectDef });
  assert.doesNotThrow(() => effectWarnings(lib.odd));
  assert.doesNotThrow(() => describeEffect(lib.odd, lib));
  assert.ok(lib["preset:burn"]);
});

test("effect builder menus list their options alphabetically, placeholders first", () => {
  const labels = (o: { label: string }[]) => o.map((x) => x.label);
  for (const list of [WHEN_OPTIONS, DIE_WHEN_OPTIONS, ACTION_OPTIONS, CHECK_OPTIONS, AMOUNT_OPTIONS]) {
    const sorted = labels(alphabetical(list));
    assert.deepEqual(sorted, [...sorted].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true })));
    assert.equal(sorted.length, list.length);
  }
  assert.equal(alphabetical(WHEN_OPTIONS)[0].label, "At the end of my turn");
  assert.deepEqual(labels(alphabetical([{ label: "Choose…" }, { label: "burn" }, { label: "Ash" }], 1)), ["Choose…", "Ash", "burn"]);
  // The constants themselves keep their order (blank picks and saved effects read them).
  assert.equal(WHEN_OPTIONS[0].value, "turnEnd");
});

test("a Passive says what it's for: Augment, Weapon or Armor, and only fits there", () => {
  assert.equal(blankEffect("passive", "armor").slot, "armor");
  assert.equal(blankEffect("passive").slot, undefined);
  assert.equal(blankEffect("status", "armor").slot, undefined, "only Passives have a slot");
  assert.equal(cleanEffect({ name: "Thick Hide", kind: "passive", slot: "armor", decay: "none", rules: [] }).slot, "armor");
  assert.equal(cleanEffect({ name: "Odd", kind: "passive", slot: "boots", decay: "none", rules: [] }).slot, undefined, "an unknown slot is dropped");
  assert.equal(cleanEffect({ name: "Burn", kind: "status", slot: "weapon", decay: "none", rules: [] }).slot, undefined);
  // A copy ("Make a variant") keeps it.
  assert.equal(copyEffect(cleanEffect({ name: "Edge", kind: "passive", slot: "weapon", decay: "none", rules: [] })).slot, "weapon");
  const weapon = { kind: "passive" as const, slot: "weapon" as const };
  assert.ok(passiveFits(weapon, "weapon"));
  assert.ok(!passiveFits(weapon, "armor"));
  assert.ok(!passiveFits(weapon, "augment"));
  // Passives saved before they had to say what they're for fit anywhere (no migration).
  for (const slot of ["augment", "weapon", "armor"] as const) assert.ok(passiveFits({ kind: "passive" }, slot));
  // A library entry that's gone or isn't a Passive isn't refused.
  assert.ok(passiveFits(undefined, "armor"));
});
