// Making a new game from the New Game popup: its name, a short description, and its Game settings
// switches, sent to createGame in one call (functions/src/index.ts) so the game starts as set up.
// The image is uploaded once the game exists, since uploads go under the game's folder.

import { newGameSettings } from "./gameSettings.ts";
import type { GameSettings } from "./types.ts";

export const GAME_NAME_MAX = 60;
export const GAME_DESCRIPTION_MAX = 500;

/** A description as saved: trimmed, line breaks kept (at most two in a row), cut to the limit. */
export function cleanDescription(raw: unknown): string {
  return String(raw ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, GAME_DESCRIPTION_MAX)
    .trim();
}

export interface NewGameRequest {
  name: string;
  description?: string;
  /** Switch values by SwitchKey (shared/gameSettings.ts); anything missing starts off. */
  switches?: Record<string, boolean>;
}

/** What createGame saves from a request: a clean name, description (when there is one) and settings. */
export function parseNewGame(data: unknown): { name: string; description?: string; settings: GameSettings } {
  const d = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const name = String(d.name ?? "").trim().slice(0, GAME_NAME_MAX).trim();
  const description = cleanDescription(d.description);
  // New games start without the built-in statuses: the Workshop has the dev team's (shared/effects.ts).
  return { name, ...(description ? { description } : {}), settings: { ...newGameSettings(d.switches), builtInEffects: false } };
}
