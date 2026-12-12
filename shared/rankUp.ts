// The Rank Up card: when the GM raises a character's Rank, the player's phone shows what they gained
// (Health, Stagger, points, Passive Cost, Proficiencies) and what's left to do. The Rank last seen is
// kept on the device (localStorage), so it costs no database writes; a new device just starts from
// the current Rank. Account setting "Rank Up card" turns it off.
import type { Character } from "./character.ts";
import type { StatFormulas } from "./formulas.ts";
import { maxResources, proficiencyCount, rankTable } from "./ruleset.ts";

export interface RankGain {
  label: string;
  from: number;
  to: number;
}

/** What changes between two Ranks for this character (with their current Stats). Only lines that changed. */
export function rankUpGains(c: Pick<Character, "rank" | "primary">, fromRank: number, formulas: StatFormulas): RankGain[] {
  const before = maxResources({ ...c, rank: fromRank }, formulas);
  const after = maxResources(c, formulas);
  const a = rankTable(fromRank);
  const b = rankTable(c.rank);
  const lines: RankGain[] = [
    { label: "Max Health", from: before.maxHp, to: after.maxHp },
    { label: "Max Stagger", from: before.maxStagger, to: after.maxStagger },
    { label: "Max Sanity", from: before.maxSanity, to: after.maxSanity },
    { label: "Max Light", from: before.maxLight, to: after.maxLight },
    { label: "Primary Stat points", from: a.primaryPoints, to: b.primaryPoints },
    { label: "Secondary Stat points", from: a.secondaryPoints, to: b.secondaryPoints },
    { label: "Augment Max Passive Cost", from: a.augmentMaxCost, to: b.augmentMaxCost },
    { label: "Equipment Max Passive Cost", from: a.equipmentMaxCost, to: b.equipmentMaxCost },
    { label: "Proficiencies", from: proficiencyCount(fromRank), to: proficiencyCount(c.rank) },
  ];
  return lines.filter((l) => l.from !== l.to);
}

export interface RankTodo {
  key: "primary" | "secondary" | "proficiencies";
  count: number;
}

/** Points and picks the new Rank gives that aren't used yet. */
export function rankUpTodo(c: Pick<Character, "rank" | "primary" | "secondary" | "proficiencies">): RankTodo[] {
  const t = rankTable(c.rank);
  const sum = (r: Record<string, number>) => Object.values(r ?? {}).reduce((n, v) => n + (Number(v) || 0), 0);
  const out: RankTodo[] = [
    { key: "primary", count: t.primaryPoints - sum(c.primary) },
    { key: "secondary", count: t.secondaryPoints - sum(c.secondary) },
    { key: "proficiencies", count: proficiencyCount(c.rank) - c.proficiencies.length },
  ];
  return out.filter((x) => x.count > 0);
}

/**
 * Whether to show the card, given the Rank this device last saw. Ranks count down (9 → 1), so a
 * lower number is a Rank Up. Nothing seen yet, or a Rank lowered: nothing to show, remember the new one.
 */
export function rankUpToShow(seen: number | undefined, rank: number): { show: false } | { show: true; from: number } {
  if (seen === undefined || !Number.isFinite(seen) || rank >= seen) return { show: false };
  return { show: true, from: seen };
}

export const rankSeenKey = (gameId: string, uid: string) => `solp.rankSeen.${gameId}.${uid}`;
