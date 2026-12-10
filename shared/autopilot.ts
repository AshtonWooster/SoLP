// Enemy autopilot: a suggested turn for one of the GM's characters, which the GM steps through and
// changes action by action (Game setting "Enemy autopilot"). Nothing here touches the real table:
// each choice (a Page, a target, Clash or Unopposed) is tried a few dozen times with the real rules on
// a throwaway copy, with seeded dice, so the character's Passives, Dice effects and statuses, and its
// targets', all count without this file knowing what any of them do.
//
// Fair play: players' hands and draw piles are never read. In every copy, each player's hand is dealt
// again at random from their hand and draw pile together, so only how many cards they hold counts.
//
// Runs on the hosting GM screen only, from data already in memory: no database reads or writes.
import type { Page } from "./character.ts";
import { clashableDice, egoLocked, opposed, pinnedBy, resolveSlotNow, slot as slotPage, aim as aimPage, threatDice, unopposedDice, validTargets, weaponDown, withContext, type EngineContext } from "./combat.ts";
import type { EffectDef } from "./effects.ts";
import { reachableTiles } from "./engine.ts";
import { withRolls } from "./id.ts";
import { pageOdds } from "./clashOdds.ts";
import { seededRandom } from "./random.ts";
import { isMassAttack, isOffensive, moveCost, pageRange } from "./ruleset.ts";
import type { Card, PageSource, TableAction, TableState, Token } from "./types.ts";

import { PAGE_HINTS, priorityOf, traitsOf, type Behavior, type PageHint, type TargetPriority, type Trait } from "./behavior.ts";
export * from "./behavior.ts";

// ---- The plan ----

export interface PlannedMove {
  kind: "move";
  x: number;
  y: number;
  reason: string;
}

export interface PlannedSlot {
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
  score: number;
  reason: string;
}

export type PlanStep = PlannedMove | PlannedSlot | { kind: "end"; reason: string };

export interface TurnPlan {
  tokenId: string;
  steps: PlanStep[];
  /** For each planned Page, the next best ideas for the same Speed Die, best first. */
  alternatives: Record<number, PlannedSlot[]>;
}

export interface PlanOptions {
  /** Practice runs per choice in the final pick (more: steadier, slower). */
  samples?: number;
  seed?: number;
  /** Speed Dice the GM skipped: leave them empty. */
  skipDice?: number[];
  /** Walls block this character's movement. */
  walls?: boolean;
  /** Plan from where it stands: the GM skipped the move. */
  noMove?: boolean;
}

/** The two halves of a step as table actions, in order. */
export function stepActions(step: PlanStep, tokenId?: string): TableAction[] {
  void tokenId;
  if (step.kind === "move") return [{ type: "turnMove", x: step.x, y: step.y }];
  if (step.kind === "end") return [{ type: "endTurn" }];
  return [
    { type: "aim", source: step.source, cardId: step.cardId, die: step.die },
    { type: "slot", targets: step.targets, ...(step.targetDie !== undefined ? { targetDie: step.targetDie } : {}), ...(step.unopposed ? { unopposed: true } : {}) },
  ];
}

const GM = { uid: "autopilot", role: "gm" as const, displayName: "Autopilot" };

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
function copyTable(table: TableState): TableState {
  const c = table.combat!;
  const { pages, fx: _fx, procs: _procs, tally: _tally, ...rest } = c;
  return {
    map: table.map,
    tokens: structuredClone(table.tokens),
    combat: { ...structuredClone(rest), pages: { ...pages } },
    log: [],
  };
}

/** Each player's hand dealt again at random from their hand and draw pile: the plan never knows which cards they hold. */
function redealPlayers(table: TableState, rng: () => number) {
  const c = table.combat!;
  for (const [id, deck] of Object.entries(c.decks)) {
    if (table.tokens[id]?.side !== "player") continue;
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

interface Outcome {
  /** Health and half the Stagger damage dealt to the other side. */
  dealt: number;
  /** The same, taken by the character itself. */
  taken: number;
  /** The same, taken by its allies (negative: healed). */
  allyTaken: number;
  /** Health it recovered. */
  healed: number;
  kos: number;
  staggers: number;
  /** Statuses: helpful ones on our side and harmful ones on theirs, in stacks. */
  status: number;
  failed: boolean;
}

const zero = (): Outcome => ({ dealt: 0, taken: 0, allyTaken: 0, healed: 0, kos: 0, staggers: 0, status: 0, failed: false });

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

function snapshot(table: TableState) {
  return Object.fromEntries(
    Object.values(table.tokens).map((t) => [
      t.id,
      {
        hp: t.resources.hp,
        stagger: t.resources.stagger,
        ko: !!t.status?.knockedOut,
        staggered: !!t.status?.staggered,
        stacks: Object.fromEntries((t.effects ?? []).filter((e) => e.defId).map((e) => [e.defId!, e.count + (e.pending ?? 0)])),
      },
    ]),
  );
}

function measure(before: ReturnType<typeof snapshot>, after: TableState, me: Token, ctx: EngineContext): Outcome {
  const o = zero();
  for (const t of Object.values(after.tokens)) {
    const b = before[t.id];
    if (!b) continue;
    const hp = b.hp - t.resources.hp;
    const st = b.stagger - t.resources.stagger;
    const loss = hp + st / 2;
    const foe = opposed(me.side, t.side);
    if (t.id === me.id) {
      o.taken += Math.max(0, loss);
      o.healed += Math.max(0, -hp);
    } else if (foe) {
      o.dealt += Math.max(0, loss);
      if (!b.ko && t.status?.knockedOut) o.kos += 1;
      if (!b.staggered && t.status?.staggered) o.staggers += 1;
    } else if (t.side !== "neutral") o.allyTaken += loss;
    for (const e of t.effects ?? []) {
      if (!e.defId) continue;
      const gained = e.count + (e.pending ?? 0) - (b.stacks[e.defId] ?? 0);
      if (gained <= 0) continue;
      o.status += gained * statusLean(ctx.effectDef?.(e.defId)) * (foe ? -1 : 1);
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
  }
  const n = ok.length;
  return { dealt: o.dealt / n, taken: o.taken / n, allyTaken: o.allyTaken / n, healed: o.healed / n, kos: o.kos / n, staggers: o.staggers / n, status: o.status / n, failed: false };
}

interface Choice {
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

/** Tries `choice` `n` times on copies of `table`: slots it and resolves it right away. */
function trial(table: TableState, me: Token, choice: Choice, ctx: EngineContext, n: number, seed: number): Outcome {
  const runs: Outcome[] = [];
  for (let i = 0; i < n; i++) {
    const rng = seededRandom(seed + i * 7919);
    const copy = copyTable(table);
    redealPlayers(copy, rng);
    const before = snapshot(copy);
    try {
      withRolls(roller(rng), () =>
        withContext(ctx, () => {
          const c = copy.combat!;
          aimPage(copy, GM, choice.source, choice.card.id, choice.die);
          slotPage(copy, GM, choice.targets, ctx, { ...(choice.targetDie !== undefined ? { targetDie: choice.targetDie } : {}), ...(choice.unopposed ? { unopposed: true } : {}) });
          // An Instant Page already resolved; anything else resolves now, as on the character's next turn.
          const mine = c.slots.find((s) => s.ownerId === me.id && s.die === choice.die);
          if (mine) resolveSlotNow(copy, mine.id);
        }),
      );
      runs.push(measure(before, copy, me, ctx));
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
    redealPlayers(copy, rng);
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

// ---- Choosing ----

interface Scored {
  choice: Choice;
  score: number;
  outcome: Outcome;
  notes: string[];
}

const pct = (n: number) => `${Math.round(n * 100)}%`;
const healthPct = (t: Token) => (t.resources.maxHp ? t.resources.hp / t.resources.maxHp : 1);

/** Cards the character could play now, one per Page (copies play the same), that it can pay for. */
function playable(table: TableState, me: Token, hints: Record<string, PageHint>): { source: PageSource; card: Card; page: Page }[] {
  const c = table.combat!;
  const deck = c.decks[me.id];
  if (!deck) return [];
  const out: { source: PageSource; card: Card; page: Page }[] = [];
  const seen = new Set<string>();
  const add = (source: PageSource, cards: Card[]) => {
    for (const card of cards) {
      const page = c.pages[card.pageId];
      if (!page || seen.has(`${source}:${page.id}`) || hints[page.id] === "never" || weaponDown(c, me.id, page)) continue;
      const cost = Math.max(0, page.cost - (card.discount?.round === c.round ? card.discount.n : 0));
      if (cost > me.resources.light) continue;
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
function choicesFor(table: TableState, me: Token, die: number, p: { source: PageSource; card: Card; page: Page }, avoidDown: boolean): Choice[] {
  const c = table.combat!;
  const page = p.page;
  const usable = (t: Token) => !(avoidDown && t.status?.knockedOut) && !t.hidden;
  const targets = validTargets(table, me, page).filter(usable);
  const base = { die, source: p.source, card: p.card, page };
  if (page.type === "instant") return targets.map((t) => ({ ...base, targets: [t.id] }));
  const foes = targets.filter((t) => opposed(me.side, t.side));
  if (isMassAttack(page.type)) {
    if (!foes.length) return [];
    // The weakest first, up to the Page's limit.
    const picked = [...foes].sort((a, b) => healthPct(a) - healthPct(b)).slice(0, page.maxTargets || foes.length);
    return [{ ...base, targets: picked.map((t) => t.id) }];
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
  return out;
}

/** How dangerous each character is to our side right now: what their slotted Pages would deal. */
function dangerOf(table: TableState, me: Token): Record<string, number> {
  const c = table.combat!;
  const out: Record<string, number> = {};
  for (const s of c.slots) {
    const owner = table.tokens[s.ownerId];
    if (!owner || !opposed(me.side, owner.side)) continue;
    const page = c.pages[s.pageId];
    const dice = page?.dice.filter((d) => isOffensive(d.kind)) ?? [];
    out[owner.id] = (out[owner.id] ?? 0) + dice.reduce((a, d) => a + d.basePower + (d.sides + 1) / 2, 0);
  }
  return out;
}

function priorityRank(table: TableState, me: Token, prio: TargetPriority): Record<string, number> {
  const foes = Object.values(table.tokens).filter((t) => opposed(me.side, t.side) && !t.status?.knockedOut && !t.hidden && table.combat!.order.some((x) => x.tokenId === t.id));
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

/** How many free Speed Dice someone has left to answer a Page with before our next turn. */
function canAnswer(table: TableState, t: Token): boolean {
  const c = table.combat!;
  if (t.status?.staggered || t.status?.knockedOut) return false;
  const dice = c.order.find((x) => x.tokenId === t.id)?.dice ?? 0;
  return dice > 0;
}

function score(table: TableState, me: Token, choice: Choice, o: Outcome, b: Behavior | undefined, ctx: EngineContext, threatCache: Map<string, number>, focus: Set<string>, seed: number): Scored {
  const tr = traitsOf(b);
  const w = (k: Trait) => tr[k] / 5;
  const c = table.combat!;
  const notes: string[] = [];
  const page = choice.page;
  const target = table.tokens[choice.targets[0]];
  const hint = b?.pageHints?.[page.id];
  let s = 0;

  // Hitting them, and what it costs us.
  let dealt = o.dealt;
  // An Unopposed hit on an empty die can still be answered: they may Clash it on their turn.
  if (choice.unopposed && target && !choice.versus && canAnswer(table, target)) {
    const free = c.slots.every((x) => !(x.ownerId === target.id && x.die === choice.targetDie));
    if (free) dealt *= 0.65;
  }
  s += w("aggression") * dealt;
  s -= w("caution") * o.taken;
  s -= w("loyalty") * Math.max(0, o.allyTaken) * 0.8;
  s += w("loyalty") * Math.max(0, -o.allyTaken) * 0.8;
  s += w("caution") * o.healed * 0.8;
  s += w("cruelty") * (o.kos * 14 + o.staggers * 8 + o.status * 1.2);

  // Clashing a Page aimed at us or an ally takes its hit away.
  if (choice.versus) {
    const theirs = c.slots.find((x) => x.id === choice.versus);
    const victimId = theirs?.targets[0]?.tokenId;
    const victim = victimId ? table.tokens[victimId] : undefined;
    if (theirs && victim && !opposed(me.side, victim.side)) {
      if (!threatCache.has(theirs.id)) threatCache.set(theirs.id, threatOutcome(table, theirs.id, victim, ctx, 6, seed + 31));
      const saved = threatCache.get(theirs.id)!;
      s += (victim.id === me.id ? w("caution") : w("loyalty") * 0.9) * saved;
      if (saved >= 1) notes.push(`saves ${victim.id === me.id ? "itself" : victim.name} about ${Math.round(saved)} damage`);
      const theirPage = c.pages[theirs.pageId];
      if (theirPage) {
        const odds = pageOdds(page, theirPage).filter((x) => !!x);
        if (odds.length) notes.push(`wins ${pct(odds.reduce((a, x) => a + x!.win, 0) / odds.length)} of dice on average`);
      }
    }
  }

  // Light: spent now isn't there for bigger Pages later.
  const cost = Math.max(0, page.cost - (choice.card.discount?.round === c.round ? choice.card.discount.n : 0));
  s -= w("thrift") * cost * 1.5;
  if (choice.source === "ego") s -= 4 * w("thrift");

  // Who it goes after.
  if (target && opposed(me.side, target.side)) {
    const rank = priorityRank(table, me, priorityOf(b))[target.id];
    if (rank !== undefined) s += 4 * rank;
    if (focus.has(target.id)) s += (w("focus") - 1) * 3;
  }

  // The GM's notes on the Page.
  const low = (t: Token | undefined) => !!t && healthPct(t) <= 0.35;
  if (hint === "opener") s += c.round <= 1 || (target && healthPct(target) >= 0.75) ? 4 : -2;
  if (hint === "finisher") s += low(target) ? 6 : -3;
  if (hint === "defensive") s += choice.versus ? 4 : -3;
  if (hint === "emergency") s += low(me) ? 6 : -8;

  if (o.dealt >= 1) notes.unshift(`about ${Math.round(dealt)} damage`);
  if (o.kos >= 0.15) notes.push(`${pct(o.kos)} chance to Knock Out`);
  if (o.staggers >= 0.15) notes.push(`${pct(o.staggers)} chance to Stagger`);
  if (o.status >= 1) notes.push("good statuses");
  if (o.healed >= 1) notes.push(`heals about ${Math.round(o.healed)}`);
  if (o.allyTaken <= -1) notes.push(`heals allies about ${Math.round(-o.allyTaken)}`);
  if (o.taken >= 1) notes.push(`takes about ${Math.round(o.taken)}`);
  if (hint && hint !== "never") notes.push(`${PAGE_HINTS.find((h) => h.value === hint)!.label} Page`);
  return { choice, score: o.failed ? -Infinity : s, outcome: o, notes };
}

function describe(table: TableState, sc: Scored): string {
  const ch = sc.choice;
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
  return `${ch.page.name || "A Page"} ${how}${sc.notes.length ? `: ${sc.notes.join(", ")}` : ""}.`;
}

function toPlanned(table: TableState, sc: Scored): PlannedSlot {
  const ch = sc.choice;
  return {
    kind: "slot",
    die: ch.die,
    source: ch.source,
    cardId: ch.card.id,
    pageId: ch.page.id,
    targets: ch.targets,
    ...(ch.targetDie !== undefined ? { targetDie: ch.targetDie } : {}),
    ...(ch.unopposed ? { unopposed: true } : {}),
    score: Math.round(sc.score * 10) / 10,
    reason: describe(table, sc),
  };
}

/** The best ways to use one Speed Die from where the character stands, best first. */
function rankDie(table: TableState, me: Token, die: number, b: Behavior | undefined, ctx: EngineContext, samples: number, seed: number, threatCache: Map<string, number>, focus: Set<string>): Scored[] {
  const hints = b?.pageHints ?? {};
  const avoidDown = b?.avoidDown !== false;
  const choices = playable(table, me, hints).flatMap((p) => choicesFor(table, me, die, p, avoidDown));
  if (!choices.length) return [];
  // A quick look at everything, then a closer one at the best few.
  const quick = choices.map((ch, i) => score(table, me, ch, trial(table, me, ch, ctx, Math.min(4, samples), seed + i * 13), b, ctx, threatCache, focus, seed));
  quick.sort((a, b2) => b2.score - a.score);
  const close = quick.slice(0, 6).map((q, i) => score(table, me, q.choice, trial(table, me, q.choice, ctx, samples, seed + 5000 + i * 17), b, ctx, threatCache, focus, seed));
  close.sort((a, b2) => b2.score - a.score);
  return [...close, ...quick.slice(6)].filter((x) => Number.isFinite(x.score));
}

/** Slots the choice for real on the working copy (no resolving), so the next Speed Die plans around it. */
function commit(table: TableState, choice: Choice, ctx: EngineContext, seed: number) {
  const rng = seededRandom(seed);
  withRolls(roller(rng), () =>
    withContext(ctx, () => {
      aimPage(table, GM, choice.source, choice.card.id, choice.die);
      slotPage(table, GM, choice.targets, ctx, { ...(choice.targetDie !== undefined ? { targetDie: choice.targetDie } : {}), ...(choice.unopposed ? { unopposed: true } : {}) });
    }),
  );
}

/** Where the character might stand to use its Pages: here, or the best reachable tile near each target. */
function spots(table: TableState, me: Token, b: Behavior | undefined, walls: boolean): { x: number; y: number; why: string; closing?: boolean }[] {
  const c = table.combat!;
  const here = { x: me.x, y: me.y, why: "" };
  if (c.movementLeft <= 0 || pinnedBy(table, me)) return [here];
  const tiles = [...reachableTiles(table, me, c.movementLeft, { walls })].map((k) => k.split(",").map(Number) as [number, number]);
  if (!tiles.length) return [here];
  const pages = playable(table, me, b?.pageHints ?? {}).map((p) => p.page).filter((p) => p.type !== "instant");
  const reach = pages.length ? Math.max(...pages.map(pageRange)) : 1;
  const kite = traitsOf(b).caution >= 8;
  const foes = Object.values(table.tokens).filter((t) => opposed(me.side, t.side) && !t.status?.knockedOut && !t.hidden && c.order.some((x) => x.tokenId === t.id));
  const out: { x: number; y: number; why: string; closing?: boolean }[] = [here];
  for (const t of foes) {
    if (moveCost(me, t) <= reach && !kite) continue;
    const inRange = tiles.filter(([x, y]) => moveCost({ x, y }, t) <= reach);
    if (inRange.length) {
      // Skirmishers keep as far as their reach allows; others close in.
      const best = inRange.sort((a, b2) => (kite ? moveCost({ x: b2[0], y: b2[1] }, t) - moveCost({ x: a[0], y: a[1] }, t) : moveCost({ x: a[0], y: a[1] }, t) - moveCost({ x: b2[0], y: b2[1] }, t)) || moveCost(me, { x: a[0], y: a[1] }) - moveCost(me, { x: b2[0], y: b2[1] }))[0];
      if (best[0] !== me.x || best[1] !== me.y) out.push({ x: best[0], y: best[1], why: kite ? `Keeps ${t.name} at the edge of its reach` : `Moves into reach of ${t.name}` });
    }
  }
  if (out.length === 1 && foes.length && !foes.some((t) => moveCost(me, t) <= reach)) {
    // Nobody in reach even after moving: close in on the nearest.
    const near = [...foes].sort((a, b2) => moveCost(me, a) - moveCost(me, b2))[0];
    const best = tiles.sort((a, b2) => moveCost({ x: a[0], y: a[1] }, near) - moveCost({ x: b2[0], y: b2[1] }, near))[0];
    out.push({ x: best[0], y: best[1], why: `Closes in on ${near.name}`, closing: true });
  }
  return out.slice(0, 7);
}

/**
 * The suggested turn for the active character, if it's one of the GM's: where to move, then a Page
 * for each free Speed Die (or none, when nothing is worth its Light), then End turn.
 */
export function planTurn(table: TableState, tokenId: string, behavior: Behavior | undefined, hostCtx: EngineContext | undefined, opts: PlanOptions = {}): TurnPlan | undefined {
  const c = table.combat;
  const me0 = table.tokens[tokenId];
  if (!c || !me0 || c.phase !== "actions" || c.order[c.turn]?.tokenId !== tokenId) return undefined;
  const ctx = planContext(hostCtx);
  const samples = Math.max(2, Math.min(64, opts.samples ?? 16));
  const seed = opts.seed ?? 1;
  const skip = new Set(opts.skipDice ?? []);
  let work = copyTable(table);
  const steps: PlanStep[] = [];
  const alternatives: Record<number, PlannedSlot[]> = {};
  const threatCache = new Map<string, number>();
  const focus = new Set(c.slots.filter((s) => s.ownerId !== tokenId && !opposed(me0.side, table.tokens[s.ownerId]?.side ?? me0.side)).flatMap((s) => s.targets.map((t) => t.tokenId)));
  const count = c.order[c.turn]?.dice ?? 0;
  const freeDice = () => Array.from({ length: count }, (_, i) => i).filter((i) => !skip.has(i) && !work.combat!.slots.some((s) => s.ownerId === tokenId && s.die === i));

  // Where to stand: whichever spot gives the best first Page, a little against moving for nothing.
  const first = freeDice()[0];
  if (first !== undefined && !opts.noMove) {
    let best: { spot: { x: number; y: number; why: string }; score: number } | undefined;
    // With nothing to hit from anywhere, closing in beats standing still.
    for (const [i, spot] of spots(work, work.tokens[tokenId], behavior, !!opts.walls).entries()) {
      const there = copyTable(work);
      there.tokens[tokenId].x = spot.x;
      there.tokens[tokenId].y = spot.y;
      const top = rankDie(there, there.tokens[tokenId], first, behavior, ctx, Math.min(6, samples), seed + i * 1000, threatCache, focus)[0];
      const value = top ? top.score - (spot.why ? 0.5 : 0) : spot.closing ? 0.5 : 0;
      if (!best || value > best.score) best = { spot, score: value };
    }
    if (best && best.spot.why) {
      steps.push({ kind: "move", x: best.spot.x, y: best.spot.y, reason: `${best.spot.why}.` });
      work.tokens[tokenId].x = best.spot.x;
      work.tokens[tokenId].y = best.spot.y;
    }
  }

  // Then each free Speed Die in turn, each planned around the ones before it.
  for (const die of freeDice()) {
    const me = work.tokens[tokenId];
    const ranked = rankDie(work, me, die, behavior, ctx, samples, seed + 77 * (die + 1), threatCache, focus);
    const top = ranked[0];
    // Nothing worth doing (or nothing playable): leave the die empty.
    if (!top || top.score < -1) continue;
    steps.push(toPlanned(work, top));
    alternatives[die] = ranked.slice(1, 4).map((x) => toPlanned(work, x));
    for (const t of top.choice.targets) focus.add(t);
    try {
      const next = copyTable(work);
      commit(next, top.choice, ctx, seed + die);
      work = next;
    } catch {
      break;
    }
  }
  const acted = steps.length > 0 || c.slots.some((s) => s.ownerId === tokenId);
  steps.push({ kind: "end", reason: acted ? "Nothing more worth doing this turn." : "Nothing worth doing this turn." });
  return { tokenId, steps, alternatives };
}
