// Decks, turn phases, slotting and clashing. Run with `npm run test:engine`.
// Dice here have 1 side, so they always roll 1 and Final Power = 1 + Base Power.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Dice, DiceKind, Page, PageType } from "../shared/character.ts";
import { activeToken, applyAction, clashableDice, gmAsksClash, type Actor, type EngineContext, type Loadout } from "../shared/engine.ts";
import { STARTING_HAND } from "../shared/ruleset.ts";
import type { TableAction, TableState, Token } from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const p1: Actor = { uid: "p1", role: "player", displayName: "P1" };

let n = 0;
const die = (kind: DiceKind, fp: number, counter = false): Dice => ({ id: `d${n++}`, kind, counter, sides: 1, basePower: fp - 1 });
const page = (id: string, type: PageType, dice: Dice[], cost = 1): Page => ({ id, name: id, kind: "basic", cost, type, dice, effect: "" });
/** An Instant Page that reaches `range` tiles (with none, it targets only its user). */
const instant = (id: string, dice: Dice[], cost = 1, range = 6): Page => ({ ...page(id, "instant", dice, cost), instantRange: range });

function token(id: string, side: Token["side"], x: number, y: number, extra: Partial<Token> = {}): Token {
  return {
    id, name: id, side, x, y, color: "#fff",
    resources: { hp: 30, maxHp: 30, stagger: 20, maxStagger: 20, light: 5, maxLight: 5, sanity: 0, maxSanity: 15 },
    ...extra,
  };
}

/** Roland (player, always first) next to a Rat (enemy). */
function setup(playerPages: Page[], enemyPages: Page[] = [], deck?: string[], extra: Token[] = []) {
  const table: TableState = {
    map: { name: "m", width: 16, height: 10 },
    tokens: {
      roland: token("roland", "player", 2, 2, { ownerId: "p1", justice: 100 }),
      rat: token("rat", "enemy", 3, 2, { justice: -100, pages: enemyPages }),
      ...Object.fromEntries(extra.map((t) => [t.id, t])),
    },
    log: [],
  };
  const loadout: Loadout = {
    pages: Object.fromEntries(playerPages.map((p) => [p.id, p])),
    deck: deck ?? playerPages.flatMap((p) => Array(12 / playerPages.length).fill(p.id)),
    aux: [],
  };
  const ctx: EngineContext = { loadout: (id) => (id === "roland" ? loadout : undefined) };
  const act = (a: TableAction, who: Actor = p1) => applyAction(table, a, who, ctx);
  act({ type: "startCombat", tokenIds: ["roland", "rat", ...extra.map((t) => t.id)] }, gm);
  return { table, act, c: () => table.combat!, hp: (id: string) => table.tokens[id].resources.hp };
}

/** Play a card from Roland's hand by page id against the given targets. */
function play(s: ReturnType<typeof setup>, pageId: string, targets: string[]) {
  const card = s.c().decks.roland.hand.find((x) => x.pageId === pageId);
  assert.ok(card, `${pageId} in hand`);
  s.act({ type: "aim", source: "hand", cardId: card.id });
  s.act({ type: "slot", targets });
}

/** An enemy (run by the GM) uses a Page from its hand. */
function enemyUse(s: ReturnType<typeof setup>, tokenId: string, pageId: string, targets: string[]) {
  const card = s.c().decks[tokenId]?.hand.find((x) => x.pageId === pageId);
  assert.ok(card, `${pageId} in ${tokenId}'s hand`);
  s.act({ type: "aim", source: "hand", cardId: card.id }, gm);
  s.act({ type: "slot", targets }, gm);
}
const enemyPlay = (s: ReturnType<typeof setup>, pageId: string, targets: string[]) => enemyUse(s, "rat", pageId, targets);

const endTurn = (s: ReturnType<typeof setup>, who: Actor = gm) => s.act({ type: "endTurn" }, who);

test("players start with 3 Pages and draw 1 at each Upkeep; phases pass on their own to Combat Actions", () => {
  const s = setup([page("slash", "melee", [die("slash", 3)])]);
  const d = s.c().decks.roland;
  // Roland goes first, so his first Upkeep has already drawn: 3 + 1.
  assert.equal(d.hand.length, STARTING_HAND + 1);
  assert.equal(d.draw.length, 12 - STARTING_HAND - 1);
  assert.equal(s.c().phase, "actions");
  assert.equal(activeToken(s.table)!.id, "roland");
  endTurn(s, p1);
  assert.equal(activeToken(s.table)!.id, "rat");
  assert.equal(s.c().phase, "actions");
  endTurn(s);
  assert.equal(d === s.c().decks.roland ? d.hand.length : s.c().decks.roland.hand.length, STARTING_HAND + 2);
});

test("an empty Combat Deck reshuffles the discard pile; with both empty, no draw", () => {
  const s = setup([page("slash", "melee", [die("slash", 3)], 0)], [], ["slash", "slash", "slash", "slash"]);
  const deck = () => s.c().decks.roland;
  assert.equal(deck().hand.length, 4);
  assert.equal(deck().draw.length, 0);
  play(s, "slash", ["rat"]);
  endTurn(s, p1);
  endTurn(s); // Roland's turn: his Page resolves into the discard pile, then Upkeep reshuffles and draws it.
  assert.equal(deck().discard.length, 0);
  assert.equal(deck().hand.length, 4);
  endTurn(s, p1);
  endTurn(s); // Nothing left anywhere: no draw.
  assert.equal(deck().hand.length, 4);
});

test("slotting pays Light and holds the Page until the owner's next turn, then it hits One-Sided", () => {
  const s = setup([page("slash", "melee", [die("slash", 3), die("pierce", 4)], 2)]);
  play(s, "slash", ["rat"]);
  assert.equal(s.table.tokens.roland.resources.light, 3);
  assert.equal(s.c().slots.length, 1);
  assert.equal(s.hp("rat"), 30, "nothing happens until Roland's next turn");
  endTurn(s, p1);
  endTurn(s);
  assert.equal(s.hp("rat"), 30 - 3 - 4);
  assert.equal(s.c().slots.length, 0);
  assert.equal(s.c().decks.roland.discard.length, 1);
});

test("not enough Light, out of range, or not your turn: refused", () => {
  const s = setup([page("big", "melee", [die("slash", 3)], 9), page("slash", "melee", [die("slash", 3)])], [], ["big", "slash"]);
  assert.throws(() => play(s, "big", ["rat"]), /costs 9 Light/);
  s.table.tokens.rat.x = 8;
  assert.throws(() => play(s, "slash", ["rat"]), /out of range/);
  endTurn(s, p1);
  assert.throws(() => s.act({ type: "turnMove", x: 2, y: 4 }), /isn't your turn/);
});

test("Type Resistance multiplies damage", () => {
  const s = setup([page("blunt", "melee", [die("blunt", 10)])]);
  s.table.tokens.rat.resistances = { slash: 1, pierce: 1, blunt: 0.5 };
  play(s, "blunt", ["rat"]);
  endTurn(s, p1);
  endTurn(s);
  assert.equal(s.hp("rat"), 25);
});

test("slotting against a Speed Die holding a Page starts a Clash; the winner hits, Sanity +1/-1", () => {
  const s = setup([page("slash", "melee", [die("slash", 6)])], [page("bite", "melee", [die("pierce", 4)])]);
  endTurn(s, p1);
  enemyPlay(s, "bite", ["roland"]); // Rat slots first...
  endTurn(s);
  play(s, "slash", ["rat"]); // ...Roland slots against the Rat's die: Clash.
  assert.ok(s.c().slots.every((x) => x.clashWith));
  endTurn(s, p1); // Rat's turn: the clash resolves.
  assert.equal(s.hp("rat"), 24);
  assert.equal(s.hp("roland"), 30);
  assert.equal(s.table.tokens.roland.resources.sanity, 1);
  assert.equal(s.table.tokens.rat.resources.sanity, -1);
  assert.equal(s.c().slots.length, 0);
});

test("a Draw Negates both dice", () => {
  const s = setup([page("slash", "melee", [die("slash", 5)])], [page("bite", "melee", [die("pierce", 5)])]);
  endTurn(s, p1);
  enemyPlay(s, "bite", ["roland"]);
  endTurn(s);
  play(s, "slash", ["rat"]);
  endTurn(s, p1);
  assert.equal(s.hp("rat"), 30);
  assert.equal(s.hp("roland"), 30);
});

test("Block: losing reduces damage before Resistance; winning deals the difference as Stagger; vs Defensive deals its full power", () => {
  // Rat's Block 4 loses to Slash 7: 3 damage, halved by Resistance 0.5 -> 1.5, rounded up to 2.
  let s = setup([page("slash", "melee", [die("slash", 7)])], [page("guard", "melee", [die("block", 4)])]);
  s.table.tokens.rat.resistances = { slash: 0.5, pierce: 1, blunt: 1 };
  endTurn(s, p1);
  enemyPlay(s, "guard", ["roland"]);
  endTurn(s);
  play(s, "slash", ["rat"]);
  endTurn(s, p1);
  assert.equal(s.hp("rat"), 28);
  // Rat's Block 9 beats Slash 3: Roland takes 6 Stagger.
  s = setup([page("slash", "melee", [die("slash", 3)])], [page("guard", "melee", [die("block", 9)])]);
  endTurn(s, p1);
  enemyPlay(s, "guard", ["roland"]);
  endTurn(s);
  play(s, "slash", ["rat"]);
  endTurn(s, p1);
  assert.equal(s.table.tokens.roland.resources.stagger, 14);
  // Block 6 beats Evade 2: 6 Stagger.
  s = setup([page("dodge", "melee", [die("evade", 2)])], [page("guard", "melee", [die("block", 6)])]);
  endTurn(s, p1);
  enemyPlay(s, "guard", ["roland"]);
  endTurn(s);
  play(s, "dodge", ["rat"]);
  endTurn(s, p1);
  assert.equal(s.table.tokens.roland.resources.stagger, 14);
});

test("Evade: a win recovers Stagger and is Recycled against the next Offensive die; Evade vs Evade is always a Draw", () => {
  const s = setup([page("dodge", "melee", [die("evade", 8)])], [page("flurry", "melee", [die("slash", 3), die("slash", 4)])]);
  s.table.tokens.roland.resources.stagger = 10;
  endTurn(s, p1);
  enemyPlay(s, "flurry", ["roland"]);
  endTurn(s);
  play(s, "dodge", ["rat"]);
  endTurn(s, p1);
  // The one Evade beat both Slashes: +8 twice, capped at 20.
  assert.equal(s.table.tokens.roland.resources.stagger, 20);
  assert.equal(s.hp("roland"), 30);

  const t = setup([page("dodge", "melee", [die("evade", 9)])], [page("sidestep", "melee", [die("evade", 2)])]);
  endTurn(t, p1);
  enemyPlay(t, "sidestep", ["roland"]);
  endTurn(t);
  play(t, "dodge", ["rat"]);
  endTurn(t, p1);
  assert.equal(t.table.tokens.roland.resources.sanity, 0, "draw: no Sanity change");
});

test("Melee vs Ranged: a winning melee Offensive die deals no damage and goes to the bottom of its Page", () => {
  const s = setup([page("swing", "melee", [die("slash", 9), die("block", 2)])], [page("shot", "ranged", [die("pierce", 3), die("pierce", 3)])]);
  endTurn(s, p1);
  enemyPlay(s, "shot", ["roland"]);
  endTurn(s);
  play(s, "swing", ["rat"]);
  endTurn(s, p1);
  // Slash 9 beats Pierce 3 (no damage, to the bottom); Block 2 loses to Pierce 3 (1 damage);
  // the recycled Slash 9 is left over with no dice against it, so it hits: 9.
  assert.equal(s.hp("roland"), 29);
  assert.equal(s.hp("rat"), 21);
});

test("leftover Defensive dice become Counter Dice, which answer One-Sided attacks before the owner's next Upkeep, then are lost", () => {
  // Turn order: Roland, Rat, Wolf.
  const s = setup([page("guard", "melee", [die("slash", 5), die("block", 9)])], [page("bite", "melee", [die("pierce", 3)])]);
  s.table.tokens.wolf = token("wolf", "enemy", 2, 3, { justice: -200, pages: [page("maul", "melee", [die("blunt", 4), die("blunt", 4)])] });
  s.act({ type: "addCombatant", tokenId: "wolf" }, gm);
  endTurn(s, p1);
  enemyPlay(s, "bite", ["roland"]); // Rat targets Roland.
  endTurn(s);
  enemyUse(s, "wolf", "maul", ["roland"]); // Wolf attacks Roland One-Sided.
  endTurn(s);
  play(s, "guard", ["rat"]); // Round 2, Roland: clash with the Rat's Bite.
  endTurn(s, p1);
  // Rat's turn: Slash 5 beats Pierce 3; the Block 9 is left over and becomes a Counter Die.
  assert.equal(s.hp("rat"), 25);
  assert.equal(s.c().counters.roland.length, 1);
  endTurn(s);
  // Wolf's turn: its Maul is One-Sided, so the Counter Block 9 answers both Blunt 4s (recycled after winning).
  assert.equal(s.hp("roland"), 30);
  assert.equal(s.table.tokens.wolf.resources.stagger, 20 - 5 - 5);
  assert.equal((s.c().counters.roland ?? []).length, 0, "lost after the Maul resolved");
});

test("Counter Dice on a Page are stored when it's slotted and expire at the end of the owner's next Upkeep", () => {
  const s = setup([page("riposte", "melee", [die("slash", 2), die("slash", 6, true)])], [page("bite", "melee", [die("pierce", 3)])]);
  play(s, "riposte", ["rat"]);
  assert.equal(s.c().counters.roland.length, 1);
  endTurn(s, p1);
  // Rat attacks One-Sided (Roland's die holds a Page, but the Rat slotted against... Roland's die): it's a clash, so slot elsewhere:
  // Give the Rat a way to attack One-Sided by removing Roland's page first.
  s.c().slots = s.c().slots.filter((x) => x.ownerId !== "roland");
  enemyPlay(s, "bite", ["roland"]);
  endTurn(s); // Roland's Upkeep clears his Counter Dice.
  assert.equal((s.c().counters.roland ?? []).length, 0);
});

test("Mass Attack (Summation), 2 targets: clashes wait for the Mass owner's turn; a lower Page is Negated and hit, a higher one is unaffected", () => {
  // Turn order: Roland, Rat, Wolf.
  const s = setup([page("sweep", "massSummation", [die("slash", 5), die("slash", 5)])], [page("bite", "melee", [die("pierce", 3)])]);
  s.table.tokens.wolf = token("wolf", "enemy", 2, 3, { justice: -200, pages: [page("shield", "melee", [die("block", 20)])] });
  s.act({ type: "addCombatant", tokenId: "wolf" }, gm);
  play(s, "sweep", ["rat", "wolf"]);
  endTurn(s, p1);
  enemyPlay(s, "bite", ["roland"]); // Clashes with the Sweep (it's aimed at the Rat)...
  endTurn(s);
  enemyUse(s, "wolf", "shield", ["roland"]);
  endTurn(s);
  // ...and waited: Roland's turn resolves the Sweep. 10 vs Bite 3: Negated, Rat takes 5+5. 10 vs Shield 20: Wolf unaffected.
  assert.equal(s.hp("rat"), 20);
  assert.equal(s.hp("wolf"), 30);
  assert.equal(s.hp("roland"), 30, "the Bite never landed");
  const shield = s.c().slots.find((x) => x.ownerId === "wolf");
  assert.ok(shield && !shield.clashWith, "the Wolf's Page stays slotted for its own turn");
});

test("Mass Attack (Individual): each Mass die beats a lower target die and lands", () => {
  const s = setup([page("barrage", "massIndividual", [die("pierce", 6), die("pierce", 2)])], [page("claw", "melee", [die("slash", 4), die("slash", 4)])]);
  play(s, "barrage", ["rat"]);
  endTurn(s, p1);
  enemyPlay(s, "claw", ["roland"]);
  endTurn(s);
  // Pierce 6 vs Slash 4: lands for 6. Pierce 2 vs Slash 4: doesn't land.
  assert.equal(s.hp("rat"), 24);
});

/** A die with real sides, so a second roll would show up as a different number. */
const d20 = (kind: DiceKind): Dice => ({ id: `d${n++}`, kind, counter: false, sides: 20, basePower: 0 });

/** Roland, a Rat and a Wolf (no Page): Roland's Mass Attack aimed at both, the Rat answering it with `ratPage`. */
function massSetup(mass: Page, ratPage: Page) {
  const s = setup([mass], [ratPage]);
  s.table.tokens.wolf = token("wolf", "enemy", 2, 3, { justice: -200, resources: { hp: 500, maxHp: 500, stagger: 500, maxStagger: 500, light: 5, maxLight: 5, sanity: 0, maxSanity: 15 } });
  s.table.tokens.rat.resources = { ...s.table.tokens.rat.resources, hp: 500, maxHp: 500, stagger: 500, maxStagger: 500 };
  s.act({ type: "addCombatant", tokenId: "wolf" }, gm);
  play(s, mass.id, ["rat", "wolf"]);
  endTurn(s, p1);
  enemyPlay(s, ratPage.id, ["roland"]);
  endTurn(s);
  endTurn(s); // the Wolf passes; Roland's turn resolves the Mass Attack
  const fx = s.c().fx!.at(-1)!;
  return { s, fx };
}

test("Mass Attack (Summation): one roll is the check and the damage; every target plays in one animation", () => {
  for (let i = 0; i < 20; i++) {
    const { s, fx } = massSetup(page("sweep", "massSummation", [d20("slash"), d20("slash"), d20("slash")]), page("nip", "melee", [die("pierce", 2)]));
    assert.deepEqual(fx.targets, ["rat", "wolf"], "one animation for both targets");
    assert.equal(fx.a, "roland");
    assert.deepEqual(fx.pages, { rat: "nip" }, "only the Rat answers with a Page");
    // The check: all three dice at once, against the Rat's Page summed; the Wolf has nothing to answer with.
    const [check, ...hits] = fx.rounds;
    const powers = check.aDice!.map((d) => d.power);
    const total = powers.reduce((x, y) => x + y, 0);
    assert.equal(powers.length, 3);
    assert.equal(check.a, undefined);
    assert.deepEqual(check.vs!.rat.dice!.map((d) => d.power), [2]);
    assert.equal(check.vs!.rat.result, "a", `${total} beats 2`);
    assert.equal(check.vs!.wolf.result, "hit");
    // Then each die lands on both at once, with the number it rolled for the check.
    assert.deepEqual(hits.map((r) => r.a!.power), powers, "never rolled again");
    for (const r of hits) assert.deepEqual(Object.keys(r.vs!).sort(), ["rat", "wolf"]);
    assert.equal(s.hp("rat"), 500 - total);
    assert.equal(s.hp("wolf"), 500 - total);
    assert.equal(fx.rounds.at(-1)!.after!.wolf.resources.hp, s.hp("wolf"));
    assert.ok(!s.c().slots.some((x) => x.ownerId === "rat"), "the Nip was Negated");
  }
});

test("Mass Attack (Summation): a target whose Page sums higher holds and isn't hit; one die at a time on the rest", () => {
  const { s, fx } = massSetup(page("sweep", "massSummation", [die("slash", 3), die("slash", 4)]), page("wall", "melee", [die("block", 5), die("block", 5)]));
  const [check, ...hits] = fx.rounds;
  assert.deepEqual(check.vs!.rat.dice!.map((d) => d.power), [5, 5], "the Rat's dice are rolled together too");
  assert.equal(check.vs!.rat.result, "b");
  assert.equal(check.result, "hit", "it still lands on the Wolf");
  assert.deepEqual(hits.map((r) => [r.a!.power, Object.keys(r.vs!)]), [[3, ["wolf"]], [4, ["wolf"]]]);
  assert.equal(s.hp("rat"), 500);
  assert.equal(s.hp("wolf"), 493);
});

test("Mass Attack (Individual): each die is rolled once, checked against every target and lands with that number", () => {
  for (let i = 0; i < 20; i++) {
    const { s, fx } = massSetup(page("barrage", "massIndividual", [d20("pierce"), d20("pierce")]), page("claw", "melee", [die("slash", 10)]));
    assert.deepEqual(fx.targets, ["rat", "wolf"]);
    assert.deepEqual(fx.pages, { rat: "claw" });
    assert.equal(fx.rounds.length, 2, "one step per die, no separate check");
    const [first, second] = fx.rounds;
    // The first die meets the Claw and the unopposed Wolf at the same moment, with the same number.
    const fp1 = first.a!.power;
    assert.equal(first.vs!.rat.die!.power, 10);
    assert.equal(first.vs!.rat.result, fp1 > 10 ? "a" : fp1 === 10 ? "draw" : "b");
    assert.equal(first.vs!.wolf.result, "hit");
    // The Claw is used up: the second die lands on both.
    const fp2 = second.a!.power;
    assert.equal(second.vs!.rat.result, "hit");
    assert.equal(second.vs!.wolf.result, "hit");
    assert.equal(s.hp("wolf"), 500 - fp1 - fp2, "the Wolf takes exactly the rolled numbers");
    assert.equal(s.hp("rat"), 500 - (fp1 > 10 ? fp1 : 0) - fp2);
  }
});

/** The Rat's turn comes next, before Roland resolves his Mass Attack on his. */
function ratTurnNext(s: ReturnType<typeof setup>) {
  s.c().turn = s.c().order.findIndex((x) => x.tokenId === "roland");
  endTurn(s, p1);
  assert.equal(activeToken(s.table)!.id, "rat");
}

test("a Page that clashed with a Mass Attack waits for it on its own turn, even against a single target", () => {
  const s = setup([page("barrage", "massIndividual", [die("pierce", 6)])], [page("bite", "melee", [die("pierce", 3)])]);
  play(s, "barrage", ["rat"]);
  endTurn(s, p1);
  enemyPlay(s, "bite", ["roland"]); // clashes with the Barrage
  const bite = s.c().slots.find((x) => x.ownerId === "rat")!;
  assert.ok(bite.clashWith);
  ratTurnNext(s);
  assert.ok(s.c().slots.some((x) => x.id === bite.id), "the Bite is still slotted");
  assert.equal(s.hp("roland"), 30);
  endTurn(s); // Roland's turn: Pierce 6 beats Pierce 3 and lands
  assert.equal(s.hp("rat"), 24);
  assert.equal(s.hp("roland"), 30, "the Bite was Negated");
  assert.deepEqual(s.c().fx!.at(-1)!.targets, ["rat"]);
});

test("a Page slotted before a Mass Attack was aimed at its Speed Die still resolves on its owner's turn", () => {
  const s = setup([page("barrage", "massIndividual", [die("pierce", 6)])], [page("bite", "melee", [die("pierce", 3)])]);
  endTurn(s, p1);
  enemyPlay(s, "bite", ["roland"]);
  endTurn(s);
  play(s, "barrage", ["rat"]); // aimed at the Speed Die the Bite is on
  assert.ok(!s.c().slots.find((x) => x.ownerId === "rat")!.clashWith);
  ratTurnNext(s); // the Bite doesn't wait: it hits Roland One-Sided
  assert.ok(!s.c().slots.some((x) => x.ownerId === "rat"));
  assert.equal(s.hp("roland"), 27);
  endTurn(s); // Roland's turn: the Barrage lands unopposed
  assert.equal(s.hp("rat"), 24);
  const fx = s.c().fx!.at(-1)!;
  assert.deepEqual(fx.targets, ["rat"]);
  assert.deepEqual(fx.pages, {}, "nothing left to answer it with");
});

test("Instant Pages resolve right away and never clash", () => {
  const s = setup([instant("jab", [die("blunt", 4)])], [page("bite", "melee", [die("pierce", 3)])]);
  endTurn(s, p1);
  enemyPlay(s, "bite", ["roland"]);
  endTurn(s);
  play(s, "jab", ["rat"]);
  assert.equal(s.hp("rat"), 26);
  assert.ok(!s.c().slots.some((x) => x.ownerId === "roland"));
});

test("a character targeted by an enemy's (non-Mass) Page can't move", () => {
  const s = setup([page("slash", "melee", [die("slash", 3)])], [page("bite", "melee", [die("pierce", 3)])]);
  endTurn(s, p1);
  enemyPlay(s, "bite", ["roland"]);
  endTurn(s);
  assert.throws(() => s.act({ type: "turnMove", x: 2, y: 4 }), /can't move/);
});

test("Dash is gone: an old client sending it is refused and nothing changes", () => {
  const s = setup([page("slash", "melee", [die("slash", 3)])], []);
  const before = s.c().movementLeft;
  const light = s.table.tokens.roland.resources.light;
  assert.throws(() => s.act({ type: "dash" } as never), /Unknown action/);
  assert.equal(s.c().movementLeft, before);
  assert.equal(s.table.tokens.roland.resources.light, light);
});

test("at 0 Health a character is Knocked Out: their Pages are discarded and their turns skipped", () => {
  const s = setup([page("slash", "melee", [die("slash", 40)])], [page("bite", "melee", [die("pierce", 3)])]);
  play(s, "slash", ["rat"]);
  endTurn(s, p1);
  enemyPlay(s, "bite", ["roland"]);
  endTurn(s); // Clash: Slash 40 beats Bite 3 and knocks the Rat out.
  assert.ok(s.table.tokens.rat.status?.knockedOut);
  endTurn(s, p1);
  assert.equal(activeToken(s.table)!.id, "roland", "the Rat's turn was skipped");
});

test("players can't act on an enemy's turn; the GM uses the enemy's hand", () => {
  const s = setup([page("slash", "melee", [die("slash", 3)])], [page("bite", "melee", [die("pierce", 3)])]);
  endTurn(s, p1);
  const card = s.c().decks.rat.hand[0];
  assert.throws(() => s.act({ type: "aim", source: "hand", cardId: card.id }), /isn't your turn/);
  enemyPlay(s, "bite", ["roland"]);
  assert.equal(s.c().slots.length, 1);
});

test("Offensive dice also deal Stagger damage, scaled by Stagger Resistance; a losing Block reduces both", () => {
  const s = setup([page("blunt", "melee", [die("blunt", 10)])]);
  s.table.tokens.rat.resistances = { slash: 1, pierce: 1, blunt: 0.5 };
  s.table.tokens.rat.staggerResistances = { slash: 1, pierce: 1, blunt: 2 };
  play(s, "blunt", ["rat"]);
  endTurn(s, p1);
  endTurn(s);
  assert.equal(s.hp("rat"), 25, "10 × 0.5");
  assert.equal(s.table.tokens.rat.resources.stagger, 0, "10 × 2 = 20 Stagger");
  assert.ok(s.table.tokens.rat.status?.staggered);

  const t = setup([page("slash", "melee", [die("slash", 7)])], [page("guard", "melee", [die("block", 4)])]);
  endTurn(t, p1);
  enemyPlay(t, "guard", ["roland"]);
  endTurn(t);
  play(t, "slash", ["rat"]);
  endTurn(t, p1);
  assert.equal(t.hp("rat"), 27, "7 - 4 = 3 damage");
  // Block lost (Sanity aside): 3 Stagger from the hit.
  assert.equal(t.table.tokens.rat.resources.stagger, 17);
});

test("Mass Attack (Summation) tie: the target is unaffected, like a higher sum", () => {
  const s = setup([page("sweep", "massSummation", [die("slash", 3), die("slash", 3)])], [page("guard", "melee", [die("block", 6)])]);
  s.table.tokens.wolf = token("wolf", "enemy", 2, 3, { justice: -200, pages: [page("howl", "melee", [die("blunt", 1)])] });
  s.act({ type: "addCombatant", tokenId: "wolf" }, gm);
  play(s, "sweep", ["rat", "wolf"]);
  endTurn(s, p1);
  enemyPlay(s, "guard", ["roland"]); // clashes with the Sweep, which waits
  endTurn(s);
  endTurn(s); // Wolf passes
  // Roland's turn: Sweep 6 vs Guard 6, a tie. The Rat isn't affected; its Guard stays slotted.
  assert.equal(s.hp("rat"), 30);
  assert.ok(s.table.log.some((l) => l.includes("Tie: rat is unaffected.")));
  const guard = s.c().slots.find((x) => x.ownerId === "rat");
  assert.ok(guard && !guard.clashWith);
});

test("enemies have decks too: 3 Pages to start, 1 more each Upkeep, no size limit", () => {
  const bite = page("bite", "melee", [die("pierce", 3)]);
  const s = setup([page("slash", "melee", [die("slash", 3)])], [bite]);
  s.table.tokens.rat.deck = [{ pageId: "bite", copies: 40 }];
  // Re-run combat so the new deck is used.
  s.act({ type: "endCombat" }, gm);
  s.act({ type: "startCombat", tokenIds: ["roland", "rat"] }, gm);
  assert.equal(s.c().decks.rat.hand.length, 3);
  assert.equal(s.c().decks.rat.draw.length, 37);
  endTurn(s, p1);
  assert.equal(s.c().decks.rat.hand.length, 4);
});

test("placing an enemy template makes independent, numbered copies; removing one removes only it", () => {
  const s = setup([page("slash", "melee", [die("slash", 3)])]);
  const template = {
    name: "Thug", color: "#a33", maxHp: 12, maxStagger: 8, maxLight: 2, maxSanity: 10, justice: 2,
    resistances: { slash: 1, pierce: 2, blunt: 0.5 }, staggerResistances: { slash: 1, pierce: 1, blunt: 1 },
    pages: [page("club", "melee", [die("blunt", 4)])], deck: [{ pageId: "club", copies: 20 }],
  };
  s.act({ type: "spawnEnemy", templateId: "thug", template, x: 8, y: 8 }, gm);
  s.act({ type: "spawnEnemy", templateId: "thug", template, x: 8, y: 8 }, gm);
  const thugs = Object.values(s.table.tokens).filter((t) => t.templateId === "thug");
  assert.deepEqual(thugs.map((t) => t.name).sort(), ["Thug", "Thug 2"]);
  assert.notDeepEqual([thugs[0].x, thugs[0].y], [thugs[1].x, thugs[1].y], "placed on different tiles");
  assert.equal(thugs[0].resources.hp, 12);
  s.act({ type: "setResources", tokenId: thugs[0].id, patch: { hp: 3 } }, gm);
  assert.equal(thugs[1].resources.hp, 12, "each copy has its own Health");
  assert.notEqual(thugs[0].pages, thugs[1].pages, "copies don't share Page lists");
  s.act({ type: "removeToken", tokenId: thugs[0].id }, gm);
  assert.ok(!s.table.tokens[thugs[0].id] && s.table.tokens[thugs[1].id]);
  assert.throws(() => s.act({ type: "spawnEnemy", templateId: "thug", template, x: 1, y: 1 }), /GM only/);
});

test("using a Tool's Auxiliary Page tells the host which item, so its uses can count down", () => {
  const used: string[] = [];
  const table: TableState = {
    map: { name: "m", width: 16, height: 10 },
    tokens: {
      roland: token("roland", "player", 2, 2, { ownerId: "p1", justice: 100 }),
      rat: token("rat", "enemy", 3, 2, { justice: -100, pages: [page("bite", "melee", [die("pierce", 3)])] }),
    },
    log: [],
  };
  const grenade = instant("grenade", [die("blunt", 5)]);
  const ctx: EngineContext = {
    loadout: (id) => (id === "roland" ? { pages: { grenade }, deck: [], aux: [{ pageId: "grenade", itemId: "item-1" }] } : undefined),
    onToolUsed: (tokenId, itemId) => used.push(`${tokenId}:${itemId}`),
  };
  applyAction(table, { type: "startCombat", tokenIds: ["roland", "rat"] }, gm, ctx);
  const card = table.combat!.decks.roland.aux[0];
  applyAction(table, { type: "aim", source: "aux", cardId: card.id }, p1, ctx);
  applyAction(table, { type: "slot", targets: ["rat"] }, p1, ctx);
  assert.deepEqual(used, ["roland:item-1"]);
  assert.equal(table.tokens.rat.resources.hp, 25);
  assert.equal(table.combat!.decks.roland.aux.length, 0, "gone until combat ends");
});

test("a Proficiency's Page sits in the Auxiliary Deck with no Tool to count down", () => {
  const used: string[] = [];
  const table: TableState = {
    map: { name: "m", width: 16, height: 10 },
    tokens: {
      roland: token("roland", "player", 2, 2, { ownerId: "p1", justice: 100 }),
      rat: token("rat", "enemy", 3, 2, { justice: -100, pages: [page("bite", "melee", [die("pierce", 3)])] }),
    },
    log: [],
  };
  const flurry = instant("flurry", [die("slash", 5)]);
  const ctx: EngineContext = {
    loadout: (id) => (id === "roland" ? { pages: { flurry }, deck: [], aux: [{ pageId: "flurry" }] } : undefined),
    onToolUsed: (tokenId, itemId) => used.push(`${tokenId}:${itemId}`),
  };
  applyAction(table, { type: "startCombat", tokenIds: ["roland", "rat"] }, gm, ctx);
  const card = table.combat!.decks.roland.aux[0];
  assert.equal(card.itemId, undefined);
  applyAction(table, { type: "aim", source: "aux", cardId: card.id }, p1, ctx);
  applyAction(table, { type: "slot", targets: ["rat"] }, p1, ctx);
  assert.deepEqual(used, [], "no inventory Tool to use up");
  assert.equal(table.tokens.rat.resources.hp, 25);
  assert.equal(table.combat!.decks.roland.aux.length, 0, "used once per combat");
});

test("E.G.O. Pages are locked until the GM unlocks them, then used once per combat", () => {
  const ego = instant("ego", [die("slash", 8)], 0);
  const table: TableState = {
    map: { name: "m", width: 16, height: 10 },
    tokens: {
      roland: token("roland", "player", 2, 2, { ownerId: "p1", justice: 100 }),
      rat: token("rat", "enemy", 3, 2, { justice: -100, pages: [page("bite", "melee", [die("pierce", 3)])] }),
    },
    log: [],
  };
  const ctx: EngineContext = { loadout: (id) => (id === "roland" ? { pages: { ego }, deck: [], aux: [], ego: ["ego"] } : undefined) };
  applyAction(table, { type: "startCombat", tokenIds: ["roland", "rat"] }, gm, ctx);
  const deck = table.combat!.decks.roland;
  assert.equal(deck.ego!.length, 1);
  assert.throws(() => applyAction(table, { type: "aim", source: "ego", cardId: deck.ego![0].id }, p1, ctx), /locked until the GM unlocks them/);
  assert.throws(() => applyAction(table, { type: "unlockEgo", tokenId: "roland", on: true }, p1, ctx), /GM only/);
  applyAction(table, { type: "unlockEgo", tokenId: "roland", on: true }, gm, ctx);
  assert.match(table.log.at(-1)!, /roland's E.G.O. Pages are unlocked/);
  applyAction(table, { type: "aim", source: "ego", cardId: deck.ego![0].id }, p1, ctx);
  applyAction(table, { type: "slot", targets: ["rat"] }, p1, ctx);
  assert.equal(table.tokens.rat.resources.hp, 22);
  assert.equal(table.combat!.decks.roland.ego!.length, 0);
  assert.equal(table.combat!.decks.roland.egoUsed!.length, 1);
});

test("players pick which Speed Die a Page goes on; a taken die is refused", () => {
  const s = setup([page("slash", "melee", [die("slash", 3)], 0)], [], ["slash", "slash", "slash", "slash"]);
  s.c().order.find((x) => x.tokenId === "roland")!.dice = 2;
  const [a, b] = s.c().decks.roland.hand;
  s.act({ type: "aim", source: "hand", cardId: a.id, die: 1 });
  s.act({ type: "slot", targets: ["rat"] });
  assert.equal(s.c().slots[0].die, 1);
  assert.throws(() => s.act({ type: "aim", source: "hand", cardId: b.id, die: 1 }), /Speed Die 2 isn't free/);
  s.act({ type: "aim", source: "hand", cardId: b.id, die: 0 });
  s.act({ type: "slot", targets: ["rat"] });
  assert.deepEqual(s.c().slots.map((x) => x.die).sort(), [0, 1]);
});

test("Story Rolls add the chosen Stat and go in the log; players roll only for themselves", () => {
  const table: TableState = { map: { name: "m", width: 8, height: 8 }, tokens: { roland: token("roland", "player", 1, 1, { ownerId: "p1" }) }, log: [] };
  const ctx: EngineContext = { loadout: () => ({ pages: {}, deck: [], aux: [], stats: { insight: 3 } }) };
  applyAction(table, { type: "storyRoll", tokenId: "roland", stat: "insight" }, p1, ctx);
  const m = table.log.at(-1)!.match(/Insight Story Roll: (\d+)\+3 = (\d+)/);
  assert.ok(m && Number(m[2]) === Number(m[1]) + 3 && Number(m[1]) >= 1 && Number(m[1]) <= 20, table.log.at(-1));
  assert.throws(() => applyAction(table, { type: "storyRoll", tokenId: "roland", stat: "insight" }, { uid: "p2", role: "player", displayName: "P2" }, ctx), /your own/);
});

test("the GM sets Effects on any token; players can't", () => {
  const table: TableState = { map: { name: "m", width: 8, height: 8 }, tokens: { roland: token("roland", "player", 1, 1, { ownerId: "p1" }) }, log: [] };
  applyAction(table, { type: "setEffects", tokenId: "roland", effects: [{ id: "e1", name: "Bleed", count: 3, description: "Lose 1 HP per die", duration: "2 turns" }] }, gm);
  assert.deepEqual(table.tokens.roland.effects, [{ id: "e1", name: "Bleed", count: 3, description: "Lose 1 HP per die", duration: "2 turns" }]);
  assert.throws(() => applyAction(table, { type: "setEffects", tokenId: "roland", effects: [] }, p1), /GM only/);
});

test("clashing with a Page aimed at someone else redirects it to the clasher", () => {
  const olivier = token("olivier", "player", 3, 3, { justice: -50 });
  const s = setup([page("slash", "melee", [die("slash", 5)])], [page("bite", "melee", [die("pierce", 2)])], undefined, [olivier]);
  endTurn(s, p1); // Roland
  endTurn(s); // Olivier
  enemyPlay(s, "bite", ["olivier"]);
  endTurn(s); // Rat
  play(s, "slash", ["rat"]);
  const bite = s.c().slots.find((x) => x.ownerId === "rat")!;
  const slash = s.c().slots.find((x) => x.ownerId === "roland")!;
  assert.equal(bite.clashWith, slash.id);
  assert.equal(slash.clashWith, bite.id);
  assert.deepEqual(bite.targets.map((t) => t.tokenId), ["roland"]);
  assert.ok(s.table.log.some((l) => l.includes("roland redirects rat's bite")));
});

test("each resolution is recorded die by die for the clash animation", () => {
  const s = setup([page("slash", "melee", [die("slash", 5), die("block", 3)])], [page("bite", "melee", [die("pierce", 2)])]);
  play(s, "slash", ["rat"]);
  endTurn(s, p1);
  enemyPlay(s, "bite", ["roland"]); // clashes with Roland's die
  endTurn(s);
  // Roland's turn: his Page resolves first, so he's side a.
  const fx = s.c().fx!.at(-1)!;
  assert.equal(fx.a, "roland");
  assert.equal(fx.b, "rat");
  assert.equal(fx.pageA, "slash");
  assert.equal(fx.pageB, "bite");
  assert.deepEqual(
    fx.rounds.map((r) => [r.a?.power, r.b?.power, r.result]),
    [[5, 2, "a"]],
  );
  assert.equal(s.c().fxSeq, fx.id);
  // A One-Sided hit is recorded too.
  play(s, "slash", ["rat"]);
  endTurn(s, p1);
  endTurn(s);
  const hit = s.c().fx!.at(-1)!;
  assert.equal(hit.pageB, undefined);
  assert.deepEqual(hit.rounds.map((r) => [r.a?.power, r.result]), [[5, "hit"]]);
});

test("Staggered: Pages discarded, can't act, Resistances 2x; recovers at the second Upkeep with full Stagger Resist", () => {
  const s = setup([page("poke", "melee", [die("slash", 1)])], [page("smash", "melee", [die("blunt", 9)]), instant("jab", [die("slash", 3)])]);
  const roland = s.table.tokens.roland;
  roland.resources.stagger = 3;
  play(s, "poke", ["rat"]);
  endTurn(s, p1);
  enemyPlay(s, "smash", ["roland"]); // clashes with Roland's die
  endTurn(s);
  // Roland's turn: his Page loses the clash in Resolve, he's Staggered, his Upkeep counts 1 and he can't act.
  assert.equal(roland.status?.staggered, true);
  assert.equal(roland.status?.staggerUpkeeps, 1);
  assert.equal(activeToken(s.table)!.id, "rat");
  assert.equal(s.c().phase, "actions");
  assert.ok(s.table.log.some((l) => l.includes("roland is Staggered and can't act")));
  // Resistances are 2x while Staggered.
  const hp = s.hp("roland");
  enemyPlay(s, "jab", ["roland"]);
  assert.equal(s.hp("roland"), hp - 6);
  endTurn(s);
  // Second Upkeep: recovered, Stagger Resist full, and it's his turn to act.
  assert.equal(roland.status?.staggered, false);
  assert.equal(roland.resources.stagger, roland.resources.maxStagger);
  assert.equal(activeToken(s.table)!.id, "roland");
  assert.equal(s.c().phase, "actions");
  endTurn(s, p1);
  const hp2 = s.hp("roland");
  enemyPlay(s, "jab", ["roland"]);
  assert.equal(s.hp("roland"), hp2 - 3);
});

test("Staggered on someone else's turn: their slotted Page is discarded and the Clash becomes One-Sided", () => {
  const s = setup([page("poke", "melee", [die("slash", 1)])], [page("smash", "melee", [die("blunt", 9)]), instant("jab", [die("slash", 3)])]);
  const roland = s.table.tokens.roland;
  play(s, "poke", ["rat"]);
  endTurn(s, p1);
  enemyPlay(s, "smash", ["roland"]);
  roland.resources.stagger = 2;
  enemyPlay(s, "jab", ["roland"]); // Staggers Roland now
  assert.equal(roland.status?.staggered, true);
  assert.equal(s.c().slots.filter((x) => x.ownerId === "roland").length, 0);
  const smash = s.c().slots.find((x) => x.ownerId === "rat")!;
  assert.equal(smash.clashWith, undefined);
  const discards = s.c().decks.roland.discard.length;
  const hp = s.hp("roland");
  endTurn(s);
  // Roland's first Upkeep while Staggered: skipped, straight to the Rat's turn, where Smash lands One-Sided at 2x.
  assert.equal(roland.status?.staggerUpkeeps, 1);
  assert.equal(s.c().decks.roland.discard.length, discards);
  assert.equal(activeToken(s.table)!.id, "rat");
  assert.equal(s.hp("roland"), hp - 18);
});

test("Staggered: the log says a Page was discarded only when one was slotted", () => {
  // Slotted: discarded, and the log says so.
  const s = setup([page("poke", "melee", [die("slash", 1)])], [page("smash", "melee", [die("blunt", 9)]), instant("jab", [die("slash", 3)])]);
  play(s, "poke", ["rat"]);
  endTurn(s, p1);
  s.table.tokens.roland.resources.stagger = 2;
  const discards = s.c().decks.roland.discard.length;
  enemyPlay(s, "jab", ["roland"]);
  assert.equal(s.c().decks.roland.discard.length, discards + 1);
  assert.ok(s.table.log.some((l) => l.includes("roland's slotted Page is discarded")));
  assert.ok(!s.table.log.some((l) => l.includes("Pages are discarded")));

  // Nothing slotted: no discard line.
  const t = setup([page("poke", "melee", [die("slash", 1)])], [page("smash", "melee", [die("blunt", 9)]), instant("jab", [die("slash", 3)])]);
  endTurn(t, p1);
  t.table.tokens.roland.resources.stagger = 2;
  enemyUse(t, "rat", "jab", ["roland"]);
  assert.equal(t.table.tokens.roland.status?.staggered, true);
  assert.ok(t.table.log.some((l) => l.includes("roland is Staggered!")));
  assert.ok(!t.table.log.some((l) => l.includes("discarded")));
});

test("each recorded die carries both characters' state after it, so damage can be shown when the animation reaches it", () => {
  const s = setup([page("slash", "melee", [die("slash", 5), die("pierce", 4)])], [page("bite", "melee", [die("pierce", 2)])]);
  play(s, "slash", ["rat"]);
  endTurn(s, p1);
  enemyPlay(s, "bite", ["roland"]);
  endTurn(s);
  const fx = s.c().fx!.at(-1)!;
  assert.equal(fx.before!.rat.resources.hp, 30);
  // Die 1 wins the clash (5 vs 2), die 2 lands unopposed (4).
  assert.deepEqual(fx.rounds.map((r) => r.result), ["a", "hit"]);
  assert.equal(fx.rounds[0].after!.rat.resources.hp, 25);
  assert.equal(fx.rounds[1].after!.rat.resources.hp, 21);
  assert.equal(fx.rounds[1].after!.rat.resources.hp, s.hp("rat"));
  assert.equal(fx.rounds[0].after!.roland.resources.sanity, 1, "Clash Win +1 Sanity");
});

test("a die's own VFX rides along on the recorded clash, so the table can play it as that die lands", () => {
  const s = setup([page("slash", "melee", [{ ...die("slash", 5), vfxId: "spark" }, die("pierce", 4)])], [page("bite", "melee", [die("pierce", 2)])]);
  play(s, "slash", ["rat"]);
  endTurn(s, p1);
  enemyPlay(s, "bite", ["roland"]);
  endTurn(s);
  const fx = s.c().fx!.at(-1)!;
  assert.equal(fx.rounds[0].a!.vfx, "spark");
  assert.equal(fx.rounds[1].a!.vfx, undefined);
  assert.equal(fx.rounds[0].b!.vfx, undefined);
});

test("sides: allies are with the party, neutrals oppose everyone", async () => {
  const { opposed } = await import("../shared/combat.ts");
  assert.equal(opposed("player", "ally"), false);
  assert.equal(opposed("player", "enemy"), true);
  assert.equal(opposed("ally", "enemy"), true);
  assert.equal(opposed("neutral", "player"), true);
  assert.equal(opposed("enemy", "enemy"), false);
});

/** Roland, a Rat, and Angela: an ally of Roland's next to the Rat, who goes last. */
const withAngela = (playerPages: Page[], enemyPages: Page[]) =>
  setup(playerPages, enemyPages, undefined, [token("angela", "ally", 3, 3, { justice: -200, pages: [page("guard", "melee", [die("block", 2)])] })]);

test("an unopposed attack doesn't clash: both Pages land One-Sided on their owners' turns", () => {
  const s = withAngela([page("slash", "melee", [die("slash", 6)])], [page("bite", "melee", [die("pierce", 4)])]);
  endTurn(s, p1);
  enemyPlay(s, "bite", ["angela"]);
  while (activeToken(s.table)!.id !== "roland") endTurn(s);
  const card = s.c().decks.roland.hand.find((x) => x.pageId === "slash")!;
  s.act({ type: "aim", source: "hand", cardId: card.id });
  s.act({ type: "slot", targets: ["rat"], unopposed: true });
  assert.ok(s.c().slots.every((x) => !x.clashWith), "no Clash");
  assert.match(s.table.log.at(-1)!, /unopposed/);
  endTurn(s, p1); // Rat's turn: the Bite hits Angela.
  assert.equal(s.hp("angela"), 26);
  assert.equal(s.hp("rat"), 30);
  while (activeToken(s.table)!.id !== "roland") endTurn(s); // Roland's turn: the Slash hits the Rat.
  assert.equal(s.hp("rat"), 24);
  assert.equal(s.c().slots.length, 0);
});

test("a player can't attack Unopposed someone whose Page is aimed at them: they have to Clash with it", () => {
  const s = setup([page("slash", "melee", [die("slash", 6)])], [page("bite", "melee", [die("pierce", 4)])]);
  endTurn(s, p1);
  enemyPlay(s, "bite", ["roland"]);
  endTurn(s);
  const card = s.c().decks.roland.hand.find((x) => x.pageId === "slash")!;
  s.act({ type: "aim", source: "hand", cardId: card.id });
  assert.throws(() => s.act({ type: "slot", targets: ["rat"], unopposed: true }), /rat's Speed Die 1 holds a Page aimed at roland: Clash with it/);
  assert.equal(s.c().decks.roland.hand.some((x) => x.id === card.id), true, "nothing was paid or played");
  s.act({ type: "slot", targets: ["rat"] });
  const bite = s.c().slots.find((x) => x.pageId === "bite")!;
  assert.equal(s.c().slots.find((x) => x.ownerId === "roland")!.clashWith, bite.id);
});

test("with a Page aimed at you on one Speed Die, you can still Clash with their other die; with no die chosen it goes to the one aimed at you", () => {
  const s = withAngela([page("slash", "melee", [die("slash", 6)])], [page("bite", "melee", [die("pierce", 4)]), page("claw", "melee", [die("slash", 2)])]);
  s.c().order.find((x) => x.tokenId === "rat")!.dice = 2;
  endTurn(s, p1);
  enemyPlay(s, "claw", ["angela"]); // Die 1, at Angela.
  enemyPlay(s, "bite", ["roland"]); // Die 2, at Roland.
  while (activeToken(s.table)!.id !== "roland") endTurn(s);
  const snapshot = structuredClone(s.table);
  // With no die chosen, it goes to the Page aimed at Roland, not the first die.
  const card = s.c().decks.roland.hand.find((x) => x.pageId === "slash")!;
  s.act({ type: "aim", source: "hand", cardId: card.id });
  s.act({ type: "slot", targets: ["rat"] });
  const bite = s.c().slots.find((x) => x.pageId === "bite")!;
  assert.equal(s.c().slots.find((x) => x.ownerId === "roland")!.clashWith, bite.id);
  assert.equal(s.c().slots.find((x) => x.pageId === "claw")!.targets[0].tokenId, "angela");
  // Or Clash with the Rake aimed at Angela, which redirects it.
  Object.assign(s.table, structuredClone(snapshot));
  const again = s.c().decks.roland.hand.find((x) => x.pageId === "slash")!;
  s.act({ type: "aim", source: "hand", cardId: again.id });
  s.act({ type: "slot", targets: ["rat"], targetDie: 0 });
  const claw = s.c().slots.find((x) => x.pageId === "claw")!;
  assert.equal(s.c().slots.find((x) => x.ownerId === "roland")!.clashWith, claw.id);
  assert.equal(claw.targets[0].tokenId, "roland");
});

test("with two Speed Dice, you can go Unopposed onto the one that isn't aimed at you", () => {
  const s = withAngela([page("slash", "melee", [die("slash", 6)])], [page("bite", "melee", [die("pierce", 4)]), page("claw", "melee", [die("slash", 2)])]);
  s.c().order.find((x) => x.tokenId === "rat")!.dice = 2;
  endTurn(s, p1);
  enemyPlay(s, "claw", ["angela"]); // Die 1, at Angela.
  enemyPlay(s, "bite", ["roland"]); // Die 2, at Roland.
  while (activeToken(s.table)!.id !== "roland") endTurn(s);
  const card = s.c().decks.roland.hand.find((x) => x.pageId === "slash")!;
  s.act({ type: "aim", source: "hand", cardId: card.id });
  assert.throws(() => s.act({ type: "slot", targets: ["rat"], targetDie: 1, unopposed: true }), /Speed Die 2 holds a Page aimed at roland/);
  s.act({ type: "slot", targets: ["rat"], targetDie: 0, unopposed: true });
  const slash = s.c().slots.find((x) => x.ownerId === "roland")!;
  assert.equal(slash.clashWith, undefined);
  assert.equal(slash.targets[0].die, 0);
  assert.equal(s.c().slots.find((x) => x.pageId === "claw")!.targets[0].tokenId, "angela", "the Rake still faces Angela");
  assert.match(s.table.log.at(-1)!, /unopposed/);
});

test("Unopposed with no die chosen goes onto the first die not aimed at you", () => {
  const s = withAngela([page("slash", "melee", [die("slash", 6)])], [page("bite", "melee", [die("pierce", 4)])]);
  s.c().order.find((x) => x.tokenId === "rat")!.dice = 2;
  endTurn(s, p1);
  enemyPlay(s, "bite", ["roland"]); // Die 1, at Roland; die 2 is empty.
  while (activeToken(s.table)!.id !== "roland") endTurn(s);
  const card = s.c().decks.roland.hand.find((x) => x.pageId === "slash")!;
  s.act({ type: "aim", source: "hand", cardId: card.id });
  s.act({ type: "slot", targets: ["rat"], unopposed: true });
  assert.equal(s.c().slots.find((x) => x.ownerId === "roland")!.targets[0].die, 1);
});

test("once the Page aimed at you is in a Clash, you can attack its owner Unopposed again", () => {
  const s = withAngela([page("slash", "melee", [die("slash", 6)]), page("jab", "melee", [die("pierce", 3)])], [page("bite", "melee", [die("pierce", 4)])]);
  s.c().order.find((x) => x.tokenId === "roland")!.dice = 2;
  endTurn(s, p1);
  enemyPlay(s, "bite", ["roland"]);
  while (activeToken(s.table)!.id !== "roland") endTurn(s);
  const hand = s.c().decks.roland.hand;
  const slash = hand.find((x) => x.pageId === "slash") ?? hand[0];
  s.act({ type: "aim", source: "hand", cardId: slash.id });
  s.act({ type: "slot", targets: ["rat"] }); // Clash with the Bite.
  const next = s.c().decks.roland.hand[0];
  s.act({ type: "aim", source: "hand", cardId: next.id });
  s.act({ type: "slot", targets: ["rat"], unopposed: true });
  assert.match(s.table.log.at(-1)!, /unopposed/);
});

test("the GM has full control: their character can go Unopposed even onto a player's Page aimed at it", () => {
  const goblin = token("goblin", "enemy", 1, 2, { justice: -150, pages: [page("stab", "melee", [die("pierce", 3)])] });
  const s = setup([page("slash", "melee", [die("slash", 6)])], [page("bite", "melee", [die("pierce", 4)])], undefined, [goblin]);
  play(s, "slash", ["rat"]); // Roland's Page is aimed at the Rat.
  endTurn(s, p1);
  // Tapping Roland asks the GM: Clash with his Page, or go Unopposed.
  const bite = s.c().decks.rat.hand.find((x) => x.pageId === "bite")!;
  s.act({ type: "aim", source: "hand", cardId: bite.id }, gm);
  assert.equal(gmAsksClash(s.table, "roland"), true);
  assert.deepEqual(clashableDice(s.table, s.table.tokens.rat, "roland"), [0]);
  // The Rat is targeted by Roland, but the GM may still pick Unopposed: no Clash, both land One-Sided.
  s.act({ type: "slot", targets: ["roland"], unopposed: true }, gm);
  const slash = s.c().slots.find((x) => x.ownerId === "roland")!;
  assert.equal(s.c().slots.find((x) => x.ownerId === "rat")!.clashWith, undefined);
  assert.equal(slash.clashWith, undefined);
  assert.equal(slash.targets[0].tokenId, "rat", "Roland's Page still faces the Rat");
  assert.match(s.table.log.at(-1)!, /rat slots bite against roland, unopposed/);
  endTurn(s);
  // The Goblin isn't targeted: it can go Unopposed too, leaving Roland's Page aimed at the Rat.
  assert.equal(activeToken(s.table)!.id, "goblin");
  const stab = s.c().decks.goblin.hand.find((x) => x.pageId === "stab")!;
  s.act({ type: "aim", source: "hand", cardId: stab.id }, gm);
  s.act({ type: "slot", targets: ["roland"], unopposed: true }, gm);
  assert.equal(s.c().slots.find((x) => x.ownerId === "goblin")!.clashWith, undefined);
  assert.match(s.table.log.at(-1)!, /goblin slots stab against roland, unopposed/);
});

test("the GM can still choose to Clash with a player's Page aimed at their character", () => {
  const s = setup([page("slash", "melee", [die("slash", 6)])], [page("bite", "melee", [die("pierce", 4)])]);
  play(s, "slash", ["rat"]);
  endTurn(s, p1);
  const bite = s.c().decks.rat.hand.find((x) => x.pageId === "bite")!;
  s.act({ type: "aim", source: "hand", cardId: bite.id }, gm);
  s.act({ type: "slot", targets: ["roland"], targetDie: 0 }, gm);
  const slash = s.c().slots.find((x) => x.ownerId === "roland")!;
  assert.equal(s.c().slots.find((x) => x.ownerId === "rat")!.clashWith, slash.id);
  assert.equal(slash.clashWith, s.c().slots.find((x) => x.ownerId === "rat")!.id);
});

test("the GM's screen asks Clash or Unopposed only when the target holds a Page it could Clash with", () => {
  const s = setup([page("slash", "melee", [die("slash", 6)]), page("sweep", "massSummation", [die("slash", 3)])], [page("bite", "melee", [die("pierce", 4)]), page("howl", "massSummation", [die("slash", 2)])]);
  endTurn(s, p1); // Roland slots nothing.
  const bite = s.c().decks.rat.hand.find((x) => x.pageId === "bite")!;
  s.act({ type: "aim", source: "hand", cardId: bite.id }, gm);
  assert.equal(gmAsksClash(s.table, "roland"), false, "an empty Speed Die: the tap just attacks");
  // A Mass Attack being aimed never asks.
  s.act({ type: "clearAim" }, gm);
  const howl = s.c().decks.rat.hand.find((x) => x.pageId === "howl");
  assert.ok(howl, "howl in the Rat's hand");
  s.act({ type: "aim", source: "hand", cardId: howl.id }, gm);
  assert.equal(gmAsksClash(s.table, "roland"), false);
  s.act({ type: "clearAim" }, gm);
  // Nothing aimed: nothing to ask.
  assert.equal(gmAsksClash(s.table, "roland"), false);
});

test("the forced Clash still holds for players, and for the GM acting for a player's character", () => {
  const s = setup([page("slash", "melee", [die("slash", 6)])], [page("bite", "melee", [die("pierce", 4)])]);
  endTurn(s, p1);
  enemyPlay(s, "bite", ["roland"]);
  endTurn(s);
  const card = s.c().decks.roland.hand.find((x) => x.pageId === "slash")!;
  s.act({ type: "aim", source: "hand", cardId: card.id });
  assert.equal(gmAsksClash(s.table, "rat"), false, "a player's Page isn't the GM's to choose");
  assert.throws(() => s.act({ type: "slot", targets: ["rat"], unopposed: true }, gm), /Clash with it/);
  assert.throws(() => s.act({ type: "slot", targets: ["rat"], unopposed: true }), /Clash with it/);
});

test("a single-target Page can clash with the target's chosen Speed Die", () => {
  const s = setup([page("slash", "melee", [die("slash", 6)])], [page("bite", "melee", [die("pierce", 4)]), page("claw", "melee", [die("slash", 2)])]);
  s.c().order.find((x) => x.tokenId === "rat")!.dice = 2;
  endTurn(s, p1);
  enemyPlay(s, "bite", ["roland"]); // Die 1
  enemyPlay(s, "claw", ["roland"]); // Die 2
  endTurn(s);
  const card = s.c().decks.roland.hand.find((x) => x.pageId === "slash")!;
  s.act({ type: "aim", source: "hand", cardId: card.id });
  assert.throws(() => s.act({ type: "slot", targets: ["rat"], targetDie: 2 }), /no Speed Die 3/);
  s.act({ type: "slot", targets: ["rat"], targetDie: 1 });
  const slash = s.c().slots.find((x) => x.ownerId === "roland")!;
  const claw = s.c().slots.find((x) => x.pageId === "claw")!;
  const bite = s.c().slots.find((x) => x.pageId === "bite")!;
  assert.equal(slash.clashWith, claw.id);
  assert.equal(slash.targets[0].die, 1);
  assert.equal(bite.clashWith, undefined, "the Page on the other die is left alone");
});

test("slotting without a chosen die still clashes with the target's first Speed Die", () => {
  const s = setup([page("slash", "melee", [die("slash", 6)])], [page("bite", "melee", [die("pierce", 4)]), page("claw", "melee", [die("slash", 2)])]);
  s.c().order.find((x) => x.tokenId === "rat")!.dice = 2;
  endTurn(s, p1);
  enemyPlay(s, "bite", ["roland"]);
  enemyPlay(s, "claw", ["roland"]);
  endTurn(s);
  play(s, "slash", ["rat"]);
  const bite = s.c().slots.find((x) => x.pageId === "bite")!;
  assert.equal(s.c().slots.find((x) => x.ownerId === "roland")!.clashWith, bite.id);
});

test("the combat keeps a tally for the Discord summary: damage dealt and best roll, and players never get it", async () => {
  const { tableForPlayers } = await import("../shared/secrets.ts");
  const s = setup([page("slash", "melee", [die("slash", 3), die("pierce", 4)], 2)]);
  play(s, "slash", ["rat"]);
  endTurn(s, p1);
  endTurn(s);
  assert.equal(s.hp("rat"), 30 - 3 - 4);
  assert.deepEqual(s.c().tally?.roland, { won: 0, dealt: 7, best: 4 });
  assert.equal(tableForPlayers(s.table).combat?.tally, undefined);
});
