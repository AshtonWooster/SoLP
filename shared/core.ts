// Small pieces shared by the rules modules (engine.ts and combat.ts).
import type { GameRole, TableState } from "./types.ts";

/** A rules violation, with a message to show the person who tried it. */
export class ActionError extends Error {}

export interface Actor {
  uid: string;
  role: GameRole;
  displayName: string;
}

/** Lines the table keeps (and saves); older ones drop off. */
export const LOG_KEPT = 150;
/** Lines one session's archive holds at most (shared/sessions.ts). */
export const SESSION_LOG_MAX = 5000;

// Lines that dropped off the saved log during this session, kept in the host's memory only so
// the archive made when the GM ends the session has them too. Nothing extra is saved to Firestore;
// after a reload the archive starts from the saved 150.
const dropped = new WeakMap<TableState, string[]>();

export function log(table: TableState, line: string) {
  table.log.push(line);
  if (table.log.length > LOG_KEPT) {
    const old = table.log.splice(0, table.log.length - LOG_KEPT);
    const kept = dropped.get(table) ?? [];
    kept.push(...old);
    if (kept.length > SESSION_LOG_MAX) kept.splice(0, kept.length - SESSION_LOG_MAX);
    dropped.set(table, kept);
  }
}

/** Every line logged since the session started (or this tab started hosting), oldest first. */
export function sessionLog(table: TableState): string[] {
  return [...(dropped.get(table) ?? []), ...table.log].slice(-SESSION_LOG_MAX);
}

/** Starts the log afresh for the next session. Returns whether anything was removed. */
export function startNewLog(table: TableState): boolean {
  const had = table.log.length > 0 || !!dropped.get(table)?.length;
  dropped.delete(table);
  table.log = [];
  return had;
}

export function clamp(n: unknown, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, Math.round(Number(n) || 0)));
}

export function occupied(table: TableState, x: number, y: number, except: string) {
  return Object.values(table.tokens).some((t) => t.id !== except && t.x === x && t.y === y);
}
