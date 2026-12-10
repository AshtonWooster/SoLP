// Pinned library entries: kept on this device only (localStorage), per game, so pinning never writes
// to the database. Another device keeps its own pins.
import { useSyncExternalStore } from "react";

const KEY = (gameId: string) => `solp-library-pins:${gameId}`;
/** Most pins one game keeps on a device. */
export const MAX_PINS = 30;
const listeners = new Set<() => void>();
const cache = new Map<string, string[]>();

function read(gameId: string): string[] {
  if (cache.has(gameId)) return cache.get(gameId)!;
  let pins: string[] = [];
  try {
    const raw = JSON.parse(localStorage.getItem(KEY(gameId)) ?? "[]");
    if (Array.isArray(raw)) pins = raw.filter((p): p is string => typeof p === "string").slice(0, MAX_PINS);
  } catch {
    // Broken or refused storage: no pins.
  }
  cache.set(gameId, pins);
  return pins;
}

/** Pins an entry, or unpins it if it's pinned. Newest pins first. */
export function togglePin(gameId: string, id: string) {
  const now = read(gameId);
  const next = now.includes(id) ? now.filter((p) => p !== id) : [id, ...now].slice(0, MAX_PINS);
  cache.set(gameId, next);
  try {
    localStorage.setItem(KEY(gameId), JSON.stringify(next));
  } catch {
    // Private windows can refuse storage: the pin lasts until the page closes.
  }
  listeners.forEach((l) => l());
}

/** React hook: this device's pins for a game, re-rendering when they change. */
export function usePins(gameId: string): string[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => read(gameId),
    () => [],
  );
}
