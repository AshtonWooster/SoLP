// Clash odds: the chance each of your dice beats, draws with or loses to the die it meets, worked out
// exactly from the dice (Final Power = roll + Base Power). Effects and Passives that change Power
// aren't in it, so screens call it "from the dice". Shown to the GM always, and to players with the
// Game setting "Players see clash odds" (shared/gameSettings.ts).
import type { Dice, Page } from "./character.ts";

export interface DieOdds {
  win: number;
  draw: number;
  lose: number;
}

const faces = (d: Pick<Dice, "sides" | "basePower">) => Math.max(1, Math.round(d.sides) || 1);

/** The odds of `mine` against `theirs` in one Dice Clash. Two Evade dice always Draw (Act 3). */
export function dieOdds(mine: Pick<Dice, "kind" | "sides" | "basePower">, theirs: Pick<Dice, "kind" | "sides" | "basePower">): DieOdds {
  if (mine.kind === "evade" && theirs.kind === "evade") return { win: 0, draw: 1, lose: 0 };
  const a = faces(mine);
  const b = faces(theirs);
  let win = 0;
  let draw = 0;
  for (let i = 1; i <= a; i++) {
    const fp = i + (mine.basePower || 0);
    // How many of their faces this roll beats, and ties.
    const below = Math.min(b, Math.max(0, fp - (theirs.basePower || 0) - 1));
    const tie = fp - (theirs.basePower || 0) >= 1 && fp - (theirs.basePower || 0) <= b ? 1 : 0;
    win += below;
    draw += tie;
  }
  const all = a * b;
  return { win: win / all, draw: draw / all, lose: (all - win - draw) / all };
}

/** The dice that take part in a Page Clash: Counter Dice wait on the character instead. */
export const clashing = (p: Page) => p.dice.filter((d) => !d.counter);

/** Die by die, top to bottom, the odds of each pair that meets; a die with no partner has none. */
export function pageOdds(mine: Page, theirs: Page): (DieOdds | undefined)[] {
  const a = clashing(mine);
  const b = clashing(theirs);
  return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => (a[i] && b[i] ? dieOdds(a[i], b[i]) : undefined));
}

/** A chance as a whole percent, for screens ("71%"). Never 0% or 100% unless it truly is. */
export function percent(p: number): string {
  if (p <= 0) return "0%";
  if (p >= 1) return "100%";
  return `${Math.min(99, Math.max(1, Math.round(p * 100)))}%`;
}
