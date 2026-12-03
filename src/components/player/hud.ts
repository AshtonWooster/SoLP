// The phone's heads-up display: how full each resource bar is, and Light as pips.

/** The most Light pips drawn; past this the number carries it. */
export const MAX_PIPS = 10;

/**
 * How much of a resource bar is filled. Values below zero (Sanity runs down to minus its maximum) fill the bar
 * again from the left, in a darker shade, as they get more negative.
 */
export function barFill(value: number | undefined, max: number | undefined): { pct: number; negative: boolean } {
  if (value === undefined || !max || max <= 0) return { pct: 0, negative: false };
  const negative = value < 0;
  const pct = Math.round(Math.min(1, Math.abs(value) / max) * 1000) / 10;
  return { pct, negative };
}

/** Light as pips: lit for each point you have, dim for each you've spent. Null when there are too many to draw. */
export function lightPips(value: number | undefined, max: number | undefined): boolean[] | null {
  if (!max || max <= 0 || max > MAX_PIPS) return null;
  const lit = Math.max(0, Math.min(max, value ?? 0));
  return Array.from({ length: max }, (_, i) => i < lit);
}
