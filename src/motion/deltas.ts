/** A watched number: whose it is, which resource, and its value now. */
export interface Watched {
  owner: string;
  key: "hp" | "stagger" | "sanity" | "light";
  value: number | undefined;
}

export interface Delta {
  id: number;
  owner: string;
  key: Watched["key"];
  /** Positive: gained. Negative: lost. */
  amount: number;
}

/**
 * The changes since the last values seen, and the new values to remember. Something seen for the
 * first time, or a value that's missing, never counts as a change.
 */
export function diffWatched(prev: Map<string, number>, now: Watched[], nextId: () => number): { deltas: Delta[]; seen: Map<string, number> } {
  const deltas: Delta[] = [];
  const seen = new Map<string, number>();
  for (const w of now) {
    if (typeof w.value !== "number") continue;
    const k = `${w.owner}:${w.key}`;
    seen.set(k, w.value);
    const was = prev.get(k);
    if (was !== undefined && was !== w.value) deltas.push({ id: nextId(), owner: w.owner, key: w.key, amount: w.value - was });
  }
  return { deltas, seen };
}

/** How a change reads: "-12", "+5". */
export const deltaLabel = (amount: number) => (amount > 0 ? `+${amount}` : `−${Math.abs(amount)}`);

/** Its colour class: damage is red, healing green, Stagger yellow, Sanity and Light their own. */
export function deltaKind(d: Pick<Delta, "key" | "amount">): string {
  if (d.key === "hp") return d.amount < 0 ? "damage" : "heal";
  return d.key;
}
