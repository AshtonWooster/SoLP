// Act 4, Armor: "All Outfits start with Normal Resistances, and then modify Resistances to fit the
// Resistance Levels of the Outfit's Rank". The table gives, for each Rank, which resistances move off
// Normal; the player picks which Damage Types they land on. Game setting "Armor follows its Rank"
// (off by default) checks armor against it and offers to fit it.
import type { Armor, ResistanceSet } from "./character.ts";

const FATAL = 2;
const WEAK = 1.5;
const NORMAL = 1;
const ENDURED = 0.5;
const INEFFECTIVE = 0.25;

/** The resistances off Normal at each Outfit Rank, for Health and for Stagger. */
export const ARMOR_BY_RANK: Record<
  number,
  { hp: number[]; stagger: number[] }
> = {
  9: { hp: [FATAL, WEAK], stagger: [FATAL, FATAL] },
  8: { hp: [WEAK], stagger: [FATAL, WEAK] },
  7: { hp: [WEAK], stagger: [WEAK, WEAK] },
  6: { hp: [WEAK], stagger: [WEAK] },
  5: { hp: [], stagger: [] },
  4: { hp: [ENDURED], stagger: [] },
  3: { hp: [ENDURED], stagger: [ENDURED] },
  2: { hp: [ENDURED, ENDURED], stagger: [ENDURED, ENDURED] },
  1: {
    hp: [ENDURED, ENDURED, INEFFECTIVE],
    stagger: [ENDURED, ENDURED, INEFFECTIVE],
  },
};

const TYPES = ["slash", "pierce", "blunt"] as const;
const WORDS: [number, string][] = [
  [FATAL, "Fatal"],
  [WEAK, "Weak"],
  [NORMAL, "Normal"],
  [ENDURED, "Endured"],
  [INEFFECTIVE, "Ineffective"],
  [0, "Immune"],
];
/** The official resistance multipliers, lowest first: Immune x0 up to Fatal x2. */
export const RESISTANCE_STEPS: readonly number[] = [0, INEFFECTIVE, ENDURED, NORMAL, WEAK, FATAL];

/**
 * The next official multiplier up (dir 1) or down (dir -1) from v, which may be a typed custom value:
 * from x0.8, up is x1 and down is x0.5. Stays put past Fatal or Immune.
 */
export function stepResistance(v: number, dir: 1 | -1): number {
  if (dir > 0) return RESISTANCE_STEPS.find((s) => s > v + 1e-9) ?? v;
  return [...RESISTANCE_STEPS].reverse().find((s) => s < v - 1e-9) ?? v;
}

const word = (v: number) => WORDS.find(([n]) => n === v)?.[1] ?? `x${v}`;

/** The three multipliers a Rank's armor has, most damage first: e.g. Rank 9 Health is [2, 1.5, 1]. */
export function armorLevels(rank: number, kind: "hp" | "stagger"): number[] {
  const off =
    ARMOR_BY_RANK[Math.min(9, Math.max(1, Math.round(rank)))]?.[kind] ?? [];
  return [...off, ...Array(3 - off.length).fill(NORMAL)].sort((a, b) => b - a);
}

/** "1 Fatal, 1 Weak" or "All Normal", as the rulebook writes it. */
export function describeLevels(levels: number[]): string {
  const off = levels.filter((v) => v !== NORMAL);
  if (!off.length) return "All Normal";
  const counts = new Map<number, number>();
  for (const v of off) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts].map(([v, n]) => `${n} ${word(v)}`).join(", ");
}

/**
 * A resistance set as saved, with anything missing read as Normal. Armor saved before it had Stagger
 * resistances (or copied in without them) has no set at all, so this never reads into undefined.
 */
export function resistancesOrNormal(r: Partial<ResistanceSet> | undefined | null): ResistanceSet {
  const one = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : NORMAL);
  return { slash: one(r?.slash), pierce: one(r?.pierce), blunt: one(r?.blunt) };
}

const sorted = (r: ResistanceSet | undefined) => {
  const set = resistancesOrNormal(r);
  return TYPES.map((t) => set[t]).sort((a, b) => b - a);
};
const same = (a: number[], b: number[]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);

/** Whether an armor's resistances fit its Rank (which Damage Type gets which level is the player's choice). */
export function armorFitsRank(
  armor: Pick<Armor, "resistances" | "staggerResistances">,
  rank: number,
): { hp: boolean; stagger: boolean } {
  return {
    hp: same(sorted(armor.resistances), armorLevels(rank, "hp")),
    stagger: same(
      sorted(armor.staggerResistances),
      armorLevels(rank, "stagger"),
    ),
  };
}

/**
 * The armor's resistances set to its Rank's levels, keeping the player's choice of where they go:
 * the Damage Type that took the most damage before gets the worst level, and so on.
 */
export function fitArmorToRank<
  T extends Pick<Armor, "resistances" | "staggerResistances">,
>(armor: T, rank: number): T {
  const fit = (saved: ResistanceSet | undefined, levels: number[]): ResistanceSet => {
    const r = resistancesOrNormal(saved);
    const order = [...TYPES].sort(
      (a, b) => r[b] - r[a] || TYPES.indexOf(a) - TYPES.indexOf(b),
    );
    const out = { ...r };
    order.forEach((t, i) => (out[t] = levels[i]));
    return out;
  };
  return {
    ...armor,
    resistances: fit(armor.resistances, armorLevels(rank, "hp")),
    staggerResistances: fit(
      armor.staggerResistances,
      armorLevels(rank, "stagger"),
    ),
  };
}
