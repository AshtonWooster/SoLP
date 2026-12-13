// A character's Passives at the table, and which of them matter right now: the player's Passives
// panel groups them by when they fire, and with the preference "Advanced clash details" on
// (shared/prefs.ts clashDetails) lifts the ones that matter in this moment of combat to the top.
// Everything here reads state the player's screen already has: no reads or writes.

import type { Character } from "./character.ts";
import type { EffectDef } from "./effects.ts";
import type { Facets, WhenFamily } from "./facets.ts";
import type { CombatState, Token } from "./types.ts";

/** One always-on entry a character has: a Passive on their gear or Trinket, or a Proficiency. */
export interface HeldPassive {
  key: string;
  /** Its library entry, when it's automated or linked. */
  effectId?: string;
  name: string;
  description: string;
  /** Where it sits: the gear's name, "Augment", "Trinket" or "Proficiency". */
  source: string;
  cost?: number;
}

/** Every Passive and Proficiency a character has, in sheet order. Broken gear's Passives are left out. */
export function heldPassives(c: Pick<Character, "augment" | "weapons" | "armor" | "proficiencies" | "inventory">, library: Record<string, EffectDef> = {}): HeldPassive[] {
  const out: HeldPassive[] = [];
  const gear = (source: string, list: { id: string; name: string; description: string; cost: number; effectId?: string }[]) => {
    for (const p of list) out.push({ key: `${source}:${p.id}`, effectId: p.effectId, name: p.name || library[p.effectId ?? ""]?.name || "Unnamed", description: p.description, source, cost: p.cost });
  };
  gear("Augment", c.augment?.passives ?? []);
  for (const w of c.weapons ?? []) if (!w.broken) gear(w.name || "Weapon", w.passives ?? []);
  if (c.armor && !c.armor.broken) gear(c.armor.name || "Armor", c.armor.passives ?? []);
  for (const id of c.inventory?.trinket?.effectIds ?? []) {
    const d = library[id];
    if (d) out.push({ key: `trinket:${id}`, effectId: id, name: d.name, description: d.note ?? "", source: c.inventory!.trinket!.name || "Trinket" });
  }
  for (const p of c.proficiencies ?? []) out.push({ key: `prof:${p.id}`, effectId: p.effectId, name: p.name || library[p.effectId ?? ""]?.name || "Unnamed", description: p.description, source: "Proficiency" });
  return out;
}

/** The library ids a character has anywhere: Passives, Proficiencies, a Trinket's, and Dice and On Use effects on their Pages. */
export function heldEffectIds(c: Pick<Character, "augment" | "weapons" | "armor" | "proficiencies" | "inventory">): Set<string> {
  const ids = new Set<string>();
  for (const p of heldPassives(c)) if (p.effectId) ids.add(p.effectId);
  for (const w of c.weapons ?? [])
    for (const page of w.pages ?? []) {
      for (const id of page.effectIds ?? []) ids.add(id);
      for (const d of page.dice ?? []) for (const id of d.effectIds ?? []) ids.add(id);
    }
  return ids;
}

/** What's going on for one character in combat, as far as their Passives care. */
export interface Moment {
  /** When families that could fire now, each with why ("Your Pages are slotted"). */
  when: Partial<Record<WhenFamily, string>>;
  /** Statuses on this character or the ones their Pages target, with who has how many ("Ash Hound has 7"). */
  statuses: Record<string, string>;
}

/**
 * The moment for a character's token, or null outside combat (or when they aren't in it). Their
 * slotted Pages mean Clashes and hits are coming; Pages slotted against them mean being hit; their
 * turn means turn effects; statuses on them and their targets make Passives about those statuses matter.
 */
export function momentOf(combat: CombatState | undefined, tokens: Record<string, Token>, tokenId: string | undefined): Moment | null {
  if (!combat || !tokenId || !combat.order.some((o) => o.tokenId === tokenId)) return null;
  const when: Moment["when"] = {};
  const mine = combat.slots.filter((s) => s.ownerId === tokenId);
  const against = combat.slots.filter((s) => s.ownerId !== tokenId && s.targets.some((t) => t.tokenId === tokenId));
  if (mine.length) {
    when.clashing = `${mine.length} Page${mine.length === 1 ? "" : "s"} slotted`;
    when.hitting = when.clashing;
  }
  if (against.length) {
    when.beingHit = `Targeted by ${against.length} Page${against.length === 1 ? "" : "s"}`;
    when.clashing ??= when.beingHit;
  }
  if (combat.order[combat.turn]?.tokenId === tokenId) when.turn = "Your turn";
  const me = tokens[tokenId];
  if (me?.status?.staggered || me?.status?.panic) when.stagger = me.status.staggered ? "You're Staggered" : "You're Panicking";
  const statuses: Record<string, string> = {};
  const note = (t: Token | undefined, who: (n: number) => string) => {
    for (const e of t?.effects ?? []) if (e.defId && e.count > 0 && !statuses[e.defId]) statuses[e.defId] = who(e.count);
  };
  note(me, (n) => `You have ${n}`);
  for (const id of new Set(mine.flatMap((s) => s.targets.map((t) => t.tokenId)))) note(tokens[id], (n) => `${tokens[id]?.name || "Your target"} has ${n}`);
  for (const s of against) note(tokens[s.ownerId], (n) => `${tokens[s.ownerId]?.name || "Your attacker"} has ${n}`);
  if (Object.keys(statuses).length) when.status ??= "Statuses in play";
  return { when, statuses };
}

/** Whether an entry matters in this moment, and why (the first reason found). */
export function mattersNow(f: Facets | undefined, moment: Moment | null, library: Record<string, EffectDef>): string | undefined {
  if (!f || !moment) return undefined;
  for (const [id, s] of Object.entries(f.statuses)) {
    if (!moment.statuses[id] || s.roles.every((r) => r === "gives")) continue;
    return `${moment.statuses[id]} ${library[id]?.name ?? ""}`.trim();
  }
  for (const w of f.when) {
    if (w === "status") continue;
    const why = moment.when[w];
    if (why) return why;
  }
  return undefined;
}
