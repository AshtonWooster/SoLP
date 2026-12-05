// Small pieces of the Page editor that don't need the screen: a die's Power range as two numbers,
// setting a die from a typed range, where that range sits on the editor's range bar, and new dice.
import type { Dice, DiceKind } from "./character.ts";
import { blankDice } from "./ruleset.ts";

/** Lowest and highest Final Power a die can roll. */
export function dieBounds(d: Pick<Dice, "sides" | "basePower">): { lo: number; hi: number } {
  return { lo: 1 + d.basePower, hi: d.sides + d.basePower };
}

/**
 * A die set from a typed range: the low end fixes Base Power, the spread fixes the die size. A high end
 * below the low one is raised to it (a d1).
 */
export function withRange(d: Dice, lo: number, hi: number): Dice {
  const a = Math.round(lo);
  const b = Math.max(a, Math.round(hi));
  return { ...d, basePower: a - 1, sides: b - a + 1 };
}

/**
 * Where a die's range sits on the editor's bar, as percentages: the bar runs from 1 to 20, or further
 * when the die rolls higher. A range starting below 1 is drawn from the bar's start.
 */
export function rangeBar(lo: number, hi: number): { left: number; width: number } {
  const top = Math.max(20, hi);
  const from = Math.max(1, Math.min(lo, top));
  const to = Math.max(from, Math.min(hi, top));
  const left = ((from - 1) / top) * 100;
  const width = Math.max(((to - from + 1) / top) * 100, 2);
  return { left: Math.round(left * 10) / 10, width: Math.round(Math.min(width, 100 - left) * 10) / 10 };
}

/** A new die of a type, with the default range (3-6). */
export function blankDieOf(kind: DiceKind): Dice {
  return { ...blankDice(), kind };
}

/** Moves the die at `from` to `to` in a list, for reordering dice. Out-of-range moves change nothing. */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}
