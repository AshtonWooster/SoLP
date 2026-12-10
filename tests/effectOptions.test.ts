// The newer automated effect options (shared/effects.ts): Power for dice on a used Page, "for every X
// stacks", rounding up, % Health / Stagger / Sanity, OR between checks, rolls and Max rolls, Panic
// recovery, straight-line movement, "When something happens near…", different Pages, how many copies
// of a Passive work, and Pages that reach farther. Run with `npm run test:engine`.
// Dice here have 1 side, so they always roll 1 (their Max) and Final Power = 1 + Base Power.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Dice, DiceKind, Page } from "../shared/character.ts";
import { applyAction, type Actor, type EngineContext, type Loadout } from "../shared/engine.ts";
import { checkGroups, cleanEffect, describeEffect, effectWarnings, type Action, type Check, type EffectDef, type Rule } from "../shared/effects.ts";
import { withWeaponRanges } from "../shared/ruleset.ts";
import type { Effect, TableAction, TableState, Token } from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const p1: Actor = { uid: "p1", role: "player", displayName: "P1" };

let n = 0;
const die = (kind: DiceKind, fp: number): Dice => ({ id: `d${n++}`, kind, counter: false, sides: 1, basePower: fp - 1 });
const slash = (fp: number, extra: Partial<Page> = {}): Page => ({ id: "slash", name: "Slash", kind: "basic", cost: 0, type: "melee", dice: [die("slash", fp)], effect: "", ...extra });
const status = (defId: string, count: number): Effect => ({ id: `e${n++}`, defId, name: defId, count, description: "" });
const rule = (r: Omit<Rule, "id">): Rule => ({ id: `r${n++}`, ...r });
const passive = (rules: Omit<Rule, "id">[], extra: Partial<EffectDef> = {}): EffectDef => ({ name: "P", kind: "passive", decay: "none", cost: 1, rules: rules.map(rule), ...extra });
const mark: EffectDef = { name: "Mark", kind: "status", decay: "none", rules: [] };
const res = (hp: number, extra: Partial<Token["resources"]> = {}): Token["resources"] => ({ hp, maxHp: 30, stagger: 20, maxStagger: 20, light: 3, maxLight: 5, sanity: 0, maxSanity: 15, ...extra });

function token(id: string, side: Token["side"], x: number, extra: Partial<Token> = {}): Token {
  return { id, name: id, side, x, y: 2, color: "#fff", resources: res(30), ...extra };
}

/** Roland (player, always first) next to a Rat (enemy). */
function setup(opts: { roland?: Partial<Token>; rat?: Partial<Token>; page?: Page; library?: Record<string, EffectDef>; passives?: string[]; deck?: string[] } = {}) {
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
  const loadout: Loadout = { pages: { [page.id]: page }, deck: opts.deck ?? Array(12).fill(page.id), aux: [], passiveEffects: opts.passives, stats: { justice: 4 } };
  const ctx: EngineContext = { loadout: (id) => (id === "roland" ? loadout : undefined), effectDef: (id) => library[id as keyof typeof library] };
  const act = (a: TableAction, who: Actor = p1) => applyAction(table, a, who, ctx);
  act({ type: "startCombat", tokenIds: ["roland", "rat"] }, gm);
  const t = (id: string) => table.tokens[id];
  return {
    table,
    act,
    t,
    hp: (id: string) => t(id).resources.hp,
    /** Roland slots his Page on the Rat; it hits One-Sided at the start of his next turn. */
    attack: () => {
      const card = table.combat!.decks.roland.hand.find((c) => c.pageId === page.id)!;
      act({ type: "aim", source: "hand", cardId: card.id });
      act({ type: "slot", targets: ["rat"] });
    },
    /** Roland's attack lands: his turn ends, the Rat's turn ends, and his next turn starts by resolving it. */
    land() {
      this.attack();
      act({ type: "endTurn" }, p1);
      act({ type: "endTurn" }, gm);
    },
  };
}

const onHit = (actions: Action[], checks: Check[] = []) => passive([{ when: "hit", checks, actions }]);
const extra = (amount: Action["amount"]): Action => ({ kind: "extraDamage", amount });

test("Dice on the Page gain or lose Power when it's used: every die, or a random one", () => {
  const up = setup({ library: { up: passive([{ when: "use", checks: [], actions: [{ kind: "pagePower", amount: { kind: "number", n: 2 }, pick: "all" }] }]) }, passives: ["up"] });
  up.attack();
  assert.deepEqual(Object.values(up.table.combat!.slots.find((s) => s.ownerId === "roland")!.power!), [2], "kept on the slotted Page");
  up.act({ type: "endTurn" }, p1);
  up.act({ type: "endTurn" }, gm);
  assert.equal(up.hp("rat"), 30 - 7);
  const down = setup({ library: { down: passive([{ when: "use", checks: [], actions: [{ kind: "pageLowerPower", amount: { kind: "number", n: 1 }, pick: "random", count: 1 }] }]) }, passives: ["down"] });
  down.land();
  assert.equal(down.hp("rat"), 30 - 4);
  // A Page used with nothing changing it keeps no power entry, as before.
  const plain = setup();
  plain.attack();
  assert.equal(plain.table.combat!.slots[0].power, undefined);
});

test("For every X stacks of an Effect, rounded down or up, on them, me, allies or enemies", () => {
  const every = (round?: "up", whose: "them" | "enemies" | "allies" = "them") =>
    setup({ rat: { effects: [status("mark", 4)] }, library: { p: onHit([extra({ kind: "effectStacks", n: 1, effectId: "mark", whose, per: 3, ...(round ? { round } : {}) })]) }, passives: ["p"] });
  const downS = every();
  downS.land();
  assert.equal(downS.hp("rat"), 30 - 5 - 1, "4 Mark ÷ 3, rounded down");
  const upS = every("up");
  upS.land();
  assert.equal(upS.hp("rat"), 30 - 5 - 2, "4 Mark ÷ 3, rounded up");
  const enemies = every(undefined, "enemies");
  enemies.land();
  assert.equal(enemies.hp("rat"), 30 - 5 - 1, "the Rat is Roland's only enemy");
  const allies = every(undefined, "allies");
  allies.land();
  assert.equal(allies.hp("rat"), 30 - 5, "Roland has no allies with Mark");
});

test("% Health, Stagger and Sanity: as checks and as amounts", () => {
  const staggerFull = setup({ library: { p: onHit([extra({ kind: "number", n: 3 })], [{ kind: "health", gauge: "stagger", whose: "them", cmp: "atLeast", n: 100 }]) }, passives: ["p"] });
  staggerFull.land();
  assert.equal(staggerFull.hp("rat"), 30 - 8);
  const sanity = setup({ library: { p: onHit([extra({ kind: "number", n: 3 })], [{ kind: "health", gauge: "sanity", cmp: "atLeast", n: 50 }]) }, passives: ["p"] });
  sanity.land();
  assert.equal(sanity.hp("rat"), 30 - 5, "Roland's Sanity is 0%");
  const lost = setup({ rat: { resources: res(15) }, library: { p: onHit([extra({ kind: "percent", gauge: "health", whose: "them", lost: true, per: 10 })]) }, passives: ["p"] });
  lost.land();
  assert.equal(lost.hp("rat"), 15 - 5 - 5, "50% of their Health lost ÷ 10");
});

test("checks can be joined with OR as well as AND; AND goes together first", () => {
  const no: Check = { kind: "health", whose: "them", cmp: "atMost", n: 25 };
  const yes: Check = { kind: "round", cmp: "atLeast", n: 1 };
  const run = (checks: Check[]) => {
    const s = setup({ library: { p: onHit([extra({ kind: "number", n: 3 })], checks) }, passives: ["p"] });
    s.land();
    return 30 - s.hp("rat") - 5;
  };
  assert.equal(run([no, { ...yes, or: true }]), 3, "false OR true");
  assert.equal(run([no, yes]), 0, "false AND true");
  assert.equal(run([yes, no, { ...yes, or: true }]), 3, "(true AND false) OR true");
  assert.equal(run([no, { ...yes, or: true }, no]), 0, "false OR (true AND false)");
  assert.deepEqual(checkGroups([no, { ...yes, or: true }, no]).map((g) => g.length), [1, 2]);
  assert.equal(cleanEffect(passive([{ when: "hit", checks: [{ ...yes, or: true }], actions: [] }])).rules[0].checks[0].or, undefined, "the first check can't be an OR");
});

test("When a die of mine rolls its Max, and what the die rolled", () => {
  const max = setup({ library: { p: passive([{ when: "rollMax", checks: [], actions: [{ kind: "addPower", amount: { kind: "number", n: 3 } }] }]) }, passives: ["p"] });
  max.land();
  assert.equal(max.hp("rat"), 30 - 8, "a 1-sided die always rolls its Max");
  const rolled = (n: number) => {
    const s = setup({ library: { p: passive([{ when: "rolled", checks: [{ kind: "rolled", cmp: "atLeast", n }], actions: [{ kind: "addPower", amount: { kind: "event" } }] }]) }, passives: ["p"] });
    s.land();
    return 30 - s.hp("rat");
  };
  assert.equal(rolled(1), 6, "rolled 1: +1 Power (that many)");
  assert.equal(rolled(2), 5);
  assert.ok(effectWarnings(passive([{ when: "hit", checks: [{ kind: "rolled", cmp: "atLeast", n: 4 }], actions: [] }], { name: "x" })).some((w) => w.includes("What the die rolled")));
});

test("Recover from Panic", () => {
  const s = setup({
    roland: { resources: res(30, { sanity: -15 }), status: { panic: true, panicType: 4, panicUpkeeps: 0 } },
    library: { p: passive([{ when: "turnEnd", checks: [], actions: [{ kind: "unpanic", target: { who: "me" }, amount: { kind: "number", n: 1 } }] }]) },
    passives: ["p"],
  });
  s.act({ type: "endTurn" }, p1);
  assert.equal(s.t("roland").status?.panic, false);
  assert.equal(s.t("roland").resources.sanity, 0);
});

test("tiles moved in a straight line this turn, from where the turn started", () => {
  const s = setup({ roland: { resources: res(10) }, library: { p: passive([{ when: "turnEnd", checks: [{ kind: "moved", cmp: "atLeast", n: 2 }], actions: [{ kind: "heal", target: { who: "me" }, amount: { kind: "moved" } }] }]) }, passives: ["p"] });
  s.act({ type: "turnMove", x: 2, y: 6 });
  s.act({ type: "turnMove", x: 2, y: 5 });
  s.act({ type: "endTurn" }, p1);
  assert.equal(s.hp("roland"), 13, "moved 4 then back 1: 3 tiles from the start");
  const still = setup({ roland: { resources: res(10) }, library: { p: passive([{ when: "turnEnd", checks: [{ kind: "moved", cmp: "atLeast", n: 2 }], actions: [{ kind: "heal", target: { who: "me" }, amount: { kind: "number", n: 5 } }] }]) }, passives: ["p"] });
  still.act({ type: "turnMove", x: 2, y: 3 });
  still.act({ type: "endTurn" }, p1);
  assert.equal(still.hp("roland"), 10, "1 tile isn't enough");
});

test("When something happens near…: within range of me, or of an ally or enemy", () => {
  // The Rat bites whoever moves within 2 tiles of it.
  const bite = passive([{ when: "nearby", near: { event: "moves", range: 2, of: "me" }, checks: [], actions: [{ kind: "damage", target: { who: "them" }, amount: { kind: "number", n: 2 } }] }]);
  const close = setup({ rat: { passiveEffects: ["bite"] }, library: { bite } });
  close.act({ type: "turnMove", x: 2, y: 3 });
  assert.equal(close.hp("roland"), 28);
  const far = setup({ rat: { passiveEffects: ["bite"] }, library: { bite } });
  far.act({ type: "turnMove", x: 2, y: 8 });
  assert.equal(far.hp("roland"), 30);
  // Roland heals when someone within 2 tiles of an enemy of his is hit... the Rat is that enemy, and the one hit.
  const ofEnemy = setup({
    roland: { resources: res(20) },
    library: { p: passive([{ when: "nearby", near: { event: "hit", range: 2, of: "me" }, checks: [{ kind: "side", side: "enemies" }], actions: [{ kind: "heal", target: { who: "me" }, amount: { kind: "number", n: 4 } }] }]) },
    passives: ["p"],
  });
  ofEnemy.land();
  assert.equal(ofEnemy.hp("roland"), 24);
  assert.match(describeEffect(bite), /^When someone within 2 tiles of me moves, they take 2 damage\./);
});

test("different Pages in my decks", () => {
  const check = (n: number, deck: string[]) => {
    const s = setup({ library: { p: onHit([extra({ kind: "number", n: 3 })], [{ kind: "unique", cmp: "atLeast", n }]) }, passives: ["p"], deck });
    s.land();
    return 30 - s.hp("rat") - 5;
  };
  assert.equal(check(1, Array(12).fill("slash")), 3);
  assert.equal(check(2, Array(12).fill("slash")), 0);
});

test("a Passive can say how many copies of it work", () => {
  const heal = (maxCopies?: number) => {
    const s = setup({ roland: { resources: res(10) }, library: { p: passive([{ when: "turnEnd", checks: [], actions: [{ kind: "heal", target: { who: "me" }, amount: { kind: "number", n: 1 } }] }], maxCopies ? { maxCopies } : {}) }, passives: ["p", "p", "p"] });
    s.act({ type: "endTurn" }, p1);
    return s.hp("roland") - 10;
  };
  assert.equal(heal(), 3, "every copy works, as before");
  assert.equal(heal(2), 2);
  assert.match(describeEffect(passive([], { maxCopies: 5 })), /Up to 5 copies of this work at once\./);
});

test("Pages reach farther: all my Pages, by type or name, or a Weapon's own", () => {
  const range = (def: Partial<EffectDef>, page: Page = slash(5)) => {
    const s = setup({ library: { p: passive([], def) }, passives: ["p"], page, rat: { x: 9 } });
    return s.table.combat!.pages[page.id].range;
  };
  assert.equal(range({ reach: { n: 3 } }), 4);
  assert.equal(range({ reach: { n: 3, type: "ranged" } }), undefined, "a Melee Page is left as it is");
  assert.equal(range({ reach: { n: 2, text: "sla" } }), 3);
  assert.equal(range({ reach: { n: 2, text: "stab" } }), undefined);
  // Made for a Weapon: only that Weapon's Pages.
  assert.equal(range({ slot: "weapon", reach: { n: 2 } }), undefined);
  assert.equal(range({ slot: "weapon", reach: { n: 2 } }, slash(5, { weaponEffects: ["p"] })), 3);
  // In reach, the Page can be slotted on someone farther away.
  const s = setup({ library: { p: passive([], { reach: { n: 6 } }) }, passives: ["p"], rat: { x: 9 } });
  s.attack();
  assert.equal(s.table.combat!.slots.length, 1);
  const [page] = withWeaponRanges({ weapons: [{ id: "w", name: "W", passives: [{ id: "x", name: "P", cost: 1, description: "", effectId: "p" }], pages: [slash(5)] } as never] }, [slash(5)]);
  assert.deepEqual(page.weaponEffects, ["p"]);
  assert.match(describeEffect(passive([], { slot: "weapon", reach: { n: 2, type: "melee" } })), /This Weapon's Melee Pages reach 2 tiles farther\./);
});

test("the new pieces survive cleaning, and old effects come out of cleaning as they went in", () => {
  const def = passive(
    [
      { when: "nearby", near: { event: "gains", range: 3, of: "ally" }, effectId: "mark", checks: [{ kind: "health", gauge: "sanity", cmp: "atMost", n: -50 }, { kind: "unique", cmp: "atLeast", n: 8, all: true, or: true }], actions: [{ kind: "unpanic", target: { who: "them" }, amount: { kind: "number", n: 1 } }] },
      { when: "use", checks: [{ kind: "moved", whose: "them", cmp: "atMost", n: 0 }], actions: [{ kind: "pagePower", amount: { kind: "effectStacks", n: 1, effectId: "mark", whose: "allies", per: 2, round: "up" }, pick: "random", count: 2 }] },
      { when: "rollMax", checks: [{ kind: "rolled", cmp: "atLeast", n: 6 }], actions: [{ kind: "addPower", amount: { kind: "percent", gauge: "stagger", whose: "them", per: 10 } }] },
    ],
    { name: "All of it", maxCopies: 5, reach: { n: 2, type: "ranged", text: "Shot" } },
  );
  assert.deepEqual(cleanEffect(def), def);
  assert.equal(
    describeEffect(def, { mark }),
    "When someone within 3 tiles of one of my allies gains Mark, if my Sanity is at most -50%, or if I have at least 8 different Pages across my decks, they recover from Panic. " +
      "When I use a Page, if they moved at most 0 tiles in a straight line this turn, 2 random dice on the Page get +1 Power for every 2 Mark on my allies (rounded up). " +
      "When a die of mine rolls its Max, if the die rolled at least 6, the die gets +Power equal to their Stagger Resist % ÷ 10. " +
      'My Ranged Pages with "Shot" in their name reach 2 tiles farther. Up to 5 copies of this work at once.',
  );
  // An older effect has none of the new fields, and gets none.
  const old = passive([{ when: "hit", checks: [{ kind: "health", whose: "them", cmp: "atMost", n: 50 }], actions: [extra({ kind: "effectStacks", n: 1, effectId: "mark", whose: "me", per: 2 })] }], { name: "Old" });
  assert.deepEqual(cleanEffect(old), old);
});
