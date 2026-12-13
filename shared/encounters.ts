// Prepared encounters: a fight the GM sets up before the session and places in one click. An
// encounter is a Campaign library entry of kind "encounter" (shared/library.ts), so it gets folders
// and search, but it's never shared: it holds the GM's plans. Its plan is in the entry's
// `encounter`: groups of the GM's characters (NPC templates) with counts, where each stands on a
// chosen map, starting Effects, hidden or shown, reinforcements that arrive on a set round, and loot
// (or a random table to roll) for when combat ends.
//
// Placing happens on the host (the `placeEncounter` action): the GM's tab works out each copy's
// starting values from the current templates (npcSpawnData), so edits to a template show up the
// next time the encounter is placed. The table keeps a record of the placed encounter
// (`table.encounter`): reinforcements wait there and arrive when combat reaches their round, and its
// reward pays once, when combat ends (`afterAction`, called by the engine after every action).
//
// Difficulty is an estimate, labeled as a guide: the ruleset has no formula for it yet.
import { addCombatant, type EngineContext } from "./combat.ts";
import { log } from "./core.ts";
import { newId } from "./id.ts";
import { cleanBehavior, mergeBehavior, type Behavior } from "./behavior.ts";
import { rollLines, rollLoot, rollOn, tablesReached, type RollTable } from "./randomTables.ts";
import { MAX_AHN, MAX_DEAL_COUNT } from "./rewards.ts";
import type { Effect, SpawnData, TableAction, TableState } from "./types.ts";
import type { Character } from "./character.ts";
import { computeMaxResources, type StatFormulas } from "./formulas.ts";

export interface EncounterEffect {
  /** The automated Effect in the effect library. */
  defId: string;
  name: string;
  count: number;
}

export interface EncounterGroup {
  id: string;
  /** The GM's character it copies (games/{id}/enemies/{templateId}). */
  templateId: string;
  /** The template's name when it was picked, for when it's been deleted. */
  name: string;
  count: number;
  /** Where each copy stands on the encounter's map; copies without one go on a free tile on the right. */
  positions: { x: number; y: number }[];
  /** Only the GM sees them until they join combat (or the GM shows them). */
  hidden?: boolean;
  effects?: EncounterEffect[];
  /** Reinforcements: they arrive at the start of this round of combat (2 or later). Missing: placed with the rest. */
  round?: number;
  /** How the Enemy autopilot plays this group in this encounter, over the template's. Missing: the template's. */
  behavior?: Behavior;
  /** The combat team its copies join, by name (shared/teams.ts); placing adds the team if the game has none by that name. */
  team?: string;
}

export interface EncounterReward {
  itemId?: string;
  itemName?: string;
  count?: number;
  ahn?: number;
  /** A random table (library entry) to roll on when combat ends. */
  tableId?: string;
  /** One loot pile the party splits (shared/loot.ts), instead of the whole reward for each player. */
  pile?: boolean;
}

export interface Encounter {
  /** The map the positions are on (a map id on the table). Missing: whichever map is on the table. */
  mapId?: string;
  groups: EncounterGroup[];
  reward?: EncounterReward;
  /** The GM's notes: tactics, what the enemies want. */
  notes?: string;
}

/** One copy to place; its starting values come from the template sent with it (worked out by the GM's tab). */
export interface EncounterSpawn {
  templateId: string;
  x: number;
  y: number;
  hidden?: boolean;
  effects?: EncounterEffect[];
  /** Reinforcements: the round it arrives on. */
  round?: number;
  /** How the Enemy autopilot plays these copies, over their template's. */
  behavior?: Behavior;
  /** The combat team they join, by name. */
  team?: string;
}

/** A random table, as the GM's tab sends it for a reward roll (the table and any it leads to). */
export interface RewardTables {
  start: string;
  tables: Record<string, { name: string; table: RollTable }>;
}

/** What the table keeps of the encounter placed last: reinforcements still to come, and the reward. */
export interface PlacedEncounter {
  id: string;
  name: string;
  mapId: string;
  placedAt: number;
  /** Copies still to arrive, by round. */
  waiting: EncounterSpawn[];
  /** Their starting values, once per character (only the ones still to arrive). */
  templates?: Record<string, SpawnData>;
  reward?: Omit<EncounterReward, "tableId">;
  rewardTables?: RewardTables;
  /** The estimate, for players when "Show encounter difficulty to players" is on. */
  difficulty?: Difficulty;
  /** Combat has started since it was placed: its end pays the reward. */
  fought?: boolean;
  /** The players the reward goes to. Missing: every player. */
  to?: string[];
}

export type Difficulty = "easy" | "fair" | "hard" | "deadly";

export const DIFFICULTIES: Record<Difficulty, { label: string; hint: string }> = {
  easy: { label: "Easy", hint: "The party should win without much trouble." },
  fair: { label: "Fair", hint: "A real fight, but the party has the edge." },
  hard: { label: "Hard", hint: "Even odds: someone may go down." },
  deadly: { label: "Deadly", hint: "The enemies have the edge." },
};

export const MAX_GROUPS = 20;
export const MAX_GROUP_COUNT = 20;
export const MAX_SPAWNS = 60;
export const MAX_ENCOUNTER_EFFECTS = 10;
export const MAX_ROUND = 99;
export const ENCOUNTER_NOTES_MAX = 4000;

const whole = (n: unknown, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(Number(n) || 0)));
const idOf = (v: unknown) => (typeof v === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : "");
/** Effect ids: the game's own, or built-in ones like "preset:burn". */
const effectIdOf = (v: unknown) => (typeof v === "string" && /^[A-Za-z0-9_:-]{1,80}$/.test(v) ? v : "");
const text = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export function newEncounter(): Encounter {
  return { groups: [] };
}

export function newGroup(templateId: string, name: string): EncounterGroup {
  return { id: newId(), templateId, name: text(name, 60) || "Enemy", count: 1, positions: [] };
}

export function cleanEffects(raw: unknown): EncounterEffect[] {
  return (Array.isArray(raw) ? raw : [])
    .map((e) => ({ defId: effectIdOf(e?.defId), name: text(e?.name, 60), count: whole(e?.count ?? 1, 1, 99) }))
    .filter((e) => e.defId)
    .slice(0, MAX_ENCOUNTER_EFFECTS);
}

export function cleanGroup(raw: unknown): EncounterGroup | undefined {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const templateId = idOf(r.templateId);
  if (!templateId) return undefined;
  const count = whole(r.count ?? 1, 1, MAX_GROUP_COUNT);
  const positions = (Array.isArray(r.positions) ? r.positions : [])
    .map((p) => ({ x: whole(p?.x, 0, 999), y: whole(p?.y, 0, 999) }))
    .slice(0, count);
  const round = whole(r.round, 0, MAX_ROUND);
  const effects = cleanEffects(r.effects);
  const behavior = cleanBehavior(r.behavior);
  const team = text(r.team, 40);
  return {
    id: idOf(r.id) || newId(),
    templateId,
    name: text(r.name, 60) || "Enemy",
    count,
    positions,
    ...(r.hidden === true ? { hidden: true } : {}),
    ...(effects.length ? { effects } : {}),
    ...(round >= 2 ? { round } : {}),
    ...(behavior ? { behavior } : {}),
    ...(team ? { team } : {}),
  };
}

export function cleanReward(raw: unknown): EncounterReward | undefined {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: EncounterReward = {};
  if (idOf(r.itemId)) Object.assign(out, { itemId: idOf(r.itemId), itemName: text(r.itemName, 60) || "Item", count: whole(r.count ?? 1, 1, MAX_DEAL_COUNT) });
  const ahn = whole(r.ahn, 0, MAX_AHN);
  if (ahn) out.ahn = ahn;
  if (idOf(r.tableId)) out.tableId = idOf(r.tableId);
  if (!Object.keys(out).length) return undefined;
  if (r.pile === true) out.pile = true;
  return out;
}

export function cleanEncounter(raw: unknown): Encounter {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const groups = (Array.isArray(r.groups) ? r.groups : []).map(cleanGroup).filter((g): g is EncounterGroup => !!g).slice(0, MAX_GROUPS);
  const reward = cleanReward(r.reward);
  const notes = String(r.notes ?? "").slice(0, ENCOUNTER_NOTES_MAX);
  return { ...(idOf(r.mapId) ? { mapId: idOf(r.mapId) } : {}), groups, ...(reward ? { reward } : {}), ...(notes.trim() ? { notes } : {}) };
}

/** How many copies an encounter places, at the start and as reinforcements. */
export function encounterSize(e: Encounter): { now: number; later: number } {
  let now = 0;
  let later = 0;
  for (const g of e.groups) {
    if (g.round) later += g.count;
    else now += g.count;
  }
  return { now, later };
}

// ---- Difficulty ----

/**
 * What the estimate reads of a character: its Rank (9 is the weakest, 1 the strongest), its dice,
 * its Health and its Passives' total Passive Cost (effect-list-cr-audit.md: a Passive's Cost is what
 * the ruleset charges for its power). Anything missing counts as average.
 */
export interface Combatant {
  rank: number;
  /** Its Pages' dice, as sides and Base Power. */
  dice?: { sides: number; basePower: number }[];
  /** Its max Health. */
  hp?: number;
  /** The total Passive Cost of its Passives (Negative Passives count against it). */
  passiveCost?: number;
}

/** An average die, 1d6+1 (a Basic Page's), which counts as 1×. */
const AVERAGE_DIE = 4.5;
/** Each point of Passive Cost adds this much (so +5 Cost is 1.4×). */
const PER_PASSIVE_COST = 0.08;

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** A Rank's usual max Health: the game's Health formula with every Stat at 0 (the standard one unless given). */
export type RefHealth = (rank: number) => number;
export const STANDARD_HEALTH: RefHealth = (rank) => 64 + (10 - whole(rank, 1, 9)) * 16;

/** Why a character weighs what it does: each part, where 1 is average for its Rank. */
export interface ThreatParts {
  base: number;
  dice: number;
  health: number;
  passives: number;
}

export function threatParts(c: Combatant, refHp: RefHealth = STANDARD_HEALTH): ThreatParts {
  const rank = whole(c.rank, 1, 9);
  const dice = c.dice?.filter((d) => d.sides > 0) ?? [];
  const avg = dice.length ? dice.reduce((n, d) => n + (d.sides + 1) / 2 + d.basePower, 0) / dice.length : AVERAGE_DIE;
  const ref = refHp(rank);
  return {
    base: 10 - rank,
    dice: clamp(avg / AVERAGE_DIE, 0.5, 2),
    // Health lasts: twice the usual Health is about 1.4× as hard to beat, not 2×.
    health: c.hp && c.hp > 0 && ref > 0 ? clamp(Math.sqrt(c.hp / ref), 0.5, 2) : 1,
    passives: clamp(1 + (Number(c.passiveCost) || 0) * PER_PASSIVE_COST, 0.5, 2),
  };
}

/** A character's weight in the estimate: stronger Rank counts more; bigger dice, more Health and costlier Passives count more (½× to 2× each). */
export function threat(c: Combatant, refHp: RefHealth = STANDARD_HEALTH): number {
  const p = threatParts(c, refHp);
  return p.base * p.dice * p.health * p.passives;
}

export interface DifficultyEstimate {
  level: Difficulty;
  /** The enemies' weight over the party's. */
  ratio: number;
  /** One line on why, for the GM ("2 Rank 5 enemies against 3 Rank 8 characters; their dice are bigger"). */
  reason: string;
}

const countBy = (list: Combatant[], one: string, many: string) => {
  const ranks = new Map<number, number>();
  for (const c of list) ranks.set(whole(c.rank, 1, 9), (ranks.get(whole(c.rank, 1, 9)) ?? 0) + 1);
  const parts = [...ranks.entries()].sort((a, b) => a[0] - b[0]).map(([r, n]) => `${n} Rank ${r}`);
  const joined = parts.length > 2 ? `${parts.slice(0, 2).join(", ")} and ${list.length - [...ranks.values()].slice(0, 2).reduce((a, b) => a + b, 0)} more` : parts.join(" and ");
  return `${joined} ${list.length === 1 ? one : many}`;
};

/**
 * The guide: the enemies' weight against the party's, both sides read the same way (Rank, dice,
 * Health, Passive Cost). Below half: Easy; up to even: Fair; up to half again: Hard; beyond: Deadly.
 * Undefined with no party or no enemies. A guide for the GM, never shown to players.
 */
export function encounterDifficulty(enemies: Combatant[], party: Combatant[], refHp: RefHealth = STANDARD_HEALTH): DifficultyEstimate | undefined {
  const them = enemies.reduce((n, c) => n + threat(c, refHp), 0);
  const us = party.reduce((n, c) => n + threat(c, refHp), 0);
  if (!them || !us) return undefined;
  const ratio = them / us;
  const level: Difficulty = ratio < 0.5 ? "easy" : ratio <= 1 ? "fair" : ratio <= 1.5 ? "hard" : "deadly";
  // The part that differs most between the two sides, on average, says why.
  const mean = (list: Combatant[], k: keyof ThreatParts) => list.reduce((n, c) => n + threatParts(c, refHp)[k], 0) / list.length;
  const words: Record<Exclude<keyof ThreatParts, "base">, [string, string]> = {
    dice: ["their dice are bigger", "the party's dice are bigger"],
    health: ["they have more Health for their Rank", "the party has more Health for its Rank"],
    passives: ["their Passives cost more", "the party's Passives cost more"],
  };
  let why = "";
  let most = 1.15; // Differences under 15% aren't worth a mention.
  for (const k of ["dice", "health", "passives"] as const) {
    const a = mean(enemies, k);
    const b = mean(party, k);
    const r = Math.max(a / b, b / a);
    if (r > most) {
      most = r;
      why = words[k][a > b ? 0 : 1];
    }
  }
  const reason = `Likely ${DIFFICULTIES[level].label.toLowerCase()}: ${countBy(enemies, "enemy", "enemies")} against ${countBy(party, "character", "characters")}${why ? `; ${why}` : ""}.`;
  return { level, ratio, reason };
}

/** A player's character (or a GM character) as the estimate reads it: Rank, max Health, its Equipment's and E.G.O.'s dice, and its Passive Cost. */
export function characterCombatant(c: { rank: number; weapons?: { pages?: { dice?: { sides?: number; basePower?: number }[] }[]; passives?: { cost?: number }[] }[]; armor?: { pages?: { dice?: { sides?: number; basePower?: number }[] }[]; passives?: { cost?: number }[] } | null; augment?: { passives?: { cost?: number }[] }; ego?: { dice?: { sides?: number; basePower?: number }[] }[] }, maxHp?: number): Combatant {
  // Armor has no Pages (any saved on it before aren't used).
  const pages = [...(c.weapons ?? []).flatMap((w) => w.pages ?? []), ...(c.ego ?? [])];
  const dice = pages.flatMap((p) => (Array.isArray(p?.dice) ? p.dice : [])).map((d) => ({ sides: Number(d?.sides) || 0, basePower: Number(d?.basePower) || 0 }));
  const passives = [...(c.augment?.passives ?? []), ...(c.weapons ?? []).flatMap((w) => w.passives ?? []), ...(c.armor?.passives ?? [])];
  const passiveCost = passives.reduce((n, p) => n + (Number(p?.cost) || 0), 0);
  return { rank: c.rank, ...(dice.length ? { dice } : {}), ...(maxHp && maxHp > 0 ? { hp: maxHp } : {}), ...(passiveCost ? { passiveCost } : {}) };
}

// ---- Placing ----

/**
 * Where each copy goes: the positions the GM set, then free tiles from the right edge in. Returns
 * one spot per copy, in group order (reinforcements included, for when they arrive).
 */
export function spotsFor(groups: EncounterGroup[], width: number, height: number, taken: { x: number; y: number }[]): { x: number; y: number }[][] {
  const used = new Set(taken.map((p) => `${p.x},${p.y}`));
  const out: { x: number; y: number }[][] = groups.map(() => []);
  // Set positions first, so an auto-placed copy never takes a tile the GM chose.
  groups.forEach((g, gi) => {
    for (const p of g.positions.slice(0, g.count)) {
      const x = Math.max(0, Math.min(width - 1, p.x));
      const y = Math.max(0, Math.min(height - 1, p.y));
      out[gi].push({ x, y });
      used.add(`${x},${y}`);
    }
  });
  const free = function* () {
    for (let x = width - 2; x >= 0; x--) for (let y = 0; y < height; y++) if (!used.has(`${x},${y}`)) yield { x, y };
    for (let y = 0; y < height; y++) if (!used.has(`${width - 1},${y}`)) yield { x: width - 1, y };
  };
  const gen = free();
  groups.forEach((g, gi) => {
    while (out[gi].length < g.count) {
      const next = gen.next();
      const spot = next.done ? { x: width - 1, y: height - 1 } : next.value;
      used.add(`${spot.x},${spot.y}`);
      out[gi].push(spot);
    }
  });
  return out;
}

/** Starting Effects for a placed copy, from the effect library. */
export function startingEffects(effects: EncounterEffect[] | undefined): Effect[] {
  return cleanEffects(effects).map((e) => ({ id: newId(), name: e.name || "Effect", count: e.count, description: "", defId: e.defId }));
}

/** The record the table keeps, cleaned from what the GM's tab sent. */
export function placedRecord(
  a: { encounterId: string; name: string; mapId: string; waiting: EncounterSpawn[]; templates: Record<string, SpawnData>; reward?: EncounterReward; rewardTables?: RewardTables; difficulty?: Difficulty; rewardTo?: unknown },
  now: number,
): PlacedEncounter {
  const templates: Record<string, SpawnData> = {};
  for (const s of a.waiting) if (a.templates[s.templateId]) templates[s.templateId] = a.templates[s.templateId];
  const reward = cleanReward(a.reward);
  const { tableId: _t, ...rest } = reward ?? {};
  const to = [...new Set((Array.isArray(a.rewardTo) ? a.rewardTo : []).filter((u): u is string => typeof u === "string" && !!u))].slice(0, 50);
  return {
    id: idOf(a.encounterId) || newId(),
    name: text(a.name, 80) || "Encounter",
    mapId: a.mapId,
    placedAt: now,
    waiting: a.waiting.filter((s) => templates[s.templateId]),
    ...(Object.keys(templates).length ? { templates } : {}),
    ...(Object.keys(rest).length ? { reward: rest } : {}),
    ...(a.rewardTables && a.rewardTables.tables?.[a.rewardTables.start] ? { rewardTables: a.rewardTables } : {}),
    ...(a.difficulty && a.difficulty in DIFFICULTIES ? { difficulty: a.difficulty } : {}),
    ...(to.length ? { to } : {}),
  };
}

/**
 * Called by the engine after every action. Reinforcements whose round has come arrive (when combat
 * is on the encounter's map), and when combat that started after the encounter was placed ends,
 * its reward pays out once and the record goes.
 * `spawn` places one copy (the engine's spawnEnemy) and returns its token id.
 */
export function afterAction(
  table: TableState,
  before: { combat: boolean; round: number },
  hooks: {
    spawn: (s: EncounterSpawn, template: SpawnData) => string | undefined;
    /** Pays the whole reward to each player (`to`: the ones picked; missing: all). */
    payReward: (title: string, reward: Omit<EncounterReward, "tableId">, text: string, to?: string[]) => void;
    /** Sends one loot pile the players split. */
    payPile: (title: string, items: { itemId: string; itemName: string; count: number }[], ahn: number, text: string, to?: string[]) => void;
    postRoll: (lines: string[]) => void;
  },
  ctx?: EngineContext,
): boolean {
  const e = table.encounter;
  if (!e) return false;
  let changed = false;
  const c = table.combat;
  if (c && !e.fought) {
    e.fought = true;
    changed = true;
  }
  // Reinforcements.
  if (c && e.waiting.length && table.map.id === e.mapId) {
    const due = e.waiting.filter((s) => (s.round ?? 0) <= c.round);
    if (due.length) {
      e.waiting = e.waiting.filter((s) => !due.includes(s));
      const names: string[] = [];
      for (const s of due) {
        const template = e.templates?.[s.templateId];
        const id = template ? hooks.spawn(s, template) : undefined;
        const token = id ? table.tokens[id] : undefined;
        if (!token || !table.combat) continue;
        delete token.hidden;
        addCombatant(table, token, ctx);
        names.push(token.name);
      }
      if (names.length) log(table, `Reinforcements arrive: ${names.join(", ")}.`);
      const left = new Set(e.waiting.map((s) => s.templateId));
      for (const id of Object.keys(e.templates ?? {})) if (!left.has(id)) delete e.templates![id];
      if (e.templates && !Object.keys(e.templates).length) delete e.templates;
      changed = true;
    }
  }
  // Combat ended: pay once, then forget the encounter.
  if (before.combat && !table.combat && e.fought) {
    delete table.encounter;
    let text = "";
    let reward = e.reward ? { ...e.reward } : undefined;
    const extra: { itemId: string; itemName: string; count: number }[] = [];
    if (e.rewardTables) {
      const tables = e.rewardTables.tables;
      const result = rollOn((id) => tables[id], e.rewardTables.start);
      hooks.postRoll(rollLines(result));
      const loot = rollLoot(result);
      text = [result, ...result.nested].map((r) => r.row?.text.trim() ?? "").filter(Boolean).join("\n\n");
      // The table's first item joins the fixed reward if there's room; Ahn adds up.
      const ahn = Math.min(MAX_AHN, (reward?.ahn ?? 0) + loot.ahn);
      if (ahn) reward = { ...reward, ahn };
      for (const [i, item] of loot.items.entries()) {
        if (i === 0 && !reward?.itemId) reward = { ...reward, itemId: item.itemId, itemName: item.itemName, count: item.count };
        else extra.push({ itemId: item.itemId, itemName: item.itemName, count: item.count });
      }
    }
    const title = `${e.name}: spoils`;
    if (reward?.pile) {
      // Everything in one pile for the party to split.
      const items = [...(reward.itemId ? [{ itemId: reward.itemId, itemName: reward.itemName || "Item", count: reward.count ?? 1 }] : []), ...extra];
      if (items.length || reward.ahn) hooks.payPile(title, items, reward.ahn ?? 0, text, e.to);
    } else {
      for (const item of extra) hooks.payReward(title, item, "", e.to);
      if (reward && (reward.itemId || reward.ahn)) hooks.payReward(title, { ...reward, pile: undefined }, text, e.to);
    }
    changed = true;
  }
  return changed;
}

/** What players get of the placed encounter: nothing, or only its difficulty when the GM shows it. */
export function encounterForPlayers(table: TableState, showDifficulty: boolean): void {
  const e = table.encounter;
  if (!e) return;
  if (showDifficulty && e.difficulty) table.encounter = { id: "", name: "", mapId: "", placedAt: 0, waiting: [], difficulty: e.difficulty };
  else delete table.encounter;
}

// ---- What the GM's tab sends ----

/** A character as placing needs it: its starting values and, for the guide, its Rank. */
export interface PlaceableTemplate {
  rank: number;
  spawn: SpawnData;
  /** How the Enemy autopilot plays it, for an encounter group's own behaviour to go on top of. */
  behavior?: Behavior;
  /** Its Passives' total Passive Cost, for the difficulty guide. */
  passiveCost?: number;
}

/** The map an encounter goes on, as the GM's tab finds it on the table. */
export function encounterMap(table: TableState, mapId: string | undefined): { id: string; name: string; width: number; height: number; taken: { x: number; y: number }[]; current: boolean } {
  const currentId = table.map.id ?? "";
  const saved = mapId && mapId !== currentId ? table.maps?.[mapId] : undefined;
  if (saved) return { id: saved.id, name: saved.name, width: saved.width, height: saved.height, taken: Object.values(saved.tokens), current: false };
  return { id: currentId, name: table.map.name, width: table.map.width, height: table.map.height, taken: Object.values(table.tokens), current: true };
}

/** The enemies' side of the guide: each copy that fights against the party (reinforcements too). */
export function encounterEnemies(e: Encounter, templates: Record<string, PlaceableTemplate | undefined>): Combatant[] {
  const out: Combatant[] = [];
  for (const g of e.groups) {
    const t = templates[g.templateId];
    if (!t || (t.spawn.side !== "enemy" && t.spawn.side !== undefined)) continue;
    const dice = t.spawn.pages.flatMap((p) => (Array.isArray(p?.dice) ? p.dice : [])).map((d) => ({ sides: Number(d.sides) || 0, basePower: Number(d.basePower) || 0 }));
    const hp = Number(t.spawn.maxHp) || undefined;
    for (let i = 0; i < g.count; i++) out.push({ rank: t.rank, dice, ...(hp ? { hp } : {}), ...(t.passiveCost ? { passiveCost: t.passiveCost } : {}) });
  }
  return out;
}

/**
 * The placeEncounter action for an encounter: where each copy goes, each character's starting values
 * once, the reward and a snapshot of its random table (and the tables that one leads to), and the
 * difficulty guide. `missing` names groups whose character was deleted (they're left out).
 */
export function encounterPlacement(
  e: Encounter,
  a: {
    entryId: string;
    name: string;
    table: TableState;
    templates: Record<string, PlaceableTemplate | undefined>;
    lookup?: (id: string) => { name: string; table: RollTable } | undefined;
    party: Combatant[];
    /** The game's usual Health by Rank (refHealth), for the difficulty guide. */
    refHp?: RefHealth;
    startCombat?: boolean;
    /** The players the spoils go to (missing: every player). */
    rewardTo?: string[];
    /** Overrides the encounter's own choice of a loot pile or the whole reward for each player. */
    pile?: boolean;
  },
): { action: Extract<TableAction, { type: "placeEncounter" }>; missing: string[]; map: ReturnType<typeof encounterMap>; difficulty?: Difficulty } {
  const map = encounterMap(a.table, e.mapId);
  const groups = e.groups.filter((g) => a.templates[g.templateId]);
  const missing = e.groups.filter((g) => !a.templates[g.templateId]).map((g) => g.name);
  const spots = spotsFor(groups, map.width, map.height, map.taken);
  const spawns: EncounterSpawn[] = [];
  const templates: Record<string, SpawnData> = {};
  groups.forEach((g, gi) => {
    templates[g.templateId] = a.templates[g.templateId]!.spawn;
    for (const spot of spots[gi]) {
      spawns.push({ templateId: g.templateId, ...spot, ...(g.hidden ? { hidden: true } : {}), ...(g.effects?.length ? { effects: g.effects } : {}), ...(g.round ? { round: g.round } : {}), ...(g.behavior ? { behavior: mergeBehavior(a.templates[g.templateId]!.behavior, g.behavior) } : {}), ...(g.team ? { team: g.team } : {}) });
    }
  });
  let rewardTables: RewardTables | undefined;
  const tableId = e.reward?.tableId;
  if (tableId && a.lookup?.(tableId)) {
    const tables: RewardTables["tables"] = {};
    for (const id of tablesReached(a.lookup, tableId)) {
      const t = a.lookup(id);
      if (t) tables[id] = t;
    }
    rewardTables = { start: tableId, tables };
  }
  const difficulty = encounterDifficulty(encounterEnemies(e, a.templates), a.party, a.refHp)?.level;
  return {
    action: {
      type: "placeEncounter",
      encounterId: a.entryId,
      name: a.name,
      ...(map.id ? { mapId: map.id } : {}),
      templates,
      spawns,
      ...(a.startCombat ? { startCombat: true } : {}),
      ...(e.reward ? { reward: a.pile === undefined ? e.reward : { ...e.reward, pile: a.pile || undefined } } : {}),
      ...(rewardTables ? { rewardTables } : {}),
      ...(difficulty ? { difficulty } : {}),
      ...(a.rewardTo?.length ? { rewardTo: a.rewardTo } : {}),
    },
    missing,
    map,
    difficulty,
  };
}

/** The game's usual max Health for a Rank: its Health formula with every Stat at 0. */
export function refHealth(formulas: StatFormulas): RefHealth {
  return (rank) => computeMaxResources({ rank, primary: { fortitude: 0, prudence: 0, justice: 0, temperance: 0 } as Character["primary"] }, formulas).maxHp;
}

/** The players' characters as the difficulty guide reads them. */
export function partyCombatants(characters: Record<string, Character> | Character[] | undefined, formulas: StatFormulas): Combatant[] {
  return Object.values(characters ?? {}).map((c) => characterCombatant(c, computeMaxResources(c, formulas).maxHp));
}
