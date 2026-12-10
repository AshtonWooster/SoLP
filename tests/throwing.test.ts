// Throwing a Weapon (rulebook, Act 8; Ashton's answer 8A, 9 December): a character can throw their
// Weapon with one of its Melee or Ranged Pages. The Page becomes Ranged, reaches Fortitude + (10 − Rank)
// tiles and rolls every die with disadvantage. Their other slotted Pages from that Weapon are Negated,
// it lands next to the target on the side nearest the thrower, and its Pages can't be used until they
// pick it up (free, on their turn, standing next to it). A core rule: always on, no Game setting.
// Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import type { Dice, DiceKind, Page, PageType, Weapon } from "../shared/character.ts";
import { applyAction, throwLanding, type Actor, type EngineContext, type Loadout } from "../shared/engine.ts";
import { SWITCHES, newGameSettings } from "../shared/gameSettings.ts";
import { pageToLibrary } from "../shared/pageLibrary.ts";
import { DEFAULT_STAT_FORMULAS } from "../shared/formulas.ts";
import { asThrown, blankNpc, blankWeapon, canThrow, npcSpawnData, throwRange, withWeaponRanges } from "../shared/ruleset.ts";
import type { NpcTemplate, TableAction, TableState, Token } from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const p2: Actor = { uid: "p2", role: "player", displayName: "P2" };

let n = 0;
const die = (kind: DiceKind, fp: number, sides = 1): Dice => ({ id: `d${n++}`, kind, counter: false, sides, basePower: fp - sides });
const page = (id: string, type: PageType, dice: Dice[], extra: Partial<Page> = {}): Page => ({ id, name: id, kind: "basic", cost: 0, type, dice, effect: "", ...extra });

function token(id: string, side: Token["side"], x: number, extra: Partial<Token> = {}): Token {
  return {
    id, name: id, side, x, y: 2, color: "#fff",
    resources: { hp: 40, maxHp: 40, stagger: 30, maxStagger: 30, light: 5, maxLight: 5, sanity: 0, maxSanity: 15 },
    ...extra,
  };
}

/** Angela's Sword: a Melee Jab, a Ranged Shot and a Mass Attack Sweep. */
function sword(): Weapon {
  return {
    ...blankWeapon(),
    id: "sword",
    name: "Sword",
    pages: [page("jab", "melee", [die("slash", 3)]), page("shot", "ranged", [die("pierce", 2)]), page("sweep", "massSummation", [die("slash", 2)])],
  };
}

/** Angela (player, Fortitude 3, Rank 9: throws 4 tiles) at x 1 and a Rat at `ratX`, on row 2. */
function setup(o: { ratX?: number; dice?: number; ammo?: boolean } = {}) {
  const w = sword();
  const pages = withWeaponRanges({ weapons: [w] }, w.pages, { throwRange: throwRange(3, 9) });
  const table: TableState = {
    map: { name: "m", width: 12, height: 6 },
    tokens: {
      angela: token("angela", "player", 1, { ownerId: "p2", justice: 200 }),
      rat: token("rat", "enemy", o.ratX ?? 5, { justice: -100, pages: [page("bite", "melee", [die("pierce", 1)])] }),
    },
    log: [],
  };
  const angela: Loadout = {
    pages: Object.fromEntries(pages.map((p) => [p.id, p])),
    deck: Array.from({ length: 12 }, (_, i) => pages[i % 3].id),
    aux: [],
    stats: { fortitude: 3 },
    rank: 9,
  };
  const ctx: EngineContext = {
    loadout: (id) => (id === "angela" ? angela : undefined),
    rangedAmmo: () => !!o.ammo,
    sheets: { players: () => ["p2"], sheet: () => ({ ahn: 0, inventory: { items: [] } }), item: () => undefined } as unknown as EngineContext["sheets"],
  };
  const act = (a: TableAction, who: Actor = gm) => applyAction(table, a, who, ctx);
  act({ type: "startCombat", tokenIds: ["angela", "rat"] });
  if (o.dice) table.combat!.order.find((x) => x.tokenId === "angela")!.dice = o.dice;
  return { table, act, c: () => table.combat!, logged: (s: string) => table.log.some((l) => l.includes(s)) };
}
type S = ReturnType<typeof setup>;

/** Puts a copy of `pageId` in Angela's hand and aims it. */
function aim(s: S, pageId: string, die?: number) {
  const deck = s.c().decks.angela;
  if (!deck.hand.some((x) => x.pageId === pageId)) deck.hand.push(...deck.draw.splice(deck.draw.findIndex((x) => x.pageId === pageId), 1));
  const card = deck.hand.find((x) => x.pageId === pageId)!;
  s.act({ type: "aim", source: "hand", cardId: card.id, ...(die !== undefined ? { die } : {}) }, p2);
  return card;
}

function toAngela(s: S) {
  s.act({ type: "endTurn" }, p2);
  while (s.table.combat && s.c().order[s.c().turn]?.tokenId !== "angela") s.act({ type: "endTurn" });
}

function rigged<T>(roll: number, fn: () => T): T {
  const m = mock.method(globalThis.crypto, "getRandomValues", (buf: Uint32Array) => ((buf[0] = roll - 1), buf));
  try {
    return fn();
  } finally {
    m.mock.restore();
  }
}

test("throw range is Fortitude + (10 − Rank), never below 1 (answer 8A)", () => {
  assert.equal(throwRange(3, 9), 4);
  assert.equal(throwRange(3, 1), 12, "a stronger character (lower Rank) throws farther");
  assert.equal(throwRange(0, 9), 1);
  assert.equal(throwRange(2, undefined), 3, "a missing Rank counts as 9");
  assert.equal(throwRange(-5, 9), 1, "never below 1");
  assert.equal(throwRange(undefined, 5), 5);
});

test("Throwing a Weapon is a core rule: no Game setting", () => {
  assert.ok(!SWITCHES.some((x) => /throw/i.test(String(x.key))));
  assert.ok(!Object.keys(newGameSettings()).some((k) => /throw/i.test(k)));
});

test("a Weapon's Pages carry their Weapon and throw range in combat; Mass Attacks and other Pages can't be thrown", () => {
  const w = sword();
  const out = withWeaponRanges({ weapons: [w] }, [...w.pages, page("kick", "melee", [die("blunt", 1)])], { throwRange: 4 });
  const [jab, shot, sweep, kick] = out;
  assert.deepEqual([jab.weaponId, jab.weaponName, jab.throwRange], ["sword", "Sword", 4]);
  assert.equal(shot.throwRange, 4);
  assert.equal(sweep.weaponId, "sword", "a Mass Attack still knows its Weapon, so it's Negated when the Weapon flies");
  assert.equal(sweep.throwRange, undefined);
  assert.equal(kick.weaponId, undefined, "a Page not on a Weapon is left alone");
  assert.deepEqual([canThrow(jab), canThrow(shot), canThrow(sweep), canThrow(kick)], [true, true, false, false]);
  // Without a throw range (callers that don't ask), the Pages are what they were before.
  assert.deepEqual(withWeaponRanges({ weapons: [w] }, w.pages), w.pages);
  // The combat-only fields don't go into the Page library.
  const saved = pageToLibrary(asThrown(jab));
  for (const k of ["weaponId", "weaponName", "throwRange", "thrown"]) assert.ok(!(k in saved), k);
});

test("an enemy placed from a template can throw its Weapon too, with its own Fortitude and Rank", () => {
  const w = sword();
  const base = blankNpc();
  const t: NpcTemplate = { ...base, name: "Thug", rank: 7, primary: { ...base.primary, fortitude: 2 }, weapons: [w], deck: [{ pageId: "jab", copies: 12 }] };
  const jab = npcSpawnData(t, DEFAULT_STAT_FORMULAS).pages.find((p) => p.id === "jab")!;
  assert.equal(jab.throwRange, 5);
  assert.equal(jab.weaponId, "sword");
});

test("a thrown Page becomes Ranged with the throw's reach, rolls with disadvantage, and the Weapon lands next to the target", () => {
  const s = setup({ ratX: 5 });
  aim(s, "jab");
  assert.throws(() => s.act({ type: "slot", targets: ["rat"] }, p2), /out of range/, "a Melee Jab doesn't reach 4 tiles");
  s.act({ type: "aimThrow", on: true }, p2);
  assert.equal(s.c().aim?.thrown, true);
  s.act({ type: "slot", targets: ["rat"] }, p2);
  const thrown = s.c().pages["jab~thrown"];
  assert.equal(thrown.type, "ranged");
  assert.equal(thrown.range, 4);
  assert.equal(thrown.thrown, true);
  assert.equal(s.c().pages.jab.type, "melee", "the card itself is unchanged");
  assert.ok(s.logged("angela will throw their Sword with jab: Ranged, 4 tiles, every die rolled with disadvantage."));
  assert.equal(s.c().thrown, undefined, "it's still in her hand until the Page is used");
  const hp = s.table.tokens.rat.resources.hp;
  rigged(1, () => toAngela(s));
  assert.ok(s.logged("angela rolls with disadvantage"));
  assert.ok(s.table.tokens.rat.resources.hp < hp, "it hits");
  assert.deepEqual(s.c().thrown, [{ tokenId: "angela", weaponId: "sword", name: "Sword", x: 4, y: 2 }]);
  assert.ok(s.logged("angela throws their Sword! It lands at (5, 3)."));
});

test("throwing a Weapon Negates its owner's other slotted Pages from it", () => {
  const s = setup({ ratX: 5, dice: 2 });
  aim(s, "shot", 1);
  s.act({ type: "slot", targets: ["rat"] }, p2);
  aim(s, "jab", 0);
  s.act({ type: "aimThrow", on: true }, p2);
  s.act({ type: "slot", targets: ["rat"] }, p2);
  assert.equal(s.c().slots.filter((x) => x.ownerId === "angela").length, 2);
  rigged(1, () => toAngela(s));
  assert.ok(s.logged("angela's shot is Negated: the Sword is in the air."));
  assert.ok(!s.logged("angela uses shot"));
});

test("a thrown Weapon's Pages can't be used until it's picked up: free, on your turn, standing next to it", () => {
  const s = setup({ ratX: 5 });
  aim(s, "jab");
  s.act({ type: "aimThrow", on: true }, p2);
  s.act({ type: "slot", targets: ["rat"] }, p2);
  rigged(1, () => toAngela(s));
  const deck = s.c().decks.angela;
  deck.hand.push(...deck.draw.splice(deck.draw.findIndex((x) => x.pageId === "shot"), 1));
  const card = deck.hand.find((x) => x.pageId === "shot")!;
  assert.throws(() => s.act({ type: "aim", source: "hand", cardId: card.id }, p2), /threw their Sword: pick it up/);
  // Too far away: it's at (4, 2) and she's at (1, 2).
  assert.throws(() => s.act({ type: "pickUpWeapon", weaponId: "sword" }, p2), /must stand next to the Sword/);
  s.act({ type: "move", tokenId: "angela", x: 3, y: 2 }, p2);
  assert.equal(s.table.tokens.angela.x, 3);
  const movement = s.c().movementLeft;
  s.act({ type: "pickUpWeapon", weaponId: "sword" }, p2);
  assert.equal(s.c().thrown, undefined);
  assert.equal(s.c().movementLeft, movement, "picking it up is free");
  assert.ok(s.logged("angela picks up their Sword."));
  s.act({ type: "aim", source: "hand", cardId: card.id }, p2);
  assert.equal(s.c().aim?.cardId, card.id);
});

test("only Melee and Ranged Pages from a Weapon can be thrown, and a throw spends no Ammo", () => {
  const s = setup({ ratX: 5, ammo: true });
  aim(s, "sweep");
  assert.throws(() => s.act({ type: "aimThrow", on: true }, p2), /can't be thrown/);
  aim(s, "shot");
  // With "Ranged Pages use Ammo" on and none in her inventory, a Shot would be a Melee Page; thrown, it's not.
  s.act({ type: "aimThrow", on: true }, p2);
  s.act({ type: "slot", targets: ["rat"] }, p2);
  assert.ok(!s.logged("has no Ammo"));
  assert.equal(s.c().pages["shot~thrown"].type, "ranged");
});

test("the Weapon lands on the target's tile nearest the thrower, on the map", () => {
  const table = { map: { name: "m", width: 5, height: 5 } } as TableState;
  assert.deepEqual(throwLanding(table, { x: 0, y: 0 }, { x: 3, y: 3 }), { x: 2, y: 2 });
  assert.deepEqual(throwLanding(table, { x: 0, y: 2 }, { x: 4, y: 2 }), { x: 3, y: 2 });
  assert.deepEqual(throwLanding(table, { x: 4, y: 4 }, { x: 4, y: 0 }), { x: 4, y: 1 }, "never off the map");
});

test("thrown Weapons go back to their owners when combat ends; saved combats without the field still work", () => {
  const s = setup({ ratX: 5 });
  aim(s, "jab");
  s.act({ type: "aimThrow", on: true }, p2);
  s.act({ type: "slot", targets: ["rat"] }, p2);
  rigged(1, () => toAngela(s));
  assert.equal(s.c().thrown?.length, 1);
  s.act({ type: "endCombat" });
  assert.ok(s.logged("angela picks up their Sword after the fight."));
  assert.equal(s.table.combat, undefined);
  // A combat saved before throwing existed: no thrown list, Pages without a Weapon. Everything plays as before.
  const old = setup({ ratX: 2 });
  for (const p of Object.values(old.c().pages)) {
    delete p.weaponId;
    delete p.throwRange;
  }
  aim(old, "jab");
  assert.throws(() => old.act({ type: "aimThrow", on: true }, p2), /can't be thrown/);
  old.act({ type: "slot", targets: ["rat"] }, p2);
  rigged(1, () => toAngela(old));
  assert.equal(old.c().thrown, undefined);
});
