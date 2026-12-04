// Standby GM screen (Game setting "Standby GM screen", off by default): a GM screen that joined the
// table, on a co-GM's computer or the GM's own second device, takes over hosting on its own when the
// hosting screen drops, so the table never stalls on "Waiting for the GM".
//
// How it tells a drop from a deliberate close: closing the table (leaving the GM screen, the Map
// editor) removes the session document, while a crashed tab, a laptop going to sleep or a lost
// network leaves it behind. So a standby takes over only while the session document still names
// the host it lost, after STANDBY_WAIT_MS without reaching it. It claims hosting in a transaction
// that checks the same thing, so when two standbys race only one wins; the other joins it.
//
// The standby keeps the host's last table in memory (the host sends joined GM screens its own copy,
// secrets markers and all, when they ask), so taking over loses nothing that reached it, even
// changes newer than the last autosave. Cost: one read and one write to the session document, once,
// when it takes over. Nothing while things are working.
import type { SessionDoc } from "./types.ts";

/** How long a standby waits, after losing the hosting screen, before it takes over. */
export const STANDBY_WAIT_MS = 15_000;

/** What a joined GM screen knows about its connection to the host. */
export interface StandbyWatch {
  /** The session document's host now (undefined: there's no session document, the table closed). */
  hostSession?: string;
  /** The host this screen was last connected to. */
  lastConnected?: string;
  /** When it lost that host (ms), while it isn't connected. */
  lostAt?: number;
  connected: boolean;
}

/**
 * Whether a standby should be counting down to take over: it was connected, it isn't now, and the
 * session document still names the host it lost (so nobody closed the table or moved hosting).
 */
export function standbyArmed(w: StandbyWatch): boolean {
  return !w.connected && !!w.lastConnected && w.hostSession === w.lastConnected && w.lostAt !== undefined;
}

/** Whole seconds left before taking over, or undefined while it isn't counting down. */
export function standbySecondsLeft(w: StandbyWatch, now: number, waitMs = STANDBY_WAIT_MS): number | undefined {
  if (!standbyArmed(w)) return undefined;
  return Math.max(0, Math.ceil((w.lostAt! + waitMs - now) / 1000));
}

/**
 * The claim, decided inside the transaction: the new session document to write, or null when the
 * session moved on (another standby won, the GM came back on another screen, or the table closed).
 */
export function claimSession(current: SessionDoc | undefined, lost: string, mine: SessionDoc): SessionDoc | null {
  if (!current || current.sessionId !== lost) return null;
  return mine;
}
