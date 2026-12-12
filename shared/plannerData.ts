// What the Enemy autopilot needs from the hosting GM screen, as plain data, so it can plan in a Web
// Worker (src/net/planner.ts) or in a player's own browser: each character's Pages and deck (built
// from their sheet, as the host builds them), the effect library, and the Game settings the rules read.
import { proficiencyRanks } from "./proficiencies.ts";
import { setPieces } from "./sets.ts";
import type { Character } from "./character.ts";
import type { EngineContext, Loadout } from "./combat.ts";
import { PRESET_EFFECTS, type EffectDef } from "./effects.ts";
import { proficiencyPages } from "./proficiencies.ts";
import { withoutBrokenPassives } from "./recipe.ts";
import { auxiliaryDeck, cleanDeck, equipmentPages, linkedEffects, throwRange, withWeaponRanges } from "./ruleset.ts";

/** The Game settings the rules read while trying choices. */
export interface PlanFlags {
  knockOutRules?: boolean;
  reviveWithMedicine?: boolean;
  nonLethalBlows?: boolean;
  forceDamage?: boolean;
  roundOrder?: boolean;
  wallsBlockMovement?: boolean;
  lineOfSight?: boolean;
}

export interface PlanData {
  /** Players' characters' loadouts, by token id. */
  loadouts: Record<string, Loadout>;
  /** The game's effect library (the built-in ones are always there). */
  effects: Record<string, EffectDef>;
  flags: PlanFlags;
}

/** A player's character as the rules play it: its Pages (each Weapon's with its throw range), decks, stats, Passives and Armor. */
export function characterLoadout(sheet: Character, effects: Record<string, EffectDef>, opts: { weaponProperties?: boolean; massAttackWeaponRange?: boolean; equipmentBreaks?: boolean; proficiencyRanks?: boolean } = {}): Loadout {
  // Game setting "Equipment can break": a Broken Weapon's or Armor's Passives do nothing (shared/crafting.ts).
  const c = opts.equipmentBreaks ? withoutBrokenPassives(sheet) : sheet;
  const aux = auxiliaryDeck(c);
  // Proficiencies that add a Page put one copy in the Auxiliary Deck (shared/proficiencies.ts).
  const profPages = proficiencyPages(c, effects);
  const sets = setPieces(sheet, { skipBroken: opts.equipmentBreaks });
  // Game setting "Proficiency ranks": Rank II and III Proficiencies count their rank as stacks.
  const ranks = opts.proficiencyRanks ? proficiencyRanks(c, effects) : undefined;
  return {
    pages: Object.fromEntries([...withWeaponRanges(c, equipmentPages(c).map((x) => x.page), { ...opts, throwRange: throwRange(c.primary?.fortitude, c.rank) }), ...aux.map((x) => x.page), ...profPages.map((x) => x.page), ...(c.ego ?? [])].map((p) => [p.id, p])),
    ego: (c.ego ?? []).map((p) => p.id),
    stats: { ...c.primary, ...c.secondary },
    rank: c.rank,
    deck: cleanDeck(c).flatMap((e) => Array(e.copies).fill(e.pageId)),
    aux: [...aux.flatMap((x) => Array.from({ length: x.copies }, () => ({ pageId: x.page.id, itemId: x.item.id }))), ...profPages.map((x) => ({ pageId: x.page.id }))],
    resistances: c.armor?.resistances,
    staggerResistances: c.armor?.staggerResistances,
    passiveEffects: linkedEffects(c, effects),
    ...(sets ? { sets } : {}),
    ...(ranks ? { ranks } : {}),
  };
}

/** The rules' context from plan data: read only, nothing outside the copy is reached. */
export function contextFrom(data: PlanData): EngineContext {
  const defs = { ...PRESET_EFFECTS, ...data.effects };
  const f = data.flags;
  return {
    loadout: (id) => data.loadouts[id],
    effectDef: (id) => defs[id],
    rangedAmmo: () => false,
    knockOutRules: () => !!f.knockOutRules,
    reviveWithMedicine: () => !!f.reviveWithMedicine,
    nonLethalBlows: () => !!f.nonLethalBlows,
    forceDamage: () => !!f.forceDamage,
    roundOrder: () => !!f.roundOrder,
    wallsBlockMovement: () => !!f.wallsBlockMovement,
  };
}
