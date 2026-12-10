// What the autopilot panel is pointing at, for the map to draw (PlanOverlay): the step under the
// GM's pointer, or the next one. GM screen only; nothing is sent anywhere.
import { useSyncExternalStore } from "react";

export interface PlanPreview {
  tokenId: string;
  /** Where it will stand, if the step moves it. */
  move?: { x: number; y: number };
  /** Whom the step aims at, or helps. */
  targets: string[];
  /** A Page it Clashes: the owner of that Page and whom it was aimed at. */
  versus?: { from: string; to: string; name: string };
  /** The label on the target arrow: "Clash · 58%", "~11 damage". */
  label?: string;
  tone?: "attack" | "help";
}

let current: PlanPreview | null = null;
const listeners = new Set<() => void>();

export function setPlanPreview(p: PlanPreview | null) {
  if (JSON.stringify(p) === JSON.stringify(current)) return;
  current = p;
  for (const l of listeners) l();
}

export function usePlanPreview(): PlanPreview | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
    () => null,
  );
}
