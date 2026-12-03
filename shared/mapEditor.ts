// The standalone Map editor (src/screens/MapsPage.tsx, src/net/mapEditor.ts): edits the game's saved
// table straight from Firestore, without hosting the live game. No WebRTC, no session for phones and
// the board to connect to, and no characters, items or effects to load: it reads the table once and
// writes back only the parts of it that changed.
import { newTable } from "./engine.ts";
import { currentMapId } from "./maps.ts";
import type { SessionDoc, TableState } from "./types.ts";

/** How long after the last change the editor saves (it also saves when the tab is hidden or closed). */
export const MAP_EDITOR_SAVE_DELAY_MS = 1000;

/**
 * After the GM chose to close a running GM screen from the editor, how long to give it to save
 * before the editor reads the table (src/net/host.ts saves once, then stops, when its session goes).
 */
export const CLOSE_LIVE_WAIT_MS = 1500;

/** Fill in what tables saved by older versions are missing, so screens can rely on it. */
export function upgradeTable(t: TableState): TableState {
  t.tokens ??= {};
  t.log ??= [];
  t.map ??= newTable().map;
  currentMapId(t);
  const c = t.combat;
  if (c) {
    c.order ??= [];
    c.turn ??= 0;
    c.round ??= 1;
    c.phase ??= "actions";
    c.movementLeft ??= 0;
    c.pages ??= {};
    c.decks ??= {};
    c.slots ??= [];
    c.counters ??= {};
    for (const d of Object.values(c.decks)) {
      d.draw ??= [];
      d.hand ??= [];
      d.discard ??= [];
      d.aux ??= [];
      d.auxUsed ??= [];
    }
  }
  return t;
}

/** Each top-level part of the table as saved, to tell later which parts changed. */
export type SavedParts = Record<string, string>;

export function savedParts(table: TableState): SavedParts {
  const parts: SavedParts = {};
  for (const [key, value] of Object.entries(table)) if (value !== undefined) parts[key] = JSON.stringify(value);
  return parts;
}

export interface TableChanges {
  /** Top-level parts to write, each replaced whole. */
  set: Record<string, unknown>;
  /** Top-level parts the edit removed. */
  removed: string[];
  /** What's saved once these writes succeed. */
  next: SavedParts;
}

/**
 * What changed since the last save, by top-level part (maps, mapFolders, tokens, ...). The editor
 * writes only these, so a part it never touched (the log, combat, clocks) is left as it was saved.
 */
export function tableChanges(table: TableState, last: SavedParts): TableChanges {
  const next = savedParts(table);
  const set: Record<string, unknown> = {};
  for (const [key, json] of Object.entries(next)) if (last[key] !== json) set[key] = (table as unknown as Record<string, unknown>)[key];
  const removed = Object.keys(last).filter((key) => !(key in next));
  return { set, removed, next };
}

export function hasChanges(c: TableChanges): boolean {
  return Object.keys(c.set).length > 0 || c.removed.length > 0;
}

/**
 * What the editor does about the game's session document (games/{id}/session/host) when it opens:
 * none means no GM screen is hosting, so edit; one means a GM screen may be running the game (or
 * closed without saying so), so ask before editing here, since that screen would save over map edits.
 */
export function editorGate(session: SessionDoc | undefined): { status: "edit" } | { status: "ask"; since?: number } {
  return session ? { status: "ask", since: session.startedAt } : { status: "edit" };
}

/**
 * While editing: did a GM screen start hosting the game? Then the editor saves and stops, and the GM
 * keeps editing maps there in Edit Mode.
 */
export function liveGameStarted(session: SessionDoc | undefined): boolean {
  return !!session;
}
