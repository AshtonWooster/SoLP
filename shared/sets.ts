// Set bonuses: a Weapon, an Armor or a Trinket can belong to a named set ("Ashen Vow"), and a Passive
// can ask "I wear at least N pieces of the set". Only worn gear counts: Weapons and Armor on the
// sheet, and the Trinket in the Trinket Slot. The count rides on the combat loadout the host already
// builds, so it needs no reads or writes. Gear without a set plays as before.
import type { Character } from "./character.ts";

export const SET_NAME_MAX = 40;

/** A set's name as saved: one line, trimmed, at most SET_NAME_MAX characters. Empty: no set. */
export function cleanSetName(raw: unknown): string | undefined {
  const s = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, SET_NAME_MAX) : "";
  return s || undefined;
}

/** Sets match by name, whatever the case. */
export const setKey = (name: string | undefined) => (name ?? "").replace(/\s+/g, " ").trim().toLowerCase();

/** How many worn pieces of each set a character has, by setKey. Broken gear doesn't count when `broken` says so. */
export function setPieces(c: Pick<Character, "weapons" | "armor" | "inventory">, opts: { skipBroken?: boolean } = {}): Record<string, number> | undefined {
  const out: Record<string, number> = {};
  const add = (name: string | undefined, broken?: boolean) => {
    const k = setKey(name);
    if (k && !(opts.skipBroken && broken)) out[k] = (out[k] ?? 0) + 1;
  };
  for (const w of c.weapons ?? []) add(w.set, w.broken);
  if (c.armor) add(c.armor.set, c.armor.broken);
  add(c.inventory?.trinket?.set);
  return Object.keys(out).length ? out : undefined;
}

/** Every set name used on these pieces of gear, for the editors' suggestions. */
export function setNames(pieces: { set?: string }[]): string[] {
  const seen = new Map<string, string>();
  for (const p of pieces) if (p.set && !seen.has(setKey(p.set))) seen.set(setKey(p.set), p.set);
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}
