// Enemy autopilot: a suggested turn for one of the GM's characters, which the GM steps through and
// changes action by action (Game setting "Enemy autopilot"). Nothing here touches the real table:
// each choice (a Page, a target, Clash or Unopposed, an item, helping an ally) is tried a few dozen
// times with the real rules on a throwaway copy, with seeded dice, so the character's Passives, Dice
// effects and statuses, and its targets', all count without this file knowing what any of them do.
//
// On top of the trials: the GM's behaviour for the character (shared/behavior.ts: a preset, traits,
// tactics, Difficulty, how much it likes giving each status), goals read from its own Passives, what
// it can see past walls, its side's other planned Pages (no overkill), and its morale.
//
// Fair play: players' hands and draw piles are never read. In every copy, the other side's hands are
// dealt again at random from their hand and draw pile together, so only how many cards they hold counts.
//
// Runs on the hosting GM screen only (in a Web Worker, src/net/planner.ts), from data already in
// memory: no database reads or writes.
import type { Page } from "./character.ts";
import { clashableDice, effectOps, egoLocked, pinnedBy, resolveSlotNow, slot as slotPage, aim as aimPage, threatDice, unopposedDice, validTargets, weaponDown, withContext, type EngineContext } from "./combat.ts";
import { allied, hostile } from "./teams.ts";
import { checksHold, type Check, type EffectDef } from "./effects.ts";
import { applyAction, reachableTiles } from "./engine.ts";
import { fogMask } from "./fog.ts";
import { withRolls } from "./id.ts";
import { pageOdds } from "./clashOdds.ts";
import { seededRandom } from "./random.ts";
import { isMassAttack, isOffensive, isUsable, moveCost, movementPoints, pageRange, UPKEEP_LIGHT } from "./ruleset.ts";
import { unseenMask } from "./sight.ts";
import type { Card, ClashFx, PageSource, TableAction, TableState, TeamTactics, Token } from "./types.ts";
import type { Actor } from "./core.ts";

import { BEHAVIOR_PRESETS, blunderRate, healBelowOf, PAGE_HINTS, priorityOf, traitsOf, type Behavior, type BehaviorPreset, type Like, type PageHint, type Tactic, type TargetPriority, type Trait } from "./behavior.ts";
export * from "./behavior.ts";

// ---- The plan ----

/** A short fact about a step, shown as a chip: "Wins the Clash 58%", "Saves Hook Boss ~23". */
export interface Fact {
  text: string;
  tone?: "good" | "bad" | "ally" | "warn";
}

/** One part of a step's score, for "Why?". */
export interface ScorePart {
  label: string;
  value: number;
}

interface Scoring {
  score: number;
  reason: string;
  facts: Fact[];
  parts: ScorePart[];
}

export interface PlannedMove {
  kind: "move";
  x: number;
  y: number;
  reason: string;
}

export interface PlannedSlot extends Scoring {
  kind: "slot";
  /** Which of the character's Speed Dice it goes on. */
  die: number;
  source: PageSource;
  cardId: string;
  pageId: string;
  targets: string[];
  /** Single-target Pages: which of the target's Speed Dice. */
  targetDie?: number;
  unopposed?: boolean;
  /** The slotted Page it Clashes, if any. */
  versus?: string;
  /** From the practice runs: the chance it wins the Clash (more dice won than lost). */
  clashWin?: number;
  /** Expected damage to each target, by token id, and the chance each is Knocked Out. */
  expected?: Record<string, { damage: number; ko: number }>;
}

/** One of its own Usable Items. */
export interface PlannedItem extends Scoring {
  kind: "item";
  itemId: string;
  name: string;
}

/** Helping an ally out of Panic, or reviving one (Knocked Out rules). */
export interface PlannedRecover extends Scoring {
  kind: "recover";
  how: "panic" | "ko";
  tokenId: string;
}

/** Its morale breaks: play like another preset (Flee) from now on, this fight. */
export interface PlannedSwitch {
  kind: "switch";
  behavior: Behavior;
  reason: string;
}

export type PlanStep = PlannedMove | PlannedSlot | PlannedItem | PlannedRecover | PlannedSwitch | { kind: "end"; reason: string };

/** Something the GM should know about this turn's plan, sometimes with a button. */
export interface PlanNote {
  kind: "tactic" | "sight" | "light" | "morale" | "goal" | "overkill" | "difficulty";
  text: string;
  action?: TableAction;
  actionLabel?: string;
}

export interface TurnPlan {
  tokenId: string;
  steps: PlanStep[];
  /** For each planned Page, the next best ideas for the same Speed Die, best first. */
  alternatives: Record<number, PlannedSlot[]>;
  notes: PlanNote[];
  /** The preset it plays like this turn (a tactic may have switched it). */
  preset: BehaviorPreset;
  /** Lines the GM wrote for it that fit right now. */
  barks: string[];
}

export interface PlanOptions {
  /** Practice runs per choice in the final pick (more: steadier, slower). */
  samples?: number;
  seed?: number;
  /** Speed Dice the GM skipped: leave them empty. */
  skipDice?: number[];
  /** Steps the GM skipped that aren't Speed Dice: "switch", "item:<id>", "recover:<id>". */
  skip?: string[];
  /** Walls block this character's movement. */
  walls?: boolean;
  /** Plan from where it stands: the GM skipped the move. */
  noMove?: boolean;
  /** The Game setting "Line of sight": walls hide characters from it even without fog. */
  lineOfSight?: boolean;
  /** Behaviours of the other GM characters, for leaders and morale. */
  behaviorOf?: (t: Token) => Behavior | undefined;
  /** Quicker and rougher (the encounter dry run): fewer trials, fewer places to stand. */
  fast?: boolean;
}

/** The table actions a step plays, in order. */
export function stepActions(step: PlanStep, tokenId?: string): TableAction[] {
  if (step.kind === "move") return [{ type: "turnMove", x: step.x, y: step.y }];
  if (step.kind === "end") return [{ type: "endTurn" }];
  if (step.kind === "item") return [{ type: "useItem", itemId: step.itemId, ...(tokenId ? { tokenId } : {}) }];
  if (step.kind === "recover") return [step.how === "panic" ? { type: "panicRecovery", tokenId: step.tokenId } : { type: "koRecovery", tokenId: step.tokenId }];
  if (step.kind === "switch") return tokenId ? [{ type: "setBehavior", tokenId, behavior: step.behavior }] : [];
  return [
    { type: "aim", source: step.source, cardId: step.cardId, die: step.die },
    { type: "slot", targets: step.targets, ...(step.targetDie !== undefined ? { targetDie: step.targetDie } : {}), ...(step.unopposed ? { unopposed: true } : {}) },
  ];
}

/** A key that names a step for the GM's "skip": the same step in a fresh plan has the same key. */
export function stepKey(step: PlanStep): string {
  if (step.kind === "slot") return `die:${step.die}`;
  if (step.kind === "item") return `item:${step.itemId}`;
  if (step.kind === "recover") return `recover:${step.tokenId}`;
  return step.kind;
}

const GM: Actor = { uid: "autopilot", role: "gm", displayName: "Autopilot" };

/**
 * Only the parts of the host's context the rules read. Callbacks that save sheets, record replays or
 * count down Tools are left out, so trying a choice never reaches anything outside the copy.
 */
export function planContext(ctx: EngineContext | undefined): EngineContext {
  return {
    loadout: (id) => ctx?.loadout(id),
    effectDef: ctx?.effectDef ? (id) => ctx.effectDef!(id) : undefined,
    rangedAmmo: () => false,
    knockOutRules: ctx?.knockOutRules,
    reviveWithMedicine: ctx?.reviveWithMedicine,
    nonLethalBlows: ctx?.nonLethalBlows,
    forceDamage: ctx?.forceDamage,
    roundOrder: ctx?.roundOrder,
    wallsBlockMovement: ctx?.wallsBlockMovement,
  };
}

// ---- Copies of the table to try things on ----

/** The fight only: tokens and combat. The map is shared, read only (nothing tried here changes it). */
export function copyTable(table: TableState): TableState {
  const c = table.combat!;
  const { pages, fx: _fx, procs: _procs, tally: _tally, ...rest } = c;
  return {
    map: table.map,
    tokens: structuredClone(table.tokens),
    combat: { ...structuredClone(rest), pages: { ...pages } },
    log: [],
    // Who fights whom (shared/teams.ts): read only here.
    ...(table.teams ? { teams: table.teams } : {}),
  };
}

/**
 * The other side's hands dealt again at random from their hand and draw pile: the plan never knows
 * which cards they hold. `me` plans; everyone opposed to it (and every player, when it's the GM's) is redealt.
 */
function redeal(table: TableState, me: Token, rng: () => number) {
  const c = table.combat!;
  for (const [id, deck] of Object.entries(c.decks)) {
    const t = table.tokens[id];
    if (!t || id === me.id || !(hostile(table, me, t) || (me.side !== "player" && t.side === "player"))) continue;
    // Sorted first, so what they actually hold can't change the result.
    const pool = [...deck.hand, ...deck.draw].sort((a, b) => (a.pageId < b.pageId ? -1 : a.pageId > b.pageId ? 1 : 0));
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const n = deck.hand.length;
    deck.hand = pool.slice(0, n);
    deck.draw = pool.slice(n);
  }
}

const roller = (rng: () => number) => (sides: number) => 1 + Math.floor(rng() * Math.max(1, sides));

/** A whole number from several, for seeds. */
const mix = (...xs: (number | string)[]) => {
  let h = 2166136261;
  for (const x of xs.join("|")) h = Math.imul(h ^ x.charCodeAt(0), 16777619);
  return h >>> 0;
};

interface Outcome {
  /** Health and half the Stagger damage dealt to the other side. */
  dealt: number;
  /** The same, by token id. */
  by: Record<string, number>;
  /** Knock Outs by token id (0 or 1 per run, averaged). */
  koBy: Record<string, number>;
  /** The same, taken by the character itself. */
  taken: number;
  /** The same, taken by its allies (negative: healed). */
  allyTaken: number;
  /** Health it recovered. */
  healed: number;
  kos: number;
  staggers: number;
  /** Statuses: helpful ones on our side and harmful ones on theirs, by what each is worth. */
  status: number;
  /** Allies brought out of Panic or back from a Knock Out. */
  recovered: number;
  /** Dice Clashes: runs where it won more than it lost, and dice won of dice that met. */
  clashRuns: number;
  clashWins: number;
  diceMet: number;
  diceWon: number;
  failed: boolean;
}

const zero = (): Outcome => ({ dealt: 0, by: {}, koBy: {}, taken: 0, allyTaken: 0, healed: 0, kos: 0, staggers: 0, status: 0, recovered: 0, clashRuns: 0, clashWins: 0, diceMet: 0, diceWon: 0, failed: false });

/**
 * Whether a status Effect helps (+1) or hurts (-1) whoever holds it, read from what its rules do to
 * them. Burn and Bleed hurt; Strength and Poise help; one that does both counts as neither.
 */
export function statusLean(def: EffectDef | undefined): number {
  if (!def) return 0;
  const good = new Set(["heal", "recoverStagger", "gainLight", "gainSanity", "addPower", "raiseMax", "raiseMin", "advantage", "extraDamage", "reduceDamage", "shield", "gainMovement", "draw", "lessHealthDamage", "lessStaggerHit", "speedDice", "rollMax", "rerollMin", "pageRaiseMax"]);
  const bad = new Set(["damage", "staggerDamage", "loseLight", "loseSanity", "lowerPower", "lowerMax", "disadvantage", "increaseDamage", "loseMovement", "healthDamage", "staggerHit", "loseSpeedDice", "discard"]);
  let score = 0;
  for (const r of def.rules) {
    for (const a of r.actions) {
      if (a.target && a.target.who !== "me") continue;
      if (good.has(a.kind)) score += 1;
      else if (bad.has(a.kind)) score -= 1;
    }
  }
  return Math.sign(score);
}

/**
 * What one stack of a built-in status is worth, in about-a-point-of-damage units: Bleed and Burn by
 * the damage they do over the next rounds, the others by the Power or damage they swing. Custom
 * statuses count 1 a stack.
 */
export const STATUS_VALUES: Record<string, number> = {
  "preset:bleed": 2.5,
  "preset:burn": 2,
  "preset:rupture": 2,
  "preset:feeble": 1.5,
  "preset:strength": 1.5,
  "preset:endurance": 1.5,
  "preset:poise": 1.2,
};

const LIKE_WEIGHT: Record<Like, number> = { 0: 0, 1: 0.5, 2: 1, 3: 2 };

/** What one stack of `defId` is worth to `me`'s side when it lands on `t` (positive: good for us). */
export function statusWorth(defId: string, def: EffectDef | undefined, onFoe: boolean, likes?: Record<string, Like>): number {
  const lean = statusLean(def);
  if (!lean) return 0;
  const base = STATUS_VALUES[defId] ?? 1;
  const like = onFoe ? LIKE_WEIGHT[likes?.[defId] ?? 2] : 1;
  return lean * base * like * (onFoe ? -1 : 1);
}

function snapshot(table: TableState) {
  return Object.fromEntries(
    Object.values(table.tokens).map((t) => [
      t.id,
      {
        hp: t.resources.hp,
        stagger: t.resources.stagger,
        ko: !!t.status?.knockedOut,
        staggered: !!t.status?.staggered,
        panic: !!t.status?.panic,
        stacks: Object.fromEntries((t.effects ?? []).filter((e) => e.defId).map((e) => [e.defId!, e.count + (e.pending ?? 0)])),
      },
    ]),
  );
}

function measure(before: ReturnType<typeof snapshot>, after: TableState, me: Token, ctx: EngineContext, likes?: Record<string, Like>): Outcome {
  const o = zero();
  for (const t of Object.values(after.tokens)) {
    const b = before[t.id];
    if (!b) continue;
    const hp = b.hp - t.resources.hp;
    const st = b.stagger - t.resources.stagger;
    const loss = hp + st / 2;
    const foe = hostile(after, me, t);
    if (t.id === me.id) {
      o.taken += Math.max(0, loss);
      o.healed += Math.max(0, -hp);
    } else if (foe) {
      o.dealt += Math.max(0, loss);
      o.by[t.id] = (o.by[t.id] ?? 0) + Math.max(0, loss);
      if (!b.ko && t.status?.knockedOut) {
        o.kos += 1;
        o.koBy[t.id] = 1;
      }
      if (!b.staggered && t.status?.staggered) o.staggers += 1;
    } else if (allied(after, me, t)) {
      o.allyTaken += loss;
      if ((b.panic && !t.status?.panic) || (b.ko && !t.status?.knockedOut)) o.recovered += 1;
    }
    const now: Record<string, number> = {};
    for (const e of t.effects ?? []) {
      if (!e.defId) continue;
      now[e.defId] = (now[e.defId] ?? 0) + e.count + (e.pending ?? 0);
      const gained = e.count + (e.pending ?? 0) - (b.stacks[e.defId] ?? 0);
      if (gained <= 0) continue;
      o.status += gained * statusWorth(e.defId, ctx.effectDef?.(e.defId), foe, likes);
    }
    // Stacks taken away count the other way: cleansing an ally's Bleed is good, so is stripping a foe's Strength.
    for (const [defId, had] of Object.entries(b.stacks)) {
      const lost = had - (now[defId] ?? 0);
      if (lost > 0) o.status -= lost * statusWorth(defId, ctx.effectDef?.(defId), foe, likes);
    }
  }
  // How its dice did in any Clash it was part of.
  for (const fx of after.combat?.fx ?? []) {
    const side = fx.a === me.id ? "a" : fx.b === me.id ? "b" : undefined;
    if (!side) continue;
    let won = 0;
    let lost = 0;
    for (const r of fx.rounds) {
      if (!r.a || !r.b || r.result === "hit") continue;
      if (r.result === side) won++;
      else if (r.result !== "draw") lost++;
      o.diceMet++;
    }
    o.diceWon += won;
    if (won + lost > 0) {
      o.clashRuns = 1;
      o.clashWins = won > lost ? 1 : 0;
    }
  }
  return o;
}

function average(list: Outcome[]): Outcome {
  const o = zero();
  const ok = list.filter((x) => !x.failed);
  if (!ok.length) return { ...o, failed: true };
  for (const x of ok) {
    o.dealt += x.dealt;
    o.taken += x.taken;
    o.allyTaken += x.allyTaken;
    o.healed += x.healed;
    o.kos += x.kos;
    o.staggers += x.staggers;
    o.status += x.status;
    o.recovered += x.recovered;
    o.clashRuns += x.clashRuns;
    o.clashWins += x.clashWins;
    o.diceMet += x.diceMet;
    o.diceWon += x.diceWon;
    for (const [id, v] of Object.entries(x.by)) o.by[id] = (o.by[id] ?? 0) + v;
    for (const [id, v] of Object.entries(x.koBy)) o.koBy[id] = (o.koBy[id] ?? 0) + v;
  }
  const n = ok.length;
  const per = (r: Record<string, number>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v / n]));
  return {
    dealt: o.dealt / n,
    by: per(o.by),
    koBy: per(o.koBy),
    taken: o.taken / n,
    allyTaken: o.allyTaken / n,
    healed: o.healed / n,
    kos: o.kos / n,
    staggers: o.staggers / n,
    status: o.status / n,
    recovered: o.recovered / n,
    clashRuns: o.clashRuns,
    clashWins: o.clashWins,
    diceMet: o.diceMet,
    diceWon: o.diceWon,
    failed: false,
  };
}

/** What can be tried: a Page on a Speed Die, one of its items, or helping an ally. */
type Choice =
  | {
      kind: "slot";
      die: number;
      source: PageSource;
      card: Card;
      page: Page;
      targets: string[];
      targetDie?: number;
      unopposed?: boolean;
      /** The Page on that die it would Clash with, if any. */
      versus?: string;
    }
  | { kind: "item"; itemId: string; name: string }
  | { kind: "recover"; how: "panic" | "ko"; tokenId: string };

/** Plays `choice` on `copy` (Pages are slotted and resolved right away, as on the character's next turn). */
function play(copy: TableState, me: Token, choice: Choice, ctx: EngineContext) {
  if (choice.kind === "item") return applyAction(copy, { type: "useItem", itemId: choice.itemId, tokenId: me.id }, GM, ctx);
  if (choice.kind === "recover") return applyAction(copy, choice.how === "panic" ? { type: "panicRecovery", tokenId: choice.tokenId } : { type: "koRecovery", tokenId: choice.tokenId }, GM, ctx);
  const c = copy.combat!;
  aimPage(copy, GM, choice.source, choice.card.id, choice.die);
  slotPage(copy, GM, choice.targets, ctx, { ...(choice.targetDie !== undefined ? { targetDie: choice.targetDie } : {}), ...(choice.unopposed ? { unopposed: true } : {}) });
  // An Instant Page already resolved; anything else resolves now, as on the character's next turn.
  const mine = c.slots.find((s) => s.ownerId === me.id && s.die === choice.die);
  if (mine) resolveSlotNow(copy, mine.id);
  return true;
}

/** Tries `choice` `n` times on copies of `table`. */
function trial(table: TableState, me: Token, choice: Choice, ctx: EngineContext, n: number, seed: number, likes?: Record<string, Like>): Outcome {
  const runs: Outcome[] = [];
  for (let i = 0; i < n; i++) {
    const rng = seededRandom(seed + i * 7919);
    const copy = copyTable(table);
    redeal(copy, me, rng);
    const before = snapshot(copy);
    try {
      withRolls(roller(rng), () => withContext(ctx, () => play(copy, me, choice, ctx)));
      runs.push(measure(before, copy, me, ctx, likes));
    } catch {
      runs.push({ ...zero(), failed: true });
    }
  }
  return average(runs);
}

/** What a Page already aimed at someone on our side would do if nobody answers it. */
function threatOutcome(table: TableState, slotId: string, victim: Token, ctx: EngineContext, n: number, seed: number): number {
  let total = 0;
  for (let i = 0; i < n; i++) {
    const rng = seededRandom(seed + i * 104729);
    const copy = copyTable(table);
    redeal(copy, victim, rng);
    const before = copy.tokens[victim.id];
    const hp = before?.resources.hp ?? 0;
    const st = before?.resources.stagger ?? 0;
    try {
      withRolls(roller(rng), () => withContext(ctx, () => resolveSlotNow(copy, slotId)));
    } catch {
      continue;
    }
    const after = copy.tokens[victim.id];
    if (after) total += Math.max(0, hp - after.resources.hp + (st - after.resources.stagger) / 2);
  }
  return total / Math.max(1, n);
}

// ---- What it wants: tactics, Passives, sight ----

/** A goal read from one of its own Passives (or its Pages' Dice effects). */
export interface Goal {
  /** Stable, so the GM can turn one off (Behavior.ignoreGoals). */
  key: string;
  kind: "moveStraight" | "targetHas" | "buildStacks" | "theirHealth" | "myHealth" | "nearAllies";
  text: string;
  /** The Effect's name. */
  from: string;
  effectId?: string;
  n?: number;
  cmp?: "atMost" | "atLeast";
}

/**
 * What its own Passives (and its Pages' Dice effects) reward, read from their checks and amounts:
 * moving in a straight line, targets with a status, building its own stacks, low-Health targets,
 * staying near allies. Read only: nothing is changed.
 */
export function passiveGoals(t: Pick<Token, "passiveEffects" | "pages">, def: (id: string) => EffectDef | undefined): Goal[] {
  const ids = [...(t.passiveEffects ?? []), ...(t.pages ?? []).flatMap((p) => [...(p.effectIds ?? []), ...p.dice.flatMap((d) => d.effectIds ?? [])])];
  const out = new Map<string, Goal>();
  const name = (id: string) => def(id)?.name || "an Effect";
  const add = (g: Omit<Goal, "key">, src: string) => {
    const key = `${src}:${g.kind}:${g.effectId ?? ""}:${g.n ?? ""}`;
    if (!out.has(key)) out.set(key, { ...g, key });
  };
  for (const id of new Set(ids)) {
    const d = def(id);
    if (!d || d.kind === "status") continue;
    const from = d.name || "a Passive";
    const seeCheck = (c: Check) => {
      const them = c.whose === "them";
      if (c.kind === "moved" && !them && c.cmp !== "atMost") add({ kind: "moveStraight", n: c.n ?? 3, text: `Move ${c.n ?? 3} tiles in a straight line before slotting`, from }, id);
      if (c.kind === "effect" && c.effectId && c.cmp !== "atMost") {
        if (them) add({ kind: "targetHas", effectId: c.effectId, n: c.n ?? 1, text: `Prefer targets with ${c.n && c.n > 1 ? `${c.n} ` : ""}${name(c.effectId)}`, from }, id);
        else add({ kind: "buildStacks", effectId: c.effectId, n: c.n ?? 1, text: `Build up ${name(c.effectId)} on itself`, from }, id);
      }
      if (c.kind === "health" && !c.gauge && them && c.cmp !== "atLeast") add({ kind: "theirHealth", n: c.n ?? 50, cmp: "atMost", text: `Prefer targets at ${c.n ?? 50}% Health or less`, from }, id);
      if (c.kind === "health" && !c.gauge && !them) add({ kind: "myHealth", n: c.n ?? 50, cmp: c.cmp ?? "atMost", text: `Keep its Health ${c.cmp === "atLeast" ? "at or above" : "at or below"} ${c.n ?? 50}%`, from }, id);
      if (c.kind === "count" && c.side === "allies" && c.cmp !== "atMost" && c.range) add({ kind: "nearAllies", n: c.range, text: `Stay within ${c.range} tiles of allies`, from }, id);
    };
    for (const r of d.rules) {
      for (const c of r.checks) seeCheck(c);
      for (const a of r.actions) {
        const am = a.amount;
        if (am && "effectId" in am && am.effectId && (am.kind === "effectStacks" || am.kind === "rolls") && am.whose === "them") {
          add({ kind: "targetHas", effectId: am.effectId, n: 1, text: `Prefer targets with ${name(am.effectId)}`, from }, id);
        }
      }
    }
  }
  return [...out.values()];
}

const usesThem = (checks: Check[]) => checks.some((c) => c.whose === "them" || c.kind === "resist");

/** What it brings to this turn: its behaviour after tactics, and everything that shapes its picks. */
interface Mind {
  /** The behaviour as the GM set it. */
  base: Behavior | undefined;
  /** After a tactic switched its preset or who it goes after. */
  b: Behavior | undefined;
  tactics: Tactic[];
  goals: Goal[];
  notes: PlanNote[];
  holdLight: number;
  helpAllies: boolean;
  keepAway: number;
  team?: TeamTactics;
  leaders: Set<string>;
  /** Whether a tactic with "them" checks holds against this target (cached). */
  holds: (i: number, target: Token | undefined) => boolean;
  /** Whom it can see from where it stands. */
  sees: (me: Token, t: Token) => boolean;
  /** Whether a Page helps whoever it's aimed at (heals, shields, good statuses, cleansing): worth trying on allies. */
  supports: (page: Page) => boolean;
  /** Whether an ally could use its help: hurt below its healBelow, Panicking, or under a harmful status. */
  needs: (t: Token) => boolean;
}

function mindOf(table: TableState, me: Token, base: Behavior | undefined, ctx: EngineContext, opts: PlanOptions, seed: number): Mind {
  const notes: PlanNote[] = [];
  const ops = effectOps(table);
  const rng = seededRandom(seed + 991);
  const check = (cs: Check[], other?: Token) => withRolls(roller(rng), () => withContext(ctx, () => checksHold(ops, me, cs, other)));
  const tactics = base?.tactics ?? [];
  let b = base;
  let holdLight = 0;
  let helpAllies = false;
  let keepAway = 0;
  const pageName = (id: string) => me.pages?.find((p) => p.id === id)?.name || table.combat?.pages[id]?.name || "a Page";
  tactics.forEach((t, i) => {
    if (usesThem(t.checks)) return;
    if (!check(t.checks)) return;
    const d = t.do;
    if (d.kind === "preset" && b?.preset === base?.preset) {
      b = { ...base!, preset: d.preset, traits: undefined, priority: undefined };
      notes.push({ kind: "tactic", text: `Tactic ${i + 1} holds: it plays like ${BEHAVIOR_PRESETS.find((p) => p.value === d.preset)?.label ?? d.preset} now.` });
    } else if (d.kind === "priority") b = { ...(b ?? { preset: "balanced" }), priority: d.priority };
    else if (d.kind === "holdLight") holdLight = Math.max(holdLight, d.n);
    else if (d.kind === "helpAllies") helpAllies = true;
    else if (d.kind === "keepAway") keepAway = Math.max(keepAway, d.n);
    else if (d.kind === "preferPage") notes.push({ kind: "tactic", text: `Tactic ${i + 1} holds: it prefers ${pageName(d.pageId)}.` });
    else if (d.kind === "avoidPage") notes.push({ kind: "tactic", text: `Tactic ${i + 1} holds: it keeps ${pageName(d.pageId)} back.` });
  });
  const cache = new Map<string, boolean>();
  const holds = (i: number, target: Token | undefined) => {
    const k = `${i}:${target?.id ?? ""}`;
    if (!cache.has(k)) cache.set(k, check(tactics[i].checks, usesThem(tactics[i].checks) ? target : undefined));
    return cache.get(k)!;
  };
  const ignore = new Set(base?.ignoreGoals ?? []);
  const goals = ctx.effectDef ? passiveGoals(me, ctx.effectDef).filter((g) => !ignore.has(g.key)) : [];
  // Sight: with Line of sight on, or fog on this map, walls hide characters from it.
  const sightOn = b?.sight !== "all" && (!!opts.lineOfSight || !!fogMask(table.map));
  const range = b?.sightRange;
  const allowed = new Set(me.sees ?? []);
  const masks = new Map<string, boolean[] | undefined>();
  const sees = (from: Token, t: Token) => {
    if (b?.sight === "all" || allowed.has(t.id)) return true;
    if (range && moveCost(from, t) > range) return false;
    if (!sightOn) return true;
    const k = `${from.x},${from.y}`;
    if (!masks.has(k)) masks.set(k, unseenMask(table.map, [{ x: from.x, y: from.y }]));
    const m = masks.get(k);
    return !m || !m[t.y * table.map.width + t.x];
  };
  const leaders = new Set<string>();
  if (opts.behaviorOf) {
    for (const t of Object.values(table.tokens)) if (allied(table, me, t) && opts.behaviorOf(t)?.leader) leaders.add(t.id);
  }
  const supportCache = new Map<string, boolean>();
  const supports = (page: Page) => {
    const k = page.id + ":" + (page.effectIds ?? []).join() + ":" + page.dice.map((d) => (d.effectIds ?? []).join()).join("|");
    if (!supportCache.has(k)) supportCache.set(k, supportKinds(page, ctx.effectDef).length > 0);
    return supportCache.get(k)!;
  };
  const below = healBelowOf(b) / 100;
  const needs = (t: Token) =>
    !t.status?.knockedOut &&
    (healthPct(t) < below ||
      !!t.status?.panic ||
      (t.effects ?? []).some((e) => e.defId && e.count > 0 && statusLean(ctx.effectDef?.(e.defId)) < 0));
  return { base, b, tactics, goals, notes, holdLight, helpAllies, keepAway, team: table.combat?.teamTactics, leaders, holds, sees, supports, needs };
}

// ---- Choosing ----

interface Scored extends Scoring {
  choice: Choice;
  outcome: Outcome;
}

const pct = (n: number) => `${Math.round(n * 100)}%`;
const healthPct = (t: Token) => (t.resources.maxHp ? t.resources.hp / t.resources.maxHp : 1);
const pageCost = (table: TableState, card: Card, page: Page) => Math.max(0, page.cost - (card.discount?.round === table.combat!.round ? card.discount.n : 0));

/** Cards the character could play now, one per Page (copies play the same), that it can pay for. */
function playable(table: TableState, me: Token, mind: Mind): { source: PageSource; card: Card; page: Page }[] {
  const c = table.combat!;
  const deck = c.decks[me.id];
  if (!deck) return [];
  const hints = mind.b?.pageHints ?? {};
  const out: { source: PageSource; card: Card; page: Page }[] = [];
  const seen = new Set<string>();
  const add = (source: PageSource, cards: Card[]) => {
    for (const card of cards) {
      const page = c.pages[card.pageId];
      if (!page || seen.has(`${source}:${page.id}`) || hints[page.id] === "never" || weaponDown(c, me.id, page)) continue;
      if (pageCost(table, card, page) > me.resources.light) continue;
      seen.add(`${source}:${page.id}`);
      out.push({ source, card, page });
    }
  };
  add("hand", deck.hand);
  if (me.status?.panicType !== 4) add("aux", deck.aux);
  if (!egoLocked(c, me.id)) add("ego", deck.ego ?? []);
  return out;
}

/** Every way to play `page` from where the character stands now. */
function choicesFor(table: TableState, me: Token, die: number, p: { source: PageSource; card: Card; page: Page }, mind: Mind): Choice[] {
  const c = table.combat!;
  const page = p.page;
  const avoidDown = mind.b?.avoidDown !== false;
  const usable = (t: Token) => !(avoidDown && t.status?.knockedOut) && !t.hidden && (!hostile(table, me, t) || mind.sees(me, t));
  const targets = validTargets(table, me, page).filter(usable);
  const base = { kind: "slot" as const, die, source: p.source, card: p.card, page };
  if (page.type === "instant") return targets.map((t) => ({ ...base, targets: [t.id] }));
  const foes = targets.filter((t) => hostile(table, me, t));
  if (isMassAttack(page.type)) {
    if (!foes.length) return [];
    // The weakest first, up to the Page's limit; and those aimed at us first.
    const limit = page.maxTargets || foes.length;
    const weakest = [...foes].sort((a, b) => healthPct(a) - healthPct(b)).slice(0, limit);
    const danger = dangerOf(table, me);
    const dangerous = [...foes].sort((a, b) => (danger[b.id] ?? 0) - (danger[a.id] ?? 0)).slice(0, limit);
    const out: Choice[] = [{ ...base, targets: weakest.map((t) => t.id) }];
    if (dangerous.map((t) => t.id).join() !== weakest.map((t) => t.id).join()) out.push({ ...base, targets: dangerous.map((t) => t.id) });
    return out;
  }
  const out: Choice[] = [];
  for (const t of foes) {
    const clashable = clashableDice(table, me, t.id);
    const threats = threatDice(table, me, t.id);
    const held = (d: number) => c.slots.find((s) => s.ownerId === t.id && s.die === d && !s.clashWith && c.pages[s.pageId]?.type !== "instant");
    for (const d of clashable) out.push({ ...base, targets: [t.id], targetDie: d, versus: held(d)?.id });
    // Unopposed: onto a die holding a Page aimed at someone else (they can't answer it), else any free one.
    const open = unopposedDice(table, me, t.id);
    const busy = open.find((d) => held(d) && !threats.includes(d));
    const empty = open.find((d) => !held(d));
    if (busy !== undefined) out.push({ ...base, targets: [t.id], targetDie: busy, unopposed: true });
    if (empty !== undefined) out.push({ ...base, targets: [t.id], targetDie: empty, unopposed: true });
    if (!clashable.length && busy === undefined && empty === undefined) out.push({ ...base, targets: [t.id] });
  }
  // Support Pages on allies who need them: onto a free die of theirs, Unopposed, so nothing Clashes it.
  if (mind.supports(page)) {
    for (const t of targets) {
      if (t.id === me.id || !allied(table, me, t) || !mind.needs(t)) continue;
      const open = unopposedDice(table, me, t.id);
      const die = open.find((d) => !c.slots.some((s) => s.ownerId === t.id && s.die === d)) ?? open[0];
      if (die !== undefined) out.push({ ...base, targets: [t.id], targetDie: die, unopposed: true });
    }
  }
  return out;
}

/** Whether an ally in the fight needs help that one of the Pages it can play now could give. */
function needyAllies(table: TableState, me: Token, mind: Mind): boolean {
  const c = table.combat;
  if (!c || mind.b?.preset !== "healer") return false;
  if (!playable(table, me, mind).some((p) => mind.supports(p.page))) return false;
  return Object.values(table.tokens).some((t) => t.id !== me.id && c.order.some((x) => x.tokenId === t.id) && allied(table, me, t) && mind.needs(t));
}

/** What a Page does for whoever it's aimed at, from its effects ("they" actions): empty for a plain attack. */
export type SupportKind = "heals" | "shields" | "buffs" | "cleanses" | "calms";
export function supportKinds(page: Page, def: ((id: string) => EffectDef | undefined) | undefined): SupportKind[] {
  if (!def) return [];
  const out = new Set<SupportKind>();
  const ids = [...(page.effectIds ?? []), ...page.dice.flatMap((d) => d.effectIds ?? [])];
  for (const id of ids) {
    for (const r of def(id)?.rules ?? []) {
      for (const a of r.actions) {
        if (a.target?.who !== "them") continue;
        if (a.kind === "heal" || a.kind === "recoverStagger" || a.kind === "gainSanity" || a.kind === "gainLight") out.add("heals");
        else if (a.kind === "shield" || a.kind === "reduceDamage" || a.kind === "lessHealthDamage" || a.kind === "lessStaggerHit" || a.kind === "resist") out.add("shields");
        else if (a.kind === "unpanic") out.add("calms");
        else if (a.kind === "give" && a.effectId && statusLean(def(a.effectId)) > 0) out.add("buffs");
        else if ((a.kind === "take" || a.kind === "clear") && (!a.effectId || statusLean(def(a.effectId)) < 0)) out.add("cleanses");
      }
    }
  }
  return [...out];
}

/** How dangerous each character is to our side right now: what their slotted Pages would deal. */
function dangerOf(table: TableState, me: Token): Record<string, number> {
  const c = table.combat!;
  const out: Record<string, number> = {};
  for (const s of c.slots) {
    const owner = table.tokens[s.ownerId];
    if (!owner || !hostile(table, me, owner)) continue;
    out[owner.id] = (out[owner.id] ?? 0) + averageHit(c.pages[s.pageId]);
  }
  return out;
}

/** The damage a Page's Offensive dice do on average if they all land. */
const averageHit = (page: Page | undefined) => (page?.dice.filter((d) => isOffensive(d.kind)) ?? []).reduce((a, d) => a + d.basePower + (d.sides + 1) / 2, 0);

/** What our side already has aimed at each of theirs: Pages slotted by it and its allies, by target. */
function pressureOn(table: TableState, me: Token, skipDie?: number): Record<string, { dmg: number; n: number }> {
  const c = table.combat!;
  const out: Record<string, { dmg: number; n: number }> = {};
  for (const s of c.slots) {
    const owner = table.tokens[s.ownerId];
    if (!owner || !allied(table, me, owner)) continue;
    if (owner.id === me.id && s.die === skipDie) continue;
    const page = c.pages[s.pageId];
    const share = averageHit(page) / Math.max(1, s.targets.length);
    for (const t of s.targets) {
      const v = (out[t.tokenId] ??= { dmg: 0, n: 0 });
      v.dmg += share;
      v.n += 1;
    }
  }
  return out;
}

function priorityRank(table: TableState, me: Token, prio: TargetPriority): Record<string, number> {
  const foes = Object.values(table.tokens).filter((t) => hostile(table, me, t) && !t.status?.knockedOut && !t.hidden && table.combat!.order.some((x) => x.tokenId === t.id));
  if (prio === "none" || !foes.length) return {};
  const danger = prio === "mostDangerous" ? dangerOf(table, me) : {};
  const key = (t: Token): number =>
    prio === "lowestHealth"
      ? healthPct(t)
      : prio === "lowestStagger"
        ? t.resources.maxStagger
          ? t.resources.stagger / t.resources.maxStagger
          : 1
        : prio === "nearest"
          ? moveCost(me, t)
          : -(danger[t.id] ?? 0);
  const sorted = [...foes].sort((a, b) => key(a) - key(b));
  return Object.fromEntries(sorted.map((t, i) => [t.id, 1 - i / sorted.length]));
}

/** Whether someone has free Speed Dice left to answer a Page with before our next turn. */
function canAnswer(table: TableState, t: Token): boolean {
  const c = table.combat!;
  if (t.status?.staggered || t.status?.knockedOut) return false;
  const dice = c.order.find((x) => x.tokenId === t.id)?.dice ?? 0;
  return dice > 0;
}

interface Ctx {
  table: TableState;
  me: Token;
  mind: Mind;
  ctx: EngineContext;
  threatCache: Map<string, number>;
  focus: Set<string>;
  seed: number;
  /** Allies in the fight who could use its support Pages right now (Healer). */
  needy?: boolean;
}

function score(k: Ctx, choice: Choice, o: Outcome): Scored {
  const { table, me, mind, ctx } = k;
  const b = mind.b;
  const tr = traitsOf(b);
  const w = (t: Trait) => tr[t] / 5;
  const c = table.combat!;
  const facts: Fact[] = [];
  const parts: ScorePart[] = [];
  const notes: string[] = [];
  let s = 0;
  const add = (label: string, v: number) => {
    if (!v || !Number.isFinite(v)) return;
    s += v;
    const p = parts.find((x) => x.label === label);
    if (p) p.value += v;
    else parts.push({ label, value: v });
  };

  const slot = choice.kind === "slot" ? choice : undefined;
  const page = slot?.page;
  const target = slot ? table.tokens[slot.targets[0]] : choice.kind === "recover" ? table.tokens[choice.tokenId] : undefined;
  const hint = page ? b?.pageHints?.[page.id] : undefined;

  // Hitting them, and what it costs us.
  let dealt = o.dealt;
  // An Unopposed hit on an empty die can still be answered: they may Clash it on their turn.
  if (slot?.unopposed && target && !slot.versus && canAnswer(table, target)) {
    const free = c.slots.every((x) => !(x.ownerId === target.id && x.die === slot.targetDie));
    if (free) dealt *= 0.65;
  }
  // No overkill: what our side already has aimed at a target counts against hitting it more.
  if (slot && page && !isMassAttack(page.type) && page.type !== "instant" && target && hostile(table, me, target)) {
    const pressure = pressureOn(table, me, slot.die)[target.id];
    if (pressure) {
      const left = target.resources.hp - pressure.dmg;
      if (left <= 0) {
        add("Already covered by allies", -(dealt * w("aggression") + o.kos * 14 * w("cruelty")) * 0.9);
        facts.push({ text: "Overkill", tone: "warn" });
        notes.push(`${target.name} is already expected to drop`);
      } else if (dealt > left) add("Already covered by allies", -(dealt - left) * 0.75 * w("aggression"));
      if (mind.team === "focus" && left > 0) add("Focus fire", 2 * pressure.n);
      if (mind.team === "spread") add("Spreading out", -3 * pressure.n);
    }
  }
  add("Damage dealt", w("aggression") * dealt);
  add("Damage taken", -w("caution") * o.taken);
  add("Hurts allies", -w("loyalty") * Math.max(0, o.allyTaken) * 0.8);
  add("Heals allies", w("loyalty") * Math.max(0, -o.allyTaken) * 0.8);
  add("Heals itself", w("caution") * o.healed * 0.8);
  add("Knock Outs and Staggers", w("cruelty") * (o.kos * 14 + o.staggers * 8));
  // A Page aimed at an ally: its statuses are support, which loyalty weighs, not cruelty.
  const onAlly = !!slot && !!target && target.id !== me.id && !hostile(table, me, target);
  if (onAlly) add("Supports allies", w("loyalty") * o.status * 1.2);
  else add("Statuses", w("cruelty") * o.status * 1.2);
  // A Healer looks after the most hurt first, and holds back its attacks while someone needs it.
  if (b?.preset === "healer" && slot) {
    if (onAlly && target && mind.needs(target)) add(`Healer: ${target.name} needs it`, 6 * (1 - healthPct(target)) + 2);
    else if (target && hostile(table, me, target) && k.needy) add("Healer: an ally needs help", -4);
  }

  // Clashing a Page aimed at us or an ally takes its hit away.
  if (slot?.versus) {
    const theirs = c.slots.find((x) => x.id === slot.versus);
    const victimId = theirs?.targets[0]?.tokenId;
    const victim = victimId ? table.tokens[victimId] : undefined;
    if (theirs && victim && !hostile(table, me, victim)) {
      if (!k.threatCache.has(theirs.id)) k.threatCache.set(theirs.id, threatOutcome(table, theirs.id, victim, ctx, 6, k.seed + 31));
      const saved = k.threatCache.get(theirs.id)!;
      const leader = mind.leaders.has(victim.id) && victim.id !== me.id;
      const weight = victim.id === me.id ? w("caution") : w("loyalty") * 0.9 * (leader && mind.team === "protect" ? 1.6 : 1);
      add(victim.id === me.id ? "Protects itself" : `Protects ${victim.name}`, weight * saved);
      if (saved >= 1) {
        facts.push({ text: `Saves ${victim.id === me.id ? "itself" : victim.name} ~${Math.round(saved)}`, tone: "ally" });
        notes.push(`saves ${victim.id === me.id ? "itself" : victim.name} about ${Math.round(saved)} damage`);
      }
    }
  }
  if (slot && o.clashRuns > 0) {
    const win = o.clashWins / o.clashRuns;
    facts.unshift({ text: `Wins the Clash ${pct(win)}`, tone: win >= 0.5 ? "good" : "warn" });
    notes.push(`wins the Clash ${pct(win)} of the time`);
  } else if (slot?.versus && page) {
    const theirPage = c.pages[c.slots.find((x) => x.id === slot.versus)?.pageId ?? ""];
    const odds = theirPage ? pageOdds(page, theirPage).filter((x) => !!x) : [];
    if (odds.length) notes.push(`wins ${pct(odds.reduce((a, x) => a + x!.win, 0) / odds.length)} of dice on average`);
  }

  // Light: spent now isn't there for bigger Pages later.
  if (slot && page) {
    const cost = pageCost(table, slot.card, page);
    add("Light spent", -w("thrift") * cost * 1.5);
    if (slot.source === "ego") add("Uses its E.G.O.", -4 * w("thrift"));
    const leftAfter = me.resources.light - cost;
    if (mind.holdLight && leftAfter < mind.holdLight) add("Keeps Light (tactic)", -20);
    // Saving for its priciest Page next turn.
    const reserve = tr.thrift >= 6 ? reserveFor(table, me, slot.card.id) : 0;
    if (reserve > 0 && leftAfter + UPKEEP_LIGHT < reserve) add("Saving Light", -w("thrift") * (reserve - leftAfter - UPKEEP_LIGHT));
    if (cost) facts.push({ text: `${cost} Light` });
  }

  // Who it goes after.
  if (slot && target && hostile(table, me, target)) {
    const rank = priorityRank(table, me, priorityOf(b))[target.id];
    if (rank !== undefined) add("Who it goes after", 4 * rank);
    if (k.focus.has(target.id)) add("Focus", (w("focus") - 1) * 3);
    // Its Passives' goals.
    for (const g of mind.goals) {
      if (g.kind === "targetHas" && g.effectId) {
        const stacks = (target.effects ?? []).filter((e) => e.defId === g.effectId).reduce((a, e) => a + e.count, 0);
        if (stacks >= (g.n ?? 1)) {
          add(`Its Passives: ${g.from}`, 3);
          facts.push({ text: `Goal: ${g.from}`, tone: "good" });
        }
      }
      if (g.kind === "theirHealth" && healthPct(target) * 100 <= (g.n ?? 50)) {
        add(`Its Passives: ${g.from}`, 3);
        facts.push({ text: `Goal: ${g.from}`, tone: "good" });
      }
    }
  }
  if (slot) {
    for (const g of mind.goals) {
      if (g.kind !== "buildStacks" || !g.effectId) continue;
      // Stacks it gave itself show up as a good status; a little extra for the Passive that wants them.
      if (o.status > 0) add(`Its Passives: ${g.from}`, 1);
    }
  }

  // The GM's notes on the Page.
  const low = (t: Token | undefined) => !!t && healthPct(t) <= 0.35;
  if (hint === "opener") add("Opener Page", c.round <= 1 || (target && healthPct(target) >= 0.75) ? 4 : -2);
  if (hint === "finisher") add("Finisher Page", low(target) ? 6 : -3);
  if (hint === "defensive") add("Defensive Page", slot?.versus ? 4 : -3);
  if (hint === "emergency") add("Emergency Page", low(me) ? 6 : -8);
  if (hint && hint !== "never") facts.push({ text: PAGE_HINTS.find((h) => h.value === hint)!.label });

  // Tactics.
  mind.tactics.forEach((t, i) => {
    const d = t.do;
    if (!slot || !page) return;
    if (d.kind === "preferPage" && d.pageId === page.id && mind.holds(i, target)) add(`Tactic ${i + 1}`, 8);
    if (d.kind === "avoidPage" && d.pageId === page.id && mind.holds(i, target)) add(`Tactic ${i + 1}`, -15);
    if (d.kind === "clash" && slot.versus && mind.holds(i, target)) add(`Tactic ${i + 1}`, 6);
    if (d.kind === "unopposed" && slot.unopposed && mind.holds(i, target)) add(`Tactic ${i + 1}`, 6);
  });
  if (mind.b?.preset === "flee" && slot && !slot.versus) add("Running, not fighting", -6);

  // Items and helping allies.
  if (choice.kind === "recover" && target) {
    const value = o.recovered * (10 + 0.3 * target.resources.maxHp) * w("loyalty");
    add(choice.how === "panic" ? `Calms ${target.name}` : `Revives ${target.name}`, value);
    facts.push({ text: `${pct(o.recovered)} to ${choice.how === "panic" ? "calm" : "revive"}`, tone: "ally" });
  }
  if ((choice.kind !== "slot" || onAlly) && mind.helpAllies) add("Helps allies first (tactic)", 6);

  if (o.dealt >= 1 && slot) {
    facts.push({ text: `~${Math.round(dealt)} damage` });
    notes.unshift(`about ${Math.round(dealt)} damage`);
  }
  if (o.kos >= 0.15) {
    facts.push({ text: `${pct(o.kos)} Knock Out`, tone: "warn" });
    notes.push(`${pct(o.kos)} chance to Knock Out`);
  }
  if (o.staggers >= 0.15) {
    facts.push({ text: `${pct(o.staggers)} Stagger`, tone: "warn" });
    notes.push(`${pct(o.staggers)} chance to Stagger`);
  }
  if (o.status >= 1) {
    facts.push(onAlly ? { text: `Helps ${target!.name}`, tone: "ally" } : { text: "Good statuses", tone: "good" });
    notes.push("good statuses");
  }
  if (o.healed >= 1) {
    facts.push({ text: `Heals ~${Math.round(o.healed)}`, tone: "good" });
    notes.push(`heals about ${Math.round(o.healed)}`);
  }
  if (o.allyTaken <= -1) {
    facts.push({ text: `Heals allies ~${Math.round(-o.allyTaken)}`, tone: "ally" });
    notes.push(`heals allies about ${Math.round(-o.allyTaken)}`);
  }
  if (o.taken >= 1) {
    facts.push({ text: `Takes ~${Math.round(o.taken)}`, tone: "bad" });
    notes.push(`takes about ${Math.round(o.taken)}`);
  }
  if (hint && hint !== "never") notes.push(`${PAGE_HINTS.find((h) => h.value === hint)!.label} Page`);
  const scored: Scored = { choice, score: o.failed ? -Infinity : s, outcome: o, facts, parts: parts.sort((a, b2) => Math.abs(b2.value) - Math.abs(a.value)), reason: "" };
  scored.reason = describe(table, scored, notes);
  return scored;
}

/** The Light its priciest other Page costs, if it can't pay for it now: what a thrifty character saves for. */
function reserveFor(table: TableState, me: Token, spending: string): number {
  const c = table.combat!;
  const deck = c.decks[me.id];
  if (!deck) return 0;
  const costs = deck.hand.filter((x) => x.id !== spending).map((x) => c.pages[x.pageId]?.cost ?? 0);
  const top = Math.max(0, ...costs);
  return top > 1 ? Math.min(top, me.resources.maxLight) : 0;
}

function describe(table: TableState, sc: Scored, notes: string[]): string {
  const ch = sc.choice;
  const tail = notes.length ? `: ${notes.join(", ")}` : "";
  if (ch.kind === "item") return `Use ${ch.name}${tail}.`;
  if (ch.kind === "recover") return `${ch.how === "panic" ? "Calm" : "Revive"} ${table.tokens[ch.tokenId]?.name ?? "an ally"}${tail}.`;
  const c = table.combat!;
  const names = ch.targets.map((id) => table.tokens[id]?.name ?? "someone").join(", ");
  const theirs = ch.versus ? c.slots.find((x) => x.id === ch.versus) : undefined;
  const theirPage = theirs ? c.pages[theirs.pageId] : undefined;
  const how = ch.page.type === "instant"
    ? `on ${names}`
    : isMassAttack(ch.page.type)
      ? `at ${names}`
      : theirPage
        ? `to Clash ${names}'s ${theirPage.name || "Page"}`
        : ch.unopposed
          ? `on ${names}, Unopposed`
          : `on ${names}`;
  return `${ch.page.name || "A Page"} ${how}${tail}.`;
}

const scoring = (sc: Scored): Scoring => ({ score: Math.round(sc.score * 10) / 10, reason: sc.reason, facts: sc.facts, parts: sc.parts.map((p) => ({ label: p.label, value: Math.round(p.value * 10) / 10 })) });

function toPlanned(sc: Scored): PlannedSlot | PlannedItem | PlannedRecover {
  const ch = sc.choice;
  if (ch.kind === "item") return { kind: "item", itemId: ch.itemId, name: ch.name, ...scoring(sc) };
  if (ch.kind === "recover") return { kind: "recover", how: ch.how, tokenId: ch.tokenId, ...scoring(sc) };
  const o = sc.outcome;
  const expected: Record<string, { damage: number; ko: number }> = {};
  for (const id of ch.targets) expected[id] = { damage: Math.round((o.by[id] ?? 0) * 10) / 10, ko: Math.round((o.koBy[id] ?? 0) * 100) / 100 };
  return {
    kind: "slot",
    die: ch.die,
    source: ch.source,
    cardId: ch.card.id,
    pageId: ch.page.id,
    targets: ch.targets,
    ...(ch.targetDie !== undefined ? { targetDie: ch.targetDie } : {}),
    ...(ch.unopposed ? { unopposed: true } : {}),
    ...(ch.versus ? { versus: ch.versus } : {}),
    ...(o.clashRuns > 0 ? { clashWin: Math.round((o.clashWins / o.clashRuns) * 100) / 100 } : {}),
    expected,
    ...scoring(sc),
  };
}

/** The best ways to use one Speed Die from where the character stands, best first. */
function rankDie(k: Ctx, die: number, samples: number, fast: boolean): Scored[] {
  const { table, me, mind, ctx } = k;
  let choices = playable(table, me, mind).flatMap((p) => choicesFor(table, me, die, p, mind));
  // Running: it only answers Pages aimed at it.
  if (mind.b?.preset === "flee") choices = choices.filter((ch) => ch.kind === "slot" && !!ch.versus);
  if (!choices.length) return [];
  // A quick look at everything, then a closer one at the best few.
  const quickN = fast ? 1 : Math.min(4, samples);
  const quick = choices.map((ch, i) => score(k, ch, trial(table, me, ch, ctx, quickN, k.seed + i * 13, mind.b?.likes)));
  quick.sort((a, b2) => b2.score - a.score);
  const top = fast ? 3 : 6;
  const close = quick.slice(0, top).map((q, i) => score(k, q.choice, trial(table, me, q.choice, ctx, samples, k.seed + 5000 + i * 17, mind.b?.likes)));
  close.sort((a, b2) => b2.score - a.score);
  return [...close, ...quick.slice(top)].filter((x) => Number.isFinite(x.score));
}

/** Its own Usable Items, and allies it could calm or revive, scored. */
function rankHelp(k: Ctx, samples: number, skip: Set<string>): Scored[] {
  const { table, me, mind, ctx } = k;
  const out: Choice[] = [];
  for (const item of me.items ?? []) {
    if (item.kind !== "item" || !isUsable(item) || !(item.effectIds?.length) || skip.has(`item:${item.id}`)) continue;
    out.push({ kind: "item", itemId: item.id, name: item.name || "an item" });
  }
  for (const t of Object.values(table.tokens)) {
    if (t.id === me.id || !allied(table, me, t) || skip.has(`recover:${t.id}`)) continue;
    if (t.status?.panic) out.push({ kind: "recover", how: "panic", tokenId: t.id });
    else if (t.status?.knockedOut && !t.status.dead && table.combat!.knockOutRules) out.push({ kind: "recover", how: "ko", tokenId: t.id });
  }
  return out
    .map((ch, i) => score(k, ch, trial(table, me, ch, ctx, Math.max(2, Math.min(8, samples)), k.seed + 9000 + i * 31, mind.b?.likes)))
    .filter((x) => Number.isFinite(x.score))
    .sort((a, b2) => b2.score - a.score);
}

/** Plays the choice for real on the working copy (Pages are only slotted, not resolved), so what comes next plans around it. */
function commit(table: TableState, me: Token, choice: Choice, ctx: EngineContext, seed: number) {
  const rng = seededRandom(seed);
  withRolls(roller(rng), () =>
    withContext(ctx, () => {
      if (choice.kind !== "slot") return play(table, me, choice, ctx);
      aimPage(table, GM, choice.source, choice.card.id, choice.die);
      slotPage(table, GM, choice.targets, ctx, { ...(choice.targetDie !== undefined ? { targetDie: choice.targetDie } : {}), ...(choice.unopposed ? { unopposed: true } : {}) });
    }),
  );
}

interface Spot {
  x: number;
  y: number;
  why: string;
  closing?: boolean;
  /** Worth this much on its own (running away, cover, a Passive's straight line). */
  bonus?: number;
}

/** Where the character might stand: here, near each target, away from danger, behind cover, along a straight line. */
function spots(table: TableState, me: Token, mind: Mind, walls: boolean, fast: boolean): Spot[] {
  const c = table.combat!;
  const here: Spot = { x: me.x, y: me.y, why: "" };
  if (c.movementLeft <= 0 || pinnedBy(table, me)) return [here];
  const tiles = [...reachableTiles(table, me, c.movementLeft, { walls })].map((k) => k.split(",").map(Number) as [number, number]);
  if (!tiles.length) return [here];
  const b = mind.b;
  const tr = traitsOf(b);
  const pages = playable(table, me, mind).map((p) => p.page).filter((p) => p.type !== "instant");
  const reach = pages.length ? Math.max(...pages.map(pageRange)) : 1;
  const kite = tr.caution >= 8;
  const foes = Object.values(table.tokens).filter((t) => hostile(table, me, t) && !t.status?.knockedOut && !t.hidden && c.order.some((x) => x.tokenId === t.id));
  const at = (x: number, y: number) => ({ x, y });
  const nearestFoe = (x: number, y: number) => Math.min(99, ...foes.map((f) => moveCost(at(x, y), f)));
  const out: Spot[] = [here];
  const push = (s: Spot) => {
    if ((s.x !== me.x || s.y !== me.y) && !out.some((o) => o.x === s.x && o.y === s.y)) out.push(s);
  };

  // Running: as far from its enemies as it can get.
  if (b?.preset === "flee" && foes.length) {
    const far = [...tiles].sort((a, b2) => nearestFoe(b2[0], b2[1]) - nearestFoe(a[0], a[1]))[0];
    push({ x: far[0], y: far[1], why: "Runs from its enemies", bonus: 20 });
    return out;
  }
  // Keeping away (a tactic): the nearest tile at least that far from every enemy.
  if (mind.keepAway && foes.length) {
    const ok = tiles.filter(([x, y]) => nearestFoe(x, y) >= mind.keepAway).sort((a, b2) => moveCost(me, at(a[0], a[1])) - moveCost(me, at(b2[0], b2[1])));
    if (ok[0]) push({ x: ok[0][0], y: ok[0][1], why: `Keeps ${mind.keepAway} tiles from its enemies`, bonus: 4 });
  }
  // Low on Health and careful: step back.
  if (tr.caution >= 7 && healthPct(me) <= 0.35 && foes.length && b?.preset !== "berserker") {
    const far = [...tiles].sort((a, b2) => nearestFoe(b2[0], b2[1]) - nearestFoe(a[0], a[1]))[0];
    push({ x: far[0], y: far[1], why: "Falls back while hurt", bonus: (tr.caution / 5) * 4 });
  }
  for (const t of foes) {
    if (moveCost(me, t) <= reach && !kite) continue;
    const inRange = tiles.filter(([x, y]) => moveCost(at(x, y), t) <= reach);
    if (inRange.length) {
      // Skirmishers keep as far as their reach allows; others close in.
      const best = inRange.sort((a, b2) => (kite ? moveCost(at(b2[0], b2[1]), t) - moveCost(at(a[0], a[1]), t) : moveCost(at(a[0], a[1]), t) - moveCost(at(b2[0], b2[1]), t)) || moveCost(me, at(a[0], a[1])) - moveCost(me, at(b2[0], b2[1])))[0];
      push({ x: best[0], y: best[1], why: kite ? `Keeps ${t.name} at the edge of its reach` : `Moves into reach of ${t.name}` });
    }
  }
  // Its Passives want a straight run first: the farthest straight-line tile toward a target.
  const straight = mind.goals.find((g) => g.kind === "moveStraight");
  if (straight && foes.length && !fast) {
    const near = [...foes].sort((a, b2) => moveCost(me, a) - moveCost(me, b2))[0];
    const dx = Math.sign(near.x - me.x);
    const dy = Math.sign(near.y - me.y);
    const line = tiles.filter(([x, y]) => (dx === 0 ? x === me.x : (x - me.x) * dx > 0) && (dy === 0 ? y === me.y : (y - me.y) * dy > 0) && (dx === 0 || dy === 0 || Math.abs(x - me.x) === Math.abs(y - me.y)));
    const best = line.sort((a, b2) => moveCost(me, at(b2[0], b2[1])) - moveCost(me, at(a[0], a[1])))[0];
    if (best && moveCost(me, at(best[0], best[1])) >= (straight.n ?? 3)) push({ x: best[0], y: best[1], why: `Runs ${moveCost(me, at(best[0], best[1]))} tiles straight (${straight.from})`, bonus: 1 });
  }
  // Allies to help: stand next to one who's down or Panicking.
  if (tr.loyalty >= 6 || mind.helpAllies) {
    for (const a of Object.values(table.tokens)) {
      if (a.id === me.id || !allied(table, me, a) || !(a.status?.panic || (a.status?.knockedOut && c.knockOutRules && !a.status.dead))) continue;
      const next = tiles.filter(([x, y]) => moveCost(at(x, y), a) <= 1).sort((p, q) => moveCost(me, at(p[0], p[1])) - moveCost(me, at(q[0], q[1])))[0];
      if (next) push({ x: next[0], y: next[1], why: `Goes to help ${a.name}` });
    }
  }
  // Cover from ranged enemies: a tile none of them can see, still in reach of someone.
  const ranged = foes.filter((f) => (f.pages ?? []).some((p) => p.type === "ranged") || (c.slots.some((s) => s.ownerId === f.id && c.pages[s.pageId]?.type === "ranged")));
  if (ranged.length && tr.caution >= 5 && !fast) {
    const hidden = unseenMask(table.map, ranged.map((f) => ({ x: f.x, y: f.y })));
    if (hidden) {
      const cover = tiles.filter(([x, y]) => hidden[y * table.map.width + x] && foes.some((f) => moveCost(at(x, y), f) <= reach)).sort((p, q) => moveCost(me, at(p[0], p[1])) - moveCost(me, at(q[0], q[1])))[0];
      if (cover) push({ x: cover[0], y: cover[1], why: "Takes cover from ranged enemies", bonus: (tr.caution / 5) * 2 });
    }
  }
  // Near allies, for a Passive that wants them close.
  const nearAllies = mind.goals.find((g) => g.kind === "nearAllies");
  if (nearAllies && !fast) {
    const allies = Object.values(table.tokens).filter((t) => t.id !== me.id && allied(table, me, t) && !t.status?.knockedOut);
    if (allies.length && !allies.some((a) => moveCost(me, a) <= (nearAllies.n ?? 2))) {
      const close = tiles.filter(([x, y]) => allies.some((a) => moveCost(at(x, y), a) <= (nearAllies.n ?? 2))).sort((p, q) => moveCost(me, at(p[0], p[1])) - moveCost(me, at(q[0], q[1])))[0];
      if (close) push({ x: close[0], y: close[1], why: `Stays near its allies (${nearAllies.from})`, bonus: 2 });
    }
  }
  if (out.length === 1 && foes.length && !foes.some((t) => moveCost(me, t) <= reach)) {
    // Nobody in reach even after moving: close in on the nearest.
    const near = [...foes].sort((a, b2) => moveCost(me, a) - moveCost(me, b2))[0];
    const best = tiles.sort((a, b2) => moveCost(at(a[0], a[1]), near) - moveCost(at(b2[0], b2[1]), near))[0];
    push({ x: best[0], y: best[1], why: `Closes in on ${near.name}`, closing: true });
  }
  return out.slice(0, fast ? 3 : 8);
}

/** Its morale: whether it would rather run now. */
function moraleBreaks(table: TableState, me: Token, mind: Mind): string | undefined {
  const m = mind.base?.morale;
  if (!m || mind.b?.preset === "flee") return undefined;
  if (m.below && healthPct(me) * 100 <= m.below) return `Below ${m.below}% Health, its nerve breaks.`;
  if (m.leaderFalls) {
    const leaders = [...mind.leaders].filter((id) => id !== me.id).map((id) => table.tokens[id]).filter((t): t is Token => !!t);
    if (leaders.length && leaders.every((t) => t.status?.knockedOut)) return `${leaders.length > 1 ? "Its leaders are" : `${leaders[0].name} is`} down, so it wants to run.`;
  }
  return undefined;
}

/** Lines it could say now. */
function barksFor(table: TableState, me: Token, mind: Mind, morale: string | undefined): string[] {
  const list = (mind.base?.barks ?? []).filter((b) => b.text.trim());
  const out: string[] = [];
  for (const b of list) {
    if (b.when === "start" && table.combat!.round === 1) out.push(b.text);
    if (b.when === "lowHealth" && healthPct(me) <= 0.35) out.push(b.text);
    if (b.when === "flee" && (morale || mind.b?.preset === "flee")) out.push(b.text);
  }
  return out;
}

/** One pass over the free Speed Dice, in the order given. */
function planDice(work: TableState, tokenId: string, dice: number[], mind: Mind, ctx: EngineContext, samples: number, seed: number, threatCache: Map<string, number>, focus: Set<string>, fast: boolean) {
  const steps: PlannedSlot[] = [];
  const alternatives: Record<number, PlannedSlot[]> = {};
  const notes: PlanNote[] = [];
  let total = 0;
  const rate = blunderRate(mind.base);
  const c0 = work.combat!;
  for (const die of dice) {
    const me = work.tokens[tokenId];
    const k: Ctx = { table: work, me, mind, ctx, threatCache, focus, seed: seed + 77 * (die + 1), needy: needyAllies(work, me, mind) };
    const ranked = rankDie(k, die, samples, fast);
    let pick = 0;
    // Difficulty: now and then a lesser idea on purpose. The same each time for this turn and die, so the plan holds still.
    if (rate > 0 && ranked.length > 1) {
      const r = seededRandom(mix(c0.round, c0.turn, tokenId, die))();
      if (r < rate && ranked[1].score > ranked[0].score - 15) pick = r < rate / 3 && ranked[2] && ranked[2].score > ranked[0].score - 15 ? 2 : 1;
    }
    const top = ranked[pick];
    // Nothing worth doing (or nothing playable): leave the die empty.
    if (!top || top.score < -1) continue;
    const planned = toPlanned(top) as PlannedSlot;
    if (pick) {
      planned.facts = [...planned.facts, { text: "Easier on purpose", tone: "warn" }];
      notes.push({ kind: "difficulty", text: `Speed Die ${die + 1}: a lesser idea on purpose (Difficulty).` });
    }
    steps.push(planned);
    total += top.score;
    alternatives[die] = ranked.filter((_, i) => i !== pick).slice(0, 3).map((x) => toPlanned(x) as PlannedSlot);
    if (top.choice.kind === "slot") for (const t of top.choice.targets) focus.add(t);
    try {
      const next = copyTable(work);
      commit(next, next.tokens[tokenId], top.choice, ctx, seed + die);
      work = next;
    } catch {
      break;
    }
  }
  return { steps, alternatives, notes, total, work };
}

/**
 * The suggested turn for the active character, if it's one of the GM's: its morale, where to move,
 * items and helping allies, then a Page for each free Speed Die (or none, when nothing is worth its
 * Light), then End turn.
 */
export function planTurn(table: TableState, tokenId: string, behavior: Behavior | undefined, hostCtx: EngineContext | undefined, opts: PlanOptions = {}): TurnPlan | undefined {
  const c = table.combat;
  const me0 = table.tokens[tokenId];
  if (!c || !me0 || c.phase !== "actions" || c.order[c.turn]?.tokenId !== tokenId) return undefined;
  const ctx = planContext(hostCtx);
  const fast = !!opts.fast;
  const samples = Math.max(fast ? 1 : 2, Math.min(64, opts.samples ?? 16));
  const seed = opts.seed ?? 1;
  const skip = new Set(opts.skipDice ?? []);
  const skipped = new Set(opts.skip ?? []);
  let work = copyTable(table);
  const mind = mindOf(work, work.tokens[tokenId], behavior, ctx, opts, seed);
  const steps: PlanStep[] = [];
  const notes: PlanNote[] = [...mind.notes];
  const threatCache = new Map<string, number>();
  const focus = new Set(c.slots.filter((s) => s.ownerId !== tokenId && !hostile(table, me0, table.tokens[s.ownerId] ?? me0)).flatMap((s) => s.targets.map((t) => t.tokenId)));
  const count = c.order[c.turn]?.dice ?? 0;
  const freeDice = (w: TableState) => Array.from({ length: count }, (_, i) => i).filter((i) => !skip.has(i) && !w.combat!.slots.some((s) => s.ownerId === tokenId && s.die === i));

  // Morale first: a suggestion to run, never automatic.
  const morale = moraleBreaks(work, me0, mind);
  if (morale && !skipped.has("switch")) {
    steps.push({ kind: "switch", behavior: { ...(me0.behavior ?? behavior ?? { preset: "balanced" }), preset: "flee", traits: undefined, priority: undefined }, reason: `${morale} Play like Flee for the rest of this fight?` });
    notes.push({ kind: "morale", text: morale });
  }

  // Whom it can't see.
  const unseen = Object.values(work.tokens).filter((t) => hostile(work, me0, t) && !t.hidden && !t.status?.knockedOut && c.order.some((x) => x.tokenId === t.id) && !mind.sees(me0, t));
  for (const t of unseen) notes.push({ kind: "sight", text: `${me0.name} can't see ${t.name}, so it leaves them alone.`, action: { type: "setSees", tokenId, targetId: t.id, on: true }, actionLabel: `Let it see ${t.name}` });

  // Where to stand: whichever spot gives the best first Page (and help), a little against moving for nothing.
  const first = freeDice(work)[0];
  if (!opts.noMove) {
    let best: { spot: Spot; score: number } | undefined;
    for (const [i, spot] of spots(work, work.tokens[tokenId], mind, !!opts.walls, fast).entries()) {
      const there = copyTable(work);
      there.tokens[tokenId].x = spot.x;
      there.tokens[tokenId].y = spot.y;
      const k: Ctx = { table: there, me: there.tokens[tokenId], mind, ctx, threatCache, focus, seed: seed + i * 1000, needy: needyAllies(there, there.tokens[tokenId], mind) };
      const top = first !== undefined ? rankDie(k, first, Math.min(fast ? 1 : 6, samples), fast)[0] : undefined;
      const help = fast ? undefined : rankHelp(k, 4, skipped)[0];
      // A little against moving for nothing; closing in on someone out of reach beats standing still.
      const value = (top ? Math.max(0, top.score) - (spot.why ? 0.5 : 0) : spot.closing ? 0.5 : 0) + (help && help.score > 1.5 ? help.score - (top ? 0 : 0.5) : 0) + (spot.bonus ?? 0);
      if (!best || value > best.score) best = { spot, score: value };
    }
    if (best && best.spot.why) {
      steps.push({ kind: "move", x: best.spot.x, y: best.spot.y, reason: `${best.spot.why}.` });
      work.tokens[tokenId].x = best.spot.x;
      work.tokens[tokenId].y = best.spot.y;
    }
  }

  // Items and helping allies, best first, while they're worth it.
  if (!fast) {
    for (let n = 0; n < 3; n++) {
      const k: Ctx = { table: work, me: work.tokens[tokenId], mind, ctx, threatCache, focus, seed: seed + 3000 + n, needy: needyAllies(work, work.tokens[tokenId], mind) };
      const top = rankHelp(k, samples, skipped).find((x) => !steps.some((s) => stepKey(s) === stepKey(toPlanned(x))));
      if (!top || top.score < 1.5) break;
      steps.push(toPlanned(top));
      try {
        const next = copyTable(work);
        commit(next, next.tokens[tokenId], top.choice, ctx, seed + 4000 + n);
        work = next;
      } catch {
        break;
      }
    }
  }

  // Then each free Speed Die in turn, each planned around the ones before it. With two or more,
  // the other order is tried too, and the better plan kept.
  const dice = freeDice(work);
  const focusAt = new Set(focus);
  let pass = planDice(work, tokenId, dice, mind, ctx, samples, seed, threatCache, focus, fast);
  if (dice.length >= 2 && !fast && samples >= 8) {
    const other = planDice(work, tokenId, [...dice].reverse(), mind, ctx, samples, seed, threatCache, new Set(focusAt), fast);
    if (other.total > pass.total + 1) pass = { ...other, steps: [...other.steps].sort((a, b) => a.die - b.die) };
  }
  steps.push(...pass.steps);
  notes.push(...pass.notes);
  work = pass.work;

  // Light it's keeping.
  const meNow = work.tokens[tokenId];
  if (traitsOf(mind.b).thrift >= 6 && pass.steps.length < dice.length && meNow.resources.light >= 2) notes.push({ kind: "light", text: `Holds ${meNow.resources.light} Light for next turn (Thrift ${traitsOf(mind.b).thrift}).` });
  if (pass.steps.some((s) => s.facts.some((f) => f.text === "Overkill"))) notes.push({ kind: "overkill", text: "Its side already has enough aimed at one target; it looks elsewhere where it can." });

  const acted = steps.some((s) => s.kind !== "switch") || c.slots.some((s) => s.ownerId === tokenId);
  steps.push({ kind: "end", reason: acted ? "Nothing more worth doing this turn." : "Nothing worth doing this turn." });
  return { tokenId, steps, alternatives: pass.alternatives, notes, preset: mind.b?.preset ?? "balanced", barks: barksFor(work, meNow, mind, morale) };
}

// ---- The round ahead ----

export interface RoundEntry {
  tokenId: string;
  preset: BehaviorPreset;
  steps: PlanStep[];
}

export interface RoundPlan {
  round: number;
  entries: RoundEntry[];
  /** Each of the other side's characters: Health now and expected after the GM's characters act, and the chance it drops. */
  health: Record<string, { now: number; after: number; ko: number }>;
}

/**
 * What the GM's characters still to act this round plan to do, in turn order. Each plans around the
 * ones before it (their Pages count as already slotted), so they share out the hits.
 */
export function planRound(table: TableState, behaviorOf: (t: Token) => Behavior | undefined, hostCtx: EngineContext | undefined, opts: PlanOptions = {}): RoundPlan | undefined {
  const c = table.combat;
  if (!c) return undefined;
  const ctx = planContext(hostCtx);
  let work = copyTable(table);
  const entries: RoundEntry[] = [];
  const dmg: Record<string, number> = {};
  const safe: Record<string, number> = {};
  const startTurn = c.phase === "actions" ? c.turn : c.turn + 1;
  for (let idx = startTurn; idx < c.order.length; idx++) {
    const id = c.order[idx].tokenId;
    const t = work.tokens[id];
    if (!t || t.side === "player" || t.status?.knockedOut || t.status?.staggered) continue;
    const wc = work.combat!;
    if (idx !== c.turn || c.phase !== "actions") {
      wc.turn = idx;
      wc.phase = "actions";
      wc.movementLeft = movementPoints(t.justice ?? 0);
      (wc.turnFrom ??= {})[t.id] = { x: t.x, y: t.y };
      delete wc.aim;
    }
    const plan = planTurn(work, id, behaviorOf(t), ctx, { ...opts, behaviorOf, samples: Math.min(opts.samples ?? 6, 6) });
    if (!plan) continue;
    const steps = plan.steps.filter((s) => s.kind !== "end");
    entries.push({ tokenId: id, preset: plan.preset, steps });
    const next = copyTable(work);
    for (const s of steps) {
      if (s.kind === "switch") continue;
      if (s.kind === "slot") {
        for (const [tid, e] of Object.entries(s.expected ?? {})) {
          dmg[tid] = (dmg[tid] ?? 0) + e.damage;
          safe[tid] = (safe[tid] ?? 1) * (1 - e.ko);
        }
      }
      for (const a of stepActions(s, id)) {
        try {
          withRolls(roller(seededRandom(idx)), () => applyAction(next, a, GM, ctx));
        } catch {
          break;
        }
      }
    }
    work = next;
  }
  const health: RoundPlan["health"] = {};
  for (const [tid, d] of Object.entries(dmg)) {
    const t = table.tokens[tid];
    if (!t || !t.resources.maxHp) continue;
    health[tid] = { now: healthPct(t), after: Math.max(0, (t.resources.hp - d) / t.resources.maxHp), ko: Math.round((1 - (safe[tid] ?? 1)) * 100) / 100 };
  }
  return { round: c.round, entries, health };
}

// ---- Clash odds from practice runs ----

export interface SimOdds {
  /** The chance it wins the Clash: more dice won than lost. */
  clash: number;
  /** Each pair of dice, top to bottom: the chance yours wins. */
  dice: number[];
  runs: number;
}

/**
 * The odds of a Clash worked out by playing it: `meId` aims `pageId` (from `source`) at `targetId`'s
 * Speed Die `targetDie`, which holds a Page, and it resolves right away, `n` times with seeded dice.
 * Effects, Passives and statuses count as far as `table` has them: a player's copy has only what the
 * GM shows, so their odds use only what they can see. Undefined when it can't be played.
 */
export function simulatedOdds(table: TableState, actor: Actor, meId: string, source: PageSource, cardId: string, targetId: string, targetDie: number, hostCtx: EngineContext | undefined, n = 40, seed = 7): SimOdds | undefined {
  if (!table.combat) return undefined;
  const ctx = planContext(hostCtx);
  let runs = 0;
  let clash = 0;
  const met: number[] = [];
  const won: number[] = [];
  for (let i = 0; i < n; i++) {
    const rng = seededRandom(seed + i * 7919);
    const copy = copyTable(table);
    const me = copy.tokens[meId];
    if (!me) return undefined;
    redeal(copy, me, rng);
    try {
      withRolls(roller(rng), () =>
        withContext(ctx, () => {
          const c = copy.combat!;
          delete c.aim;
          aimPage(copy, actor, source, cardId);
          slotPage(copy, actor, [targetId], ctx, { targetDie });
          const mine = [...c.slots].reverse().find((s) => s.ownerId === meId);
          if (mine) resolveSlotNow(copy, mine.id);
        }),
      );
    } catch {
      return undefined;
    }
    const fx: ClashFx | undefined = (copy.combat?.fx ?? []).find((f) => f.a === meId || f.b === meId);
    if (!fx) continue;
    const side = fx.a === meId ? "a" : "b";
    let w = 0;
    let l = 0;
    let pair = 0;
    for (const r of fx.rounds) {
      if (!r.a || !r.b || r.result === "hit") continue;
      met[pair] = (met[pair] ?? 0) + 1;
      if (r.result === side) {
        won[pair] = (won[pair] ?? 0) + 1;
        w++;
      } else if (r.result !== "draw") l++;
      pair++;
    }
    if (w + l > 0 || pair > 0) {
      runs++;
      if (w > l) clash++;
    }
  }
  if (!runs) return undefined;
  return { clash: clash / runs, dice: met.map((m, i) => (m ? (won[i] ?? 0) / m : 0)), runs };
}
