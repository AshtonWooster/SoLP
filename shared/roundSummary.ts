// The round summary card: when a combat round ends, each screen sums up what happened in it from
// two pictures of the table it already has (the round's start and its end). Nothing is sent or
// saved for it. Health and Stagger the GM keeps secret (shared/secrets.ts) stay out of it, and the
// damage each side dealt shows only where the combat's tally is (the GM's screens).
import { withheld } from "./secrets.ts";
import type { Side, TableState } from "./types.ts";

/** What a round starts from, per character in the fight. */
export interface RoundStart {
  round: number;
  tokens: Record<string, { hp: number; stagger: number }>;
  /**
   * Who has been seen Staggered so far this round, by token id. Each screen adds to it as the table
   * changes, so someone Staggered mid-round still counts as Staggered once they've recovered.
   */
  staggered?: string[];
  /** The combat tally's damage dealt so far, by token id (GM screens only). */
  dealt?: Record<string, number>;
}

export interface RoundSummaryRow {
  tokenId: string;
  name: string;
  side: Side;
  /** Health lost this round (0 when secret or none). */
  hpLost: number;
  /** Health gained this round. */
  hpGained: number;
  /** Stagger Resist lost this round. */
  staggerLost: number;
  /** Damage dealt this round (GM screens only). */
  dealt?: number;
  /** Staggered at some point this round (or still Staggered). */
  staggered: boolean;
  /** Stagger Resist at a quarter or less, and not Staggered this round. */
  nearStagger: boolean;
  knockedOut: boolean;
  /** Health this round is secret on this screen. */
  secret: boolean;
}

export interface RoundSummary {
  /** The round that ended. */
  round: number;
  rows: RoundSummaryRow[];
}

/** Near Stagger: at or under this share of the most Stagger Resist. */
export const NEAR_STAGGER = 0.25;

/** A picture of the table at the start of a round, or undefined out of combat. */
export function roundStart(table: TableState | undefined): RoundStart | undefined {
  const c = table?.combat;
  if (!table || !c) return undefined;
  const tokens: RoundStart["tokens"] = {};
  for (const { tokenId } of c.order ?? []) {
    const t = table.tokens[tokenId];
    if (t) tokens[tokenId] = { hp: t.resources.hp, stagger: t.resources.stagger };
  }
  const dealt = c.tally ? Object.fromEntries(Object.entries(c.tally).map(([id, x]) => [id, x.dealt])) : undefined;
  const staggered = staggeredNow(table, Object.keys(tokens));
  return { round: c.round, tokens, ...(dealt ? { dealt } : {}), ...(staggered.length ? { staggered } : {}) };
}

/** Whether a character is Staggered right now (no Stagger Resist left counts too). */
const isStaggered = (t: TableState["tokens"][string]) => !!t.status?.staggered || (t.resources.maxStagger > 0 && t.resources.stagger <= 0);

/** The ids in `ids` whose characters are Staggered right now. */
function staggeredNow(table: TableState, ids: string[]): string[] {
  return ids.filter((id) => table.tokens[id] && isStaggered(table.tokens[id]));
}

/**
 * The summary of the round that `start` began, now that the table has moved on to the next round of
 * the same combat. Undefined when it hasn't (or the combat changed). Players' characters first,
 * then by name; characters no longer on the table are left out.
 */
export function summarizeRound(start: RoundStart | undefined, table: TableState | undefined): RoundSummary | undefined {
  const c = table?.combat;
  if (!start || !table || !c || c.round <= start.round) return undefined;
  const rows: RoundSummaryRow[] = [];
  for (const [tokenId, was] of Object.entries(start.tokens)) {
    const t = table.tokens[tokenId];
    if (!t || t.hidden) continue;
    const secret = withheld(t, "hp");
    const staggerSecret = withheld(t, "stagger");
    const hpDiff = secret ? 0 : t.resources.hp - was.hp;
    const staggerDiff = staggerSecret ? 0 : t.resources.stagger - was.stagger;
    const st = t.status ?? {};
    const staggered = isStaggered(t) || !!start.staggered?.includes(tokenId);
    // The tally starts with the combat's first hit, so a round may begin without one.
    const dealt = c.tally ? Math.max(0, (c.tally[tokenId]?.dealt ?? 0) - (start.dealt?.[tokenId] ?? 0)) : undefined;
    rows.push({
      tokenId,
      name: t.name,
      side: t.side,
      hpLost: Math.max(0, -hpDiff),
      hpGained: Math.max(0, hpDiff),
      staggerLost: Math.max(0, -staggerDiff),
      ...(dealt !== undefined ? { dealt } : {}),
      staggered,
      nearStagger: !staggerSecret && !staggered && !st.knockedOut && t.resources.maxStagger > 0 && t.resources.stagger <= t.resources.maxStagger * NEAR_STAGGER,
      knockedOut: !!st.knockedOut,
      secret,
    });
  }
  const sideRank = (s: Side) => (s === "player" ? 0 : 1);
  rows.sort((a, b) => sideRank(a.side) - sideRank(b.side) || a.name.localeCompare(b.name));
  return { round: start.round, rows };
}

/** Whether a row has anything to say (quiet characters fold into "Nothing else happened"). */
export const rowMatters = (r: RoundSummaryRow) => r.hpLost > 0 || r.hpGained > 0 || r.staggerLost > 0 || (r.dealt ?? 0) > 0 || r.staggered || r.nearStagger || r.knockedOut;

/**
 * What a screen keeps as the table changes: the summary of a round that just ended (if one did) and
 * the picture to keep for the round running now. Out of combat it keeps nothing, so a new combat
 * starts fresh.
 */
export function stepRound(prev: RoundStart | undefined, table: TableState | undefined): { start: RoundStart | undefined; ended?: RoundSummary } {
  const c = table?.combat;
  if (!c) return { start: undefined };
  if (prev && prev.round === c.round) {
    // Same round: remember anyone who is Staggered now, so recovering before the round ends doesn't hide it.
    const seen = staggeredNow(table!, Object.keys(prev.tokens)).filter((id) => !prev.staggered?.includes(id));
    return { start: seen.length ? { ...prev, staggered: [...(prev.staggered ?? []), ...seen] } : prev };
  }
  // The round moved on by one: sum up the one that ended. A jump (a reload, a new combat) just starts over.
  const ended = prev && c.round === prev.round + 1 ? summarizeRound(prev, table) : undefined;
  return { start: roundStart(table), ...(ended ? { ended } : {}) };
}
