// Automated Effects and Passives (Act 7, "Effects" and "Passives"), built from menu pieces so
// anyone can make one without writing code. An Effect is a few rules shaped like
//   When <something happens>, if <checks>, do <actions>
// where every blank is picked from a list (WHEN_OPTIONS, CHECK_OPTIONS, ACTION_OPTIONS, AMOUNT_OPTIONS,
// WHO_OPTIONS), plus how its stacks go away (DECAY_OPTIONS). describeEffect turns the pieces back into card
// text. The host runs them from shared/combat.ts through runTrigger, which never runs anything but these pieces.
//
// Firestore: games/{gameId}/effects/{effectId}  EffectDef  members read; GM write (players too when the
// GM's Game settings allow, but their effects only work once the GM approves them).
import type { Character, Dice, DiceKind, Page, Passive, Proficiency } from "./character.ts";
import { keepCredit } from "./credit.ts";
import { cleanStatusTags, cleanBuildTags, type StatusRole } from "./facets.ts";
import { newId, rollDie } from "./id.ts";
import { secret } from "./secrets.ts";
import { cleanIcon } from "./statusIcons.ts";
import type { Side } from "./types.ts";

// ---- The pieces ----

/** When a rule runs. "Me" is the character the Effect is on (or whose Passive it is). */
export type When =
  | "combatStart"
  | "combatEnd"
  | "roundStart"
  | "roundEnd"
  | "turnStart"
  | "turnEnd"
  | "speed"
  | "use"
  | "roll"
  | "theyRoll"
  | "hit"
  | "wasHit"
  | "clashWin"
  | "clashLose"
  | "takingHit"
  | "takingDamage"
  | "knockOut"
  | "staggered"
  | "panic"
  | "effectFires"
  | "effectFiresOnThem"
  | "gained"
  | "gave"
  | "someoneDown"
  | "recovered"
  | "healed"
  | "lost"
  | "discard"
  | "rolled"
  | "rollMax"
  | "nearby"
  | "always";

export const WHEN_OPTIONS: { value: When; label: string; hint: string }[] = [
  { value: "turnEnd", label: "At the end of my turn", hint: "After Combat Actions" },
  { value: "turnStart", label: "At the start of my turn", hint: "After Upkeep, before Combat Actions" },
  { value: "roundEnd", label: "At the end of the round", hint: "Once everyone has had their turn" },
  { value: "roundStart", label: "At the start of the round", hint: "Before the first turn of each round, round 1 included" },
  { value: "combatStart", label: "When combat starts", hint: "Once, when the Combat Encounter begins" },
  { value: "combatEnd", label: "When combat ends", hint: "Once, when the GM ends the Combat Encounter" },
  { value: "speed", label: "When I roll Speed", hint: "Change my Speed roll here" },
  { value: "use", label: "When I use a Page", hint: "On Use: when the Page begins its Clash (or hits One-Sided), not when it is slotted" },
  { value: "roll", label: "When I roll a die", hint: "Change the die's Power here" },
  { value: "theyRoll", label: "When someone rolls against me", hint: "Change their die's Power here (On Clash)" },
  { value: "hit", label: "When I hit someone", hint: "One of my Offensive Dice lands; add damage here" },
  { value: "wasHit", label: "When I'm hit", hint: "After an Offensive Die deals me damage" },
  { value: "takingHit", label: "When an attack is about to hit me", hint: "Before Resistances; raise or lower the damage here" },
  { value: "takingDamage", label: "When I'm about to take damage", hint: "Health or Stagger damage from anything, after Resistances" },
  { value: "clashWin", label: "When I win a Clash", hint: "One of my dice beats theirs" },
  { value: "clashLose", label: "When I lose a Clash", hint: "One of their dice beats mine" },
  { value: "knockOut", label: "When I Knock Someone Out", hint: "A killing blow, from my die or my effect" },
  { value: "staggered", label: "When I'm Staggered", hint: "My Stagger Resist reaches 0" },
  { value: "panic", label: "When I Panic", hint: "My Sanity reaches its minimum" },
  { value: "effectFires", label: "When one of my Effects triggers", hint: "A status Effect on me fires (a Critical Hit…)" },
  { value: "effectFiresOnThem", label: "When I set off their Effect", hint: "An Effect on the one I hit or clash with fires (a Burst, a Devastating Hit…)" },
  { value: "gained", label: "When I gain an Effect", hint: "Someone (or something) gives me stacks" },
  { value: "gave", label: "When I give someone an Effect", hint: "One of my rules gives someone stacks" },
  { value: "lost", label: "When I lose an Effect", hint: "A rule takes my stacks away (spending Charge…), not wearing off" },
  { value: "someoneDown", label: "When someone else is Knocked Out", hint: "An ally or an enemy; they are \"they\"" },
  { value: "recovered", label: "When I recover from Stagger", hint: "My Stagger Resist comes back" },
  { value: "healed", label: "When I recover Health", hint: "\"That many\" is how much" },
  { value: "discard", label: "When I discard a Page", hint: "A rule makes me discard one from my hand" },
  { value: "rolled", label: "When I've rolled a die", hint: "Its Power can still change; \"That many\" and \"What the die rolled\" are the roll" },
  { value: "rollMax", label: "When a die of mine rolls its Max", hint: "Its Power can still change" },
  { value: "nearby", label: "When something happens near…", hint: "Someone moves, is hit, gains an Effect… within some tiles; they are \"they\"" },  { value: "always", label: "Always", hint: "While I have it: Resistances, extra Speed Dice, die Power, Min or Max, damage or Movement every time it matters; Pages drawn or discarded at the start of each of my turns" },
];

/** A Dice effect's When, worded for the die it's on. Only these make sense for a die. */
export const DIE_WHEN_OPTIONS: { value: When; label: string; hint: string }[] = [
  { value: "always", label: "Always", hint: "Every time this die rolls or hits: its Power, Min, Max, advantage or damage" },
  { value: "use", label: "When this die's Page is used", hint: "On Use: when the Page begins its Clash (on an item: when the item is used)" },
  { value: "roll", label: "When this die is rolled", hint: "Change its Power here" },
  { value: "rolled", label: "When this die has rolled", hint: "Its Power can still change; \"That many\" and \"What the die rolled\" are the roll" },
  { value: "rollMax", label: "When this die rolls its Max", hint: "Its Power can still change" },
  { value: "hit", label: "When this die hits", hint: "It lands on someone; add damage here" },
  { value: "clashWin", label: "When this die wins a Clash", hint: "It beats the other die" },
  { value: "clashLose", label: "When this die loses a Clash", hint: "The other die beats it" },
  { value: "effectFires", label: "When this die sets off my Effect", hint: "A status Effect on me fires with this die (a Critical Hit…)" },
  { value: "effectFiresOnThem", label: "When this die sets off their Effect", hint: "An Effect on the one it hits fires (a Burst, a Devastating Hit…)" },
  { value: "gave", label: "When this die gives someone an Effect", hint: "One of this die's rules gives stacks" },
];

/** A menu's options in alphabetical order by label, keeping the first `pinned` (a "Choose…"-style
 *  placeholder) where they are. Returns a new list; the option constants keep their own order. */
export function alphabetical<T extends { label: string }>(options: readonly T[], pinned = 0): T[] {
  const sorted = options.slice(pinned).sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base", numeric: true }));
  return [...options.slice(0, pinned), ...sorted];
}

/** The When menu for a kind of effect. */
export const whenOptions = (kind: EffectKind) => (kind === "die" ? DIE_WHEN_OPTIONS : WHEN_OPTIONS);

/** Triggers about one Effect in particular: the rule can name it (missing = any). */
export const EFFECT_WHENS: When[] = ["effectFires", "effectFiresOnThem", "gained", "gave", "lost"];

/** Who "them" is depends on When: the one I hit, who hit me, who I clashed with, who gave me stacks… */
const HAS_OTHER: Record<When, boolean> = {
  combatStart: false,
  combatEnd: false,
  roundStart: false,
  roundEnd: false,
  turnStart: false,
  turnEnd: false,
  speed: false,
  use: true,
  roll: true,
  theyRoll: true,
  hit: true,
  wasHit: true,
  clashWin: true,
  clashLose: true,
  takingHit: true,
  takingDamage: true,
  knockOut: true,
  staggered: false,
  panic: false,
  effectFires: true,
  effectFiresOnThem: true,
  gained: true,
  gave: true,
  lost: true,
  someoneDown: true,
  recovered: false,
  healed: false,
  discard: false,
  rolled: true,
  rollMax: true,
  nearby: true,
  always: false,
};
/** Triggers that involve one of the dice, so "the die" checks and amounts make sense. */
const HAS_DIE: Record<When, boolean> = { ...HAS_OTHER, use: false, takingDamage: false, knockOut: false, gained: false, gave: false, lost: false, someoneDown: false, effectFires: false, effectFiresOnThem: false, nearby: false };
/** Triggers that come with the Page being used, so "the Page" checks make sense. */
const HAS_PAGE: When[] = ["use", "roll", "theyRoll", "hit", "wasHit", "takingHit", "clashWin", "clashLose", "rolled", "rollMax"];
/** Triggers that change a die roll (Power, Max, advantage). */
const ROLLS: When[] = ["roll", "theyRoll", "speed"];
/** Triggers after a die is rolled, where its Power can still change and the roll is known. */
const AFTER_ROLLS: When[] = ["rolled", "rollMax"];
/** Triggers where incoming damage can be raised or lowered. */
const DAMAGE_WHENS: When[] = ["takingHit", "takingDamage"];
/**
 * "Always" rules have no moment of their own: each of their actions works at the moment it matters.
 * Only actions that change something every time (Speed Dice, a die's Power, damage, Movement, drawing
 * or discarding each turn) can be always on; one-off actions (damage, healing, giving stacks) need a When.
 */
export const ALWAYS_AT: Partial<Record<ActionKind, When | "standing">> = {
  speedDice: "speed",
  loseSpeedDice: "speed",
  addPower: "roll",
  lowerPower: "roll",
  raiseMax: "roll",
  lowerMax: "roll",
  raiseMin: "roll",
  lowerMin: "roll",
  advantage: "roll",
  disadvantage: "roll",
  rerollMin: "roll",
  extraDamage: "hit",
  healthDamage: "hit",
  lessHealthDamage: "hit",
  staggerHit: "hit",
  lessStaggerHit: "hit",
  reduceDamage: "takingDamage",
  increaseDamage: "takingDamage",
  lessStaggerTaken: "takingDamage",
  moreStaggerTaken: "takingDamage",
  gainMovement: "turnStart",
  loseMovement: "turnStart",
  // A Resistance that holds while I have it: read whenever my Resistance is (alwaysResistance), never fired.
  resist: "standing",
  // Pages: at the start of each of my turns, after the Upkeep draw.
  draw: "turnStart",
  drawTo: "turnStart",
  discard: "turnStart",
};
/** The moments "Always" rules can work at. */
const ALWAYS_WHENS = [...new Set(Object.values(ALWAYS_AT))].filter((w) => w !== "standing") as When[];
/** A Dice effect's "Always" works only for its own die: as it rolls and as it hits. */
const DIE_ALWAYS: When[] = ["roll", "hit"];

/** Triggers that carry a number, for "That many". */
const HAS_EVENT: When[] = ["takingHit", "takingDamage", "effectFires", "effectFiresOnThem", "gained", "gave", "lost", "healed", "rolled", "rollMax"];

/** "When something happens near…": what happens, to someone other than me. */
export type NearEvent = "moves" | "uses" | "hit" | "effect" | "gains" | "down" | "staggered" | "panics";

export const NEAR_EVENTS: { value: NearEvent; label: string }[] = [
  { value: "moves", label: "moves" },
  { value: "uses", label: "uses a Page" },
  { value: "hit", label: "is hit" },
  { value: "effect", label: "has an Effect trigger" },
  { value: "gains", label: "gains an Effect" },
  { value: "down", label: "is Knocked Out" },
  { value: "staggered", label: "is Staggered" },
  { value: "panics", label: "Panics" },
];

/** Near whom: me, or any of my allies or enemies. */
export type NearOf = "me" | "ally" | "enemy";

export interface Near {
  event: NearEvent;
  /** Within this many tiles. */
  range: number;
  of: NearOf;
}

/** Near events about one Effect in particular: the rule can name it (missing = any). */
const NEAR_EFFECT_EVENTS: NearEvent[] = ["effect", "gains"];

/** How much: picked from a list, never typed as a formula. */
export type AmountKind =
  | "number"
  | "perStack"
  | "halfStacks"
  | "roll"
  | "dieRoll"
  | "stat"
  | "effectStacks"
  | "rolls"
  | "event"
  | "healthLost"
  | "maxHealth"
  | "maxStagger"
  | "speed"
  | "speedDiff"
  | "percent"
  | "moved";

export type Whose = "me" | "them";
/** Whose stacks an amount counts: mine, theirs, or all my allies' or enemies' together. */
export type Pool = Whose | "allies" | "enemies";
/** Which of a character's gauges, in percent. */
export type Gauge = "health" | "stagger" | "sanity";

export interface Amount {
  kind: AmountKind;
  /** number: the number. perStack / effectStacks: how much per stack. maxHealth / maxStagger: the percent. */
  n?: number;
  /** roll / rolls: the die size (1d4 to 1d20). */
  sides?: number;
  /** stat: which Stat (Primary or Secondary). */
  stat?: string;
  /** effectStacks / rolls: whose stacks of which Effect (rolls without one: this Effect's stacks). speed: whose Speed. */
  effectId?: string;
  /** effectStacks: also "allies" or "enemies" (all of theirs added up). */
  whose?: Pool;
  /** percent: which gauge, and whether it's the percent left (missing) or lost. */
  gauge?: Gauge;
  lost?: boolean;
  /** Divided by this, rounded down (rolls: fewer dice). Missing or 1: not divided. */
  per?: number;
  /** Rounding after dividing: "up", or missing for down (as it always was). */
  round?: "up";
  /** Added after dividing (can be negative). */
  plus?: number;
  /** At most this much. Missing or 0: no limit. */
  max?: number;
}

export const AMOUNT_OPTIONS: { value: AmountKind; label: string }[] = [
  { value: "number", label: "A number" },
  { value: "perStack", label: "Per stack" },
  { value: "halfStacks", label: "Half the stacks" },
  { value: "effectStacks", label: "For every X stacks of an Effect" },
  { value: "roll", label: "A die roll" },
  { value: "rolls", label: "A die roll per stack" },
  { value: "dieRoll", label: "Another roll of this die" },
  { value: "stat", label: "One of my Stats" },
  { value: "healthLost", label: "% of my Health lost" },
  { value: "maxHealth", label: "% of my max Health" },
  { value: "maxStagger", label: "% of my max Stagger Resist" },
  { value: "speed", label: "A Speed" },
  { value: "speedDiff", label: "How much faster I am than them" },
  { value: "percent", label: "% Health, Stagger or Sanity" },
  { value: "moved", label: "Tiles moved in a straight line this turn" },
  { value: "event", label: "That many (from the trigger)" },
];

export type Who = "me" | "them" | "alliesNear" | "enemiesNear" | "randomAllies" | "randomEnemies" | "mostHurt";

export interface Target {
  who: Who;
  /** alliesNear / enemiesNear: within this many tiles. */
  range?: number;
  /** randomAllies / randomEnemies: how many. */
  count?: number;
}

export const WHO_OPTIONS: { value: Who; label: string }[] = [
  { value: "me", label: "I" },
  { value: "them", label: "They" },
  { value: "enemiesNear", label: "Enemies near me" },
  { value: "alliesNear", label: "Allies near me" },
  { value: "randomEnemies", label: "Random enemies" },
  { value: "randomAllies", label: "Random allies" },
  { value: "mostHurt", label: "The most hurt of my side" },
];

export type CheckKind =
  | "roll"
  | "stacks"
  | "effect"
  | "die"
  | "health"
  | "sanity"
  | "state"
  | "round"
  | "count"
  | "damage"
  | "speed"
  | "hand"
  | "used"
  | "light"
  | "page"
  | "lethal"
  | "resist"
  | "side"
  | "oneSided"
  | "rolled"
  | "unique"
  | "moved"
  | "setPieces";

/** What a "the Page" check asks about the Page being used. */
export type PageIs = "melee" | "ranged" | "mass" | "first" | "firstDie" | "cost" | "dice" | "kinds" | "named" | "gives";

export const PAGE_IS_OPTIONS: { value: PageIs; label: string }[] = [
  { value: "melee", label: "is Melee" },
  { value: "ranged", label: "is Ranged" },
  { value: "mass", label: "is a Mass Attack" },
  { value: "first", label: "is the first one I used this round" },
  { value: "firstDie", label: "has this die as its first Offensive die" },
  { value: "cost", label: "costs" },
  { value: "dice", label: "has this many dice" },
  { value: "kinds", label: "has this many kinds of dice" },
  { value: "named", label: "is named" },
  { value: "gives", label: "mentions" },
];

/** Library of Ruina's resistance words and the multipliers this app uses for them. */
export const RESIST_LEVELS: { value: number; label: string }[] = [
  { value: 200, label: "Fatal" },
  { value: 150, label: "Weak" },
  { value: 100, label: "Normal" },
  { value: 50, label: "Endured" },
  { value: 25, label: "Ineffective" },
];
const resistName = (n: number | undefined) => RESIST_LEVELS.find((l) => l.value === n)?.label ?? "Normal";

/** One "only if" condition. Every check on a rule must pass. */
export interface Check {
  kind: CheckKind;
  /** roll: the die rolled (d4 to d20). */
  sides?: number;
  /** compare at most or at least. */
  cmp?: "atMost" | "atLeast";
  /** roll / speed: what the roll or the Speed is compared to. */
  amount?: Amount;
  /**
   * stacks / effect: how many. health: the percent of max Health. sanity: Sanity. round: the round. count: how many characters.
   * hand / used / light / light: Pages in my hand, Pages I used this round, my Light.
   * page: its Cost, dice or kinds of dice. resist: the resistance (RESIST_LEVELS).
   */
  n?: number;
  /** die: the kind of die rolled. */
  dieKind?: DiceKind | "offensive" | "defensive";
  /** effect / health / sanity / state / speed / resist: on whom. */
  whose?: Whose;
  /** effect: which Effect. damage: from which Effect (missing: any Effect). */
  effectId?: string;
  /** effect: count only the stacks I gave them (Marks). */
  mine?: boolean;
  /** state: Staggered or in Panic. */
  state?: "staggered" | "panic";
  /** state: false for "isn't". */
  is?: boolean;
  /** count: allies or enemies (never me), Knocked Out ones only, within this many tiles (missing: anywhere). */
  side?: "allies" | "enemies";
  down?: boolean;
  range?: number;
  /** damage: Health or Stagger damage, from an attack or an Effect. */
  damageType?: "any" | "health" | "stagger";
  source?: "any" | "attack" | "effect";
  /** page: what about the Page. */
  pageIs?: PageIs;
  /** page "named": the words its name contains. */
  text?: string;
  /** health: which gauge, in percent (missing: Health). */
  gauge?: "stagger" | "sanity";
  /** unique: count every deck (Combat, Auxiliary, E.G.O.), not only the Combat Deck. */
  all?: boolean;
  /** Joined to the check before it with OR instead of AND. Checks joined by AND go together first. */
  or?: boolean;
}

export const CHECK_OPTIONS: { value: CheckKind; label: string }[] = [
  { value: "roll", label: "A die roll" },
  { value: "stacks", label: "My stacks" },
  { value: "effect", label: "Stacks of an Effect" },
  { value: "die", label: "The kind of die" },
  { value: "health", label: "Health, Stagger or Sanity %" },
  { value: "sanity", label: "Sanity" },
  { value: "state", label: "Staggered or Panicking" },
  { value: "round", label: "The round" },
  { value: "count", label: "How many allies or enemies" },
  { value: "damage", label: "The kind of damage" },
  { value: "speed", label: "Speed" },
  { value: "page", label: "The Page" },
  { value: "hand", label: "Pages in my hand" },
  { value: "used", label: "Pages I used this round" },
  { value: "light", label: "My Light" },
  { value: "lethal", label: "It would Knock me Out" },
  { value: "resist", label: "Their Resistance to the die" },
  { value: "side", label: "They're an ally or an enemy" },
  { value: "oneSided", label: "One-Sided or Clash" },
  { value: "rolled", label: "What the die rolled" },
  { value: "unique", label: "Different Pages in my decks" },
  { value: "moved", label: "Tiles moved in a straight line" },
  { value: "setPieces", label: "Pieces of a set I wear" },
];

export type ActionKind =
  | "damage"
  | "staggerDamage"
  | "heal"
  | "recoverStagger"
  | "gainLight"
  | "loseLight"
  | "gainSanity"
  | "loseSanity"
  | "addPower"
  | "lowerPower"
  | "raiseMax"
  | "lowerMax"
  | "advantage"
  | "disadvantage"
  | "extraDamage"
  | "reduceDamage"
  | "increaseDamage"
  | "shield"
  | "give"
  | "take"
  | "clear"
  | "activate"
  | "gainStacks"
  | "loseStacks"
  | "gainMovement"
  | "loseMovement"
  | "push"
  | "pull"
  | "draw"
  | "healthDamage"
  | "lessHealthDamage"
  | "staggerHit"
  | "lessStaggerHit"
  | "speedDice"
  | "loseSpeedDice"
  | "raiseMin"
  | "rollMax"
  | "rerollMin"
  | "drawTo"
  | "discard"
  | "addPage"
  | "costDown"
  | "counterDie"
  | "resist"
  | "giveRandom"
  | "cancelNext"
  | "pagePower"
  | "pageLowerPower"
  | "pageRaiseMax"
  | "pageLowerMax"
  | "pageRaiseMin"
  | "pageLowerMin"
  | "lowerMin"
  | "ignorePower"
  | "lessStaggerTaken"
  | "moreStaggerTaken"
  | "skipTurn"
  | "unpanic"
  | "choose";

/** Which dice on the Page being used. */
export type DicePick = "all" | "random" | "first" | "last" | "offensive" | "defensive" | "next" | "previous" | "others" | "nth";

export const DICE_PICKS: { value: DicePick; label: string }[] = [
  { value: "random", label: "random dice" },
  { value: "all", label: "every die" },
  { value: "first", label: "the first die" },
  { value: "last", label: "the last die" },
  { value: "offensive", label: "the Offensive dice" },
  { value: "defensive", label: "the Defensive dice" },
  { value: "nth", label: "die number…" },
  { value: "next", label: "the next die" },
  { value: "previous", label: "the die before this one" },
  { value: "others", label: "every other die" },
];

/** Picks that count from the die the rule runs for: they need a die (a Dice effect, or a When about a die). */
export const RELATIVE_DICE_PICKS: DicePick[] = ["next", "previous", "others"];

/** Whens other than On Use that a rule can change other dice on the Page from (a Dice effect's "When this die wins a Clash: the next die gets +2 Power"). */
export const PAGE_DICE_WHENS: When[] = ["roll", "rolled", "rollMax", "hit", "clashWin", "clashLose"];

/** One thing a rule does. */
export interface Action {
  kind: ActionKind;
  /** Who it happens to (actions that only make sense for "me" ignore this). */
  target?: Target;
  amount: Amount;
  /** give / take / clear / activate: the Effect. */
  effectId?: string;
  /** give / giveRandom: the stacks arrive at the start of the next round ("next round"), not now. */
  later?: boolean;
  /** giveRandom / cancelNext: the Effects to pick one of at random. */
  effectIds?: string[];
  /** Damage changes: the amount is a percent of the damage, not a number of points. */
  percent?: boolean;
  /** addPage: the Page's name (one of the character's own Pages; several, split by commas, picks one at random). */
  text?: string;
  /** counterDie: its kind and Base Power (the amount is its size). */
  dieKind?: DiceKind;
  base?: number;
  /** resist: which damage type ("die": the one that hit; "random": one that it would raise), how resistant, which, and for how long. */
  dmgType?: "slash" | "pierce" | "blunt" | "die" | "random";
  level?: number;
  which?: "health" | "stagger" | "both";
  until?: "round" | "nextRound" | "combat";
  /** On Use dice actions (isPageDiceAction): which dice on the Page, and how many when random (or, for "nth", which die: 1 is the first). */
  pick?: DicePick;
  count?: number;
  /**
   * On Use dice actions with random dice: how many, as an amount (1 per stack…) instead of count.
   * An Always Resistance to random types: how many types (missing: 1).
   */
  countBy?: Amount;
  /** ignorePower: only gains or only losses are ignored. Missing: both. */
  ignore?: "gains" | "losses";
  /** ignorePower: whose die ignores them: the die it clashes with, or both dice. Missing: the die being rolled. */
  whose?: "them" | "both";
  /** skipTurn: how many turns in a row (missing: 1). */
  turns?: number;
  /** skipTurn: if it's their turn right now, it ends at once (and counts as the first turn skipped). */
  now?: boolean;
  /**
   * choose ("Let them choose"): 2 or 3 choices, each a few actions. The character's player (or the GM)
   * picks one; if nobody picks before the turn ends, the `fallback` choice happens.
   */
  choices?: Choice[];
  fallback?: number;
}

/** One choice of "Let them choose": a label and the actions it runs. */
export interface Choice {
  label: string;
  actions: Action[];
}

export const MAX_CHOICES = 3;
export const MAX_CHOICE_ACTIONS = 3;

/** "Ignore changes to the die's Power, Min and Max": which changes. */
export const IGNORE_OPTIONS: { value: "both" | "gains" | "losses"; label: string }[] = [
  { value: "both", label: "gains and losses" },
  { value: "gains", label: "gains only" },
  { value: "losses", label: "losses only" },
];

/** "Ignore changes to the die's Power, Min and Max": whose die. */
export const IGNORE_WHOSE_OPTIONS: { value: "mine" | "them" | "both"; label: string }[] = [
  { value: "mine", label: "on the rolled die" },
  { value: "them", label: "on the die it clashes with" },
  { value: "both", label: "on both dice in the Clash" },
];

/** EffectDef.cap.effectId for a status's limit on itself: no one can hold more, whatever gives them. */
export const CAP_SELF = "self";

/** "Skip a turn": most turns in a row. */
export const MAX_SKIP_TURNS = 10;

/** Every action, its menu label, and which When it makes sense with (missing = any). */
export const ACTION_OPTIONS: { value: ActionKind; label: string; targets: boolean; only?: When[]; effect?: boolean; noAmount?: boolean }[] = [
  { value: "damage", label: "Take damage", targets: true },
  { value: "staggerDamage", label: "Take Stagger damage", targets: true },
  { value: "heal", label: "Recover Health", targets: true },
  { value: "recoverStagger", label: "Recover Stagger Resist", targets: true },
  { value: "gainLight", label: "Gain Light", targets: true },
  { value: "loseLight", label: "Lose Light", targets: true },
  { value: "gainSanity", label: "Gain Sanity", targets: true },
  { value: "loseSanity", label: "Lose Sanity", targets: true },
  { value: "give", label: "Gain an Effect", targets: true, effect: true },
  { value: "take", label: "Lose stacks of an Effect", targets: true, effect: true },
  { value: "clear", label: "Lose all of an Effect", targets: true, effect: true, noAmount: true },
  { value: "activate", label: "Set off an Effect now", targets: true, effect: true, noAmount: true },
  { value: "gainMovement", label: "Gain Movement this turn", targets: true },
  { value: "loseMovement", label: "Lose Movement this turn", targets: true },
  { value: "push", label: "Get pushed away from me", targets: true },
  { value: "pull", label: "Get pulled toward me", targets: true },
  { value: "addPower", label: "Add Power to the die", targets: false, only: [...ROLLS, ...AFTER_ROLLS] },
  { value: "lowerPower", label: "Lower the die's Power", targets: false, only: [...ROLLS, ...AFTER_ROLLS] },
  { value: "raiseMax", label: "Raise the die's Max", targets: false, only: ROLLS },
  { value: "lowerMax", label: "Lower the die's Max", targets: false, only: ROLLS },
  { value: "advantage", label: "Roll it with advantage", targets: false, only: ROLLS, noAmount: true },
  { value: "disadvantage", label: "Roll it with disadvantage", targets: false, only: ROLLS, noAmount: true },
  { value: "extraDamage", label: "Deal extra damage", targets: false, only: ["hit"] },
  { value: "increaseDamage", label: "Take more damage", targets: false, only: DAMAGE_WHENS },
  { value: "reduceDamage", label: "Take less damage", targets: false, only: DAMAGE_WHENS },
  { value: "shield", label: "Block it with this Effect's stacks", targets: false, only: DAMAGE_WHENS },
  { value: "gainStacks", label: "This gains stacks", targets: false },
  { value: "loseStacks", label: "This loses stacks", targets: false },
  { value: "draw", label: "Draw Pages", targets: false },
  { value: "drawTo", label: "Draw until I have this many Pages", targets: false },
  { value: "discard", label: "Discard random Pages", targets: true },
  { value: "addPage", label: "Add a copy of one of my Pages to my hand", targets: false },
  { value: "costDown", label: "A random Page in my hand costs less this round", targets: false },
  { value: "counterDie", label: "Gain a Counter Die", targets: true },
  { value: "giveRandom", label: "Gain a random Effect from a list", targets: true },
  { value: "cancelNext", label: "Lose next round's stacks of a random Effect", targets: true, noAmount: true },
  { value: "resist", label: "Change a Resistance", targets: true, noAmount: true },
  { value: "healthDamage", label: "Deal more Health damage", targets: false, only: ["hit"] },
  { value: "lessHealthDamage", label: "Deal less Health damage", targets: false, only: ["hit"] },
  { value: "staggerHit", label: "Deal more Stagger damage", targets: false, only: ["hit"] },
  { value: "lessStaggerHit", label: "Deal less Stagger damage", targets: false, only: ["hit"] },
  { value: "speedDice", label: "Gain Speed Dice", targets: false },
  { value: "loseSpeedDice", label: "Lose Speed Dice", targets: false },
  { value: "raiseMin", label: "Raise the die's Min", targets: false, only: ROLLS },
  { value: "rollMax", label: "It rolls its Max", targets: false, only: ROLLS, noAmount: true },
  { value: "rerollMin", label: "Reroll it once if it rolls its Min", targets: false, only: ROLLS, noAmount: true },
  { value: "pagePower", label: "Dice on the Page gain Power", targets: false, only: ["use", ...PAGE_DICE_WHENS] },
  { value: "pageLowerPower", label: "Dice on the Page lose Power", targets: false, only: ["use", ...PAGE_DICE_WHENS] },
  { value: "pageRaiseMax", label: "Increase the Max of dice on the Page", targets: false, only: ["use", ...PAGE_DICE_WHENS] },
  { value: "pageLowerMax", label: "Lower the Max of dice on the Page", targets: false, only: ["use", ...PAGE_DICE_WHENS] },
  { value: "pageRaiseMin", label: "Raise the Min of dice on the Page", targets: false, only: ["use", ...PAGE_DICE_WHENS] },
  { value: "pageLowerMin", label: "Lower the Min of dice on the Page", targets: false, only: ["use", ...PAGE_DICE_WHENS] },
  { value: "lowerMin", label: "Lower the die's Min", targets: false, only: ROLLS },
  { value: "ignorePower", label: "Ignore changes to the die's Power, Min and Max", targets: false, only: ROLLS, noAmount: true },
  { value: "lessStaggerTaken", label: "Take less Stagger damage", targets: false, only: DAMAGE_WHENS },
  { value: "moreStaggerTaken", label: "Take more Stagger damage", targets: false, only: DAMAGE_WHENS },
  { value: "skipTurn", label: "Skip a turn", targets: true, noAmount: true },
  { value: "unpanic", label: "Recover from Panic", targets: true, noAmount: true },
  { value: "choose", label: "Let them choose one of…", targets: false, noAmount: true },
];

/**
 * Actions a choice of "Let them choose" may run. The choice can be made later (on the player's phone),
 * when the die or the damage it came from is long gone, so only actions that stand on their own fit.
 */
export const CHOICE_ACTIONS: ActionKind[] = [
  "damage", "staggerDamage", "heal", "recoverStagger", "gainLight", "loseLight", "gainSanity", "loseSanity",
  "give", "take", "clear", "gainStacks", "loseStacks", "gainMovement", "draw", "unpanic",
];

/** On Use actions that change some of the used Page's dice (which ones: Action.pick / count). */
export const PAGE_DICE_ACTIONS: ActionKind[] = ["pagePower", "pageLowerPower", "pageRaiseMax", "pageLowerMax", "pageRaiseMin", "pageLowerMin"];
export const isPageDiceAction = (kind: ActionKind) => PAGE_DICE_ACTIONS.includes(kind);

/** Whether an action fits a rule's When (the editor lists these first; the rest still save but warn). */
export function actionFits(kind: ActionKind, when: When, effect: EffectKind = "status"): boolean {
  if (when === "always") return effect === "die" ? DIE_ALWAYS.includes(ALWAYS_AT[kind] as When) : !!ALWAYS_AT[kind];
  const only = ACTION_OPTIONS.find((o) => o.value === kind)?.only;
  return !only || only.includes(when);
}

/** Actions that can work in percent of the damage. */
export const PERCENT_ACTIONS: ActionKind[] = ["extraDamage", "increaseDamage", "reduceDamage", "healthDamage", "lessHealthDamage", "staggerHit", "lessStaggerHit", "lessStaggerTaken", "moreStaggerTaken"];
const DAMAGE_TYPE_OPTIONS = ["slash", "pierce", "blunt", "die", "random"] as const;

/** How a status Effect's stacks go away on their own. */
export type Decay =
  | "none"
  | "halfAtTurnEnd"
  | "oneAtTurnEnd"
  | "allAtTurnEnd"
  | "halfAtRoundEnd"
  | "oneAtRoundEnd"
  | "allAtRoundEnd"
  | "allAfterTrigger"
  | "halfAfterTrigger"
  | "oneAfterTrigger";

export const DECAY_OPTIONS: { value: Decay; label: string }[] = [
  { value: "none", label: "Never goes away on its own" },
  { value: "halfAtTurnEnd", label: "Lose half at the end of my turn" },
  { value: "oneAtTurnEnd", label: "Lose 1 at the end of my turn" },
  { value: "allAtTurnEnd", label: "Lose all at the end of my turn" },
  { value: "halfAtRoundEnd", label: "Lose half at the end of the round" },
  { value: "oneAtRoundEnd", label: "Lose 1 at the end of the round" },
  { value: "allAtRoundEnd", label: "Lose all at the end of the round" },
  { value: "allAfterTrigger", label: "Lose all after it triggers" },
  { value: "halfAfterTrigger", label: "Lose half after it triggers" },
  { value: "oneAfterTrigger", label: "Lose 1 after it triggers" },
];

/** How often a rule may fire. */
export type Limit = "always" | "round" | "combat" | "roundTarget";

export const LIMIT_OPTIONS: { value: Limit; label: string }[] = [
  { value: "always", label: "every time" },
  { value: "round", label: "once a round" },
  { value: "roundTarget", label: "once a round per target" },
  { value: "combat", label: "once a combat" },
];

export interface Rule {
  id: string;
  when: When;
  /** effectFires / effectFiresOnThem / gained / gave: only for this Effect (missing: any). */
  effectId?: string;
  /** Missing: every time. */
  limit?: Limit;
  /** Only every Nth time it would fire (every 3rd hit…). Missing or 1: every time. */
  every?: number;
  /** When it fires, the effect's later rules don't run this time ("one of the following"). */
  stop?: boolean;
  /** nearby: what happens, and within how many tiles of whom. */
  near?: Near;
  checks: Check[];
  actions: Action[];
}

/**
 * What an entry in the effect library is:
 * - status: sits on a character with a number of stacks (Burn, Poise…).
 * - passive: slotted on an Augment, Weapon or Armor (with a Passive Cost); always on for its owner.
 * - proficiency: picked on a character's Proficiencies; always on for its owner.
 * - die: slotted on a die of a Page; runs only when that die is rolled, hits or clashes.
 * Passives and Proficiencies can be plain text with no rules: the GM handles them by hand.
 */
export type EffectKind = "status" | "passive" | "proficiency" | "die";

/** What a Passive is made for: it can be slotted only there. */
export type PassiveSlot = "augment" | "weapon" | "armor";

export const PASSIVE_SLOTS: { value: PassiveSlot; label: string; plural: string }[] = [
  { value: "augment", label: "Augment", plural: "Augments" },
  { value: "weapon", label: "Weapon", plural: "Weapons" },
  { value: "armor", label: "Armor", plural: "Armor" },
];

export const passiveSlotLabel = (slot: PassiveSlot | undefined) => PASSIVE_SLOTS.find((s) => s.value === slot)?.label;

/**
 * Whether a library Passive can be slotted on (and works on) this kind of gear. A Passive saved before
 * Passives had to say what they're for has no slot: it fits anywhere until someone picks one.
 */
export const passiveFits = (def: Pick<EffectDef, "kind" | "slot"> | undefined, slot: PassiveSlot) => !def || def.kind !== "passive" || !def.slot || def.slot === slot;

export const EFFECT_KINDS: { value: EffectKind; label: string; plural: string; hint: string }[] = [
  { value: "status", label: "Status effect", plural: "Status effects", hint: "Sits on a character with stacks, like Burn or Poise" },
  { value: "passive", label: "Passive", plural: "Passives", hint: "Slotted on an Augment, Weapon or Armor, with a Passive Cost" },
  { value: "proficiency", label: "Proficiency", plural: "Proficiencies", hint: "Picked on a character's Proficiencies" },
  { value: "die", label: "Dice effect", plural: "Dice effects", hint: "Slotted on a die of a Page; works only for that die" },
];

/** Library entries that are always on for whoever has them (no stacks). */
export const isAlwaysOn = (kind: EffectKind) => kind !== "status";

/** An entry in the game's effect library. */
export interface EffectDef {
  /** "From the Workshop, by …" on a copy added from the Workshop (shared/credit.ts). */
  credit?: string;
  name: string;
  kind: EffectKind;
  /** Passives: the Passive Cost (negative for a Negative Passive). */
  cost?: number;
  /** Passives: what it's made for, and the only place it can be slotted. Missing: an older Passive, usable anywhere. */
  slot?: PassiveSlot;
  /** What it does in words: the description of a Passive or Proficiency the GM handles by hand, or extra card text. */
  note?: string;
  decay: Decay;
  /** Stacks can't go above this (missing: 99). */
  maxStacks?: number;
  /** Passives: at most this many copies slotted on one character work (missing: every copy). */
  maxCopies?: number;
  /**
   * Passives and Proficiencies: Pages reach this many tiles farther (or nearer). A Passive made for a
   * Weapon reaches with that Weapon's Pages only. Optionally only Melee or Ranged Pages, or Pages
   * whose name has `text` in it.
   */
  reach?: Reach;
  /** Status effects: while this is on a character, that Effect of theirs doesn't lose stacks on its own (Renewed Blaze). */
  holds?: string;
  /** Status effects: each character's stacks are kept apart, so rules can ask for "the ones I gave" (Marks). */
  bySource?: boolean;
  /** Status effects: the picture on its icon (a download URL). Missing: a drawn glyph or its initials (shared/statusIcons.ts). */
  icon?: string;
  /**
   * Passives, Proficiencies and status Effects: whoever has it can hold more (or fewer) stacks of this
   * Effect (Triple-R Suit: up to 20 Charge). With several, the highest wins.
   */
  cap?: { effectId: string; max: number };
  rules: Rule[];
  /** The player who made it, when the GM lets players make effects. Missing: the GM's. */
  createdBy?: string;
  /** Set by the GM on a player's effect; until then it does nothing at the table. */
  approved?: boolean;
  /**
   * Proficiencies: other Proficiencies (library ids) a character must have before picking this one,
   * which makes the Proficiency tree (shared/proficiencies.ts).
   */
  requires?: string[];
  /** Proficiencies: the lowest Primary and Secondary Stats (by key) a character needs to pick it. */
  minStats?: Record<string, number>;
  /** Proficiencies: the path it belongs to ("Blade", "Medicine"), which groups the tree. */
  path?: string;
  /** Proficiencies: it opens at this character Rank (9 to 1): a Rank 9 character can't pick one that opens at Rank 7. */
  minRank?: number;
  /**
   * Proficiencies, with the Game setting "Proficiency ranks" on: it can be taken up to this many
   * times (2 or 3), each rank costing a pick. Its rules count the rank as their stacks, so "1 per
   * stack" is 1 at Rank I, 2 at Rank II and 3 at Rank III.
   */
  maxRank?: number;
  /** Proficiencies: a Page it adds to its owner's Auxiliary Deck. */
  page?: Page;
  /**
   * Proficiencies: a player's new or changed one waiting for the GM's approval, when the Game setting
   * "Approve changes to the Proficiency tree" is on. Nobody can pick it until the GM approves it.
   */
  pending?: boolean;
  /**
   * The GM's build tags ("Pyromancer", "Duelist"), for filtering lists and for telling Workshop users
   * which builds a set of Passives makes (shared/facets.ts). Missing: none.
   */
  tags?: string[];
  /**
   * Statuses the GM says this entry is about, on top of what its rules show (shared/facets.ts). A
   * words-only entry with none has its statuses read from its words instead. Missing: none.
   */
  statusTags?: { effectId: string; role: StatusRole }[];
  updatedAt?: number;
}

export interface Reach {
  n: number;
  type?: "melee" | "ranged";
  text?: string;
}

export const MAX_STACKS = 99;
/** The most copies of one Passive a Passive can say work. */
export const MAX_COPIES = 20;
/** Die sizes for rolls in rules: d2 and d3 make "1-2" and "2-3" (1d2 + 1). */
export const DIE_SIZES = [2, 3, 4, 6, 8, 10, 12, 20];
/** Effects can set off other effects (Burn given on hit…), but only this many deep. */
const MAX_DEPTH = 4;

// ---- Built-in effects ----

const amt = (kind: AmountKind, extra: Partial<Amount> = {}): Amount => ({ kind, ...extra });
const me: Target = { who: "me" };

/**
 * The built-in statuses older games have in their library. Copy one ("Make a variant") to change it.
 * Games made since December 2026 start without them (their statuses come from the Workshop), but an
 * id like "preset:burn" still works everywhere: tokens, Pages and packages saved with one keep their
 * Burn, so nothing saved breaks (see builtInEffectsOn).
 */
export const PRESET_EFFECTS: Record<string, EffectDef> = {
  "preset:burn": {
    name: "Burn",
    kind: "status",
    decay: "halfAtTurnEnd",
    rules: [{ id: "r1", when: "turnEnd", checks: [], actions: [{ kind: "damage", target: me, amount: amt("perStack", { n: 1 }) }] }],
  },
  "preset:rupture": {
    name: "Rupture",
    kind: "status",
    decay: "allAfterTrigger",
    rules: [{ id: "r1", when: "wasHit", checks: [], actions: [{ kind: "damage", target: me, amount: amt("perStack", { n: 1 }) }] }],
  },
  "preset:poise": {
    name: "Poise",
    kind: "status",
    decay: "none",
    rules: [
      {
        id: "r1",
        when: "hit",
        checks: [{ kind: "roll", sides: 10, cmp: "atMost", amount: amt("perStack", { n: 1 }) }],
        actions: [{ kind: "extraDamage", amount: amt("dieRoll") }],
      },
    ],
  },
  "preset:bleed": {
    name: "Bleed",
    kind: "status",
    decay: "halfAtTurnEnd",
    rules: [
      {
        id: "r1",
        when: "roll",
        checks: [{ kind: "die", dieKind: "offensive" }],
        actions: [{ kind: "damage", target: me, amount: amt("perStack", { n: 1 }) }],
      },
    ],
  },
  "preset:strength": {
    name: "Strength",
    kind: "status",
    decay: "allAtTurnEnd",
    rules: [{ id: "r1", when: "roll", checks: [{ kind: "die", dieKind: "offensive" }], actions: [{ kind: "addPower", amount: amt("perStack", { n: 1 }) }] }],
  },
  "preset:feeble": {
    name: "Feeble",
    kind: "status",
    decay: "allAtTurnEnd",
    rules: [{ id: "r1", when: "roll", checks: [{ kind: "die", dieKind: "offensive" }], actions: [{ kind: "lowerPower", amount: amt("perStack", { n: 1 }) }] }],
  },
  "preset:endurance": {
    name: "Endurance",
    kind: "status",
    decay: "allAtTurnEnd",
    rules: [{ id: "r1", when: "roll", checks: [{ kind: "die", dieKind: "defensive" }], actions: [{ kind: "addPower", amount: amt("perStack", { n: 1 }) }] }],
  },
};

export const isPreset = (id: string) => id.startsWith("preset:");

/** Whether an effect does anything at the table: the GM's always do; a player's once approved. */
export function isLive(def: EffectDef | undefined): def is EffectDef {
  return !!def && (!def.createdBy || (def.approved === true && def.pending !== true));
}

/**
 * Whether a game lists the built-in statuses in its effect library. New games are saved with
 * builtInEffects false (shared/newGame.ts); a game from before has none saved and keeps them.
 */
export const builtInEffectsOn = (game: { settings?: { builtInEffects?: boolean } } | undefined): boolean => game?.settings?.builtInEffects !== false;

/** A game's own effects, by id, plus the built-in ones unless the game has none (builtInEffectsOn). */
export function effectLibrary(game: Record<string, EffectDef> | undefined, builtIns = true): Record<string, EffectDef> {
  // Cleaned on the way in too, so a hand-edited or older entry can't break the editor or the table.
  const own = Object.fromEntries(Object.entries(game ?? {}).map(([id, d]) => [id, cleanEffect(d)]));
  return builtIns ? { ...PRESET_EFFECTS, ...own } : own;
}

/**
 * A new piece for the effect builder, pointed at this library's statuses. Blank pieces name a
 * built-in status ("preset:burn"); in a library without that one, the first status it has (by
 * name) is used instead, and a list drops what isn't there. With no statuses at all it's unchanged.
 */
export function withLibraryStatuses<T extends { effectId?: string; effectIds?: string[] }>(piece: T, library: Record<string, EffectDef>): T {
  const statuses = Object.entries(library)
    .filter(([, d]) => d.kind === "status")
    .sort((a, b) => a[1].name.localeCompare(b[1].name));
  if (!statuses.length) return piece;
  const out = { ...piece };
  if (out.effectId && isPreset(out.effectId) && !library[out.effectId]) out.effectId = statuses[0][0];
  if (out.effectIds) {
    const kept = out.effectIds.filter((id) => !isPreset(id) || library[id]);
    out.effectIds = kept.length ? kept : [statuses[0][0]];
  }
  return out;
}

// ---- Blank pieces, for the editor ----

export const blankAmount = (): Amount => ({ kind: "number", n: 1 });

export const blankAction = (kind: ActionKind = "damage"): Action => {
  const opt = ACTION_OPTIONS.find((o) => o.value === kind)!;
  const a: Action = { kind, amount: blankAmount() };
  if (opt.targets) a.target = { who: kind === "push" || kind === "pull" ? "them" : "me" };
  if (opt.effect) a.effectId = "preset:burn";
  if (kind === "extraDamage") a.amount = { kind: "roll", sides: 4 };
  if (kind === "giveRandom") a.effectIds = ["preset:strength", "preset:endurance"];
  if (kind === "cancelNext") a.effectIds = ["preset:feeble"];
  if (kind === "drawTo") a.amount = { kind: "number", n: 4 };
  if (kind === "addPage") a.text = "";
  if (kind === "counterDie") Object.assign(a, { dieKind: "block", base: 0, amount: { kind: "number", n: 6 } });
  if (kind === "resist") Object.assign(a, { target: { who: "me" }, dmgType: "die", level: 50, which: "both", until: "round" });
  if (isPageDiceAction(kind)) Object.assign(a, { pick: "random", count: 1 });
  if (kind === "choose")
    Object.assign(a, {
      choices: [
        { label: "Mend", actions: [{ kind: "heal", target: { who: "me" }, amount: { kind: "number", n: 3 } }] },
        { label: "Press on", actions: [{ kind: "gainLight", target: { who: "me" }, amount: { kind: "number", n: 1 } }] },
      ],
      fallback: 0,
    });
  return a;
};

export function blankCheck(kind: CheckKind = "roll"): Check {
  switch (kind) {
    case "roll":
      return { kind, sides: 10, cmp: "atMost", amount: { kind: "perStack", n: 1 } };
    case "stacks":
      return { kind, cmp: "atLeast", n: 3 };
    case "effect":
      return { kind, whose: "them", effectId: "preset:burn", cmp: "atLeast", n: 1 };
    case "die":
      return { kind, dieKind: "offensive" };
    case "health":
      return { kind, cmp: "atMost", n: 50 };
    case "sanity":
      return { kind, cmp: "atMost", n: 0 };
    case "state":
      return { kind, whose: "them", state: "staggered" };
    case "round":
      return { kind, cmp: "atMost", n: 1 };
    case "count":
      return { kind, side: "allies", cmp: "atLeast", n: 1 };
    case "damage":
      return { kind, damageType: "health", source: "attack" };
    case "speed":
      return { kind, cmp: "atLeast", amount: { kind: "speed", whose: "them", plus: 1 } };
    case "hand":
      return { kind, cmp: "atMost", n: 3 };
    case "used":
      return { kind, cmp: "atMost", n: 0 };
    case "light":
      return { kind, cmp: "atMost", n: 0 };
    case "page":
      return { kind, pageIs: "melee" };
    case "lethal":
      return { kind };
    case "resist":
      return { kind, whose: "them", cmp: "atLeast", n: 150 };
    case "side":
      return { kind, side: "allies" };
    case "oneSided":
      return { kind };
    case "rolled":
      return { kind, cmp: "atLeast", n: 4 };
    case "unique":
      return { kind, cmp: "atLeast", n: 6 };
    case "moved":
      return { kind, cmp: "atLeast", n: 3 };
    case "setPieces":
      return { kind, text: "", cmp: "atLeast", n: 2 };
  }
}

/** The first action a new rule (or "+ Do something else") gets, picked to fit its When. */
export const blankActionFor = (when: When): Action =>
  blankAction(when === "always" ? "speedDice" : when === "hit" ? "extraDamage" : ROLLS.includes(when) || AFTER_ROLLS.includes(when) ? "addPower" : DAMAGE_WHENS.includes(when) ? "reduceDamage" : "damage");

export const blankNear = (): Near => ({ event: "moves", range: 2, of: "me" });

export const blankRule = (when: When = "turnEnd"): Rule => ({ id: newId(), when, checks: [], actions: [blankActionFor(when)], ...(when === "nearby" ? { near: blankNear() } : {}) });

/** A new library entry. Passives and Proficiencies start as plain text; add rules to automate them. */
export function blankEffect(kind: EffectKind = "status", slot?: PassiveSlot): EffectDef {
  const def: EffectDef = { name: "", kind, decay: kind === "status" ? "halfAtTurnEnd" : "none", rules: [] };
  if (kind === "status") def.rules = [blankRule()];
  if (kind === "die") def.rules = [blankRule("hit")];
  if (kind === "passive") def.cost = 1;
  if (kind === "passive" && slot) def.slot = slot;
  return def;
}

/** A copy of an effect to change, e.g. a variant of a built-in one. */
export function copyEffect(def: EffectDef, name = def.name): EffectDef {
  const { createdBy: _c, approved: _a, pending: _p, updatedAt: _u, ...rest } = structuredClone(def);
  return { ...rest, name, rules: rest.rules.map((r) => ({ ...r, id: newId() })) };
}

// ---- Cleaning (anything saved or sent is checked against the menus) ----

const oneOf = <T extends string>(v: unknown, list: readonly { value: T }[], d: T): T => (list.some((o) => o.value === v) ? (v as T) : d);
const int = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d;
};
const id80 = (v: unknown, d = "") => String(v ?? d).slice(0, 80);
const level = (v: unknown, d: number) => (RESIST_LEVELS.some((l) => l.value === Number(v)) ? Number(v) : d);
const DIE_KIND_CHECKS = ["slash", "pierce", "blunt", "block", "evade", "offensive", "defensive"] as const;

function cleanAmount(raw: unknown): Amount {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Amount>;
  const kind = oneOf(r.kind, AMOUNT_OPTIONS, "number");
  let a: Amount;
  if (kind === "number") a = { kind, n: int(r.n, 0, 999, 1) };
  else if (kind === "perStack") a = { kind, n: int(r.n, 1, 20, 1) };
  else if (kind === "roll") a = { kind, sides: DIE_SIZES.includes(Number(r.sides)) ? Number(r.sides) : 6 };
  else if (kind === "stat") a = { kind, stat: String(r.stat ?? "justice").slice(0, 40) };
  else if (kind === "effectStacks") a = { kind, n: int(r.n, 1, 20, 1), effectId: id80(r.effectId, "preset:burn"), whose: r.whose === "them" || r.whose === "allies" || r.whose === "enemies" ? r.whose : "me" };
  else if (kind === "percent") {
    a = { kind, gauge: r.gauge === "stagger" || r.gauge === "sanity" ? r.gauge : "health", whose: r.whose === "them" ? "them" : "me" };
    if (r.lost === true) a.lost = true;
  } else if (kind === "moved") a = { kind, whose: r.whose === "them" ? "them" : "me" };
  else if (kind === "maxHealth" || kind === "maxStagger") a = { kind, n: int(r.n, 1, 100, 10) };
  else if (kind === "speed") a = { kind, whose: r.whose === "them" ? "them" : "me" };
  else if (kind === "rolls") {
    a = { kind, sides: DIE_SIZES.includes(Number(r.sides)) ? Number(r.sides) : 10 };
    if (r.effectId) Object.assign(a, { effectId: id80(r.effectId), whose: r.whose === "them" ? "them" : "me" });
  } else a = { kind };
  const per = int(r.per, 1, 99, 1);
  const plus = int(r.plus, -99, 99, 0);
  const max = int(r.max, 0, 999, 0);
  if (per > 1) a.per = per;
  if (per > 1 && r.round === "up") a.round = "up";
  if (plus) a.plus = plus;
  if (max) a.max = max;
  return a;
}

function cleanNear(raw: unknown): Near {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Near>;
  return { event: oneOf(r.event, NEAR_EVENTS, "moves"), range: int(r.range, 0, 20, 2), of: r.of === "ally" || r.of === "enemy" ? r.of : "me" };
}

function cleanTarget(raw: unknown): Target {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Target>;
  const who = oneOf(r.who, WHO_OPTIONS, "me");
  if (who === "alliesNear" || who === "enemiesNear") return { who, range: int(r.range, 1, 99, 2) };
  if (who === "randomAllies" || who === "randomEnemies") return { who, count: int(r.count, 1, 10, 1) };
  return { who };
}

const WHOSE = (r: Partial<Check>) => (r.whose === "them" ? { whose: "them" as const } : {});
const DAMAGE_TYPES = [{ value: "any" as const }, { value: "health" as const }, { value: "stagger" as const }];
const SOURCES = [{ value: "any" as const }, { value: "attack" as const }, { value: "effect" as const }];

export function cleanCheck(raw: unknown): Check {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Check>;
  const c = blankCheck(oneOf(r.kind, CHECK_OPTIONS, "roll"));
  const cmp = r.cmp === "atLeast" || r.cmp === "atMost" ? r.cmp : c.cmp;
  switch (c.kind) {
    case "roll":
      return { kind: "roll", sides: DIE_SIZES.includes(Number(r.sides)) ? Number(r.sides) : 10, cmp, amount: cleanAmount(r.amount) };
    case "stacks":
      return { kind: "stacks", cmp, n: int(r.n, 0, MAX_STACKS, 3) };
    case "effect":
      return { kind: "effect", ...WHOSE(r), effectId: id80(r.effectId, "preset:burn"), cmp, n: int(r.n, 0, MAX_STACKS, 1), ...(r.mine === true ? { mine: true } : {}) };
    case "health": {
      const gauge = r.gauge === "stagger" || r.gauge === "sanity" ? r.gauge : undefined;
      return { kind: "health", ...WHOSE(r), cmp, n: int(r.n, gauge === "sanity" ? -100 : 0, 100, 50), ...(gauge ? { gauge } : {}) };
    }
    case "sanity":
      return { kind: "sanity", ...WHOSE(r), cmp, n: int(r.n, -99, 99, 0) };
    case "state":
      return { kind: "state", ...WHOSE(r), state: r.state === "panic" ? "panic" : "staggered", ...(r.is === false ? { is: false } : {}) };
    case "round":
      return { kind: "round", cmp, n: int(r.n, 1, 99, 1) };
    case "count":
      return {
        kind: "count",
        side: r.side === "enemies" ? "enemies" : "allies",
        cmp,
        n: int(r.n, 0, 20, 1),
        ...(r.down === true ? { down: true } : {}),
        ...(r.range != null ? { range: int(r.range, 1, 20, 2) } : {}),
      };
    case "damage": {
      const source = oneOf(r.source, SOURCES, "any");
      return { kind: "damage", damageType: oneOf(r.damageType, DAMAGE_TYPES, "any"), source, ...(source === "effect" && r.effectId ? { effectId: id80(r.effectId) } : {}) };
    }
    case "die":
      return { kind: "die", dieKind: (DIE_KIND_CHECKS as readonly string[]).includes(String(r.dieKind)) ? (r.dieKind as Check["dieKind"]) : "offensive" };
    case "speed":
      return { kind: "speed", ...WHOSE(r), cmp, amount: cleanAmount(r.amount ?? c.amount) };
    case "hand":
    case "used":
    case "light":
      return { kind: c.kind, cmp, n: int(r.n, 0, 99, c.n ?? 0) };
    case "page": {
      const pageIs = oneOf(r.pageIs, PAGE_IS_OPTIONS, "melee");
      const out: Check = { kind: "page", pageIs };
      if (pageIs === "cost" || pageIs === "dice" || pageIs === "kinds") Object.assign(out, { cmp, n: int(r.n, 0, 20, pageIs === "cost" ? 3 : 1) });
      if (pageIs === "named") out.text = String(r.text ?? "").slice(0, 60);
      if (pageIs === "gives") out.effectId = id80(r.effectId, "preset:burn");
      return out;
    }
    case "lethal":
      return { kind: "lethal" };
    case "resist":
      return { kind: "resist", ...(r.whose === "me" ? {} : { whose: "them" as const }), cmp, n: level(r.n, 150) };
    case "side":
      return { kind: "side", side: r.side === "enemies" ? "enemies" : "allies" };
    case "oneSided":
      return { kind: "oneSided", ...(r.is === false ? { is: false } : {}) };
    case "rolled":
      return { kind: "rolled", cmp, n: int(r.n, 0, 99, 4) };
    case "unique":
      return { kind: "unique", cmp, n: int(r.n, 0, 99, 6), ...(r.all === true ? { all: true } : {}) };
    case "moved":
      return { kind: "moved", ...WHOSE(r), cmp, n: int(r.n, 0, 99, 3) };
    case "setPieces":
      return { kind: "setPieces", text: String(r.text ?? "").replace(/\s+/g, " ").trim().slice(0, 40), cmp, n: int(r.n, 0, 9, 2) };
  }
}

function cleanAction(raw: unknown): Action {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Action>;
  const kind = oneOf(r.kind, ACTION_OPTIONS, "damage");
  const opt = ACTION_OPTIONS.find((o) => o.value === kind)!;
  const a: Action = { kind, amount: cleanAmount(r.amount) };
  if (opt.targets) a.target = cleanTarget(r.target);
  if (opt.effect) a.effectId = id80(r.effectId);
  if ((kind === "give" || kind === "giveRandom") && r.later === true) a.later = true;
  if (kind === "giveRandom" || kind === "cancelNext") a.effectIds = (Array.isArray(r.effectIds) ? r.effectIds : []).slice(0, 6).map((id) => id80(id));
  if (PERCENT_ACTIONS.includes(kind) && r.percent === true) a.percent = true;
  if (kind === "addPage") a.text = String(r.text ?? "").slice(0, 200);
  if (kind === "counterDie") {
    a.dieKind = (["slash", "pierce", "blunt", "block", "evade"] as const).find((k) => k === r.dieKind) ?? "block";
    a.base = int(r.base, -20, 20, 0);
  }
  if (kind === "resist") {
    a.dmgType = DAMAGE_TYPE_OPTIONS.find((k) => k === r.dmgType) ?? "die";
    a.level = level(r.level, 100);
    a.which = r.which === "health" || r.which === "stagger" ? r.which : "both";
    a.until = r.until === "combat" || r.until === "nextRound" ? r.until : "round";
    if (a.dmgType === "random" && r.countBy && typeof r.countBy === "object") a.countBy = cleanAmount(r.countBy);
  }
  if (kind === "ignorePower" && (r.ignore === "gains" || r.ignore === "losses")) a.ignore = r.ignore;
  if (kind === "ignorePower" && (r.whose === "them" || r.whose === "both")) a.whose = r.whose;
  if (kind === "skipTurn") {
    const turns = int(r.turns, 1, MAX_SKIP_TURNS, 1);
    if (turns > 1) a.turns = turns;
    if (r.now === true) a.now = true;
  }
  if (kind === "choose") {
    const raw = (Array.isArray(r.choices) ? r.choices : []).slice(0, MAX_CHOICES);
    while (raw.length < 2) raw.push({ label: "", actions: [] });
    a.choices = raw.map((c, i) => ({
      label: String((c as Partial<Choice>)?.label ?? "").replace(/\s+/g, " ").trim().slice(0, 40) || `Choice ${i + 1}`,
      actions: (Array.isArray((c as Partial<Choice>)?.actions) ? (c as Choice).actions : [])
        .map(cleanAction)
        .filter((x) => CHOICE_ACTIONS.includes(x.kind))
        .slice(0, MAX_CHOICE_ACTIONS),
    }));
    a.fallback = int(r.fallback, 0, a.choices.length - 1, 0);
  }
  if (isPageDiceAction(kind)) {
    a.pick = oneOf(r.pick, DICE_PICKS, "random");
    if (a.pick === "nth") a.count = int(r.count, 1, 6, 1);
    if (a.pick === "random") {
      if (r.countBy && typeof r.countBy === "object" && (r.countBy as { kind?: unknown }).kind !== "number") a.countBy = cleanAmount(r.countBy);
      else a.count = int(r.count ?? (r.countBy as { n?: unknown } | undefined)?.n, 1, 6, 1);
    }
  }
  return a;
}

/**
 * Emotion Levels were taken out of the game. Saved rules that used them keep doing what they did with
 * the old Game setting off (its default), where everyone's Emotion Level was 0 and nobody gained any:
 * "When my Emotion Level rises" and "my Emotion Level is at least 1+" never fired, so those rules go;
 * other Emotion checks always passed, so they go; "Gain Emotion Points" did nothing, so it goes.
 */
function withoutEmotion(rule: unknown): unknown {
  if (!rule || typeof rule !== "object") return rule;
  const r = rule as { when?: unknown; checks?: unknown; actions?: unknown };
  if (r.when === "emotionUp") return undefined;
  const isEmotion = (x: unknown) => !!x && typeof x === "object" && (x as { kind?: unknown }).kind === "emotion";
  const checks = Array.isArray(r.checks) ? r.checks : [];
  if (checks.some((c) => isEmotion(c) && c.cmp !== "atMost" && !(Number(c.n ?? 3) <= 0))) return undefined;
  if (!checks.some(isEmotion) && !(Array.isArray(r.actions) && r.actions.some(isEmotion))) return rule;
  return { ...r, checks: checks.filter((c) => !isEmotion(c)), actions: Array.isArray(r.actions) ? r.actions.filter((a) => !isEmotion(a)) : r.actions };
}

/** A Proficiency can ask for up to this many other Proficiencies first. */
export const MAX_REQUIRES = 4;
const DICE_KINDS: DiceKind[] = ["slash", "pierce", "blunt", "block", "evade"];
const PAGE_TYPES = ["melee", "ranged", "massSummation", "massIndividual", "instant"] as const;

/** A Page as a Proficiency may carry it: known pieces only, and limits on size. */
export function cleanPage(raw: unknown): Page | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Partial<Page>;
  const page: Page = {
    id: String(r.id || newId()).slice(0, 40),
    name: String(r.name ?? "").slice(0, 60),
    kind: r.kind === "special" ? "special" : "basic",
    cost: int(r.cost, 0, 10, 0),
    type: PAGE_TYPES.includes(r.type as Page["type"]) ? (r.type as Page["type"]) : "instant",
    dice: (Array.isArray(r.dice) ? r.dice : []).slice(0, 6).map((d) => {
      const die: Dice = {
        id: String(d?.id || newId()).slice(0, 40),
        kind: DICE_KINDS.includes(d?.kind) ? d.kind : "slash",
        counter: d?.counter === true,
        sides: int(d?.sides, 1, 100, 4),
        basePower: int(d?.basePower, -20, 20, 0),
      };
      if (d?.effect) die.effect = String(d.effect).slice(0, 300);
      if (Array.isArray(d?.effectIds) && d.effectIds.length) die.effectIds = d.effectIds.slice(0, 3).map((x: unknown) => id80(x));
      if (typeof d?.vfxId === "string" && d.vfxId) die.vfxId = id80(d.vfxId);
      return die;
    }),
    effect: String(r.effect ?? "").slice(0, 1000),
  };
  if (Array.isArray(r.effectIds) && r.effectIds.length) page.effectIds = [...new Set(r.effectIds.slice(0, 3).map((x: unknown) => id80(x)))];
  if (Array.isArray(r.vfxIds) && r.vfxIds.length) page.vfxIds = [...new Set(r.vfxIds.slice(0, 4).map((x: unknown) => id80(x)))];
  if (Number.isFinite(Number(r.vfxHue)) && Math.round(Number(r.vfxHue)) % 360 !== 0) page.vfxHue = Math.max(-180, Math.min(180, Math.round(Number(r.vfxHue))));
  if (typeof r.image === "string" && r.image.startsWith("https://")) page.image = r.image.slice(0, 2048);
  if ((page.type === "massSummation" || page.type === "massIndividual") && r.maxTargets !== undefined) page.maxTargets = int(r.maxTargets, 1, 20, 1);
  if (page.type === "instant" && r.instantRange !== undefined) page.instantRange = int(r.instantRange, 0, 50, 1);
  return page;
}

/** An effect as it may be saved: only known pieces, sensible numbers, and limits on size. */
export function cleanEffect(raw: unknown): EffectDef {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<EffectDef>;
  const kind = oneOf(r.kind, EFFECT_KINDS, "status");
  const def: EffectDef = {
    name: String(r.name ?? "").slice(0, 60),
    kind,
    decay: kind === "status" ? oneOf(r.decay, DECAY_OPTIONS, "none") : "none",
    rules: (Array.isArray(r.rules) ? r.rules : []).map(withoutEmotion).filter((rule): rule is Rule => !!rule).slice(0, 8).map((rule) => {
      const when = oneOf(rule?.when, whenOptions(kind), kind === "die" ? "hit" : "turnEnd");
      const out: Rule = { id: String(rule?.id || newId()).slice(0, 40), when, checks: [], actions: [] };
      if (when === "nearby") out.near = cleanNear(rule?.near);
      if ((EFFECT_WHENS.includes(when) || (out.near && NEAR_EFFECT_EVENTS.includes(out.near.event))) && rule?.effectId) out.effectId = id80(rule.effectId);
      // "Always" rules never run out, so they have no "how often".
      if (when !== "always" && (rule?.limit === "round" || rule?.limit === "combat" || rule?.limit === "roundTarget")) out.limit = rule.limit;
      const every = int(rule?.every, 1, 20, 1);
      if (every > 1 && when !== "always") out.every = every;
      if (rule?.stop === true) out.stop = true;
      out.checks = (Array.isArray(rule?.checks) ? rule.checks : []).slice(0, 4).map((c: unknown, i: number) => {
        const check = cleanCheck(c);
        // The first check has nothing before it to OR with.
        return i > 0 && (c as Partial<Check> | undefined)?.or === true ? { ...check, or: true } : check;
      });
      out.actions = (Array.isArray(rule?.actions) ? rule.actions : []).slice(0, 6).map(cleanAction);
      return out;
    }),
  };
  if (kind === "passive") def.cost = int(r.cost, -20, 20, 1);
  if (kind === "passive" && PASSIVE_SLOTS.some((x) => x.value === r.slot)) def.slot = r.slot;
  if (r.note) def.note = String(r.note).slice(0, 1000);
  if (kind === "passive" && r.maxCopies != null && Number(r.maxCopies) >= 1) def.maxCopies = int(r.maxCopies, 1, MAX_COPIES, 1);
  if ((kind === "passive" || kind === "proficiency") && r.reach && typeof r.reach === "object") {
    const reach: Reach = { n: int(r.reach.n, -10, 10, 0) };
    if (r.reach.type === "melee" || r.reach.type === "ranged") reach.type = r.reach.type;
    const text = String(r.reach.text ?? "").trim().slice(0, 60);
    if (text) reach.text = text;
    if (reach.n) def.reach = reach;
  }
  if (kind === "status" && r.maxStacks != null && r.maxStacks !== ("" as unknown)) def.maxStacks = int(r.maxStacks, 1, MAX_STACKS, MAX_STACKS);
  if (kind === "status" && r.holds) def.holds = id80(r.holds);
  if (kind === "status" && r.bySource === true) def.bySource = true;
  const icon = kind === "status" ? cleanIcon(r.icon) : undefined;
  if (icon) def.icon = icon;
  if (r.cap && typeof r.cap === "object" && r.cap.effectId && kind !== "die" && (r.cap.effectId !== CAP_SELF || kind === "status")) {
    def.cap = { effectId: id80(r.cap.effectId), max: int(r.cap.max, 1, MAX_STACKS, 20) };
  }
  if (kind === "proficiency") {
    const requires = [...new Set((Array.isArray(r.requires) ? r.requires : []).map((x) => id80(x)).filter(Boolean))].slice(0, MAX_REQUIRES);
    if (requires.length) def.requires = requires;
    const stats = Object.entries(r.minStats && typeof r.minStats === "object" ? r.minStats : {})
      .filter(([k]) => /^[a-z]{1,30}$/.test(k))
      .map(([k, v]) => [k, int(v, 0, 99, 0)] as const)
      .filter(([, v]) => v > 0)
      .slice(0, 12);
    if (stats.length) def.minStats = Object.fromEntries(stats);
    const page = cleanPage(r.page);
    if (page) def.page = page;
    const path = typeof r.path === "string" ? r.path.replace(/\s+/g, " ").trim().slice(0, 30) : "";
    if (path) def.path = path;
    if (r.minRank !== undefined && Number(r.minRank) >= 1 && Number(r.minRank) <= 8) def.minRank = int(r.minRank, 1, 8, 8);
    if (r.maxRank !== undefined && Number(r.maxRank) >= 2) def.maxRank = int(r.maxRank, 2, 3, 2);
    if (r.createdBy && r.pending === true) def.pending = true;
  }
  // Build tags and hand-picked statuses (shared/facets.ts): kept only when there are some.
  const tags = cleanBuildTags(r.tags);
  if (tags.length) def.tags = tags;
  const statusTags = cleanStatusTags(r.statusTags);
  if (statusTags.length) def.statusTags = statusTags;
  if (r.createdBy) def.createdBy = String(r.createdBy);
  if (r.createdBy && r.approved === true && !def.pending) def.approved = true;
  if (r.updatedAt) def.updatedAt = Number(r.updatedAt) || 0;
  return keepCredit(def, r);
}

// ---- Card text ----

const plural = (n: number, one: string, many = one + "s") => (n === 1 ? one : many);
// A built-in status a game no longer lists (builtInEffectsOn) still reads by its name.
const nameOf = (library: Record<string, EffectDef>, id: string | undefined, d = "an Effect") => (id && (library[id]?.name ?? PRESET_EFFECTS[id]?.name)) || d;

function amountText(a: Amount, unit: string, stats: Record<string, string> = {}, library: Record<string, EffectDef> = PRESET_EFFECTS): string {
  const u = unit ? ` ${unit}` : "";
  const equal = (what: string) => (unit ? `${unit} equal to ${what}` : what);
  const whose = a.whose === "them" ? "their" : a.whose === "allies" ? "my allies'" : a.whose === "enemies" ? "my enemies'" : "my";
  let text: string;
  switch (a.kind) {
    case "number":
      text = `${a.n ?? 0}${u}`;
      break;
    case "perStack":
      text = `${a.n ?? 1}${u} per stack`;
      break;
    case "halfStacks":
      text = equal("half the stacks");
      break;
    case "roll":
      text = `1d${a.sides ?? 6}${u}`;
      break;
    case "rolls": {
      const per = a.per && a.per > 1 ? `${a.per} ` : "";
      text = `1d${a.sides ?? 10}${u} per ${per}${a.effectId ? `${nameOf(library, a.effectId)} on ${a.whose === "them" ? "them" : "me"}` : plural(a.per ?? 1, "stack")}`;
      break;
    }
    case "dieRoll":
      text = equal("another roll of this die");
      break;
    case "stat":
      text = equal(`my ${stats[a.stat ?? ""] ?? a.stat}`);
      break;
    case "effectStacks":
      if (a.per && a.per > 1) {
        const on = a.whose === "them" ? "them" : a.whose === "allies" ? "my allies" : a.whose === "enemies" ? "my enemies" : "me";
        text = `${a.n ?? 1}${u} for every ${a.per} ${nameOf(library, a.effectId)} on ${on}${a.round === "up" ? " (rounded up)" : ""}`;
        if (a.plus) text += ` ${a.plus > 0 ? "+" : "−"} ${Math.abs(a.plus)}`;
        if (a.max) text += ` (at most ${a.max})`;
        return text;
      }
      text = equal(`${(a.n ?? 1) > 1 ? `${a.n} × ` : ""}${whose} ${nameOf(library, a.effectId)}`);
      break;
    case "percent": {
      const gauge = a.gauge === "stagger" ? "Stagger Resist" : a.gauge === "sanity" ? "Sanity" : "Health";
      text = equal(a.lost ? `the % of ${whose} ${gauge} lost` : `${whose} ${gauge} %`);
      break;
    }
    case "moved":
      text = equal(`the tiles ${a.whose === "them" ? "they" : "I"} moved in a straight line this turn`);
      break;
    case "event":
      text = equal("that amount");
      break;
    case "healthLost":
      text = equal("the % of my Health I've lost");
      break;
    case "maxHealth":
      text = equal(`${a.n ?? 10}% of my max Health`);
      break;
    case "maxStagger":
      text = equal(`${a.n ?? 10}% of my max Stagger Resist`);
      break;
    case "speed":
      text = equal(`${whose} Speed`);
      break;
    case "speedDiff":
      text = equal("how much faster I am than them");
      break;
  }
  if (a.per && a.per > 1 && a.kind !== "rolls") text += ` ÷ ${a.per}${a.round === "up" ? " (rounded up)" : ""}`;
  if (a.plus) text += ` ${a.plus > 0 ? "+" : "−"} ${Math.abs(a.plus)}`;
  if (a.max) text += ` (at most ${a.max})`;
  return text;
}

function whoText(t: Target | undefined): string {
  switch (t?.who) {
    case "them":
      return "they";
    case "alliesNear":
      return `allies within ${t.range ?? 2} ${plural(t.range ?? 2, "tile")}`;
    case "enemiesNear":
      return `enemies within ${t.range ?? 2} ${plural(t.range ?? 2, "tile")}`;
    case "randomAllies":
      return (t.count ?? 1) === 1 ? "a random ally" : `${t.count} random allies`;
    case "randomEnemies":
      return (t.count ?? 1) === 1 ? "a random enemy" : `${t.count} random enemies`;
    case "mostHurt":
      return "the most hurt of my side";
    default:
      return "I";
  }
}

/** The same, as an object: "me", "them", "allies within 2 tiles". */
const whomText = (t: Target | undefined) => (t?.who === "them" ? "them" : t?.who === "me" || !t ? "me" : whoText(t));

const DIE_KIND_TEXT: Record<NonNullable<Check["dieKind"]>, string> = {
  slash: "a Slash die",
  pierce: "a Pierce die",
  blunt: "a Blunt die",
  block: "a Block die",
  evade: "an Evade die",
  offensive: "an Offensive die",
  defensive: "a Defensive die",
};

function checkText(c: Check, library: Record<string, EffectDef>): string {
  const cmp = c.cmp === "atLeast" ? "at least" : "at most";
  const them = c.whose === "them";
  switch (c.kind) {
    case "roll":
      return `a d${c.sides} roll is ${cmp} ${amountText(c.amount ?? blankAmount(), "", {}, library).replace(/^(\d+) per stack$/, (_, n) => (n === "1" ? "my stacks" : `${n} × my stacks`))}`;
    case "stacks":
      return `I have ${cmp} ${c.n} ${plural(c.n ?? 0, "stack")}`;
    case "effect":
      return `${them ? "they have" : "I have"} ${cmp} ${c.n} ${nameOf(library, c.effectId)}${c.mine ? " from me" : ""}`;
    case "die":
      return `the die is ${DIE_KIND_TEXT[c.dieKind ?? "offensive"]}`;
    case "health":
      return `${them ? "their" : "my"} ${c.gauge === "stagger" ? "Stagger Resist" : c.gauge === "sanity" ? "Sanity" : "Health"} is ${cmp} ${c.n}%`;
    case "sanity":
      return `${them ? "their" : "my"} Sanity is ${cmp} ${c.n}`;
    case "state":
      return `${them ? "they" : "I"} ${c.is === false ? (them ? "aren't" : "am not") : them ? "are" : "am"} ${c.state === "panic" ? "Panicking" : "Staggered"}`;
    case "round":
      return c.cmp === "atMost" && c.n === 1 ? "it's the first round" : `the round is ${cmp} ${c.n}`;
    case "count": {
      const noun = c.side === "enemies" ? plural(c.n ?? 0, "enemy", "enemies") : plural(c.n ?? 0, "ally", "allies");
      const within = c.range ? `within ${c.range} ${plural(c.range, "tile")}` : "";
      return `${cmp} ${c.n} ${noun} ${c.n === 1 ? "is" : "are"} ${c.down ? `Knocked Out${within ? ` ${within}` : ""}` : within || "in the fight"}`;
    }
    case "damage": {
      const type = c.damageType === "health" ? "Health damage" : c.damageType === "stagger" ? "Stagger damage" : "the damage";
      const from = c.source === "attack" ? " from an attack" : c.source === "effect" ? ` from ${nameOf(library, c.effectId, "an Effect")}` : "";
      return c.damageType === "health" || c.damageType === "stagger" ? `it's ${type}${from}` : from ? `the damage is${from}` : "there's damage";
    }
    case "speed":
      return `${them ? "their" : "my"} Speed is ${cmp} ${amountText(c.amount ?? blankAmount(), "", {}, library)}`;
    case "hand":
      return `I have ${cmp} ${c.n} ${plural(c.n ?? 0, "Page")} in my hand`;
    case "used":
      return c.cmp === "atMost" && c.n === 0 ? "I haven't used a Page this round" : `I've used ${cmp} ${c.n} ${plural(c.n ?? 0, "Page")} this round`;
    case "light":
      return `I have ${cmp} ${c.n} Light`;
    case "page":
      switch (c.pageIs) {
        case "cost":
          return `the Page costs ${cmp} ${c.n}`;
        case "dice":
          return `the Page has ${cmp} ${c.n} ${plural(c.n ?? 0, "die", "dice")}`;
        case "kinds":
          return `the Page has ${cmp} ${c.n} kinds of dice`;
        case "named":
          return `the Page's name has "${c.text ?? ""}" in it`;
        case "gives":
          return `the Page mentions ${nameOf(library, c.effectId)}`;
        default:
          return `the Page ${PAGE_IS_OPTIONS.find((o) => o.value === c.pageIs)?.label ?? "is Melee"}`;
      }
    case "lethal":
      return "it would Knock me Out";
    case "resist":
      return `${them ? "their" : "my"} Resistance to the die is ${cmp} ${resistName(c.n)}`;
    case "side":
      return `they're ${c.side === "enemies" ? "an enemy" : "an ally"}`;
    case "oneSided":
      return c.is === false ? "it's a Clash" : "it's a One-Sided attack";
    case "rolled":
      return `the die rolled ${cmp} ${c.n}`;
    case "unique":
      return `I have ${cmp} ${c.n} different ${plural(c.n ?? 0, "Page")} ${c.all ? "across my decks" : "in my Combat Deck"}`;
    case "moved":
      return `${them ? "they" : "I"} moved ${cmp} ${c.n} ${plural(c.n ?? 0, "tile")} in a straight line this turn`;
    case "setPieces":
      return `I wear ${cmp} ${c.n} ${plural(c.n ?? 0, "piece")} of the ${c.text ? `"${c.text}"` : "(unnamed)"} set`;
  }
}

/** One choice of "Let them choose" in words, for the buttons on the player's phone. */
export function describeChoice(c: Choice, library: Record<string, EffectDef>): string {
  const text = c.actions.map((x) => actionText(x, library)).join(", ");
  return text ? capital(text) : "Nothing happens";
}

function actionText(a: Action, library: Record<string, EffectDef>, stats?: Record<string, string>): string {
  const who = whoText(a.target);
  const amount = (unit: string) => amountText(a.amount, unit, stats, library);
  const name = nameOf(library, a.effectId);
  const pct = (unit: string) => (a.percent ? `${amountText(a.amount, "", stats, library)}% ${unit}` : amount(unit));
  switch (a.kind) {
    case "damage":
      return `${who} take ${amount("damage")}`;
    case "staggerDamage":
      return `${who} take ${amount("Stagger damage")}`;
    case "heal":
      return `${who} recover ${amount("Health")}`;
    case "recoverStagger":
      return `${who} recover ${amount("Stagger Resist")}`;
    case "gainLight":
      return `${who} gain ${amount("Light")}`;
    case "loseLight":
      return `${who} lose ${amount("Light")}`;
    case "gainSanity":
      return `${who} gain ${amount("Sanity")}`;
    case "loseSanity":
      return `${who} lose ${amount("Sanity")}`;
    case "give":
      return `${who} gain ${amount(name)}${a.later ? " next round" : ""}`;
    case "take":
      return `${who} lose ${amount(name)}`;
    case "clear":
      return `${who} lose all ${name}`;
    case "activate":
      return `${name} on ${whomText(a.target)} goes off now`;
    case "gainMovement":
      return `${who} gain ${amount("Movement")} this turn`;
    case "loseMovement":
      return `${who} lose ${amount("Movement")} this turn`;
    case "push":
      return `${who} get pushed back ${amount("tiles")}`;
    case "pull":
      return `${who} get pulled ${amount("tiles")} closer`;
    case "addPower":
      return `the die gets +${amount("Power")}`;
    case "lowerPower":
      return `the die gets −${amount("Power")}`;
    case "raiseMax":
      return `the die's Max goes up by ${amount("")}`;
    case "lowerMax":
      return `the die's Max goes down by ${amount("")}`;
    case "advantage":
      return "the die is rolled with advantage";
    case "disadvantage":
      return "the die is rolled with disadvantage";
    case "extraDamage":
      return `deal ${pct("extra damage")}`;
    case "increaseDamage":
      return `I take ${pct("more damage")}`;
    case "reduceDamage":
      return `I take ${pct("less damage")}`;
    case "shield":
      return `this blocks up to ${amount("damage")}, losing a stack for each point blocked`;
    case "gainStacks":
      return `this gains ${amount("")}${a.amount.kind === "number" ? ` ${plural(a.amount.n ?? 0, "stack")}` : ""}`;
    case "loseStacks":
      return `this loses ${amount("")}${a.amount.kind === "number" ? ` ${plural(a.amount.n ?? 0, "stack")}` : ""}`;
    case "draw":
      return `I draw ${amountText(a.amount, "", stats, library)}${a.amount.kind === "number" ? ` ${plural(a.amount.n ?? 0, "Page")}` : " Pages"}`;
    case "healthDamage":
      return `deal ${pct("more Health damage")}`;
    case "lessHealthDamage":
      return `deal ${pct("less Health damage")}`;
    case "staggerHit":
      return `deal ${pct("more Stagger damage")}`;
    case "lessStaggerHit":
      return `deal ${pct("less Stagger damage")}`;
    case "speedDice":
      return `I get ${amountText(a.amount, "more", stats, library)} Speed ${a.amount.kind === "number" && a.amount.n === 1 ? "Die" : "Dice"}`;
    case "loseSpeedDice":
      return `I get ${amountText(a.amount, "fewer", stats, library)} Speed ${a.amount.kind === "number" && a.amount.n === 1 ? "Die" : "Dice"}`;
    case "raiseMin":
      return `the die's Min goes up by ${amount("")}`;
    case "lowerMin":
      return `the die's Min goes down by ${amount("")}`;
    case "ignorePower":
      return `${a.whose === "both" ? "both dice in the Clash ignore" : a.whose === "them" ? "the die it clashes with ignores" : "the die ignores"} ${a.ignore === "gains" ? "anything that raises" : a.ignore === "losses" ? "anything that lowers" : "changes to"} ${a.whose === "both" ? "their" : "its"} Power, Min and Max`;
    case "lessStaggerTaken":
      return `I take ${pct("less Stagger damage")}`;
    case "moreStaggerTaken":
      return `I take ${pct("more Stagger damage")}`;
    case "skipTurn": {
      const whose = !a.target || a.target.who === "me" ? "my" : "their";
      const turns = a.turns ?? 1;
      const next = turns > 1 ? `next ${turns} turns` : "next turn";
      if (a.now) return `${who} skip ${whose} current (or next) turn${turns > 1 ? ` and the ${turns === 2 ? "one" : turns - 1} after it` : ""}`;
      return `${who} skip ${whose} ${next}`;
    }
    case "rollMax":
      return "the die rolls its Max";
    case "rerollMin":
      return "the die is rolled again (once) if it rolls its Min";
    case "drawTo":
      return `I draw until I have ${amountText(a.amount, "", stats, library)} Pages in my hand`;
    case "discard":
      return `${who} discard ${amountText(a.amount, "", stats, library)} random ${a.amount.kind === "number" && a.amount.n === 1 ? "Page" : "Pages"}`;
    case "addPage": {
      const names = (a.text ?? "").split(",").map((x) => x.trim()).filter(Boolean);
      const what = names.length > 1 ? `one of ${joinOr(names.map((x) => `"${x}"`))} (at random)` : `"${names[0] ?? "a Page"}"`;
      return `I add ${amountText(a.amount, "", stats, library)} ${a.amount.kind === "number" && a.amount.n === 1 ? "copy" : "copies"} of ${what} to my hand`;
    }
    case "costDown":
      return `a random Page in my hand costs ${amount("less")} this round`;
    case "counterDie":
      return `${who} gain a Counter ${capital(a.dieKind ?? "block")} die (${amountText(a.amount, "", stats, library).replace(/^(\d+)$/, "1d$1")}${(a.base ?? 0) >= 0 ? "+" : ""}${a.base ?? 0})`;
    case "giveRandom":
      return `${who} gain ${amount(`of ${joinOr((a.effectIds ?? []).map((id) => nameOf(library, id)))}`)} (one at random)${a.later ? " next round" : ""}`;
    case "cancelNext":
      return `${who} lose next round's stacks of ${joinOr((a.effectIds ?? []).map((id) => nameOf(library, id)))} (one at random)`;
    case "pagePower":
    case "pageLowerPower":
    case "pageRaiseMax":
    case "pageLowerMax":
    case "pageRaiseMin":
    case "pageLowerMin": {
      const sign = a.kind === "pageLowerPower" ? "−" : "+";
      const count = a.countBy ? 0 : (a.count ?? 1);
      const pick = a.pick ?? "random";
      const by = a.countBy && amountText(a.countBy, "", stats, library);
      const dice =
        pick === "random" && by
          ? `random dice (${/^\d/.test(by) ? by : `equal to ${by}`})`
          : pick === "random"
            ? count === 1
              ? "a random die"
              : `${count} random dice`
            : pick === "all"
              ? "every die"
              : pick === "nth"
                ? `the ${ordinal(a.count ?? 1)} die`
                : pick === "others"
                  ? "every other die"
                  : DICE_PICKS.find((d) => d.value === pick)!.label;
      const one = pick !== "offensive" && pick !== "defensive" && (pick !== "random" || count === 1);
      if (a.kind === "pageRaiseMax") return `the Max of ${dice} on the Page goes up by ${amount("")}`;
      if (a.kind === "pageLowerMax") return `the Max of ${dice} on the Page goes down by ${amount("")}`;
      if (a.kind === "pageRaiseMin") return `the Min of ${dice} on the Page goes up by ${amount("")}`;
      if (a.kind === "pageLowerMin") return `the Min of ${dice} on the Page goes down by ${amount("")}`;
      return `${dice} on the Page ${one ? "gets" : "get"} ${sign}${amount("Power")}`;
    }
    case "unpanic":
      return `${who} recover from Panic`;
    case "choose": {
      const list = (a.choices ?? []).map((c, i) => `${c.label} (${c.actions.map((x) => actionText(x, library, stats)).join(", ") || "nothing"})${i === (a.fallback ?? 0) ? " [if nobody picks]" : ""}`);
      return `I choose one: ${list.join("; or ")}`;
    }
    case "resist": {
      const type = a.dmgType === "die" ? "the die's damage type" : a.dmgType === "random" ? "a random damage type" : capital(a.dmgType ?? "slash");
      const which = a.which === "health" ? "" : a.which === "stagger" ? "Stagger " : "and Stagger ";
      return `${possessive(a.target)} ${which === "and Stagger " ? "" : which}Resistance${which === "and Stagger " ? "s" : ""} to ${type} ${which === "and Stagger " ? "become" : "becomes"} ${resistName(a.level)} ${a.until === "combat" ? "for the rest of combat" : a.until === "nextRound" ? "until the end of next round" : "until the end of the round"}`;
    }
  }
}

/** An Always Resistance: "my Resistance to Slash is Resistant" (it holds while I have it). */
function standingResistText(a: Action, stats?: Record<string, string>, library?: Record<string, EffectDef>): string {
  const by = a.countBy && !(a.countBy.kind === "number" && (a.countBy.n ?? 1) === 1) ? amountText(a.countBy, "", stats, library) : "";
  const per = /^(\d+) (per .+)$/.exec(by);
  const random = !by
    ? "a random damage type"
    : per
      ? `${per[1]} random damage ${per[1] === "1" ? "type" : "types"} ${per[2]}`
      : /^\d+$/.test(by)
        ? `${by} random damage types`
        : `random damage types (as many as ${by})`;
  const type = a.dmgType === "slash" || a.dmgType === "pierce" || a.dmgType === "blunt" ? capital(a.dmgType) : a.dmgType === "random" ? `${random} (picked once a combat)` : "every damage type";
  const which = a.which === "health" ? "Resistance" : a.which === "stagger" ? "Stagger Resistance" : "Resistance and Stagger Resistance";
  return `my ${which} to ${type} ${a.which === "both" || !a.which ? "are" : "is"} ${resistName(a.level)}`;
}

const joinOr = (parts: string[]) => (parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} or ${parts[parts.length - 1]}`);
const possessive = (t: Target | undefined) => (t?.who === "them" ? "their" : t?.who === "me" || !t ? "my" : `${whoText(t)}'s`);

const joinAnd = (parts: string[]) => (parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A rule's When as words, naming its Effect when it has one: "When I set off their Rupture". */
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;

function nearText(near: Near, effect: string): string {
  const of = near.of === "ally" ? "one of my allies" : near.of === "enemy" ? "one of my enemies" : "me";
  const what =
    near.event === "effect" && effect ? `has their ${effect} trigger` : near.event === "gains" && effect ? `gains ${effect}` : NEAR_EVENTS.find((e) => e.value === near.event)?.label ?? near.event;
  return `When someone within ${near.range} ${plural(near.range, "tile")} of ${of} ${what}`;
}

export function whenText(rule: Pick<Rule, "when" | "effectId" | "limit" | "every" | "near">, library: Record<string, EffectDef> = PRESET_EFFECTS, kind: EffectKind = "status"): string {
  const die = kind === "die";
  const x = rule.effectId ? nameOf(library, rule.effectId) : "";
  let text = whenOptions(kind).find((o) => o.value === rule.when)?.label ?? WHEN_OPTIONS.find((o) => o.value === rule.when)?.label ?? rule.when;
  if (rule.when === "nearby") text = nearText(rule.near ?? blankNear(), x);
  if (x && rule.when === "effectFires") text = die ? `When this die sets off my ${x}` : `When my ${x} triggers`;
  if (x && rule.when === "effectFiresOnThem") text = die ? `When this die sets off their ${x}` : `When I set off their ${x}`;
  if (x && rule.when === "gained") text = `When I gain ${x}`;
  if (x && rule.when === "gave") text = die ? `When this die gives someone ${x}` : `When I give someone ${x}`;
  if (x && rule.when === "lost") text = `When I lose ${x}`;
  if (rule.every && rule.every > 1) text += ` (every ${ordinal(rule.every)} time)`;
  if (rule.limit && rule.limit !== "always") text += ` (${LIMIT_OPTIONS.find((o) => o.value === rule.limit)!.label})`;
  return text;
}

/** Checks split at each OR: a rule's checks pass when every check of any one group passes. */
export function checkGroups(checks: Check[]): Check[][] {
  const groups: Check[][] = [];
  for (const [i, c] of checks.entries()) {
    if (i === 0 || c.or) groups.push([c]);
    else groups[groups.length - 1].push(c);
  }
  return groups;
}

/** One rule as a sentence: "At the end of my turn, I take 1 damage per stack." */
export function describeRule(rule: Rule, library: Record<string, EffectDef> = PRESET_EFFECTS, stats?: Record<string, string>, kind: EffectKind = "status"): string {
  const groups = checkGroups(rule.checks).map((g) => joinAnd(g.map((c) => checkText(c, library))));
  const checks = groups.length ? `, ${groups.map((g) => `if ${g}`).join(", or ")}` : "";
  // An Always rule's Page actions happen once a turn: say so.
  const each = (a: Action) => (rule.when === "always" && ALWAYS_AT[a.kind] === "turnStart" ? " at the start of each of my turns" : "");
  const text = (a: Action) => (rule.when === "always" && a.kind === "resist" ? standingResistText(a, stats, library) : actionText(a, library, stats) + each(a));
  const actions = rule.actions.length ? joinAnd(rule.actions.map(text)) : "nothing happens";
  return `${whenText(rule, library, kind)}${checks}, ${actions}.${rule.stop ? " Then skip the rules below." : ""}`;
}

const DECAY_TEXT: Record<Decay, string> = {
  none: "",
  halfAtTurnEnd: "At the end of my turn, lose half the stacks (rounded down).",
  oneAtTurnEnd: "At the end of my turn, lose 1 stack.",
  allAtTurnEnd: "At the end of my turn, lose all the stacks.",
  halfAtRoundEnd: "At the end of the round, lose half the stacks (rounded down).",
  oneAtRoundEnd: "At the end of the round, lose 1 stack.",
  allAtRoundEnd: "At the end of the round, lose all the stacks.",
  allAfterTrigger: "Lose all the stacks after it triggers.",
  halfAfterTrigger: "Lose half the stacks after it triggers (rounded down).",
  oneAfterTrigger: "Lose 1 stack after it triggers.",
};

function reachText(def: EffectDef): string {
  const r = def.reach!;
  const type = r.type === "melee" ? "Melee " : r.type === "ranged" ? "Ranged " : "";
  const whose = def.kind === "passive" && def.slot === "weapon" ? "this Weapon's" : "my";
  const named = r.text ? ` with "${r.text}" in their name` : "";
  return `${capital(whose)} ${type}Pages${named} reach ${Math.abs(r.n)} ${plural(Math.abs(r.n), "tile")} ${r.n > 0 ? "farther" : "less far"}.`;
}

/** The effect's card text, written from its pieces. */
export function describeEffect(def: EffectDef, library: Record<string, EffectDef> = PRESET_EFFECTS, stats?: Record<string, string>): string {
  const lines = def.rules.map((r) => describeRule(r, library, stats, def.kind));
  if (def.kind === "status" && DECAY_TEXT[def.decay]) lines.push(DECAY_TEXT[def.decay]);
  if (def.maxStacks && def.maxStacks < MAX_STACKS) lines.push(`Up to ${def.maxStacks} ${plural(def.maxStacks, "stack")}.`);
  if (def.kind === "status" && def.holds) lines.push(`While this is on me, my ${nameOf(library, def.holds)} doesn't lose stacks on its own.`);
  if (def.kind === "status" && def.bySource) lines.push("Each character's stacks are kept apart.");
  if (def.cap?.effectId === CAP_SELF) lines.push(`No one can have more than ${def.cap.max} ${plural(def.cap.max, "stack")} of this, whatever gives them.`);
  else if (def.cap) lines.push(`${def.kind === "status" ? "While this is on me, I" : "I"} can have up to ${def.cap.max} ${nameOf(library, def.cap.effectId)}.`);
  if (def.reach?.n) lines.push(reachText(def));
  if (def.maxCopies) lines.push(`Up to ${def.maxCopies} ${plural(def.maxCopies, "copy", "copies")} of this work at once.`);
  if (def.note?.trim()) lines.push(def.note.trim());
  return lines.map(capital).join(" ");
}

/** Plain-English nudges for things that are allowed but probably not meant. */
export function effectWarnings(def: EffectDef): string[] {
  const out: string[] = [];
  const label = (w: When) => WHEN_OPTIONS.find((o) => o.value === w)!.label;
  if (!def.name.trim()) out.push("Give it a name.");
  if (def.rules.length === 0) {
    if (def.kind === "status" || def.kind === "die") out.push("It has no rules yet, so it won't do anything.");
    else if (!def.note?.trim() && !def.cap) out.push("Say what it does, or add a rule to automate it.");
  }
  for (const [i, r] of def.rules.entries()) {
    const n = def.rules.length > 1 ? `Rule ${i + 1}: ` : "";
    if (r.actions.length === 0) out.push(`${n}it doesn't do anything yet.`);
    for (const a of r.actions) {
      const opt = ACTION_OPTIONS.find((o) => o.value === a.kind)!;
      if (r.when === "always" && !actionFits(a.kind, "always", def.kind)) out.push(`${n}"${opt.label}" can't be always on${def.kind === "die" ? " for a die" : ""}; pick a When for it.`);
      else if (r.when === "always" && a.kind === "resist" && a.target && a.target.who !== "me") out.push(`${n}an Always Resistance is the holder's own; it changes only mine.`);
      else if (r.when !== "always" && opt.only && !opt.only.includes(r.when)) {
        out.push(`${n}"${opt.label}" only works with "${label(opt.only[0])}"${opt.only.length > 1 ? " and the like" : ""}.`);
      }
      if (a.target?.who === "them" && !HAS_OTHER[r.when]) out.push(`${n}there's no "they" ${label(r.when).toLowerCase()}; pick someone else.`);
      if (a.amount.kind === "dieRoll" && !HAS_DIE[r.when]) out.push(`${n}there's no die to roll again here.`);
      if (a.amount.kind === "event" && !HAS_EVENT.includes(r.when)) out.push(`${n}"That many" needs a When that comes with a number, like "When I'm about to take damage".`);
      if (isAlwaysOn(def.kind) && (a.amount.kind === "perStack" || a.amount.kind === "halfStacks" || (a.amount.kind === "rolls" && !a.amount.effectId))) {
        out.push(`${n}${EFFECT_KINDS.find((k) => k.value === def.kind)!.plural} don't have stacks; they count as 1.`);
      }
      if (a.kind === "shield" && def.kind !== "status") out.push(`${n}only a Status effect has stacks to block with.`);
      if ((a.kind === "push" || a.kind === "pull") && a.target?.who === "me") out.push(`${n}I can't push or pull myself; pick someone else.`);
    }
    for (const c of r.checks) {
      if (c.kind === "die" && !HAS_DIE[r.when]) out.push(`${n}there's no die to check here.`);
      if (c.kind === "damage" && !DAMAGE_WHENS.includes(r.when)) out.push(`${n}"The kind of damage" only works with "${label("takingDamage")}" or "${label("takingHit")}".`);
      if (c.whose === "them" && !HAS_OTHER[r.when]) out.push(`${n}there's no "they" to check ${label(r.when).toLowerCase()}.`);
      if (c.kind === "page" && !HAS_PAGE.includes(r.when)) out.push(`${n}there's no Page to check ${label(r.when).toLowerCase()}.`);
      if (c.kind === "lethal" && !DAMAGE_WHENS.includes(r.when)) out.push(`${n}"It would Knock me Out" only works with "${label("takingDamage")}" or "${label("takingHit")}".`);
      if (c.kind === "resist" && !HAS_DIE[r.when]) out.push(`${n}there's no die to check a Resistance against here.`);
      if ((c.kind === "side" || c.kind === "speed") && !HAS_OTHER[r.when] && (c.kind === "side" || c.whose === "them")) out.push(`${n}there's no "they" to check ${label(r.when).toLowerCase()}.`);
      if (c.kind === "oneSided" && !["hit", "wasHit", "takingHit"].includes(r.when)) out.push(`${n}"One-Sided or Clash" only works when a die hits.`);
      if (c.kind === "rolled" && !AFTER_ROLLS.includes(r.when)) out.push(`${n}"What the die rolled" only works with "${label("rolled")}" or "${label("rollMax")}".`);
    }
    for (const a of r.actions) {
      if (a.kind === "addPage" && !(a.text ?? "").trim()) out.push(`${n}name the Page to add.`);
      if ((a.kind === "giveRandom" || a.kind === "cancelNext") && (a.effectIds ?? []).length < (a.kind === "giveRandom" ? 2 : 1)) out.push(`${n}pick the Effects to choose from.`);
      if (isPageDiceAction(a.kind) && RELATIVE_DICE_PICKS.includes(a.pick ?? "random") && def.kind !== "die" && !HAS_DIE[r.when]) out.push(`${n}"${DICE_PICKS.find((d) => d.value === a.pick)!.label}" counts from a die, and there's no die here.`);
      if (a.kind === "resist" && a.dmgType === "die" && !HAS_DIE[r.when] && r.when !== "always") out.push(`${n}there's no die here; pick a damage type.`);
    }
    if (def.kind === "die" && !DIE_WHEN_OPTIONS.some((o) => o.value === r.when)) out.push(`${n}a Dice effect only runs when its die is rolled, hits or clashes.`);
  }
  if (def.kind === "status" && def.decay === "none" && !def.rules.some((r) => r.actions.some((a) => a.kind === "loseStacks"))) {
    out.push("It never loses stacks on its own. Is that on purpose?");
  }
  return out;
}

// ---- Running effects (the host calls these from shared/combat.ts) ----

/** One automated Effect on a character, as shared/types.ts stores it. */
export interface HeldEffect {
  id: string;
  defId?: string;
  name: string;
  count: number;
  description: string;
  /** Stacks that arrive at the start of the next round ("next round"). */
  pending?: number;
  /** Who gave them, for Effects that keep each character's stacks apart. */
  sourceId?: string;
}

/** A character's view of the table, as effects need it. Implemented by shared/combat.ts. */
export interface EffectHolder {
  id: string;
  name: string;
  /** Status Effects on the character: their library id and stacks. */
  effects?: HeldEffect[];
  /** Rules that fire once a round or once a combat: the round each last fired in. */
  effectUses?: Record<string, number>;
  /** Players' characters have no secrets in the log (shared/secrets.ts). */
  side?: Side;
}

/** Where damage comes from: an attack, or an Effect (and who that Effect belongs to). */
export interface DamageSource<T> {
  attack?: boolean;
  effectId?: string;
  by?: T;
}

/** What the rules can do to the table; shared/combat.ts provides it so the rules stay in one place. */
export interface EffectOps<T extends EffectHolder> {
  def(id: string): EffectDef | undefined;
  /** Library ids of the always-on Passive effects a character has. */
  passives(t: T): string[];
  stat(t: T, key: string): number;
  healthPercent(t: T): number;
  sanityOf(t: T): number;
  state(t: T, state: "staggered" | "panic"): boolean;
  /** The combat round (1 at the start). */
  round(): number;
  /** Characters within range on the same side (allies) or the other (enemies), never t itself. */
  near(t: T, range: number, enemies: boolean): T[];
  /** How many allies or enemies t has (never t), Knocked Out ones only if `down`, within range if given. */
  count(t: T, enemies: boolean, down: boolean, range?: number): number;
  out(t: T): boolean;
  damage(t: T, n: number, source: DamageSource<T>): void;
  staggerDamage(t: T, n: number, source: DamageSource<T>): void;
  heal(t: T, n: number): void;
  recoverStagger(t: T, n: number): void;
  light(t: T, n: number): void;
  sanity(t: T, n: number): void;
  draw(t: T, n: number): void;
  /** Movement Points for t's current turn (only while it's t's turn). */
  movement(t: T, n: number): void;
  /** Moves t straight away from `from` (negative: toward it), stopping at the map's edge or another character. */
  push(from: T, t: T, n: number): void;
  log(line: string): void;
  /**
   * An Effect of t's just went off (its rules fired), so screens can play its VFX: a status Effect, or a
   * Dice effect (with `die`, naming who it went off against, if anyone).
   */
  proc?(t: T, defId: string, die?: { other?: T }): void;
  /** Speed this round (0 out of combat). */
  speed(t: T): number;
  resource(t: T, key: "light" | "hp" | "maxHp" | "stagger" | "maxStagger" | "sanity" | "maxSanity"): number;
  /** Tiles t moved in a straight line this turn: from where their last turn started to where they are. */
  moved?(t: T): number;
  /** How many different Pages t has: in their Combat Deck, or in every deck. */
  uniquePages?(t: T, all: boolean): number;
  /** Tiles between two characters, measured like movement. */
  distance?(a: T, b: T): number;
  /** t is out of Panic (Sanity back to 0). */
  unpanic?(t: T): void;
  /** Something happened to t that "When something happens near…" rules listen for. */
  nearby?(event: NearEvent, t: T, ev?: TriggerEvent): void;
  /** Pages in hand, and Pages used (slotted) this round. */
  hand(t: T): number;
  used(t: T): number;
  /** Discards up to n random Pages from the hand; returns how many. */
  discard(t: T, n: number): number;
  /** Adds n copies of one of t's own Pages, picked at random from those whose name matches one of names. */
  addPage(t: T, names: string[], n: number): void;
  /** A random Page in t's hand costing 1 or more costs n less until the end of the round. */
  costDown(t: T, n: number): void;
  counterDie(t: T, die: Dice): void;
  /** t's damage (or Stagger) multiplier against a damage type, and changing it for a while. */
  resist(t: T, kind: DiceKind, stagger: boolean): number;
  setResist(t: T, kind: "slash" | "pierce" | "blunt", value: number, which: "health" | "stagger" | "both", until: "round" | "nextRound" | "combat"): void;
  /** Speed Dice for the rest of combat (outside "When I roll Speed"). */
  speedDice(t: T, n: number): void;
  /** Whether b is on the other side from a. */
  enemies(a: T, b: T): boolean;
  /** t's next turn is skipped: no Combat Actions (this turn, if it's t's turn start). */
  skipTurn?(t: T, turns?: number, now?: boolean): void;
  /** Proficiency ranks: a Proficiency's rank on t (missing: 1), which its rules count as stacks. */
  rankOf?(t: T, defId: string): number;
  /** Worn pieces of a set (Weapons, Armor and the Trinket in the Trinket Slot), by the set's name. */
  setPieces?(t: T, name: string): number;
  /**
   * "Let them choose": asks t's player (or the GM) to pick one of the choices later. Returns false when
   * nobody can be asked (out of combat), so the fallback choice happens now.
   */
  ask?(t: T, q: { defId: string; name: string; stacks: number; other?: T; choices: Choice[]; fallback: number }): boolean;
}

/** What a trigger hands back: Power and damage to add, damage to take off, the die's Max, and advantage (+) or disadvantage (−). */
export interface TriggerResult {
  power: number;
  damage: number;
  reduce: number;
  max: number;
  advantage: number;
  /** Speed Dice to add (or take away). */
  dice: number;
  /** The die's Min goes up by this much; rolls its Max; is rolled again on its Min. */
  min: number;
  rollMax: boolean;
  rerollMin: boolean;
  /** Damage in percent (both), and Health-only or Stagger-only damage in points and in percent. */
  pct: number;
  health: number;
  healthPct: number;
  stagger: number;
  staggerPct: number;
  /** On Use: Power for dice of the Page being used, by die id, for when they roll. */
  pageDice: Record<string, number>;
  /** On Use: how much higher (or lower) the Max of dice of the Page being used goes, by die id. */
  pageMax: Record<string, number>;
  /** On Use: how much higher (or lower) the Min of dice of the Page being used goes, by die id. */
  pageMin: Record<string, number>;
  /**
   * How much of power, max and min came from lowering them (as a positive number), so a die that
   * ignores only gains or only losses can tell them apart: the gains are power + powerDown.
   */
  powerDown: number;
  maxDown: number;
  minDown: number;
  /** The die ignores changes to its Power, Min and Max: IGNORE_GAINS, IGNORE_LOSSES or both. */
  ignore: number;
  /** The same, for the die it clashes with ("on the die it clashes with"). */
  ignoreThem: number;
  /** "Take less (or more) Stagger damage": Stagger damage about to be taken, in points and in percent. */
  staggerTaken: number;
  staggerTakenPct: number;
  /**
   * What changed a die's Power or an attack's damage, by name, for the log's "Why?" breakdown
   * (shared/why.ts). Labels may carry secret markers (shared/secrets.ts), so players don't learn a
   * hidden Passive from it. Missing: nothing changed them.
   */
  why?: WhyPart[];
}

/** One effect's part in a "Why?" breakdown: its name and what it added (or took away). */
export interface WhyPart {
  label: string;
  power?: number;
  damage?: number;
}

/** TriggerResult.ignore: changes that raise the die, and changes that lower it. */
export const IGNORE_GAINS = 1;
export const IGNORE_LOSSES = 2;

/** One change to a die's Power, Min or Max, split into what raised it and what lowered it (both 0 or more). */
export interface DieChange {
  up: number;
  down: number;
}

/** A trigger's change to a die's Power, Min or Max. */
export const changeOf = (r: TriggerResult | undefined, what: "power" | "max" | "min"): DieChange => {
  if (!r) return { up: 0, down: 0 };
  const down = r[`${what}Down`];
  return { up: r[what] + down, down };
};

/** A plain number as a change: positive raises, negative lowers. */
export const changeBy = (n: number | undefined): DieChange => ({ up: Math.max(0, n ?? 0), down: Math.max(0, -(n ?? 0)) });

/**
 * Adds up changes to a die's Power, Min or Max, leaving out the ones it ignores ("Ignore changes to
 * the die's Power, Min and Max"). `ignored` says whether anything was left out, for the log.
 */
export function sumChanges(changes: DieChange[], ignore: number): { total: number; ignored: boolean } {
  const up = changes.reduce((n, c) => n + c.up, 0);
  const down = changes.reduce((n, c) => n + c.down, 0);
  const noUp = (ignore & IGNORE_GAINS) !== 0;
  const noDown = (ignore & IGNORE_LOSSES) !== 0;
  return { total: (noUp ? 0 : up) - (noDown ? 0 : down), ignored: (noUp && up > 0) || (noDown && down > 0) };
}

/** The number and details a trigger comes with: damage about to be taken, stacks given, the stacks an Effect fired with. */
export interface TriggerEvent {
  amount: number;
  effectId?: string;
  type?: "health" | "stagger";
  /** "attack", or the library id of the Effect dealing the damage. */
  source?: string;
}

export interface TriggerOptions<T> {
  /** "They": who I hit, who hit me, who I clash with, who gave me stacks… */
  other?: T;
  die?: Dice;
  /** Whether the die is the holder's own (only then do its Dice effects run). Default true. */
  dieIsMine?: boolean;
  event?: TriggerEvent;
  /** Only the character's Effects and Passives, or only the die's Dice effects. */
  only?: "character" | "die";
  /** The Page being used, and which of its owner's Pages this round it was (1: the first). */
  page?: Page;
  nth?: number;
  /** The die lands One-Sided (true) or in a Clash (false). */
  oneSided?: boolean;
  /** Dice effects on an item being used (a medkit): they run like Dice effects, with no die. */
  itemEffects?: string[];
  /** "When something happens near…": what happened to "they". */
  near?: NearEvent;
}

export const noResult = (): TriggerResult => ({
  power: 0,
  damage: 0,
  reduce: 0,
  max: 0,
  advantage: 0,
  dice: 0,
  min: 0,
  rollMax: false,
  rerollMin: false,
  pct: 0,
  health: 0,
  healthPct: 0,
  stagger: 0,
  staggerPct: 0,
  pageDice: {},
  pageMax: {},
  pageMin: {},
  powerDown: 0,
  maxDown: 0,
  minDown: 0,
  ignore: 0,
  ignoreThem: 0,
  staggerTaken: 0,
  staggerTakenPct: 0,
});

/** Applies a percent change: 50 is half again, −30 is 30% less. Never below 0. */
export const withPct = (n: number, pct: number) => (pct ? Math.max(0, Math.floor((n * (100 + pct)) / 100)) : n);

let depth = 0;
/** Effect triggers in progress (who, what, which Effect), so "when I give Burn, give 1 more Burn" can't feed itself. */
const busy = new Set<string>();

const keep = (e: HeldEffect) => !e.defId || e.count > 0 || (e.pending ?? 0) > 0;
const stacksOf = (t: EffectHolder | undefined, defId: string | undefined, from?: string) =>
  (t?.effects ?? []).filter((e) => e.defId === defId && (from === undefined || e.sourceId === from)).reduce((n, e) => n + e.count, 0);

/**
 * Adds stacks of an Effect to a character (a new entry if they don't have it). `later` holds them
 * until the start of the next round. Negative stacks take stacks away; an Effect at 0 comes off.
 */
export function giveEffect<T extends EffectHolder>(ops: EffectOps<T>, t: T, defId: string, stacks: number, opts: { later?: boolean; sourceId?: string } = {}) {
  const def = ops.def(defId);
  if (!def || stacks === 0) return;
  const list = (t.effects ??= []);
  if (stacks < 0) {
    let left = -stacks;
    for (const e of list.filter((x) => x.defId === defId)) {
      const off = Math.min(left, e.count);
      e.count -= off;
      left -= off;
    }
  } else {
    const max = maxStacksFor(ops, t, defId, def);
    const sourceId = def.bySource ? opts.sourceId : undefined;
    let have = list.find((e) => e.defId === defId && (!def.bySource || e.sourceId === sourceId));
    if (!have) {
      have = { id: newId(), defId, name: def.name, count: 0, description: describeEffect(def) };
      if (sourceId) have.sourceId = sourceId;
      list.push(have);
    }
    if (opts.later) have.pending = Math.min(max, (have.pending ?? 0) + stacks);
    else have.count = Math.min(max, have.count + stacks);
  }
  t.effects = list.filter(keep);
}

/** The most stacks of an Effect a character can have: the Effect's own limit, unless one of their Passives changes it. */
function maxStacksFor<T extends EffectHolder>(ops: EffectOps<T>, t: T, defId: string, def: EffectDef): number {
  // A Passive or Proficiency's limit, or one from a status Effect on them ("while Bound, at most 3 Haste").
  const statuses = (t.effects ?? []).filter((e) => e.count > 0 && e.defId && e.defId !== defId).map((e) => e.defId!);
  const caps = [...ops.passives(t), ...statuses]
    .map((id) => ops.def(id)?.cap)
    .filter((c): c is NonNullable<EffectDef["cap"]> => !!c && c.effectId === defId)
    .map((c) => c.max);
  const most = caps.length ? Math.max(...caps) : (def.maxStacks ?? MAX_STACKS);
  // A status's limit on itself is a hard one: nothing raises it.
  return def.cap?.effectId === CAP_SELF ? Math.min(def.cap.max, most) : most;
}

/** Every stack of an Effect comes off (next round's too). */
function clearEffect<T extends EffectHolder>(t: T, defId: string) {
  if (t.effects) t.effects = t.effects.filter((e) => e.defId !== defId);
}

interface Source {
  defId: string;
  entry?: HeldEffect;
  kinds: EffectKind[];
}

/** Whether a status Effect is kept from losing stacks on its own (Renewed Blaze on Burn). */
function held<T extends EffectHolder>(ops: EffectOps<T>, holder: T, defId: string) {
  return (holder.effects ?? []).some((e) => e.count > 0 && e.defId && ops.def(e.defId)?.holds === defId);
}

/** A character's Passives and Proficiencies, leaving out copies past a Passive's "at most N copies work". */
export function workingPassives<T extends EffectHolder>(ops: EffectOps<T>, holder: T): string[] {
  const seen = new Map<string, number>();
  return ops.passives(holder).filter((defId) => {
    const n = (seen.get(defId) ?? 0) + 1;
    seen.set(defId, n);
    const cap = ops.def(defId)?.maxCopies;
    return !cap || n <= cap;
  });
}

/**
 * "When something happens near…": runs those rules for everyone (but t) in `everyone`. A rule
 * that sets off the same thing near the same character again doesn't run a second time.
 */
export function runNearby<T extends EffectHolder>(ops: EffectOps<T>, event: NearEvent, t: T, everyone: T[], ev?: TriggerEvent) {
  const key = `near:${event}:${t.id}`;
  if (busy.has(key)) return;
  busy.add(key);
  try {
    for (const holder of everyone) if (holder.id !== t.id) runTrigger(ops, "nearby", holder, { other: t, near: event, event: ev });
  } finally {
    busy.delete(key);
  }
}

/** Whether a "When something happens near…" rule hears this: the right thing, close enough. */
function hears<T extends EffectHolder>(ops: EffectOps<T>, near: Near, holder: T, opts: TriggerOptions<T>): boolean {
  const t = opts.other;
  if (!t || near.event !== opts.near || !ops.distance) return false;
  const close = (x: T) => x.id !== t.id && ops.distance!(x, t) <= near.range;
  if (near.of === "me") return close(holder);
  return ops.near(holder, 999, near.of === "enemy").some(close);
}

/**
 * Runs every rule listening for this moment on a character: their status Effects (with their
 * stacks), then their Passives, then the die's Dice effects. Returns any Power or damage changes.
 */
export function runTrigger<T extends EffectHolder>(ops: EffectOps<T>, when: When, holder: T, opts: TriggerOptions<T> = {}): TriggerResult {
  const result = noResult();
  if (depth >= MAX_DEPTH || ops.out(holder)) return result;
  depth++;
  try {
    const dieIsMine = opts.dieIsMine ?? true;
    const sources: Source[] = [];
    if (opts.only !== "die") {
      sources.push(...(holder.effects ?? []).filter((e) => e.defId).map((e) => ({ defId: e.defId!, entry: e, kinds: ["status" as EffectKind] })));
      sources.push(...workingPassives(ops, holder).map((defId) => ({ defId, kinds: ["passive", "proficiency"] as EffectKind[] })));
    }
    // Dice effects run for the die they're slotted on, when it's the holder's own die.
    if (opts.only !== "character" && dieIsMine) sources.push(...(opts.die?.effectIds ?? []).map((defId) => ({ defId, kinds: ["die" as EffectKind] })));
    if (opts.only !== "character") sources.push(...(opts.itemEffects ?? []).map((defId) => ({ defId, kinds: ["die" as EffectKind] })));
    // "Always" rules join the moments their actions work at (Speed for Speed Dice, a roll for Power…).
    const always = ALWAYS_WHENS.includes(when);
    for (const src of sources) fire(ops, holder, src, (r) => r.when === when || (always && r.when === "always"), opts, result, when);
    if (holder.effects) holder.effects = holder.effects.filter(keep);
  } finally {
    depth--;
  }
  return result;
}

let readingResistance = false;

/** Every order of the three damage types; the first three start with Slash, Pierce and Blunt. */
const RESIST_ORDERS: DiceKind[][] = [
  ["slash", "pierce", "blunt"],
  ["pierce", "blunt", "slash"],
  ["blunt", "slash", "pierce"],
  ["slash", "blunt", "pierce"],
  ["pierce", "slash", "blunt"],
  ["blunt", "pierce", "slash"],
];

/**
 * The holder's Resistance to a damage type from "Always" rules ("While I have this, I'm Resistant to
 * Slash"), or undefined when none says. Statuses come before Passives and Proficiencies, and the
 * first that says wins. A rule's checks count ("…while I have 5+ Charge"); checks about a die or
 * "they" fail, as there are none here. Timed changes ("Change a Resistance … this round") still win
 * over this: the host reads them first.
 */
export function alwaysResistance<T extends EffectHolder>(ops: EffectOps<T>, holder: T, kind: DiceKind, stagger: boolean): number | undefined {
  // A check that reads a Resistance would come back here.
  if (readingResistance) return undefined;
  readingResistance = true;
  try {
    const sources: Source[] = [
      ...(holder.effects ?? []).filter((e) => e.defId && e.count > 0).map((e) => ({ defId: e.defId!, entry: e, kinds: ["status" as EffectKind] })),
      ...workingPassives(ops, holder).map((defId) => ({ defId, kinds: ["passive", "proficiency"] as EffectKind[] })),
    ];
    for (const src of sources) {
      const def = ops.def(src.defId);
      if (!def || !src.kinds.includes(def.kind)) continue;
      for (const rule of def.rules) {
        if (rule.when !== "always") continue;
        const stacks = src.entry ? src.entry.count : (ops.rankOf?.(holder, src.defId) ?? 1);
        const scope: Scope<T> = { ops, holder, dieIsMine: true, stacks, entry: src.entry, def, defId: src.defId, when: "always" };
        // Random types: an order of the three is picked once a combat for each holder and kept (beside the
        // rule's limits, cleared when combat ends); the first N in it count, N from "how many" (1 per stack…).
        const randomKinds = (a: Action) => {
          const key = `${src.defId}:${rule.id}~resist`;
          const uses = (holder.effectUses ??= {});
          if (!(key in uses)) uses[key] = rollDie(RESIST_ORDERS.length) - 1;
          const n = Math.max(0, Math.min(OFFENSIVE.length, a.countBy ? amountOf(a.countBy, scope) : 1));
          return (RESIST_ORDERS[uses[key]] ?? RESIST_ORDERS[0]).slice(0, n);
        };
        const fits = rule.actions.find(
          (a) =>
            a.kind === "resist" &&
            (!a.target || a.target.who === "me") &&
            (a.which ?? "both") !== (stagger ? "health" : "stagger") &&
            (a.dmgType === kind || a.dmgType === "die" || !a.dmgType || (a.dmgType === "random" && randomKinds(a).includes(kind))),
        );
        if (!fits) continue;
        if (rule.checks.length && !checkGroups(rule.checks).some((g) => g.every((c) => passes(c, scope)))) continue;
        return (fits.level ?? 100) / 100;
      }
    }
    return undefined;
  } finally {
    readingResistance = false;
  }
}

/** Runs one source's matching rules. A status Effect that fires tells its holder and whoever set it off. */
function fire<T extends EffectHolder>(ops: EffectOps<T>, holder: T, src: Source, pick: (r: Rule) => boolean, opts: TriggerOptions<T>, result: TriggerResult, now?: When) {
  const def = ops.def(src.defId);
  const entry = src.entry;
  if (!def || !src.kinds.includes(def.kind) || (entry && entry.count <= 0)) return;
  const rules = def.rules.filter(pick);
  if (!rules.length) return;
  const dieIsMine = opts.dieIsMine ?? true;
  let firedWith = 0;
  for (const rule of rules) {
    // An "Always" rule runs only its actions that work at this moment, and never runs out (no limits).
    const always = rule.when === "always";
    const actions = always ? rule.actions.filter((a) => ALWAYS_AT[a.kind] === now) : rule.actions;
    if (always && !actions.length) continue;
    if (rule.when === "nearby" && !hears(ops, rule.near ?? blankNear(), holder, opts)) continue;
    if (rule.effectId && rule.effectId !== opts.event?.effectId) continue;
    const base = `${src.defId}:${rule.id}`;
    const key = rule.limit === "roundTarget" ? `${base}@${opts.other?.id ?? ""}` : base;
    const used = holder.effectUses?.[key];
    const limit = always ? undefined : rule.limit;
    if ((limit === "round" || limit === "roundTarget") && used === ops.round()) continue;
    if (limit === "combat" && used !== undefined) continue;
    if (entry && entry.count <= 0) break;
    const stacks = entry ? entry.count : (ops.rankOf?.(holder, src.defId) ?? 1);
    const scope: Scope<T> = {
      ops,
      holder,
      other: opts.other,
      die: opts.die,
      dieIsMine,
      stacks,
      event: opts.event,
      entry,
      def,
      defId: src.defId,
      page: opts.page,
      nth: opts.nth,
      oneSided: opts.oneSided,
      when: always && now ? now : rule.when,
    };
    if (rule.checks.length && !checkGroups(rule.checks).some((g) => g.every((c) => passes(c, scope)))) continue;
    // "Every 3rd time": count the times it would have fired, and fire on every Nth.
    if (!always && rule.every && rule.every > 1) {
      const uses = (holder.effectUses ??= {});
      const count = (uses[`${base}#`] ?? 0) + 1;
      uses[`${base}#`] = count;
      if (count % rule.every !== 0) continue;
    }
    if (limit && limit !== "always") (holder.effectUses ??= {})[key] = ops.round();
    firedWith ||= stacks;
    ops.log(secretOf(holder, def, `  ${holder.name}'s ${def.name}${entry ? ` ${stacks}` : ""} triggers.`));
    const before = { power: result.power, damage: result.damage - result.reduce };
    for (const action of actions) act(action, scope, result);
    // For the log's "Why?" breakdown: what this rule did to a die's Power or an attack's damage.
    const power = result.power - before.power;
    const damage = result.damage - result.reduce - before.damage;
    if (power || damage) (result.why ??= []).push({ label: secretOf(holder, def, `${def.name}${entry ? ` ${stacks}` : ""}`), ...(power ? { power } : {}), ...(damage ? { damage } : {}) });
    if (rule.stop) break;
  }
  // A Dice effect has no stacks to lose: it only tells screens, for any VFX that plays on it.
  if (firedWith && def.kind === "die") ops.proc?.(holder, src.defId, { other: opts.other });
  // A Passive or Proficiency has no stacks either: it tells screens too, for a VFX linked to it ("When it goes off").
  if (firedWith && !entry && (def.kind === "passive" || def.kind === "proficiency")) ops.proc?.(holder, src.defId);
  if (!firedWith || !entry) return;
  ops.proc?.(holder, src.defId);
  if (!held(ops, holder, src.defId)) {
    if (def.decay === "allAfterTrigger") entry.count = 0;
    else if (def.decay === "halfAfterTrigger") entry.count = Math.floor(entry.count / 2);
    else if (def.decay === "oneAfterTrigger") entry.count = Math.max(0, entry.count - 1);
  }
  // A Critical Hit, a Burst: rules can listen for this Effect going off, on either side.
  const event: TriggerEvent = { amount: firedWith, effectId: src.defId };
  announce(ops, "effectFires", holder, { other: opts.other, die: opts.die, dieIsMine, event });
  ops.nearby?.("effect", holder, event);
  if (opts.other) announce(ops, "effectFiresOnThem", opts.other, { other: holder, die: opts.die, dieIsMine: !dieIsMine, event });
}

/** A log line about a rule firing: a status Effect's belongs with Effects, a Passive's or Proficiency's with gear. Dice effects are on Pages being played. */
function secretOf(holder: EffectHolder, def: EffectDef, line: string): string {
  if (def.kind === "die") return line;
  return secret(holder, def.kind === "status" ? "effects" : "gear", line);
}

/** Runs an Effect-about trigger, unless that same trigger is already running (it would only feed itself). */
function announce<T extends EffectHolder>(ops: EffectOps<T>, when: When, holder: T, opts: TriggerOptions<T>) {
  const key = `${when}:${holder.id}:${opts.event?.effectId}`;
  if (busy.has(key)) return;
  busy.add(key);
  try {
    runTrigger(ops, when, holder, opts);
  } finally {
    busy.delete(key);
  }
}

/**
 * Runs the actions of the choice someone picked for "Let them choose" (shared/choices.ts), on the
 * character who has the Effect, with the stacks it had when it asked.
 */
export function runChoice<T extends EffectHolder>(ops: EffectOps<T>, holder: T, other: T | undefined, defId: string, actions: Action[], stacks: number) {
  const def = ops.def(defId);
  if (!def) return;
  const scope: Scope<T> = { ops, holder, other, dieIsMine: true, stacks, def, defId, entry: holder.effects?.find((e) => e.defId === defId) };
  const result = noResult();
  for (const a of actions) if (CHOICE_ACTIONS.includes(a.kind)) act(a, scope, result);
}

/** The rules an Effect runs on its own clock, which "Set off an Effect now" runs early. */
const TIMED: When[] = ["turnStart", "turnEnd", "roundStart", "roundEnd", "use"];

/** Sets off an Effect on a character right now (Detonate), then it loses stacks as if its time had come. */
function activate<T extends EffectHolder>(ops: EffectOps<T>, t: T, defId: string, by: T) {
  const def = ops.def(defId);
  const entries = (t.effects ?? []).filter((e) => e.defId === defId && e.count > 0);
  if (!def || !entries.length) return;
  ops.log(secret(t, "effects", `  ${t.name}'s ${def.name} goes off.`));
  for (const entry of entries) {
    fire(ops, t, { defId, entry, kinds: ["status"] }, (r) => TIMED.includes(r.when), { other: by === t ? undefined : by }, noResult());
    if (!held(ops, t, defId)) entry.count = decayed(def.decay, entry.count, def.decay.endsWith("TurnEnd") ? "turn" : "round");
  }
  t.effects = (t.effects ?? []).filter(keep);
}

function decayed(decay: Decay, count: number, at: "turn" | "round"): number {
  const suffix = at === "turn" ? "AtTurnEnd" : "AtRoundEnd";
  if (decay === `half${suffix}`) return Math.floor(count / 2);
  if (decay === `one${suffix}`) return Math.max(0, count - 1);
  if (decay === `all${suffix}`) return 0;
  return count;
}

/** End of the character's turn, or of the round: stacks that wear off then. */
export function decayAtEnd<T extends EffectHolder>(ops: EffectOps<T>, holder: T, at: "turn" | "round") {
  if (!holder.effects) return;
  for (const e of holder.effects) {
    const def = e.defId ? ops.def(e.defId) : undefined;
    if (!def || held(ops, holder, e.defId!)) continue;
    const before = e.count;
    e.count = decayed(def.decay, e.count, at);
    if (e.count !== before) ops.log(secret(holder, "effects", `  ${holder.name}'s ${def.name}: ${before} → ${e.count}.`));
  }
  holder.effects = holder.effects.filter(keep);
}

/** Start of a round: stacks given "next round" arrive. */
export function arriveAtRoundStart<T extends EffectHolder>(ops: EffectOps<T>, holder: T) {
  for (const e of holder.effects ?? []) {
    if (!e.pending) continue;
    const def = e.defId ? ops.def(e.defId) : undefined;
    e.count = Math.min(def ? maxStacksFor(ops, holder, e.defId!, def) : MAX_STACKS, e.count + e.pending);
    ops.log(secret(holder, "effects", `  ${holder.name} gains ${e.pending} ${e.name} (${e.count}).`));
    delete e.pending;
  }
}

interface Scope<T extends EffectHolder> {
  ops: EffectOps<T>;
  holder: T;
  other?: T;
  die?: Dice;
  dieIsMine: boolean;
  stacks: number;
  event?: TriggerEvent;
  /** The status Effect running (missing for Passives and Dice effects). */
  entry?: HeldEffect;
  def: EffectDef;
  defId: string;
  page?: Page;
  nth?: number;
  oneSided?: boolean;
  when?: When;
}

const whom = <T extends EffectHolder>(whose: Whose | undefined, s: Scope<T>) => (whose === "them" ? s.other : s.holder);

/** A gauge in percent: Health and Stagger Resist of their max (0 to 100), Sanity of its max (−100 to 100). */
function gaugePercent<T extends EffectHolder>(ops: EffectOps<T>, t: T, gauge: Gauge): number {
  if (gauge === "health") return ops.healthPercent(t);
  const max = ops.resource(t, gauge === "stagger" ? "maxStagger" : "maxSanity");
  return max ? (100 * ops.resource(t, gauge)) / max : 0;
}

function amountOf<T extends EffectHolder>(a: Amount, s: Scope<T>): number {
  let n: number;
  switch (a.kind) {
    case "number":
      n = a.n ?? 0;
      break;
    case "perStack":
      n = (a.n ?? 1) * s.stacks;
      break;
    case "halfStacks":
      n = Math.floor(s.stacks / 2);
      break;
    case "roll":
      n = rollDie(a.sides ?? 6);
      break;
    case "rolls": {
      const stacks = a.effectId ? stacksOf(whom(a.whose as Whose, s), a.effectId) : s.stacks;
      const per = Math.max(1, a.per ?? 1);
      const count = Math.min(50, a.round === "up" ? Math.ceil(stacks / per) : Math.floor(stacks / per));
      n = 0;
      for (let i = 0; i < count; i++) n += rollDie(a.sides ?? 10);
      break;
    }
    case "dieRoll":
      n = s.die ? rollDie(s.die.sides) + s.die.basePower : 0;
      break;
    case "stat":
      n = s.ops.stat(s.holder, a.stat ?? "");
      break;
    case "effectStacks": {
      const pool = a.whose === "allies" || a.whose === "enemies" ? s.ops.near(s.holder, 999, a.whose === "enemies") : [whom(a.whose as Whose, s)];
      n = (a.n ?? 1) * pool.reduce((sum, t) => sum + stacksOf(t, a.effectId), 0);
      break;
    }
    case "percent": {
      const who = whom(a.whose as Whose, s);
      const pct = who ? gaugePercent(s.ops, who, a.gauge ?? "health") : 0;
      n = a.lost ? 100 - pct : pct;
      break;
    }
    case "moved": {
      const who = whom(a.whose as Whose, s);
      n = who ? (s.ops.moved?.(who) ?? 0) : 0;
      break;
    }
    case "event":
      n = s.event?.amount ?? 0;
      break;
    case "healthLost":
      n = 100 - s.ops.healthPercent(s.holder);
      break;
    case "maxHealth":
      n = Math.floor((s.ops.resource(s.holder, "maxHp") * (a.n ?? 10)) / 100);
      break;
    case "maxStagger":
      n = Math.floor((s.ops.resource(s.holder, "maxStagger") * (a.n ?? 10)) / 100);
      break;
    case "speed": {
      const who = whom(a.whose as Whose, s);
      n = who ? s.ops.speed(who) : 0;
      break;
    }
    case "speedDiff":
      n = s.other ? s.ops.speed(s.holder) - s.ops.speed(s.other) : 0;
      break;
  }
  if (a.per && a.per > 1 && a.kind !== "rolls") n = a.round === "up" ? Math.ceil(n / a.per) : Math.floor(n / a.per);
  n += a.plus ?? 0;
  if (a.max) n = Math.min(a.max, n);
  return Math.max(0, Math.min(999, Math.floor(n)));
}

/**
 * Whether a list of checks holds for `holder` right now (with `other` as "them"), outside any rule:
 * the Enemy autopilot's tactics (shared/behavior.ts) use the effect builder's checks this way. Checks
 * about a die, a Page or an event have nothing to look at here, so they don't pass.
 */
export function checksHold<T extends EffectHolder>(ops: EffectOps<T>, holder: T, checks: Check[], other?: T): boolean {
  if (!checks.length) return true;
  const scope: Scope<T> = { ops, holder, other, dieIsMine: true, stacks: 0, def: { name: "", kind: "passive", decay: "none", rules: [] }, defId: "" };
  return checkGroups(checks).some((g) => g.every((c) => passes(c, scope)));
}

function passes<T extends EffectHolder>(c: Check, s: Scope<T>): boolean {
  const cmp = (x: number, y: number) => (c.cmp === "atLeast" ? x >= y : x <= y);
  const who = whom(c.whose, s);
  switch (c.kind) {
    case "roll": {
      const roll = rollDie(c.sides ?? 10);
      const target = amountOf(c.amount ?? blankAmount(), s);
      const ok = cmp(roll, target);
      s.ops.log(secretOf(s.holder, s.def, `  ${s.holder.name} rolls d${c.sides ?? 10}: ${roll} (needs ${c.cmp === "atLeast" ? "at least" : "at most"} ${target}) ${ok ? "✓" : "✗"}`));
      return ok;
    }
    case "stacks":
      return cmp(s.stacks, c.n ?? 0);
    case "effect":
      return !!who && cmp(stacksOf(who, c.effectId, c.mine ? s.holder.id : undefined), c.n ?? 0);
    case "health":
      return !!who && cmp(gaugePercent(s.ops, who, c.gauge ?? "health"), c.n ?? 50);
    case "sanity":
      return !!who && cmp(s.ops.sanityOf(who), c.n ?? 0);
    case "state":
      return !!who && s.ops.state(who, c.state ?? "staggered") === (c.is !== false);
    case "round":
      return cmp(s.ops.round(), c.n ?? 1);
    case "count":
      return cmp(s.ops.count(s.holder, c.side === "enemies", !!c.down, c.range), c.n ?? 0);
    case "damage": {
      const ev = s.event;
      if (!ev?.type) return false;
      if (c.damageType && c.damageType !== "any" && c.damageType !== ev.type) return false;
      if (c.source === "attack") return ev.source === "attack";
      if (c.source === "effect") return !!ev.source && ev.source !== "attack" && (!c.effectId || ev.source === c.effectId);
      return true;
    }
    case "die": {
      const k = s.die?.kind;
      if (!k) return false;
      if (c.dieKind === "offensive") return k === "slash" || k === "pierce" || k === "blunt";
      if (c.dieKind === "defensive") return k === "block" || k === "evade";
      return k === c.dieKind;
    }
    case "speed":
      return !!who && cmp(s.ops.speed(who), amountOf(c.amount ?? blankAmount(), s));
    case "hand":
      return cmp(s.ops.hand(s.holder), c.n ?? 0);
    case "used":
      return cmp(s.ops.used(s.holder), c.n ?? 0);
    case "light":
      return cmp(s.ops.resource(s.holder, "light"), c.n ?? 0);
    case "page":
      return pageIs(c, s);
    case "lethal": {
      const ev = s.event;
      return !!ev && ev.type !== "stagger" && ev.amount > 0 && ev.amount >= s.ops.resource(s.holder, "hp");
    }
    case "resist": {
      const k = s.die?.kind;
      if (!who || !k || !OFFENSIVE.includes(k)) return false;
      return cmp(Math.round(s.ops.resist(who, k, false) * 100), c.n ?? 100);
    }
    case "side":
      return !!s.other && s.ops.enemies(s.holder, s.other) === (c.side === "enemies");
    case "oneSided":
      return s.oneSided !== undefined && s.oneSided === (c.is !== false);
    case "rolled":
      return !!s.when && AFTER_ROLLS.includes(s.when) && !!s.event && cmp(s.event.amount, c.n ?? 0);
    case "unique":
      return cmp(s.ops.uniquePages?.(s.holder, !!c.all) ?? 0, c.n ?? 0);
    case "moved":
      return !!who && cmp(s.ops.moved?.(who) ?? 0, c.n ?? 0);
    case "setPieces":
      return !!c.text && cmp(s.ops.setPieces?.(s.holder, c.text) ?? 0, c.n ?? 0);
  }
}

const OFFENSIVE: DiceKind[] = ["slash", "pierce", "blunt"];

/** A "the Page" check, against the Page being used right now. */
function pageIs<T extends EffectHolder>(c: Check, s: Scope<T>): boolean {
  const page = s.page;
  if (!page) return false;
  const cmp = (x: number, y: number) => (c.cmp === "atLeast" ? x >= y : x <= y);
  const dice = page.dice.filter((d) => !d.counter);
  switch (c.pageIs) {
    case "melee":
      return page.type === "melee";
    case "ranged":
      return page.type === "ranged";
    case "mass":
      return page.type === "massSummation" || page.type === "massIndividual";
    case "first":
      return s.nth === 1;
    case "firstDie":
      return !!s.die && dice.find((d) => OFFENSIVE.includes(d.kind))?.id === s.die.id;
    case "cost":
      return cmp(page.cost, c.n ?? 0);
    case "dice":
      return cmp(dice.length, c.n ?? 0);
    case "kinds":
      return cmp(new Set(dice.map((d) => d.kind)).size, c.n ?? 0);
    case "named":
      return !!c.text?.trim() && page.name.toLowerCase().includes(c.text.trim().toLowerCase());
    case "gives": {
      const def = c.effectId ? s.ops.def(c.effectId) : undefined;
      if (!def) return false;
      const name = def.name.toLowerCase();
      const words = [page.effect, ...page.dice.map((d) => d.effect ?? "")].join(" ").toLowerCase();
      const gives = page.dice.some((d) =>
        (d.effectIds ?? []).some((id) => s.ops.def(id)?.rules.some((r) => r.actions.some((a) => a.effectId === c.effectId || a.effectIds?.includes(c.effectId!)))),
      );
      return gives || (!!name && words.includes(name));
    }
    default:
      return false;
  }
}

/** Shuffles a copy of a list (with the same dice as everything else, so tests can fix them). */
function shuffled<X>(list: X[]): X[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = rollDie(i + 1) - 1;
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function targets<T extends EffectHolder>(t: Target | undefined, s: Scope<T>): T[] {
  switch (t?.who) {
    case "them":
      return s.other && !s.ops.out(s.other) ? [s.other] : [];
    case "alliesNear":
      return s.ops.near(s.holder, t.range ?? 2, false);
    case "enemiesNear":
      return s.ops.near(s.holder, t.range ?? 2, true);
    case "randomAllies":
    case "randomEnemies":
      return shuffled(s.ops.near(s.holder, 999, t.who === "randomEnemies")).slice(0, t.count ?? 1);
    case "mostHurt": {
      const side = [s.holder, ...s.ops.near(s.holder, 999, false)];
      return [side.reduce((a, b) => (s.ops.healthPercent(b) < s.ops.healthPercent(a) ? b : a))];
    }
    default:
      return [s.holder];
  }
}

/** Raises (or, negative, lowers) a die's Power, Max or Min, keeping track of what lowered it. */
function change(result: TriggerResult, what: "power" | "max" | "min", d: number) {
  result[what] += d;
  if (d < 0) result[`${what}Down`] -= d;
}

function act<T extends EffectHolder>(a: Action, s: Scope<T>, result: TriggerResult) {
  const n = amountOf(a.amount, s);
  const { ops, entry, def } = s;
  const each = (fn: (t: T) => void) => targets(a.target, s).forEach(fn);
  const source: DamageSource<T> = { effectId: s.defId, by: s.holder };
  switch (a.kind) {
    case "damage":
      return each((t) => ops.damage(t, n, source));
    case "staggerDamage":
      return each((t) => ops.staggerDamage(t, n, source));
    case "heal":
      return each((t) => ops.heal(t, n));
    case "recoverStagger":
      return each((t) => ops.recoverStagger(t, n));
    case "gainLight":
      return each((t) => ops.light(t, n));
    case "loseLight":
      return each((t) => ops.light(t, -n));
    case "gainSanity":
      return each((t) => ops.sanity(t, n));
    case "loseSanity":
      return each((t) => ops.sanity(t, -n));
    case "give":
      return each((t) => {
        const given = a.effectId ? ops.def(a.effectId) : undefined;
        if (!given || n <= 0) return;
        giveEffect(ops, t, a.effectId!, n, { later: a.later, sourceId: s.holder.id });
        ops.log(secret(t, "effects", `  ${t.name} gains ${n} ${given.name}${a.later ? " next round" : ""}.`));
        const event: TriggerEvent = { amount: n, effectId: a.effectId };
        announce(ops, "gained", t, { other: t === s.holder ? undefined : s.holder, event });
        ops.nearby?.("gains", t, event);
        announce(ops, "gave", s.holder, { other: t === s.holder ? undefined : t, die: s.die, dieIsMine: s.dieIsMine, event });
      });
    case "take":
      return each((t) => {
        const had = stacksOf(t, a.effectId);
        if (!a.effectId || !had || n <= 0) return;
        giveEffect(ops, t, a.effectId, -n);
        ops.log(secret(t, "effects", `  ${t.name} loses ${Math.min(n, had)} ${ops.def(a.effectId)?.name ?? "stacks"}.`));
        announce(ops, "lost", t, { other: t === s.holder ? undefined : s.holder, event: { amount: Math.min(n, had), effectId: a.effectId } });
      });
    case "clear":
      return each((t) => {
        if (!a.effectId || !(t.effects ?? []).some((e) => e.defId === a.effectId)) return;
        const had = stacksOf(t, a.effectId);
        clearEffect(t, a.effectId);
        ops.log(secret(t, "effects", `  ${t.name} loses all ${ops.def(a.effectId)?.name ?? "stacks"}.`));
        if (had) announce(ops, "lost", t, { other: t === s.holder ? undefined : s.holder, event: { amount: had, effectId: a.effectId } });
      });
    case "activate":
      return each((t) => a.effectId && activate(ops, t, a.effectId, s.holder));
    case "gainMovement":
      return each((t) => ops.movement(t, n));
    case "loseMovement":
      return each((t) => ops.movement(t, -n));
    case "push":
      return each((t) => t !== s.holder && ops.push(s.holder, t, n));
    case "pull":
      return each((t) => t !== s.holder && ops.push(s.holder, t, -n));
    case "addPower":
      return change(result, "power", n);
    case "lowerPower":
      return change(result, "power", -n);
    case "raiseMax":
      return change(result, "max", n);
    case "lowerMax":
      return change(result, "max", -n);
    case "ignorePower": {
      const bits = a.ignore === "gains" ? IGNORE_GAINS : a.ignore === "losses" ? IGNORE_LOSSES : IGNORE_GAINS | IGNORE_LOSSES;
      if (a.whose !== "them") result.ignore |= bits;
      if (a.whose === "them" || a.whose === "both") result.ignoreThem |= bits;
      return;
    }
    case "lessStaggerTaken":
    case "moreStaggerTaken": {
      // The one being hit's own rules: only Stagger damage changes ("When I'm about to take damage" runs for each kind).
      if (s.event?.type === "health") return;
      const d = a.kind === "moreStaggerTaken" ? n : -n;
      if (a.percent) result.staggerTakenPct += d;
      else result.staggerTaken += d;
      if (n) ops.log(secretOf(s.holder, def, `  ${d > 0 ? "+" : "−"}${n}${a.percent ? "%" : ""} Stagger damage taken.`));
      return;
    }
    case "skipTurn":
      return each((t) => ops.skipTurn?.(t, a.turns ?? 1, !!a.now));
    case "advantage":
      result.advantage += 1;
      return;
    case "disadvantage":
      result.advantage -= 1;
      return;
    case "extraDamage":
      if (a.percent) result.pct += n;
      else result.damage += n;
      if (n) ops.log(secretOf(s.holder, def, `  +${n}${a.percent ? "%" : ""} damage.`));
      return;
    case "increaseDamage":
      if (a.percent) result.pct += n;
      else result.damage += n;
      if (n) ops.log(secretOf(s.holder, def, `  +${n}${a.percent ? "%" : ""} damage taken.`));
      return;
    case "reduceDamage":
      if (a.percent) result.pct -= n;
      else result.reduce += n;
      if (n) ops.log(secretOf(s.holder, def, `  −${n}${a.percent ? "%" : ""} damage taken.`));
      return;
    case "healthDamage":
    case "lessHealthDamage":
    case "staggerHit":
    case "lessStaggerHit": {
      const sign = a.kind === "healthDamage" || a.kind === "staggerHit" ? 1 : -1;
      const health = a.kind === "healthDamage" || a.kind === "lessHealthDamage";
      if (a.percent) {
        if (health) result.healthPct += sign * n;
        else result.staggerPct += sign * n;
      } else if (health) result.health += sign * n;
      else result.stagger += sign * n;
      if (n) ops.log(secretOf(s.holder, def, `  ${sign > 0 ? "+" : "−"}${n}${a.percent ? "%" : ""} ${health ? "Health" : "Stagger"} damage.`));
      return;
    }
    case "speedDice":
    case "loseSpeedDice": {
      const d = a.kind === "speedDice" ? n : -n;
      // While Speed is rolled it joins the roll; any other time it changes the dice for the rest of combat.
      if (s.when === "speed") result.dice += d;
      else ops.speedDice(s.holder, d);
      return;
    }
    case "raiseMin":
      return change(result, "min", n);
    case "lowerMin":
      return change(result, "min", -n);
    case "rollMax":
      result.rollMax = true;
      return;
    case "rerollMin":
      result.rerollMin = true;
      return;
    case "drawTo":
      return ops.draw(s.holder, Math.max(0, n - ops.hand(s.holder)));
    case "discard":
      return each((t) => {
        const gone = ops.discard(t, n);
        for (let i = 0; i < gone; i++) announce(ops, "discard", t, { event: { amount: 1 } });
      });
    case "addPage": {
      const names = (a.text ?? "").split(",").map((x) => x.trim()).filter(Boolean);
      if (names.length && n > 0) ops.addPage(s.holder, names, n);
      return;
    }
    case "costDown":
      if (n > 0) ops.costDown(s.holder, n);
      return;
    case "counterDie":
      return each((t) => ops.counterDie(t, { id: newId(), kind: a.dieKind ?? "block", counter: true, sides: Math.max(1, n), basePower: a.base ?? 0 }));
    case "giveRandom":
      return each((t) => {
        const ids = (a.effectIds ?? []).filter((id) => ops.def(id));
        if (!ids.length) return;
        act({ kind: "give", target: { who: t === s.holder ? "me" : "them" }, amount: { kind: "number", n }, effectId: ids[rollDie(ids.length) - 1], later: a.later }, { ...s, other: t === s.holder ? s.other : t }, result);
      });
    case "cancelNext":
      return each((t) => {
        const pending = (t.effects ?? []).filter((e) => e.defId && (a.effectIds ?? []).includes(e.defId) && (e.pending ?? 0) > 0);
        if (!pending.length) return;
        const pick = pending[rollDie(pending.length) - 1];
        ops.log(secret(t, "effects", `  ${t.name} won't gain ${pick.pending} ${pick.name} next round.`));
        delete pick.pending;
        t.effects = (t.effects ?? []).filter(keep);
      });
    case "resist":
      return each((t) => {
        const which = a.which ?? "both";
        const value = (a.level ?? 100) / 100;
        let kind: DiceKind | undefined = a.dmgType === "die" ? s.die?.kind : a.dmgType === "random" ? undefined : a.dmgType;
        if (a.dmgType === "random") {
          // One the change would raise (or leave as it is), picked at random.
          const open = OFFENSIVE.filter((k) => ops.resist(t, k, which === "stagger") <= value);
          kind = open.length ? open[rollDie(open.length) - 1] : undefined;
        }
        if (kind === "slash" || kind === "pierce" || kind === "blunt") ops.setResist(t, kind, value, which, a.until ?? "round");
      });
    case "shield": {
      if (!entry) return;
      const left = Math.max(0, (s.event?.amount ?? 0) + result.damage - result.reduce);
      const blocked = Math.min(n, left, entry.count);
      if (!blocked) return;
      result.reduce += blocked;
      entry.count -= blocked;
      ops.log(secret(s.holder, "effects", `  ${def.name} blocks ${blocked} (${entry.count} left).`));
      return;
    }
    case "gainStacks":
    case "loseStacks":
      if (!entry) return;
      entry.count = Math.max(0, Math.min(maxStacksFor(ops, s.holder, s.defId, def), entry.count + (a.kind === "gainStacks" ? n : -n)));
      return;
    case "draw":
      return ops.draw(s.holder, n);
    case "unpanic":
      return each((t) => ops.state(t, "panic") && ops.unpanic?.(t));
    case "choose": {
      const choices = a.choices ?? [];
      if (choices.length < 2) return;
      const fallback = Math.min(a.fallback ?? 0, choices.length - 1);
      if (ops.ask?.(s.holder, { defId: s.defId, name: def.name, stacks: s.stacks, other: s.other, choices, fallback })) {
        ops.log(`  ${s.holder.name} chooses what ${def.name} does.`);
        return;
      }
      ops.log(`  ${def.name}: ${choices[fallback].label}.`);
      for (const x of choices[fallback].actions) act(x, s, result);
      return;
    }
    case "pagePower":
    case "pageLowerPower":
    case "pageRaiseMax":
    case "pageLowerMax":
    case "pageRaiseMin":
    case "pageLowerMin": {
      const page = s.page;
      if (!page || !n) return;
      const pick = a.pick ?? "random";
      const all = page.dice;
      // "The next die", "the die before this one", "every other die": counted from the die the rule runs for.
      const at = s.die ? all.findIndex((d) => d.id === s.die!.id) : -1;
      const dice =
        pick === "next" || pick === "previous" || pick === "others"
          ? at < 0
            ? []
            : pick === "next"
              ? all.slice(at + 1, at + 2)
              : pick === "previous"
                ? all.slice(Math.max(0, at - 1), at)
                : all.filter((_, i) => i !== at)
          : pick === "nth"
            ? all.slice((a.count ?? 1) - 1, a.count ?? 1)
            : pick === "random"
          ? shuffled(all).slice(0, Math.max(0, a.countBy ? amountOf(a.countBy, s) : (a.count ?? 1)))
          : pick === "first"
            ? all.slice(0, 1)
            : pick === "last"
              ? all.slice(-1)
              : pick === "offensive"
                ? all.filter((d) => OFFENSIVE.includes(d.kind))
                : pick === "defensive"
                  ? all.filter((d) => !OFFENSIVE.includes(d.kind))
                  : all;
      if (a.kind !== "pagePower" && a.kind !== "pageLowerPower") {
        const max = a.kind === "pageRaiseMax" || a.kind === "pageLowerMax";
        const d = a.kind === "pageRaiseMax" || a.kind === "pageRaiseMin" ? n : -n;
        const rec = max ? result.pageMax : result.pageMin;
        for (const die of dice) {
          rec[die.id] = (rec[die.id] ?? 0) + d;
          ops.log(secretOf(s.holder, def, `  ${page.name}'s ${ordinal(all.indexOf(die) + 1)} die gets ${d > 0 ? "+" : "−"}${Math.abs(d)} ${max ? "Max" : "Min"}.`));
        }
        return;
      }
      const d = a.kind === "pagePower" ? n : -n;
      for (const die of dice) {
        result.pageDice[die.id] = (result.pageDice[die.id] ?? 0) + d;
        const at = all.indexOf(die) + 1;
        ops.log(secretOf(s.holder, def, `  ${page.name}'s ${ordinal(at)} die gets ${d > 0 ? "+" : "−"}${Math.abs(d)} Power.`));
      }
      return;
    }
  }
}

// ---- Slotting library entries on characters and dice ----

/** What a Passive or Proficiency slotted from the library says: its words, or its rules as card text. */
export function slotText(def: EffectDef, library: Record<string, EffectDef>): string {
  return describeEffect(def, library);
}

/** A copy of a library Passive for an Augment, Weapon or Armor (linked by effectId, so edits to it follow). */
export function slotPassive(effectId: string, library: Record<string, EffectDef>): Passive {
  const def = library[effectId];
  return { id: newId(), effectId, name: def?.name ?? "", cost: def?.cost ?? 0, description: def ? slotText(def, library) : "" };
}

/** A copy of a library Proficiency for a character's Proficiencies. */
export function slotProficiency(effectId: string, library: Record<string, EffectDef>): Proficiency {
  const def = library[effectId];
  return { id: newId(), effectId, name: def?.name ?? "", description: def ? slotText(def, library) : "" };
}

/** A Passive or Proficiency with its name, cost and words brought up to date from the library. */
function refresh<T extends Passive | Proficiency>(p: T, library: Record<string, EffectDef>): T {
  const def = p.effectId ? library[p.effectId] : undefined;
  if (!def) return p;
  const next = { ...p, name: def.name, description: slotText(def, library) };
  if ("cost" in next) (next as Passive).cost = def.cost ?? 0;
  return next;
}

/**
 * A character (player or GM-made) with every slotted Passive and Proficiency showing what the
 * library says now, so a change in the library reaches every sheet that uses it.
 */
export function linkLibrary<T extends Pick<Character, "augment" | "weapons" | "armor" | "proficiencies">>(c: T, library: Record<string, EffectDef> | undefined): T {
  if (!library) return c;
  const passives = (list: Passive[] | undefined) => (list ?? []).map((p) => refresh(p, library));
  return {
    ...c,
    augment: c.augment ? { ...c.augment, passives: passives(c.augment.passives) } : c.augment,
    weapons: (c.weapons ?? []).map((w) => ({ ...w, passives: passives(w.passives) })),
    armor: c.armor ? { ...c.armor, passives: passives(c.armor.passives) } : c.armor,
    proficiencies: (c.proficiencies ?? []).map((p) => refresh(p, library)),
  };
}
