// Practice tables for the Learn lessons (shared/lessons.ts): a small table run by the real rules
// engine, in the browser, with no database at all. A lesson's scenario says who stands where, what
// they carry, which rolls are fixed (so a lesson's Draw or Stagger happens when its text says it
// will) and how the characters the lesson plays for take their turns.
//
// Everything here is plain data in, plain data out, so tests can play every scenario to its end.
import type { DeckEntry, Page, ResistanceSet } from "./character.ts";
import { ActionError, applyAction, type Actor, type EngineContext, type Loadout, type RollPurpose } from "./engine.ts";
import { PRESET_EFFECTS, type EffectDef } from "./effects.ts";
import { enemyDeck } from "./ruleset.ts";
import { revealLog } from "./secrets.ts";
import type { ClashFx, Effect, Resources, Side, TableAction, TableState, Token } from "./types.ts";

/** Every practice action is taken as the table's GM, who may act for whoever's turn it is. */
export const COACH: Actor = { uid: "practice", role: "gm", displayName: "Practice" };

/** How a character the lesson plays for takes its turn. */
export type Plan =
  /** Uses the first Page in its hand it can pay for on this target: a Clash if the target has a Page aimed at it. */
  | { kind: "attack"; target: string; unopposed?: boolean }
  /** Uses a Mass Attack on every one of these it can reach. */
  | { kind: "mass"; targets: string[] }
  /** Passes. */
  | { kind: "wait" };

export interface PracticeToken {
  id: string;
  name: string;
  side: Side;
  x: number;
  y: number;
  color: string;
  hp: number;
  stagger: number;
  sanity?: number;
  /** Sanity to start at, when it isn't full (a lesson about Panic). */
  sanityNow?: number;
  hpNow?: number;
  light?: number;
  justice?: number;
  pages: Page[];
  /** Copies of each Page in the Combat Deck. Missing: 6 of each. */
  deck?: DeckEntry[];
  /** The Pages it holds when combat starts, by Page id, instead of a random draw. */
  hand?: string[];
  resistances?: ResistanceSet;
  staggerResistances?: ResistanceSet;
  effects?: Effect[];
  passiveEffects?: string[];
  /** Stat values for Story Rolls (players' side). */
  stats?: Record<string, number>;
  rank?: number;
  portrait?: string;
}

export interface Scenario {
  id: string;
  map: { name: string; width: number; height: number };
  tokens: PracticeToken[];
  /** Tokens the learner moves and acts for. The rest follow their plan. */
  learner: string[];
  plans?: Record<string, Plan>;
  /** Fixed faces, in order, by "<token id>:<speed|die|story|panic>". Once a list runs out, rolls are random. */
  rolls?: Record<string, number[]>;
  /** Effects the scenario's Pages use, besides the built-in ones. */
  defs?: Record<string, EffectDef>;
  /** Start in combat, with these tokens (all of them when true). */
  combat?: boolean | string[];
  /** Stop playing planned turns after this round (a scenario where nobody is the learner's). */
  rounds?: number;
}

export interface Practice {
  scenario: Scenario;
  table: TableState;
  rolls: Record<string, number[]>;
  defs: Record<string, EffectDef>;
}

const full = (n: number) => Math.max(1, Math.round(n));

function makeToken(t: PracticeToken): Token {
  const sanity = full(t.sanity ?? 15);
  const resources: Resources = {
    hp: t.hpNow ?? full(t.hp),
    maxHp: full(t.hp),
    stagger: full(t.stagger),
    maxStagger: full(t.stagger),
    light: t.light ?? 3,
    maxLight: t.light ?? 3,
    sanity: t.sanityNow ?? 0,
    maxSanity: sanity,
  };
  const deck = t.deck ?? t.pages.map((p) => ({ pageId: p.id, copies: 6 }));
  return {
    id: t.id,
    name: t.name,
    side: t.side,
    x: t.x,
    y: t.y,
    color: t.color,
    resources,
    justice: t.justice ?? 0,
    pages: structuredClone(t.pages),
    deck,
    ...(t.resistances ? { resistances: { ...t.resistances } } : {}),
    ...(t.staggerResistances ? { staggerResistances: { ...t.staggerResistances } } : {}),
    ...(t.effects ? { effects: structuredClone(t.effects) } : {}),
    ...(t.passiveEffects ? { passiveEffects: [...t.passiveEffects] } : {}),
    ...(t.rank ? { rank: t.rank } : {}),
    ...(t.portrait ? { portrait: t.portrait } : {}),
  };
}

/** The engine's view of a player's sheet, made from the practice token itself. */
function loadoutOf(p: Practice, id: string): Loadout | undefined {
  const t = p.table.tokens[id];
  const spec = p.scenario.tokens.find((x) => x.id === id);
  if (!t || !spec) return undefined;
  const pages = Object.fromEntries((t.pages ?? []).map((pg) => [pg.id, pg]));
  return {
    pages,
    deck: enemyDeck(t.pages ?? [], t.deck),
    aux: [],
    stats: spec.stats ?? {},
    rank: spec.rank ?? 9,
    passiveEffects: t.passiveEffects,
    ...(t.resistances ? { resistances: t.resistances } : {}),
    ...(t.staggerResistances ? { staggerResistances: t.staggerResistances } : {}),
  };
}

export function practiceContext(p: Practice): EngineContext {
  return {
    loadout: (id) => loadoutOf(p, id),
    effectDef: (id) => p.defs[id],
    // 0 in a list means "roll this one".
    roll: (_sides: number, ownerId: string, purpose: RollPurpose) => p.rolls[`${ownerId}:${purpose}`]?.shift() || undefined,
  };
}

/** Gives a token the hand its scenario names (moving those cards out of its draw pile). */
function setHand(table: TableState, spec: PracticeToken) {
  const deck = table.combat?.decks[spec.id];
  if (!deck || !spec.hand) return;
  const pool = [...deck.hand, ...deck.draw];
  const hand = [];
  for (const pageId of spec.hand) {
    const i = pool.findIndex((c) => c.pageId === pageId);
    if (i >= 0) hand.push(...pool.splice(i, 1));
  }
  deck.hand = hand;
  deck.draw = pool;
}

/** Sets up a scenario: the table, then combat if it starts in one, then everyone's turns up to the learner's. */
export function startPractice(s: Scenario): Practice {
  const tokens = Object.fromEntries(s.tokens.map((t) => [t.id, makeToken(t)]));
  const p: Practice = {
    scenario: s,
    table: { map: { id: `practice-${s.id}`, ...s.map }, tokens, log: [] },
    rolls: structuredClone(s.rolls ?? {}),
    defs: { ...PRESET_EFFECTS, ...(s.defs ?? {}) },
  };
  if (s.combat) {
    const ids = s.combat === true ? s.tokens.map((t) => t.id) : s.combat;
    applyAction(p.table, { type: "startCombat", tokenIds: ids }, COACH, practiceContext(p));
    for (const spec of s.tokens) setHand(p.table, spec);
    runPlans(p);
  }
  return p;
}

/** Whose turn it is, if they're in their Combat Actions. */
export function turnOf(p: Practice): Token | undefined {
  const c = p.table.combat;
  if (!c || c.phase !== "actions") return undefined;
  return p.table.tokens[c.order[c.turn]?.tokenId];
}

/** The learner's turn: one of their characters is in its Combat Actions. */
export function learnersTurn(p: Practice): boolean {
  const t = turnOf(p);
  return !!t && p.scenario.learner.includes(t.id);
}

function tryAct(p: Practice, a: TableAction): boolean {
  try {
    return applyAction(p.table, a, COACH, practiceContext(p));
  } catch (e) {
    if (e instanceof ActionError) return false;
    throw e;
  }
}

/** One planned turn: what the character tries, in order. Anything the rules refuse is skipped. */
function playPlan(p: Practice, me: Token, plan: Plan) {
  const c = p.table.combat!;
  const hand = c.decks[me.id]?.hand ?? [];
  if (plan.kind === "attack") {
    const target = p.table.tokens[plan.target];
    if (!target || target.status?.knockedOut) return;
    for (const card of hand) {
      const page = c.pages[card.pageId];
      if (!page || page.cost > me.resources.light) continue;
      if (!tryAct(p, { type: "aim", source: "hand", cardId: card.id })) continue;
      if (tryAct(p, { type: "slot", targets: [target.id], ...(plan.unopposed ? { unopposed: true } : {}) })) return;
      tryAct(p, { type: "clearAim" });
    }
  } else if (plan.kind === "mass") {
    for (const card of hand) {
      const page = c.pages[card.pageId];
      if (!page || page.cost > me.resources.light) continue;
      if (!tryAct(p, { type: "aim", source: "hand", cardId: card.id })) continue;
      const live = plan.targets.filter((id) => p.table.tokens[id] && !p.table.tokens[id].status?.knockedOut);
      if (tryAct(p, { type: "slot", targets: live })) return;
      tryAct(p, { type: "clearAim" });
    }
  }
}

/** Plays every turn that isn't the learner's, until it's the learner's turn or combat ends. */
export function runPlans(p: Practice) {
  for (let guard = 0; guard < 60; guard++) {
    const c = p.table.combat;
    if (!c || (p.scenario.rounds && c.round > p.scenario.rounds)) return;
    const me = turnOf(p);
    if (!me) return;
    if (p.scenario.learner.includes(me.id)) return;
    const plan = p.scenario.plans?.[me.id] ?? { kind: "wait" };
    playPlan(p, me, plan);
    if (!p.table.combat) return;
    applyAction(p.table, { type: "endTurn" }, COACH, practiceContext(p));
  }
}

/** The learner does something. Returns the rules' reason when it isn't allowed. */
export function practiceAct(p: Practice, a: TableAction): string | undefined {
  try {
    applyAction(p.table, a, COACH, practiceContext(p));
  } catch (e) {
    if (e instanceof ActionError) return e.message;
    throw e;
  }
  runPlans(p);
  return undefined;
}

/** The table's log as everyone reads it, newest last. */
export const practiceLog = (p: Practice): string[] => p.table.log.map(revealLog);

// ---- Labs: one Clash, one hit ----

export interface LabSide {
  page: Page;
  /** Faces for each die, top to bottom; 0 or missing: rolled. */
  rolls?: number[];
  resistances?: ResistanceSet;
  staggerResistances?: ResistanceSet;
}

export interface ClashResult {
  fx?: ClashFx;
  log: string[];
  you: Token;
  rival: Token;
  /** The table just before the Clash, so a screen can play it from there. */
  before: TableState;
  table: TableState;
}

const LAB_HP = 60;
const LAB_STAGGER = 30;

/**
 * The Clash Lab: "You" and a "Rival" stand side by side. The Rival slots its Page on you first, then
 * you Clash with it, and your Offensive Weapon resolves it right away so the result shows at once.
 */
export function clashLab(you: LabSide, rival: LabSide): ClashResult {
  const mine: Page = { ...structuredClone(you.page), id: "you-page", weaponStyle: "offensive" };
  const theirs: Page = { ...structuredClone(rival.page), id: "rival-page" };
  const s: Scenario = {
    id: "clash-lab",
    map: { name: "Clash Lab", width: 4, height: 3 },
    tokens: [
      { id: "you", name: "Rookie", side: "player", x: 1, y: 1, color: "#e0b84f", hp: LAB_HP, stagger: LAB_STAGGER, light: 5, pages: [mine], hand: [mine.id], resistances: you.resistances, staggerResistances: you.staggerResistances },
      { id: "rival", name: "Rival", side: "enemy", x: 2, y: 1, color: "#d9534f", hp: LAB_HP, stagger: LAB_STAGGER, light: 5, justice: 10, pages: [theirs], hand: [theirs.id], resistances: rival.resistances, staggerResistances: rival.staggerResistances },
    ],
    learner: ["you"],
    plans: { rival: { kind: "attack", target: "you" } },
    rolls: { "rival:speed": [6], "you:speed": [1], "you:die": [...(you.rolls ?? [])], "rival:die": [...(rival.rolls ?? [])] },
    combat: true,
  };
  const p = startPractice(s);
  const card = p.table.combat!.decks.you.hand[0];
  const snapshot = structuredClone(p.table);
  const before = p.table.log.length;
  practiceAct(p, { type: "aim", source: "hand", cardId: card.id });
  const err = practiceAct(p, { type: "slot", targets: ["rival"], resolveNow: true });
  if (err) throw new Error(err);
  const fx = p.table.combat?.fx?.[p.table.combat.fx.length - 1];
  return { fx, log: p.table.log.slice(before).map(revealLog), you: p.table.tokens.you, rival: p.table.tokens.rival, before: snapshot, table: p.table };
}

export interface HitResult {
  damage: number;
  stagger: number;
  log: string[];
}

/**
 * One die of this much Final Power and Damage Type lands on a dummy with these resistances (and
 * Staggered, if asked): how much Health and Stagger Resist it loses, by the real rules.
 */
export function hitLab(opts: { power: number; kind: "slash" | "pierce" | "blunt"; resist: number; staggerResist: number; staggered?: boolean }): HitResult {
  const page: Page = { id: "hit", name: "Hit", kind: "basic", cost: 0, type: "melee", effect: "", dice: [{ id: "hit-1", kind: opts.kind, counter: false, sides: 1, basePower: Math.max(0, opts.power - 1) }] };
  const set = (n: number): ResistanceSet => ({ slash: n, pierce: n, blunt: n });
  const s: Scenario = {
    id: "hit-lab",
    map: { name: "Damage", width: 4, height: 3 },
    tokens: [
      { id: "you", name: "Rookie", side: "player", x: 1, y: 1, color: "#e0b84f", hp: 200, stagger: 200, pages: [page], hand: [page.id] },
      { id: "dummy", name: "Dummy", side: "enemy", x: 2, y: 1, color: "#888888", hp: 500, stagger: 500, pages: [], resistances: set(opts.resist), staggerResistances: set(opts.staggerResist) },
    ],
    learner: ["you"],
    rolls: { "you:speed": [6], "dummy:speed": [1] },
    combat: true,
  };
  const p = startPractice(s);
  if (opts.staggered) p.table.tokens.dummy.status = { staggered: true, staggerUpkeeps: 0 };
  const card = p.table.combat!.decks.you.hand[0];
  practiceAct(p, { type: "aim", source: "hand", cardId: card.id });
  practiceAct(p, { type: "slot", targets: ["dummy"], unopposed: true });
  const before = { hp: p.table.tokens.dummy.resources.hp, stagger: p.table.tokens.dummy.resources.stagger, log: p.table.log.length };
  // The Page resolves at the start of your next turn (the Dummy's turn passes in between).
  practiceAct(p, { type: "endTurn" });
  const d = p.table.tokens.dummy.resources;
  return { damage: before.hp - d.hp, stagger: before.stagger - d.stagger, log: p.table.log.slice(before.log).map(revealLog) };
}
