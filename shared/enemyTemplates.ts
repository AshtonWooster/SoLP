// Enemy templates by Rank: "New Rank 6 Brute" fills in a GM character's Stats, Armor, Weapon and a
// starter Combat Deck, ready to adjust. Stat points follow Act 5's "Character Stats by Rank" and the
// Armor follows Act 4's table for its Rank (shared/armorRank.ts). The ruleset has no tables for enemy
// dice, so Page dice and Powers here are house-rule starting numbers, and the notes say so.
import { fitArmorToRank } from "./armorRank.ts";
import type { Armor, DiceKind, Page, PrimaryStat, Weapon } from "./character.ts";
import type { NpcTemplate } from "./character.ts";
import { newId } from "./id.ts";
import { blankNpc, DECK_SIZE, rankTable, RANKS, SECONDARY_STATS, STARTING_RANK } from "./ruleset.ts";

export type Archetype = "brute" | "duelist" | "tank" | "marksman" | "support";

interface PageSketch {
  name: string;
  cost: number;
  type: Page["type"];
  dice: DiceKind[];
  copies: number;
  /** One die bigger than the rest of its Rank's (a finisher). */
  big?: boolean;
  effect?: string;
}

export interface ArchetypeInfo {
  key: Archetype;
  label: string;
  blurb: string;
  /** Share of the Rank's Primary Stat points each Stat gets. */
  weights: Record<PrimaryStat, number>;
  weapon: { name: string; category: Weapon["category"]; hands: 1 | 2 };
  /** The Damage Type its armor is worst against, then the next. */
  weakTo: ["slash" | "pierce" | "blunt", "slash" | "pierce" | "blunt"];
  pages: PageSketch[];
  color: string;
}

export const ARCHETYPES: ArchetypeInfo[] = [
  {
    key: "brute",
    label: "Brute",
    blurb: "Hits hard and keeps coming; little defence.",
    weights: { fortitude: 0.45, prudence: 0.1, justice: 0.15, temperance: 0.3 },
    weapon: { name: "Heavy club", category: "melee", hands: 2 },
    weakTo: ["pierce", "slash"],
    color: "#c0392b",
    pages: [
      { name: "Smash", cost: 0, type: "melee", dice: ["blunt"], copies: 4 },
      { name: "Wild Swing", cost: 1, type: "melee", dice: ["blunt", "blunt"], copies: 4 },
      { name: "Brace", cost: 0, type: "melee", dice: ["block"], copies: 2 },
      { name: "Crushing Blow", cost: 2, type: "melee", dice: ["blunt", "blunt"], copies: 2, big: true },
    ],
  },
  {
    key: "duelist",
    label: "Duelist",
    blurb: "Fast, precise, dodges; fragile if caught.",
    weights: { fortitude: 0.2, prudence: 0.15, justice: 0.45, temperance: 0.2 },
    weapon: { name: "Sword", category: "melee", hands: 1 },
    weakTo: ["blunt", "slash"],
    color: "#8e44ad",
    pages: [
      { name: "Slash", cost: 0, type: "melee", dice: ["slash"], copies: 4 },
      { name: "Feint and Cut", cost: 1, type: "melee", dice: ["evade", "slash"], copies: 3 },
      { name: "Riposte", cost: 1, type: "melee", dice: ["block", "pierce"], copies: 3 },
      { name: "Flurry", cost: 2, type: "melee", dice: ["slash", "slash", "pierce"], copies: 2 },
    ],
  },
  {
    key: "tank",
    label: "Tank",
    blurb: "Soaks hits and guards; slow to kill and slow to kill you.",
    weights: { fortitude: 0.4, prudence: 0.15, justice: 0.05, temperance: 0.4 },
    weapon: { name: "Shield and mace", category: "melee", hands: 2 },
    weakTo: ["pierce", "blunt"],
    color: "#7f8c8d",
    pages: [
      { name: "Shield Wall", cost: 0, type: "melee", dice: ["block", "block"], copies: 4 },
      { name: "Shield Bash", cost: 0, type: "melee", dice: ["blunt"], copies: 4 },
      { name: "Hold the Line", cost: 1, type: "melee", dice: ["block", "blunt"], copies: 2 },
      { name: "Bulwark", cost: 2, type: "melee", dice: ["block", "block", "blunt"], copies: 2, big: true },
    ],
  },
  {
    key: "marksman",
    label: "Marksman",
    blurb: "Shoots from range; weak up close.",
    weights: { fortitude: 0.2, prudence: 0.2, justice: 0.35, temperance: 0.25 },
    weapon: { name: "Rifle", category: "ranged", hands: 2 },
    weakTo: ["slash", "blunt"],
    color: "#d35400",
    pages: [
      { name: "Snap Shot", cost: 0, type: "ranged", dice: ["pierce"], copies: 4 },
      { name: "Double Tap", cost: 1, type: "ranged", dice: ["pierce", "pierce"], copies: 4 },
      { name: "Step Back", cost: 0, type: "melee", dice: ["evade"], copies: 2 },
      { name: "Aimed Shot", cost: 2, type: "ranged", dice: ["pierce"], copies: 2, big: true },
    ],
  },
  {
    key: "support",
    label: "Support",
    blurb: "Hangs back and keeps others standing; Sanity to spare.",
    weights: { fortitude: 0.2, prudence: 0.45, justice: 0.15, temperance: 0.2 },
    weapon: { name: "Staff", category: "melee", hands: 2 },
    weakTo: ["slash", "pierce"],
    color: "#16a085",
    pages: [
      { name: "Jab", cost: 0, type: "melee", dice: ["blunt"], copies: 4 },
      { name: "Guard an Ally", cost: 0, type: "melee", dice: ["block"], copies: 4 },
      { name: "Distract", cost: 1, type: "melee", dice: ["evade", "blunt"], copies: 2, effect: "Write what it does for your allies (house rule)." },
      { name: "Rally", cost: 2, type: "instant", dice: ["block"], copies: 2, effect: "Write what it restores (house rule)." },
    ],
  },
];

export const archetypeInfo = (a: string): ArchetypeInfo => ARCHETYPES.find((x) => x.key === a) ?? ARCHETYPES[0];

/**
 * The house-rule die for a Rank: Rank 9 rolls d4+2 (a blank die), and every two Ranks up the die is a
 * size bigger, with +1 Base Power every three Ranks. Rank 1 rolls d12+4.
 */
export function rankDie(rank: number, big = false): { sides: number; basePower: number } {
  const step = Math.max(0, STARTING_RANK - rank) + (big ? 2 : 0);
  return { sides: Math.min(12, 4 + 2 * Math.floor(step / 2)), basePower: 2 + Math.floor(step / 3) };
}

/** Split `points` by the weights, whole numbers that add up to `points` (largest remainders first). */
export function splitPoints<K extends string>(points: number, weights: Record<K, number>): Record<K, number> {
  const keys = Object.keys(weights) as K[];
  const total = keys.reduce((a, k) => a + weights[k], 0) || 1;
  const raw = keys.map((k) => ({ k, v: (points * weights[k]) / total }));
  const out = Object.fromEntries(raw.map(({ k, v }) => [k, Math.floor(v)])) as Record<K, number>;
  let left = points - keys.reduce((a, k) => a + out[k], 0);
  for (const { k } of [...raw].sort((a, b) => b.v - Math.floor(b.v) - (a.v - Math.floor(a.v)) || keys.indexOf(a.k) - keys.indexOf(b.k))) {
    if (left <= 0) break;
    out[k]++;
    left--;
  }
  return out;
}

/** A new GM character from a template: Stats, Armor, Weapon and a full starter deck for its Rank. */
export function enemyFromTemplate(rankArg: number, archetype: Archetype, name?: string): NpcTemplate {
  const rank = RANKS.includes(rankArg) ? rankArg : STARTING_RANK;
  const info = archetypeInfo(archetype);
  const table = rankTable(rank);
  const t = blankNpc();
  t.name = (name?.trim() || `Rank ${rank} ${info.label}`).slice(0, 120);
  t.rank = rank;
  t.color = info.color;
  t.primary = splitPoints(table.primaryPoints, info.weights);
  const secondaryKeys = SECONDARY_STATS.filter((s) => !s.houseRule).map((s) => s.key);
  t.secondary = { ...t.secondary, ...splitPoints(table.secondaryPoints, Object.fromEntries(secondaryKeys.map((k) => [k, 1]))) };

  const pages: Page[] = info.pages.map((p) => ({
    id: newId(),
    name: p.name,
    kind: p.big ? "special" : "basic",
    cost: p.cost,
    type: p.type,
    effect: p.effect ?? "",
    dice: p.dice.map((kind, i) => ({ id: newId(), kind, counter: false, ...rankDie(rank, !!p.big && i === p.dice.length - 1) })),
  }));
  const weapon: Weapon = {
    id: newId(),
    name: info.weapon.name,
    description: "",
    passives: [],
    pages,
    hands: info.weapon.hands,
    category: info.weapon.category,
  };
  const [worst, next] = info.weakTo;
  const lean = (r: { slash: number; pierce: number; blunt: number }) => ({ ...r, [worst]: 3, [next]: 2 });
  const armor: Armor = fitArmorToRank(
    { id: newId(), name: `${info.label} gear`, description: "", passives: [], pages: [], resistances: lean({ slash: 1, pierce: 1, blunt: 1 }), staggerResistances: lean({ slash: 1, pierce: 1, blunt: 1 }) },
    rank,
  );
  t.weapons = [weapon];
  t.armor = armor;
  // Its own Pages are left empty: everything comes with the Weapon. Copies fill the deck exactly (a
  // Special Page once).
  t.pages = [];
  const entries = pages.map((p, i) => ({ pageId: p.id, copies: p.kind === "special" ? 1 : info.pages[i].copies }));
  let size = entries.reduce((a, e) => a + e.copies, 0);
  for (let i = 0; size < DECK_SIZE; i = (i + 1) % entries.length) {
    if (pages[i].kind === "special") continue;
    entries[i].copies++;
    size++;
  }
  t.deck = entries;
  t.notes = `Made from the Rank ${rank} ${info.label} template. Stat points and Armor follow the ruleset's tables for Rank ${rank}; Page dice (d${rankDie(rank).sides}+${rankDie(rank).basePower}) are house-rule starting numbers, so adjust them to taste. ${table.augmentMaxCost > 0 ? `Its Augment can hold Passives costing up to ${table.augmentMaxCost}.` : ""}`.trim();
  t.updatedAt = Date.now();
  return t;
}
