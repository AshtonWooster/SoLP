// A player character, built with the steps in Act 5 of the ruleset ("Creating a Character").
// Stored at games/{gameId}/characters/{uid}: one character per player per game.

import type { BossPhase } from "./bossPhases.ts";
import type { Behavior } from "./behavior.ts";
import type { SheetSecrets } from "./secrets.ts";
import type { TokenLook } from "./tokenLooks.ts";
import type { PlayerEditKey } from "./types.ts";
import type { Recipe } from "./recipe.ts";

export type PrimaryStat = "fortitude" | "prudence" | "justice" | "temperance";

/** A modular, always-active effect on an Augment, Weapon or Armor. Negative cost = Negative Passive. */
export interface Passive {
  id: string;
  name: string;
  cost: number;
  description: string;
  /** An automated Passive effect from the game's effect library that does what this Passive says. */
  effectId?: string;
}

export type DiceKind = "slash" | "pierce" | "blunt" | "block" | "evade";

/** One Dice on a Page: its type, Roll (die size) and Base Power. Final Power = roll + base power. */
export interface Dice {
  id: string;
  kind: DiceKind;
  /** Counter Dice are stored and used automatically against One-Sided attacks. */
  counter: boolean;
  sides: number;
  basePower: number;
  /**
   * What this die does besides its Power, e.g. "On Hit: Inflict 1 Fragile next Scene". Older Pages kept
   * a description on each die; new ones use the Page's own description (Page.effect) instead, and the
   * editor only shows this field on a die that already has text.
   */
  effect?: string;
  /** Dice effects from the game's effect library slotted on this die. */
  effectIds?: string[];
  /**
   * A VFX from the game's VFX library that plays as this die lands, in place of its Page's Attack set
   * look for this die. An Attack set plays its look for the die's kind; any other VFX plays whole.
   */
  vfxId?: string;
}

export type PageType = "melee" | "ranged" | "massSummation" | "massIndividual" | "instant";

/** A Combat Page that comes with a piece of Equipment. */
export interface Page {
  id: string;
  name: string;
  /** Basic Pages can be copied freely into the Combat Deck; Special Pages are unique. */
  kind: "basic" | "special";
  /** Light paid to use the Page. */
  cost: number;
  type: PageType;
  dice: Dice[];
  /** The Page's description, shown at the bottom of the card. */
  effect: string;
  /**
   * On Use effects: Dice effects from the game's effect library slotted on the Page itself, run when
   * the Page is used (as it begins its Clash, not when slotted) with no die needed, like a usable item's effects.
   */
  effectIds?: string[];
  /**
   * VFX from the game's VFX library (by id) that play once when the Page is used, each on its user or
   * on the Page's target as the VFX says. Missing: none.
   */
  vfxIds?: string[];
  /** Optional artwork (an uploaded image's URL). */
  image?: string;
  /**
   * Weapon Range in tiles, set in combat from the Weapon the Page comes from (its Melee or Ranged
   * range, by the Page's type). Missing: the default range for its type (WEAPON_RANGE).
   */
  range?: number;
  /** On a Ranged Page in combat: its Weapon's Melee range, used when it's fired without Ammo. */
  meleeRange?: number;
  /** Set in combat on a Ranged Page fired without Ammo: it's used as a Melee Page and every die rolls with disadvantage. */
  noAmmo?: boolean;
  /** Mass Attack Pages: the most targets it can hit. Missing: as many as are in range. */
  maxTargets?: number;
  /** Instant Pages: how far it reaches, in tiles. Missing: it can only target its user (5 December rulebook). */
  instantRange?: number;
  /** Set in combat on a Page slotted as a Non-Lethal Blow (Game setting "Non-lethal blows"): every die rolls with disadvantage. */
  nonLethal?: boolean;
  /** Set in combat from its Weapon's type (Game setting "Weapon properties"). */
  weaponStyle?: WeaponStyle;
  /** Set in combat: the library ids of its Weapon's Passives, for Passives that make that Weapon's Pages reach farther. */
  weaponEffects?: string[];
  /** Set in combat on a Weapon's Pages: the Weapon it comes from, for Throwing a Weapon (rulebook, Act 8). */
  weaponId?: string;
  /** Set in combat with weaponId: the Weapon's name, for the log and the board. */
  weaponName?: string;
  /** Set in combat on a Weapon's Pages: the Weapon's VFX (Equipment.vfxId), which plays when a Page with no VFX of its own is used. */
  weaponVfx?: string;
  /** Quick recolor: turns its VFX's colors this many degrees around the color wheel when it plays. Missing: as made. */
  vfxHue?: number;
  /**
   * Set in combat on a Weapon's Melee and Ranged Pages: how far it reaches when the Weapon is thrown,
   * Fortitude + (10 − Rank) tiles (throwRange in shared/ruleset.ts). Missing: it can't be thrown.
   */
  throwRange?: number;
  /** Set in combat on a Page slotted as a throw: it's Ranged, reaches throwRange, and every die rolls with disadvantage. */
  thrown?: boolean;
}

export interface Equipment {
  id: string;
  name: string;
  /** The Equipment's own Rank (9 to 1), which sets its max Passive Cost. Missing: the character's Rank. */
  rank?: number;
  description: string;
  passives: Passive[];
  pages: Page[];
  /**
   * Game setting "Equipment can break" (shared/crafting.ts): the GM marked it Broken, so its Passives
   * do nothing until it's repaired. Missing: not broken.
   */
  broken?: boolean;
  /** The set it belongs to ("Ashen Vow"): Passives can ask how many pieces of a set a character wears (shared/sets.ts). */
  set?: string;
  /** A VFX from the game's library (by id) that plays when one of its Pages with no VFX of its own is used. Missing: none. */
  vfxId?: string;
  /** Card art for the Weapon or Armor (a download URL), shown on its item card. Missing: its kind icon. */
  image?: string;
}

/** Act 4, "Creating a Weapon": a Weapon is Melee or Ranged. */
export type WeaponCategory = "melee" | "ranged";
/** Melee: Small, Medium or Heavy. Ranged: Low or High Caliber. Each sets the hands it takes and its range. */
export type WeaponProperty = "small" | "medium" | "heavy" | "lowCaliber" | "highCaliber";
/** How the Weapon Clashes: Offensive resolves a Clash it starts right away; Defensive Clashes with attacks on allies. */
export type WeaponStyle = "offensive" | "defensive";
/** A Weapon's Offensive Type: the Damage Type its Offensive dice deal. */
export type OffensiveType = "slash" | "pierce" | "blunt";

export interface Weapon extends Equipment {
  /** Characters have two hands by default. */
  hands: 1 | 2;
  /** Game setting "Weapon properties": Melee or Ranged, its property and its type. Missing: not chosen. */
  category?: WeaponCategory;
  property?: WeaponProperty;
  style?: WeaponStyle;
  /**
   * Game setting "Weapon properties" (5 December rulebook, "Offensive Type"): the one Damage Type its
   * Offensive dice may have. Missing: not chosen, and nothing is checked.
   */
  offensiveType?: OffensiveType;
  /** Tiles its Melee Pages reach. Missing: the default (WEAPON_RANGE.melee). */
  meleeRange?: number;
  /** Tiles its Ranged Pages reach; a ranged weapon can have Melee Pages too. Missing: the default (WEAPON_RANGE.ranged). */
  rangedRange?: number;
  /** A Melee Weapon that also fires Ranged Pages (a melee/ranged hybrid), at its Ranged range. Missing: not a hybrid. */
  hybrid?: boolean;
}

/** Damage multipliers per Damage Type. Higher tier armor has lower values. */
export interface ResistanceSet {
  slash: number;
  pierce: number;
  blunt: number;
}

export interface Armor extends Equipment {
  resistances: ResistanceSet;
  /** Stagger damage multipliers per Damage Type, applied like resistances. */
  staggerResistances: ResistanceSet;
}

export interface Proficiency {
  id: string;
  name: string;
  description: string;
  /** An automated Passive effect from the game's effect library, like a Passive's. */
  effectId?: string;
  /**
   * Game setting "Proficiency ranks": its rank, 2 or 3 (II or III), when its library entry allows
   * that many. Each rank costs a pick. Missing: rank I.
   */
  rank?: number;
}

export interface CharacterDetails {
  age: string;
  height: string;
  occupation: string;
  birthplace: string;
  residence: string;
  appearance: string;
  personality: string;
  relationships: string;
}

/**
 * Something in a character's Inventory (Act 7). Each takes one Slot; Stacking Items hold
 * several of the same thing in one Slot, up to maxStack. Trinkets never stack (a stack saved
 * before that rule keeps its count until it's split: shared/ruleset.ts splitTrinkets).
 */
export interface InventoryItem {
  id: string;
  /** The GM's library item this was added from; its details come from the library while it exists. */
  templateId?: string;
  name: string;
  description: string;
  /** Card art (4:3). */
  image?: string;
  /**
   * item: a Material, Ammo or story piece. tool: brings a Page into the Auxiliary Deck.
   * trinket: only active while in the Trinket Slot.
   */
  kind: "item" | "tool" | "trinket";
  stacking: boolean;
  count: number;
  maxStack: number;
  /** The Tool's Page. */
  page?: Page;
  /** Set by the GM: the item can be used (Tools are always usable through the Auxiliary Deck). */
  usable?: boolean;
  /** Set by the GM: the item runs out after maxUses uses. */
  consumable?: boolean;
  maxUses?: number;
  /** Uses left before it's used up (one item of a stack). */
  uses?: number;
  /** Set by the GM on an Item: it's Ammo, spent one at a time by Ranged Pages (Game setting "Ranged Pages use Ammo"). */
  ammo?: boolean;
  /**
   * Trinkets: automated Passives from the game's effect library (ids), on for the character only
   * while the Trinket is in their Trinket Slot. No dice.
   */
  effectIds?: string[];
  /** Set by the GM: what kind of Material it is ("Metal", "Rope"), so a recipe can ask for any item with the tag (shared/crafting.ts). */
  tags?: string[];
  /** Trinkets: the set it belongs to, counted with Weapons and Armor of the same set (shared/sets.ts). */
  set?: string;
  /**
   * Items: a Schematic fragment ("Torn plans"): `fragments` of them (2 to 6) combine into the
   * Schematic with library id `fragmentOf` (shared/crafting.ts combineFragments).
   */
  fragmentOf?: string;
  fragments?: number;
  /** Usable Items: a VFX from the game's library (by id) that plays on the character when it's used. Missing: none. */
  vfxId?: string;
}

/**
 * An item in the GM's library (games/{id}/items/{itemId}). Every item is shown as a card:
 * a Usable item ("tool") is a Page with dice that goes in the Auxiliary Deck; other Items and
 * Trinkets just have a description.
 */
export type ItemTemplate = Omit<InventoryItem, "id" | "templateId" | "count" | "uses"> & {
  updatedAt?: number;
  /** The player who made it. Missing: the GM's. */
  createdBy?: string;
  /**
   * A player's new or changed item waiting for the GM's approval (when "Players can create items"
   * is off). It stays out of inventories until then.
   */
  pending?: boolean;
  /** "From the Workshop, by …" on a copy added from the Workshop (shared/credit.ts). */
  credit?: string;
  /**
   * Makes this item a Schematic (Game setting "Crafting", shared/crafting.ts): holding it lets a
   * character ask the GM to craft what the recipe makes. Only the GM's own items' recipes work.
   */
  recipe?: Recipe;
};

export interface Inventory {
  /** Starts at 9 (Act 7); the GM can change it. */
  slotCount: number;
  items: InventoryItem[];
  /** The one active Trinket, if any. */
  trinket: InventoryItem | null;
}

/** Copies of one Equipment Page in the Combat Deck. */
export interface DeckEntry {
  pageId: string;
  copies: number;
}

export interface Character {
  ownerId: string;
  /** "From the Workshop, by …" on a copy added from the Workshop (shared/credit.ts). */
  credit?: string;
  name: string;
  /** Fixer Grade or equivalent, agreed with the GM. Only the GM can change it after creation. */
  rank: number;
  primary: Record<PrimaryStat, number>;
  /** Keyed by the secondary stat names in shared/ruleset.ts. */
  secondary: Record<string, number>;
  proficiencies: Proficiency[];
  augment: { name: string; description: string; passives: Passive[] };
  weapons: Weapon[];
  armor: Armor | null;
  details: CharacterDetails;
  /** Starting money. */
  ahn: number;
  inventory: Inventory;
  /** The Combat Deck (Act 6). The Auxiliary Deck is built from the inventory's Tools. */
  deck: DeckEntry[];
  /** E.G.O. Pages (Act 3): unique Pages from character progression, made with the GM. */
  ego: Page[];
  /** Portrait image URL. */
  portrait?: string;
  /** Extra pictures the character's token can switch to: bleeding, angry… (shared/tokenLooks.ts). */
  looks?: TokenLook[];
  /**
   * The inventory item id of the Ammo the player switched to (Game setting "Switch Ammo from the
   * inventory"). Kept outside the inventory, so switching never waits for the GM's approval.
   */
  loadedAmmo?: string;
  /**
   * The player's changes to parts of the sheet the GM approves (game settings), by part: the new
   * values of that part's fields. They take effect once the GM approves them (shared/permissions.ts).
   */
  pendingEdits?: Partial<Record<PlayerEditKey, Partial<Character>>>;
  /**
   * The player keeps this character out of Discord posts (shared/discord.ts): combat summaries leave
   * them out. Kept outside the approved parts, so it never waits for the GM.
   */
  discordQuiet?: boolean;
  updatedAt: number;
}

/**
 * Who a GM-made character fights for: enemies oppose the party, allies side with it. The GM no longer
 * picks this: new characters are enemies, and characters made before keep the side they had.
 */
export type NpcSide = "enemy" | "ally" | "neutral";

/** Values the GM set by hand, replacing the ones worked out from Rank, Stats and Armor. */
export interface NpcOverrides {
  maxHp?: number;
  maxStagger?: number;
  maxSanity?: number;
  maxLight?: number;
  resistances?: ResistanceSet;
  staggerResistances?: ResistanceSet;
}

/**
 * A character the GM made: an enemy, ally or anyone else (games/{gameId}/enemies/{id}). Built like
 * a player's character, without the point budgets; place copies of it on the map from the GM screen.
 */
export interface NpcTemplate extends Character {
  side: NpcSide;
  /** Token color. */
  color: string;
  /** Only the GM sees these. */
  notes: string;
  /** Pages of its own, besides the ones on its Weapons and Armor. */
  pages: Page[];
  overrides: NpcOverrides;
  /** Parts of its sheet players can't see; each copy placed on the map starts with these (shared/secrets.ts). */
  secret?: SheetSecrets;
  /** The GM's folder it's sorted into on the Characters page (shared/npcFolders.ts). Missing: the top level. */
  folder?: string;
  /** How the Enemy autopilot plays it (shared/autopilot.ts). Missing: Balanced. */
  behavior?: Behavior;
  /** Boss phases (shared/bossPhases.ts). Missing: none, and it plays as it always has. */
  phases?: BossPhase[];
}
