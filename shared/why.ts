// "Why?" breakdowns: when effects change a die's Power or an attack's damage, the log gets one more
// detail line that lists each change by name ("Strength 2 +2", "Feeble 1 (Rook) −1"). Screens show
// it as a "Why?" button on the line above. A part about a GM character's hidden Passive or status is
// wrapped as a secret (shared/secrets.ts), so players never learn it from the breakdown.
import type { WhyPart } from "./effects.ts";

/** Marks a breakdown line in the log. Kept short: it's also what a log read as plain text shows. */
export const WHY_MARK = "ⓘ Why";

const signed = (n: number) => (n > 0 ? `+${n}` : `−${Math.abs(n)}`);

export interface PowerWhy {
  who: string;
  final: number;
  /** The die as rolled, before any change: Base Power + the roll, and its range. */
  rolled: number;
  range: [number, number];
  /** Changes from the roller's own rules ("roll", "rolled", "rollMax"). */
  mine?: WhyPart[];
  /** Changes from the other side's rules ("theyRoll"), with their name. */
  theirs?: WhyPart[];
  theirName?: string;
  /** Power given when the Page was used. */
  onUse?: number;
  /** Partial Cover's change. */
  cover?: number;
  /** Some changes were ignored ("Ignore changes to the die's Power…"). */
  ignored?: boolean;
}

/** The log line for a die's Power, or nothing when no effect changed it (the plain roll says it all). */
export function powerWhyLine(w: PowerWhy): string | undefined {
  const parts: string[] = [];
  for (const p of w.mine ?? []) if (p.power) parts.push(`${p.label} ${signed(p.power)}`);
  for (const p of w.theirs ?? []) if (p.power) parts.push(`${p.label}${w.theirName ? ` (${w.theirName})` : ""} ${signed(p.power)}`);
  if (w.onUse) parts.push(`When used ${signed(w.onUse)}`);
  if (w.cover) parts.push(`Partial Cover ${signed(w.cover)}`);
  if (!parts.length && !w.ignored) return undefined;
  if (w.ignored) parts.push("some changes ignored");
  return `  ${WHY_MARK} ${w.who}'s die is ${w.final}: rolled ${w.rolled} (${w.range[0]}–${w.range[1]}) · ${parts.join(" · ")}`;
}

export interface DamageWhy {
  who: string;
  /** Health damage taken in the end. */
  final: number;
  /** The die's Final Power. */
  power: number;
  /** The hitter's changes and the target's, before Resistances. */
  hit?: WhyPart[];
  taking?: WhyPart[];
  hitterName?: string;
  /** Percent changes, if any (after the flat ones). */
  pct?: number;
  /** The Resistance multiplier and the Damage Type. */
  resist: number;
  kind: string;
  /** Health-only damage the hitter adds after Resistances. */
  after?: number;
}

/** The log line for Health damage from a hit, or nothing when it's just Power × Resistance. */
export function damageWhyLine(w: DamageWhy): string | undefined {
  const parts: string[] = [];
  for (const p of w.hit ?? []) if (p.damage) parts.push(`${p.label}${w.hitterName ? ` (${w.hitterName})` : ""} ${signed(p.damage)}`);
  for (const p of w.taking ?? []) if (p.damage) parts.push(`${p.label} ${signed(p.damage)}`);
  if (w.pct) parts.push(`${signed(w.pct)}%`);
  if (!parts.length && !w.after) return undefined;
  if (w.resist !== 1) parts.push(`× ${w.resist} ${w.kind} Resistance`);
  if (w.after) parts.push(`${signed(w.after)} after Resistance`);
  return `  ${WHY_MARK} ${w.who} takes ${w.final}: ${w.power} Power · ${parts.join(" · ")}`;
}

export interface WhyView {
  /** "Mira's die is 9". */
  title: string;
  /** "rolled 6 (4–8)", "Strength 2 +2"… */
  parts: string[];
}

/** A breakdown line, to leave out where there's no room for it. */
export const isWhyLine = (line: string) => line.trimStart().startsWith(WHY_MARK);

/** Reads a breakdown line back for a screen, or undefined for any other line. */
export function parseWhy(line: string): WhyView | undefined {
  const text = line.trim();
  if (!text.startsWith(WHY_MARK)) return undefined;
  const body = text.slice(WHY_MARK.length).trim();
  const colon = body.indexOf(": ");
  if (colon < 0) return { title: body, parts: [] };
  return { title: body.slice(0, colon), parts: body.slice(colon + 2).split(" · ").map((p) => p.trim()).filter(Boolean) };
}

/**
 * Log lines (oldest first) grouped for display: breakdown lines are logged just before the line they
 * explain (a Clash's dice, a hit, "takes 7 damage"), so each rides on the next ordinary line.
 */
export function withWhy(lines: string[]): { line: string; why?: WhyView[] }[] {
  const out: { line: string; why?: WhyView[] }[] = [];
  let pending: WhyView[] = [];
  for (const line of lines) {
    const w = parseWhy(line);
    if (w) pending.push(w);
    else {
      out.push(pending.length ? { line, why: pending } : { line });
      pending = [];
    }
  }
  // Breakdowns with nothing after them yet (the newest lines) go on the last line.
  if (pending.length && out.length) out[out.length - 1].why = [...(out[out.length - 1].why ?? []), ...pending];
  return out;
}
