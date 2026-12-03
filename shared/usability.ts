/** Small helpers behind the usability fixes (design/usability-audit.md). */

/**
 * An error message as players should see it: without the status code or Firebase code some
 * errors carry ("No game with that invite code. [404]", "... (functions/not-found)").
 */
export function cleanErrorMessage(message: string): string {
  const clean = message
    .replace(/\s*\[\d{3}\]\s*$/, "")
    .replace(/\s*\((?:functions|auth|firestore|storage)\/[a-z-]+\)\.?\s*$/, "")
    .replace(/^Firebase:\s*/, "")
    .trim();
  return clean || "Something went wrong.";
}

/** What a board or phone says to someone who isn't in the game; they get an invite code box with it. */
export const NOT_MEMBER = "You're not in this game.";

/** One portrait in the phone's turn-order row. */
export interface TurnChip {
  tokenId: string;
  name: string;
  current: boolean;
  mine: boolean;
  /** Turns from now: 0 is the current turn, 1 is next. */
  inTurns: number;
}

/**
 * The turn order for the phone, starting with whoever's turn it is and wrapping round, so players
 * see who's next without the board. Tokens no longer on the table, or hidden from players, are skipped.
 */
export function phoneTurnOrder(
  combat: { order: { tokenId: string }[]; turn: number } | undefined,
  tokens: Record<string, { name: string }>,
  meId: string | undefined,
): TurnChip[] {
  if (!combat || !combat.order.length) return [];
  const n = combat.order.length;
  const start = Math.min(Math.max(combat.turn, 0), n - 1);
  const chips: TurnChip[] = [];
  for (let k = 0; k < n; k++) {
    const entry = combat.order[(start + k) % n];
    const t = tokens[entry.tokenId];
    if (!t) continue;
    chips.push({ tokenId: entry.tokenId, name: t.name, current: k === 0, mine: entry.tokenId === meId, inTurns: k });
  }
  return chips;
}

/** The table log for a phone: newest first, at most `max` lines, with indented detail lines kept as details. */
export function phoneLog(log: string[] | undefined, max = 60): { text: string; detail: boolean }[] {
  return (log ?? [])
    .slice(-max)
    .reverse()
    .map((line) => ({ text: line.trim(), detail: line.startsWith(" ") }))
    .filter((l) => l.text);
}
