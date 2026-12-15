// Copies of the same Passive slotted on one thing (two "Inflict Bleed" on a Weapon) show as one row
// with a stack count, not as separate Passives. Display only: the saved list keeps one entry per copy.

/** The fields that make two slotted Passives the same Passive. */
export interface StackablePassive {
  name: string;
  description?: string;
  cost?: number;
  effectId?: string;
}

/** Copies of one Passive: the first copy, how many there are, and where each sits in the list. */
export interface PassiveStack<T> {
  passive: T;
  count: number;
  indices: number[];
}

/** Same library Passive (effectId), or for one written on the sheet only, same name, words and cost. */
export function passiveKey(p: StackablePassive): string {
  if (p.effectId) return `e:${p.effectId}`;
  return `n:${p.name.trim().toLowerCase()}|${(p.description ?? "").trim()}|${p.cost ?? ""}`;
}

/** The list with copies of the same Passive folded into one stack each, in the order each first appears. */
export function stackPassives<T extends StackablePassive>(list: readonly T[], key: (p: T) => string = passiveKey): PassiveStack<T>[] {
  const out: PassiveStack<T>[] = [];
  const at = new Map<string, PassiveStack<T>>();
  list.forEach((p, i) => {
    const k = key(p);
    const s = at.get(k);
    if (s) {
      s.count++;
      s.indices.push(i);
    } else {
      const fresh = { passive: p, count: 1, indices: [i] };
      at.set(k, fresh);
      out.push(fresh);
    }
  });
  return out;
}

/** "×3" for a stack of 3; "" for a single copy. */
export function stackLabel(count: number): string {
  return count > 1 ? `×${count}` : "";
}

/** Names with repeats folded: ["Bleed", "Bleed", "Haste"] → ["Bleed ×2", "Haste"]. */
export function stackNames(names: readonly string[]): string[] {
  return stackPassives(names.map((name) => ({ name })), (p) => p.name).map((s) => (s.count > 1 ? `${s.passive.name} ${stackLabel(s.count)}` : s.passive.name));
}
