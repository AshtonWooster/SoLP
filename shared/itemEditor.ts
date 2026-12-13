// The Weapon and Armor editor (design/item-editors): the stat line on an item's nameplate, in words,
// and what each stat jumps to in the editor's sheet. Pure, so it's tested without a browser.
import type { Armor, ResistanceSet, Weapon, WeaponProperty } from "./character.ts";
import { OFFENSIVE_TYPES, WEAPON_PROPERTIES, WEAPON_RANGE, WEAPON_STYLES, weaponRange } from "./ruleset.ts";

/** Each weapon property in a few words, for its tile in Build (the rule's full text is its tooltip). */
export const PROPERTY_SHORT: Record<WeaponProperty, string> = {
  small: "One-handed · reach 1 · new dice cost 2 PP",
  medium: "Two-handed · reach 1 · extra Weapon Points",
  heavy: "Two-handed · reach 1 · extra PP per Light",
  lowCaliber: "One-handed · range 6 · new dice cost 2 PP",
  highCaliber: "Two-handed · range 10 · extra PP per Light",
};

/** Which part of the sheet a stat jumps to when it's tapped. */
export type ItemField = "property" | "style" | "offensiveType" | "hands" | "range" | "pages" | "passives" | "resistances" | "set";

/** One pill on the nameplate: its words, an icon name, and the field it jumps to. */
export interface ItemStat {
  key: string;
  label: string;
  icon: "sword" | "target" | "hand" | "ruler" | "bolt" | "shield" | "die" | "pages" | "sparkle" | "feather" | "warn";
  field: ItemField;
  /** A stat worth a second look (a Fatal resistance). */
  warn?: boolean;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Whether a Weapon's ranges differ from what its property sets (or it's a hybrid): the range editor starts open. */
export function hasCustomRange(w: Weapon): boolean {
  if (w.hybrid) return true;
  const p = w.property ? WEAPON_PROPERTIES[w.property] : undefined;
  const melee = weaponRange(w, "melee");
  const ranged = weaponRange(w, "ranged");
  if (!p) return melee !== WEAPON_RANGE.melee || (w.rangedRange !== undefined && ranged !== WEAPON_RANGE.ranged);
  if (melee !== WEAPON_RANGE.melee) return true;
  return p.category === "ranged" ? ranged !== p.range : w.rangedRange !== undefined;
}

/** What a Weapon reaches, in words: "Reach 1 tile", "Range 6 tiles", or both for a hybrid or a ranged weapon with a custom melee reach. */
export function reachWords(w: Weapon): string {
  const ranged = w.property ? WEAPON_PROPERTIES[w.property].category === "ranged" : w.category === "ranged";
  const m = weaponRange(w, "melee");
  const r = weaponRange(w, "ranged");
  const tiles = (n: number) => plural(n, "tile");
  if (w.hybrid) return `Reach ${tiles(m)} · range ${tiles(r)}`;
  if (ranged) return m !== WEAPON_RANGE.melee ? `Range ${tiles(r)} · reach ${tiles(m)}` : `Range ${tiles(r)}`;
  return `Reach ${tiles(m)}`;
}

/** The Weapon's stat line: kind, hands, reach, type, its dice's Damage Type, Pages. Only what's set. */
export function weaponStats(w: Weapon): ItemStat[] {
  const p = w.property ? WEAPON_PROPERTIES[w.property] : undefined;
  const out: ItemStat[] = [];
  if (p) out.push({ key: "property", label: `${p.label}${w.hybrid ? " hybrid" : p.category === "melee" ? " melee" : ""}`, icon: p.category === "ranged" ? "target" : "sword", field: "property" });
  else out.push({ key: "property", label: "Pick a kind", icon: "sword", field: "property", warn: true });
  out.push({ key: "hands", label: w.hands === 2 ? "Two-handed" : "One-handed", icon: "hand", field: "hands" });
  out.push({ key: "range", label: reachWords(w), icon: "ruler", field: "range" });
  if (w.style) out.push({ key: "style", label: WEAPON_STYLES[w.style].label, icon: w.style === "offensive" ? "bolt" : "shield", field: "style" });
  if (w.offensiveType) out.push({ key: "offensiveType", label: `${OFFENSIVE_TYPES[w.offensiveType]} dice`, icon: "die", field: "offensiveType" });
  out.push({ key: "pages", label: plural(w.pages.length, "Page"), icon: "pages", field: "pages" });
  return out;
}

const TYPES = ["slash", "pierce", "blunt"] as const;
const NAMES: Record<(typeof TYPES)[number], string> = { slash: "Slash", pierce: "Pierce", blunt: "Blunt" };

/** "Slash and Pierce", "Slash, Pierce and Blunt". */
function list(words: string[]): string {
  return words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** Which Damage Types a resistance set endures (under 1) and which are Fatal (2 or more). */
function levels(r: ResistanceSet) {
  return { endures: TYPES.filter((t) => r[t] < 1).map((t) => NAMES[t]), fatal: TYPES.filter((t) => r[t] >= 2).map((t) => NAMES[t]) };
}

/** The Armor's stat line, in words: what it endures and what's Fatal, its Passives and set. */
export function armorStats(a: Armor): ItemStat[] {
  const hp = levels(a.resistances ?? { slash: 1, pierce: 1, blunt: 1 });
  const st = levels(a.staggerResistances ?? { slash: 1, pierce: 1, blunt: 1 });
  const out: ItemStat[] = [];
  if (hp.endures.length) out.push({ key: "endures", label: `Endures ${list(hp.endures)}`, icon: "shield", field: "resistances" });
  if (st.endures.length) out.push({ key: "stEndures", label: `Endures ${list(st.endures)} stagger`, icon: "shield", field: "resistances" });
  if (hp.fatal.length) out.push({ key: "fatal", label: `Fatal to ${list(hp.fatal)}`, icon: "warn", field: "resistances", warn: true });
  if (st.fatal.length) out.push({ key: "stFatal", label: `Fatal to ${list(st.fatal)} stagger`, icon: "warn", field: "resistances", warn: true });
  if (!out.length) out.push({ key: "normal", label: "Normal resistances", icon: "shield", field: "resistances" });
  out.push({ key: "passives", label: plural(a.passives.length, "Passive"), icon: "sparkle", field: "passives" });
  if (a.set) out.push({ key: "set", label: `Set: ${a.set}`, icon: "feather", field: "set" });
  return out;
}
