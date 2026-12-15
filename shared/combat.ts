// Combat (Act 8) and Pages (Act 3): turn phases, decks, slotting Pages, and resolving them,
// including Dice Clashes, Counter Dice and Mass Attacks. Runs on the host (the GM's browser).
import type { Dice, InventoryItem, Page, ResistanceSet } from "./character.ts";
import type { SheetAccess } from "./rewards.ts";
import { ActionError, clamp, log, occupied, type Actor } from "./core.ts";
import { isSecret, secret } from "./secrets.ts";
import { damageWhyLine, powerWhyLine } from "./why.ts";
export type { Actor };
import {
  arriveAtRoundStart,
  changeBy,
  changeOf,
  decayAtEnd,
  IGNORE_GAINS,
  IGNORE_LOSSES,
  isLive,
  noResult,
  PRESET_EFFECTS,
  runNearby,
  runTrigger,
  sumChanges,
  withPct,
  workingPassives,
  type NearEvent,
  type TriggerEvent,
  type DamageSource,
  type EffectDef,
  type EffectOps,
  type TriggerOptions,
  type TriggerResult,
  alwaysResistance,
  type When,
} from "./effects.ts";
import { newId, rollDie } from "./id.ts";
import { allied, hostile } from "./teams.ts";
import { directVfxKey } from "./vfx.ts";
import { setKey } from "./sets.ts";
import { walkSteps } from "./sight.ts";
import { blocksMove } from "./walls.ts";
import {
  enemyDeck,
  isMassAttack,
  isOffensive,
  linkItem,
  moveCost,
  movementPoints,
  SPEED_DICE,
  SPEED_DIE,
  STARTING_HAND,
  STORY_DIE,
  storyOutcome,
  UPKEEP_DRAW,
  STAGGER_UPKEEPS,
  STAGGERED_RESISTANCE,
  UPKEEP_LIGHT,
  isAmmo,
  auxiliaryFrom,
  isUsable,
  useItemIn,
  PARTIAL_COVER,
  pageRange,
  spendOne,
  asMeleeWithoutAmmo,
  asThrown,
  canThrow,
  PANIC_DIE,
  PANIC_TYPES,
  PANIC_UPKEEPS,
  PANIC_RECOVERY_ROLL,
  KO_RECOVERY_ROLL,
  KO_UPKEEPS,
  reviveHealth,
  reviveStat,
  FORCE_DIE,
  recoverySanity,
  restPerHour,
  MAX_REST_HOURS,
} from "./ruleset.ts";
import type {
  Card,
  ClashFx,
  Cover,
  Combatant,
  CombatState,
  EffectProc,
  DeckState,
  FxDie,
  FxMassSide,
  FxRound,
  FxState,
  PageSource,
  PanicType,
  Side,
  SlottedPage,
  TableState,
  ThrownWeapon,
  Token,
} from "./types.ts";

// ---- What the host knows about each character's Pages ----

/** A player's Pages, from their character sheet. The host supplies these; enemies use token.pages. */
export interface Loadout {
  /** Every Page the character might use, by id. */
  pages: Record<string, Page>;
  /** Combat Deck page ids, one entry per copy. */
  deck: string[];
  /** Auxiliary Deck: one entry per copy, with the inventory Tool it comes from (none for a Proficiency's Page). */
  aux: { pageId: string; itemId?: string }[];
  /** E.G.O. Page ids. */
  ego?: string[];
  /** Stat values by key (primary and secondary), for Story Rolls and effects. */
  stats?: Record<string, number>;
  /** The character's Rank (9 to 1), for Resting. */
  rank?: number;
  /** Library ids of the automated effects the character's Passives and Proficiencies link to. */
  passiveEffects?: string[];
  /** Worn pieces of each set, by set name in lower case (shared/sets.ts). */
  sets?: Record<string, number>;
  /** Game setting "Proficiency ranks": each Proficiency's rank (2 or 3) by library id; missing ones are rank I. */
  ranks?: Record<string, number>;
  resistances?: ResistanceSet;
  staggerResistances?: ResistanceSet;
}

export interface EngineContext {
  loadout(tokenId: string): Loadout | undefined;
  /** A Tool's Auxiliary Page was used, so the host can count down the item's uses. */
  onToolUsed?(tokenId: string, itemId: string): void;
  /** An automated effect from the game's library (the built-in ones are always there). */
  effectDef?(id: string): EffectDef | undefined;
  /** The Game setting "Effects wear off when combat ends" (shared/types.ts). */
  clearEffectsAfterCombat?(): boolean;
  /** The Game setting "Ranged Pages use Ammo" (shared/types.ts). */
  rangedAmmo?(): boolean;
  /** The Game setting "Switch Ammo from the inventory": a Ranged Page fired with no Ammo picked uses the player's loaded Ammo. */
  ammoFromInventory?(): boolean;
  /** A Page resolved (a Clash or One-Sided Attack), for the host to keep for Combat replay (shared/replay.ts). */
  onClash?(fx: ClashFx): void;
  /** The Game setting "Walls block movement" (shared/sight.ts). */
  wallsBlockMovement?(): boolean;
  /** The Game setting "Players use things on the map" (shared/mapThings.ts). */
  playersUseMap?(): boolean;
  /** The Game setting "Knocked Out rules" (shared/types.ts), read when combat starts. */
  knockOutRules?(): boolean;
  /** The Game settings from the 5 December rulebook (shared/types.ts), read when combat starts. */
  reviveWithMedicine?(): boolean;
  nonLethalBlows?(): boolean;
  forceDamage?(): boolean;
  roundOrder?(): boolean;
  /** The Game setting "Recover when combat ends" (shared/types.ts). */
  endOfCombatRecovery?(): boolean;
  /** Whether players may make Story Rolls on their own (Game settings). Missing: they may. */
  playersStoryRoll?(): boolean;
  /** The Game setting "Party stash" (shared/stash.ts). Missing: off. */
  partyStash?(): boolean;
  /** Players' Ahn and inventories, for popups that hand out or take away items and Ahn (shared/rewards.ts). */
  sheets?: SheetAccess;
  /** The host's clock, for timers (shared/clocks.ts). Missing: Date.now(). */
  now?(): number;
  /** A player's roll on a random table that the host made for them: who it was (shared/randomTables.ts). */
  rollBy?: string;
  rollUid?: string;
  /**
   * Practice lessons only (shared/scenarios.ts): a fixed face for a roll, so a lesson's Draw or
   * Stagger happens when its text says it will. Undefined rolls as usual. Real games never set it.
   */
  roll?(sides: number, ownerId: string, purpose: RollPurpose, key?: string): number | undefined;
}

/** What a die is rolled for, so a lesson can fix one kind of roll and leave the rest random. */
export type RollPurpose = "speed" | "die" | "story" | "panic";

/** A lesson's fixed face for this roll, kept between 1 and the die's size; undefined: roll it. */
function fixedRoll(sides: number, ownerId: string, purpose: RollPurpose, key?: string): number | undefined {
  const face = engineCtx?.roll?.(sides, ownerId, purpose, key);
  return face === undefined || !Number.isFinite(face) ? undefined : Math.max(1, Math.min(Math.max(1, sides), Math.round(face)));
}

/**
 * The context of the action being applied. applyAction sets it for the length of one action, so
 * effects deep inside a clash can read the effect library and players' Passives.
 */
let engineCtx: EngineContext | undefined;

export function withContext<T>(ctx: EngineContext | undefined, fn: () => T): T {
  const before = engineCtx;
  engineCtx = ctx;
  try {
    return fn();
  } finally {
    engineCtx = before;
  }
}

// ---- Small helpers ----

function shuffle<T>(list: T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rollDie(i + 1) - 1;
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function activeToken(table: TableState): Token | undefined {
  const c = table.combat;
  return c ? table.tokens[c.order[c.turn]?.tokenId] : undefined;
}

/** Whose turn the GM is playing: the active combatant, when it's one of the GM's characters. */
export function gmTurnToken(table: TableState): Token | undefined {
  const t = activeToken(table);
  return t && t.side !== "player" ? t : undefined;
}

/** Speed: 1d6 + Justice, plus anything the character's effects add ("When I roll Speed"). */
export function rollSpeed(table: TableState, token: Token, dice = SPEED_DICE): Combatant {
  const fx = trigger(table, "speed", token);
  // "Ignore changes to the die's Power, Min and Max" works on Speed too.
  const max = sumChanges([changeOf(fx, "max")], fx.ignore);
  const min = sumChanges([changeOf(fx, "min")], fx.ignore);
  const power = sumChanges([changeOf(fx, "power")], fx.ignore);
  if (max.ignored || min.ignored || power.ignored) log(table, `  ${token.name}'s Speed die ignores ${ignoredText(fx.ignore)}.`);
  const roll = rollWith(table, token, SPEED_DIE + max.total, { ...fx, min: min.total }, "speed");
  const bonus = (token.justice ?? 0) + power.total;
  // Effects can add Speed Dice (Speed, Speed II) or take one away.
  const total = Math.max(0, Math.min(10, dice + fx.dice));
  return { tokenId: token.id, roll, bonus, speed: roll + bonus, dice: total, ...(total !== dice ? { baseDice: dice } : {}) };
}

/** Notes who just rolled Speed, so every screen plays the roll. */
export function markSpeedRoll(c: CombatState, tokenIds: string[]) {
  c.speedRoll = { id: newId(), tokenIds };
}

export function speedText(t: Token, c: Combatant) {
  return `${t.name} ${c.speed}${secret(t, "justice", ` (${c.roll}${c.bonus >= 0 ? "+" : ""}${c.bonus})`)}`;
}

/**
 * Enemies oppose the party (players and allies); neutral characters oppose everyone. Sides only:
 * with combat teams (shared/teams.ts), ask `hostile(table, a, b)` instead.
 */
export function opposed(a: Side, b: Side): boolean {
  const team = (s: Side) => (s === "player" || s === "ally" ? "party" : s);
  return a !== b && (team(a) !== team(b) || a === "neutral" || b === "neutral");
}

/** Highest Speed first. On a tie players go before enemies; other ties keep their order (the GM can swap them). */
export function sortOrder(table: TableState, order: Combatant[]): Combatant[] {
  const sideRank = (c: Combatant) => (table.tokens[c.tokenId]?.side === "player" ? 0 : 1);
  return [...order].sort((a, b) => b.speed - a.speed || sideRank(a) - sideRank(b));
}

const knockedOut = (t: Token | undefined) => !t || !!t.status?.knockedOut;
const staggered = (t: Token | undefined) => !!t?.status?.staggered;
/** Out of the fight for now: Knocked Out, or Staggered (can't act or use dice). */
const down = (t: Token | undefined) => knockedOut(t) || staggered(t);
/** Knocked Out rules (Game setting, fixed for the combat): they apply to players' characters only. */
const koRules = (table: TableState, t: Token | undefined) => !!table.combat?.knockOutRules && t?.side === "player";
/** A Knocked Out player character who isn't Dead yet, under the Knocked Out rules: Pages can still target them, and allies can revive them. */
export function revivable(table: TableState, t: Token | undefined): boolean {
  return !!t && koRules(table, t) && !!t.status?.knockedOut && !t.status.dead;
}
/** A Stat from the character's sheet (players), or Justice from the token. */
const statOf = (t: Token, key: string) => engineCtx?.loadout(t.id)?.stats?.[key] ?? (key === "justice" ? (t.justice ?? 0) : 0);
const distance = (a: Token, b: Token) => moveCost(a, b);
const diceText = (d: Dice) => `${d.counter ? "Counter " : ""}${d.kind[0].toUpperCase()}${d.kind.slice(1)} 1d${d.sides}${d.basePower >= 0 ? "+" : ""}${d.basePower}`;

// ---- Decks (Act 7, "Deck Interactions") ----

/**
 * Enemies carry their own Pages and deck on the token; players' come from their character sheet.
 * The Tools a GM character was placed with make its Auxiliary Deck, as a player's do.
 */
function enemyLoadout(token: Token): Loadout {
  const pages = token.pages ?? [];
  const aux = auxiliaryFrom(token.items ?? []);
  return {
    pages: Object.fromEntries([...pages, ...aux.map((x) => x.page)].map((p) => [p.id, p])),
    deck: enemyDeck(pages, token.deck),
    aux: aux.flatMap((x) => Array.from({ length: x.copies }, () => ({ pageId: x.page.id, itemId: x.item.id }))),
  };
}

function setUpDeck(c: CombatState, token: Token, ctx: EngineContext | undefined) {
  const loadout = token.side !== "player" ? enemyLoadout(token) : ctx?.loadout(token.id);
  if (!loadout) return;
  Object.assign(c.pages, withReach(token, loadout.pages));
  const deck: DeckState = {
    draw: shuffle(loadout.deck.map((pageId) => ({ id: newId(), pageId }))),
    hand: [],
    discard: [],
    aux: loadout.aux.map((a) => ({ id: newId(), pageId: a.pageId, ...(a.itemId ? { itemId: a.itemId } : {}) })),
    auxUsed: [],
    ego: (loadout.ego ?? []).map((pageId) => ({ id: newId(), pageId })),
    egoUsed: [],
  };
  c.decks[token.id] = deck;
  if (panicType(token) !== 2) for (let i = 0; i < STARTING_HAND; i++) draw(c, token.id);
  if (loadout.resistances) token.resistances = loadout.resistances;
  if (loadout.staggerResistances) token.staggerResistances = loadout.staggerResistances;
}

/**
 * A boss phase changed an enemy's Combat Deck mid-combat (shared/bossPhases.ts): its draw pile and
 * discard become the new deck, shuffled, and it draws a fresh hand as big as the one it had (at least
 * the starting hand). Its Auxiliary and E.G.O. Pages stay as they are.
 */
export function rebuildEnemyDeck(table: TableState, token: Token) {
  const c = table.combat;
  const deck = c?.decks[token.id];
  if (!c || !deck || token.side === "player") return;
  const loadout = enemyLoadout(token);
  Object.assign(c.pages, withReach(token, loadout.pages));
  const handSize = Math.max(STARTING_HAND, deck.hand.length);
  deck.draw = shuffle(loadout.deck.map((pageId) => ({ id: newId(), pageId })));
  deck.hand = [];
  deck.discard = [];
  for (let i = 0; i < handSize; i++) draw(c, token.id);
}

/**
 * The character's Pages with their Passives' and Proficiencies' extra reach written into their range
 * (a Passive made for a Weapon: that Weapon's Pages only). Pages nothing changes are left as they are.
 */
function withReach(token: Token, pages: Record<string, Page>): Record<string, Page> {
  const weaponOnly = (d: EffectDef) => d.kind === "passive" && d.slot === "weapon";
  const reaching = (ids: string[]) => ids.map(liveDef).filter((d): d is EffectDef => !!d?.reach?.n);
  const all = reaching(workingPassives({ def: liveDef, passives: passivesOf } as EffectOps<Token>, token)).filter((d) => !weaponOnly(d));
  const fits = (d: EffectDef, p: Page) => (!d.reach!.type || d.reach!.type === p.type) && (!d.reach!.text || p.name.toLowerCase().includes(d.reach!.text.toLowerCase()));
  if (!all.length && !Object.values(pages).some((p) => reaching(p.weaponEffects ?? []).length)) return pages;
  return Object.fromEntries(
    Object.entries(pages).map(([id, p]) => {
      const own = reaching(p.weaponEffects ?? []).filter(weaponOnly);
      const extra = [...all, ...own].filter((d) => fits(d, p)).reduce((n, d) => n + d.reach!.n, 0);
      return [id, extra ? { ...p, range: Math.max(0, pageRange(p) + extra), ...(p.meleeRange !== undefined ? { meleeRange: Math.max(0, p.meleeRange + extra) } : {}) } : p];
    }),
  );
}

/** Take the top Page of the Combat Deck into the hand. An empty deck reshuffles the discard pile. */
function draw(c: CombatState, tokenId: string): Card | undefined {
  const deck = c.decks[tokenId];
  if (!deck) return;
  if (deck.draw.length === 0) {
    if (deck.discard.length === 0) return;
    deck.draw = shuffle(deck.discard);
    deck.discard = [];
  }
  const card = deck.draw.pop()!;
  deck.hand.push(card);
  return card;
}

/** A used Page goes to the top of the discard pile (or, for Auxiliary Pages, out until combat ends). */
function discard(c: CombatState, slot: SlottedPage) {
  const deck = c.decks[slot.ownerId];
  if (!deck || !slot.card) return;
  if (slot.fromAux) deck.auxUsed.push(slot.card);
  else if (slot.fromEgo) (deck.egoUsed ??= []).push(slot.card);
  else deck.discard.push(slot.card);
}

/** The pile a source's cards live in during combat. */
function pile(deck: DeckState | undefined, source: PageSource): Card[] | undefined {
  if (!deck) return undefined;
  return source === "aux" ? deck.aux : source === "ego" ? (deck.ego ?? []) : deck.hand;
}

const SOURCE_NAMES: Record<PageSource, string> = { hand: "the hand", aux: "the Auxiliary Deck", ego: "your E.G.O. Pages" };

// ---- Resources and statuses ----

function resistance(t: Token, set: ResistanceSet | undefined, kind: Dice["kind"], stagger: boolean, table?: TableState): number {
  if (!isOffensive(kind)) return 1;
  if (staggered(t)) return STAGGERED_RESISTANCE;
  // Changed for a while by an automated effect (the newest change wins).
  const mod = [...(t.resistMods ?? [])].reverse().find((m) => m.kind === kind && m.stagger === stagger);
  if (mod) return mod.value;
  // Held while a status, Passive or Proficiency with an "Always" Resistance is on them.
  const always = table ? alwaysResistance(effectOps(table), t, kind, stagger) : undefined;
  if (always !== undefined) return always;
  return set?.[kind as keyof ResistanceSet] ?? 1;
}

/**
 * Offensive Dice deal (Final Power) × (target's Type Resistance) damage, and the same amount ×
 * their Stagger Resistance as Stagger damage. Both round up.
 */
function dealDamage(table: TableState, target: Token, amount: number, kind: Dice["kind"], attacker?: Token, die?: Dice, play: PagePlay = {}) {
  const page = { page: play.page, nth: play.nth, oneSided: play.oneSided };
  const power0 = amount;
  // Effects of the one hitting (e.g. Poise) can add damage before Resistances.
  const hit = attacker && die ? trigger(table, "hit", attacker, { other: target, die, ...page }) : noResult();
  amount = withPct(Math.max(0, amount + hit.damage), hit.pct);
  // Effects of the one being hit ([Type] Protection, [Type] Fragile), also before Resistances.
  const taking = attacker && die ? trigger(table, "takingHit", target, { other: attacker, die, dieIsMine: false, event: { amount, source: "attack" }, ...page }) : noResult();
  amount = withPct(Math.max(0, amount + taking.damage - taking.reduce), taking.pct);
  const source: DamageSource<Token> = { attack: true, by: attacker };
  // Health-only and Stagger-only changes from the one hitting ("Slash damage +1", "Stagger damage +1") come after Resistances.
  const health = withPct(Math.max(0, Math.ceil(amount * resistance(target, target.resistances, kind, false, table)) + hit.health), hit.healthPct);
  const dmg = incoming(table, target, health, "health", source, die);
  // "Take less (or more) Stagger damage" of the one being hit, after Resistances too.
  const dealt = withPct(Math.max(0, Math.ceil(amount * resistance(target, target.staggerResistances, kind, true, table)) + hit.stagger), hit.staggerPct);
  const stagger = withPct(Math.max(0, dealt + taking.staggerTaken), taking.staggerTakenPct);
  const r = target.resources;
  r.hp = Math.max(0, r.hp - dmg);
  // "Why?": what changed the damage, by name (shared/why.ts). Logged before the line it explains.
  const why = damageWhyLine({
    who: target.name,
    final: dmg,
    power: power0,
    hit: hit.why,
    taking: taking.why,
    hitterName: attacker?.name,
    pct: (hit.pct || 0) + (taking.pct || 0),
    resist: resistance(target, target.resistances, kind, false, table),
    kind: kind[0].toUpperCase() + kind.slice(1),
    after: hit.health || undefined,
  });
  // Hidden Health hides the whole line (its labels keep their own secret marks otherwise).
  if (why) log(table, isSecret(target, "hp") ? secret(target, "hp", why) : why);
  log(table, `  ${target.name} takes ${secret(target, "hp", `${dmg} `)}${kind} damage${secret(target, "hp", ` (${r.hp}/${r.maxHp} Health)`)}.`);
  staggerDamage(table, target, stagger, source, die);
  checkKnockedOut(table, target, attacker, play.page);
  // Effects of the one hit (e.g. Rupture).
  if (attacker && die) trigger(table, "wasHit", target, { other: attacker, die, dieIsMine: false, ...page });
  if (attacker && die) nearby(table, "hit", target);
}

/** The Page a die comes from and how it lands, for effects that ask about "the Page". */
interface PagePlay {
  page?: Page;
  nth?: number;
  oneSided?: boolean;
  /** A Ranged Page against a target in Partial Cover: Final Power - 2. */
  cover?: boolean;
  /** Power its dice gained or lost when the Page was used, by die id (SlottedPage.power). */
  power?: Record<string, number>;
  /** How much higher its dice's Max went when the Page was used, by die id (SlottedPage.max). */
  max?: Record<string, number>;
  /** How much higher (or lower) its dice's Min went when the Page was used, by die id (SlottedPage.min). */
  min?: Record<string, number>;
}

/**
 * Health or Stagger damage about to land: the target's "When I'm about to take damage" rules can
 * raise it, lower it or block it (Protection, Fragile, Resistance to Burn, Temporary Health).
 */
function incoming(table: TableState, target: Token, amount: number, type: "health" | "stagger", source: DamageSource<Token>, die?: Dice): number {
  if (amount <= 0) return 0;
  const by = source.by && source.by !== target ? source.by : undefined;
  const fx = trigger(table, "takingDamage", target, { other: by, die, dieIsMine: false, event: { amount, type, source: source.attack ? "attack" : source.effectId } });
  // "Take less (or more) Stagger damage" only changes Stagger damage (the rule itself skips Health).
  return withPct(Math.max(0, amount + fx.damage - fx.reduce + fx.staggerTaken), fx.pct + fx.staggerTakenPct);
}

/**
 * Force Damage (5 December rulebook, Game setting): a character pushed into something immovable
 * takes 1d8 Health damage for each tile of the push left. No Damage Type, so no Resistances.
 */
export function forceDamage(table: TableState, t: Token, tilesLeft: number, by?: Token) {
  if (tilesLeft <= 0 || knockedOut(t)) return;
  const rolls = Array.from({ length: tilesLeft }, () => rollDie(FORCE_DIE));
  const total = rolls.reduce((a, b) => a + b, 0);
  log(table, `  ${t.name} slams into something with ${tilesLeft} ${tilesLeft === 1 ? "tile" : "tiles"} to go: ${tilesLeft}d${FORCE_DIE} Force Damage (${rolls.join(" + ")}).`);
  const n = incoming(table, t, total, "health", { by });
  if (n <= 0) return;
  const r = t.resources;
  r.hp = Math.max(0, r.hp - n);
  log(table, `  ${t.name} takes ${secret(t, "hp", `${n} `)}Force Damage${secret(t, "hp", ` (${r.hp}/${r.maxHp} Health)`)}.`);
  checkKnockedOut(table, t, by);
}

function checkKnockedOut(table: TableState, target: Token, by?: Token, page?: Page) {
  if (target.status?.unconscious) return;
  if (target.resources.hp === 0 && !target.status?.knockedOut) {
    target.status = { ...target.status, knockedOut: true };
    if (table.combat?.nonLethalBlows && target.side !== "player") {
      // Non-lethal blows (5 December rulebook): an NPC at 0 Health is Dead, unless a Non-Lethal Blow put them there.
      if (page?.nonLethal) {
        // Unconscious characters are kept at 1 Health: alive, but out of the fight.
        target.status = { ...target.status, unconscious: true };
        target.resources.hp = 1;
        log(table, `  ${target.name} is knocked Unconscious (1 Health), out of the fight for the rest of combat.`);
      } else {
        target.status = { ...target.status, dead: true };
        log(table, `  ${target.name} is Dead!`);
      }
    } else log(table, `  ${target.name} is Knocked Out!`);
    if (koRules(table, target)) {
      target.status = { ...target.status, koUpkeeps: 0 };
      const stat = table.combat?.reviveWithMedicine ? "Medicine" : "Temperance";
      log(table, `  An ally can revive ${target.name} with a ${stat} Story Roll of ${KO_RECOVERY_ROLL} or more; after ${KO_UPKEEPS} Upkeeps they're Dead.`);
    }
    onKnockedOut(table, target);
    if (by && by !== target) trigger(table, "knockOut", by, { other: target });
    // Everyone else still fighting hears about it (Hook, Remembrance, Corpse Cleanup).
    for (const t of fighters(table)) if (t !== target) trigger(table, "someoneDown", t, { other: target });
    nearby(table, "down", target);
  }
}

/** Stagger damage; with a source, the target's effects get a say first ("When I'm about to take damage"). */
function staggerDamage(table: TableState, target: Token, amount: number, source?: DamageSource<Token>, die?: Dice) {
  if (source) amount = incoming(table, target, amount, "stagger", source, die);
  if (amount <= 0) return;
  const r = target.resources;
  r.stagger = Math.max(0, r.stagger - amount);
  log(table, `  ${target.name} takes ${secret(target, "stagger", `${amount} `)}Stagger damage${secret(target, "stagger", ` (${r.stagger}/${r.maxStagger})`)}.`);
  if (r.stagger === 0 && !target.status?.staggered) {
    target.status = { ...target.status, staggered: true, staggerUpkeeps: 0 };
    log(table, `  ${target.name} is Staggered! Their Resistances are ${STAGGERED_RESISTANCE}x until they recover.`);
    onStaggered(table, target);
    trigger(table, "staggered", target, { other: source?.by && source.by !== target ? source.by : undefined });
    nearby(table, "staggered", target);
  }
}

/** A Staggered character can't use dice: their slotted Pages go to the discard pile and their Counter Dice are lost. */
function onStaggered(table: TableState, t: Token) {
  const c = table.combat;
  if (!c) return;
  const slotted = c.slots.filter((x) => x.ownerId === t.id);
  for (const s of slotted) removeSlot(c, s);
  // Only say so when there was something to discard.
  if (slotted.length) log(table, `  ${t.name}'s ${slotted.length === 1 ? "slotted Page is" : `${slotted.length} slotted Pages are`} discarded.`);
  c.counters[t.id] = [];
}

/** At the character's Upkeep: count it, and recover once they've passed enough while Staggered. */
function staggerUpkeep(table: TableState, t: Token) {
  if (!staggered(t)) return;
  const passed = (t.status?.staggerUpkeeps ?? 0) + 1;
  if (passed >= STAGGER_UPKEEPS) {
    t.status = { ...t.status, staggered: false, staggerUpkeeps: 0 };
    t.resources.stagger = t.resources.maxStagger;
    log(table, `  ${t.name} recovers from Stagger${secret(t, "stagger", ` (${t.resources.stagger}/${t.resources.maxStagger})`)}; Resistances are back to normal.`);
    trigger(table, "recovered", t);
  } else {
    t.status = { ...t.status, staggerUpkeeps: passed };
    log(table, `  ${t.name} is Staggered and can't act (recovers in ${STAGGER_UPKEEPS - passed} more Upkeep${STAGGER_UPKEEPS - passed === 1 ? "" : "s"}).`);
  }
}

function recoverStagger(table: TableState, t: Token, amount: number) {
  const r = t.resources;
  const before = r.stagger;
  r.stagger = Math.min(r.maxStagger, r.stagger + amount);
  const wasStaggered = !!t.status?.staggered;
  if (r.stagger > 0 && wasStaggered) {
    // Recovering from Stagger always brings Stagger Resist back to full, however little was recovered.
    t.status = { ...t.status, staggered: false, staggerUpkeeps: 0 };
    r.stagger = r.maxStagger;
    log(table, `  ${t.name} recovers from Stagger${secret(t, "stagger", ` (${r.stagger}/${r.maxStagger})`)}; Resistances are back to normal.`);
    trigger(table, "recovered", t);
  } else if (r.stagger > before) log(table, secret(t, "stagger", `  ${t.name} recovers ${r.stagger - before} Stagger Resist.`));
}

/** Clash Win heals 1 Sanity, Clash Lose costs 1. Sanity runs from -max to +max; the minimum means Panic. */
function changeSanity(table: TableState, t: Token, delta: number) {
  const r = t.resources;
  // Panicking: Sanity stays at its minimum until they recover.
  if (panicType(t)) {
    r.sanity = -r.maxSanity;
    return;
  }
  r.sanity = clamp(r.sanity + delta, -r.maxSanity, r.maxSanity);
  const panic = r.sanity <= -r.maxSanity;
  if (panic === !!t.status?.panic) return;
  if (!panic) return clearPanic(t);
  t.status = { ...t.status, panic };
  rollPanicType(table, t);
  trigger(table, "panic", t);
  nearby(table, "panics", t);
}

// ---- Panic types ----

/** How the character is Panicking; undefined when they aren't. */
export function panicType(t: Token | undefined): PanicType | undefined {
  return t?.status?.panic ? t.status.panicType : undefined;
}

/** On Panicking, a d4 says how. Sanity is held at its minimum until they recover. */
function rollPanicType(table: TableState, t: Token) {
  const type = (fixedRoll(PANIC_DIE, t.id, "panic") ?? rollDie(PANIC_DIE)) as PanicType;
  t.status = { ...t.status, panic: true, panicType: type, panicUpkeeps: 0 };
  t.resources.sanity = -t.resources.maxSanity;
  const { label, effect } = PANIC_TYPES[type];
  log(table, `  ${t.name} Panics! d${PANIC_DIE}: ${type}, ${label}: ${effect} for ${PANIC_UPKEEPS} Upkeeps.`);
}

function clearPanic(t: Token) {
  const status = { ...t.status, panic: false };
  delete status.panicType;
  delete status.panicUpkeeps;
  delete status.panicRecoveryFails;
  t.status = status;
}

/** At the character's Upkeep: count it, and recover (Sanity back to 0) after enough while Panicking. */
function panicUpkeep(table: TableState, t: Token) {
  const type = panicType(t);
  if (!type) return;
  const passed = (t.status?.panicUpkeeps ?? 0) + 1;
  if (passed >= PANIC_UPKEEPS) recoverFromPanic(table, t);
  else {
    t.status = { ...t.status, panicUpkeeps: passed };
    const left = PANIC_UPKEEPS - passed;
    log(table, `  ${t.name} is Panicking: ${PANIC_TYPES[type].effect} (recovers in ${left} more Upkeep${left === 1 ? "" : "s"}).`);
  }
}

/** Out of Panic, with Sanity back at 0. */
function recoverFromPanic(table: TableState, t: Token) {
  clearPanic(t);
  t.resources.sanity = 0;
  log(table, `  ${t.name} recovers from Panic${secret(t, "sanity", " (Sanity 0)")}.`);
}

/** Allies a character can help out of Panic: Panicking, on their side, and not themselves. */
export function canRecoverFromPanic(table: Pick<TableState, "teams">, helper: Token | undefined, t: Token | undefined): boolean {
  return !!helper && !!t && helper.id !== t.id && !!t.status?.panic && allied(table, helper, t);
}

/**
 * Panic recovery: on their turn, during Combat Actions, a character helps a Panicking ally with a
 * Prudence Story Roll; at PANIC_RECOVERY_ROLL or more the ally recovers right away. Once a turn.
 * Each failed attempt on the ally adds +1 to the next one, whoever makes it, until they recover.
 */
export function panicRecovery(table: TableState, actor: Actor, tokenId: string, ctx?: EngineContext) {
  const c = table.combat!;
  const helper = actingToken(table, actor);
  const ally = table.tokens[tokenId];
  if (!ally) throw new ActionError("Token not found.");
  if (!ally.status?.panic) throw new ActionError(`${ally.name} isn't Panicking.`);
  if (!canRecoverFromPanic(table, helper, ally)) throw new ActionError(`${helper.name} can only help an ally out of Panic.`);
  if (c.panicRecoveryUsed) throw new ActionError(`${helper.name} already tried Panic recovery this turn.`);
  c.panicRecoveryUsed = true;
  const fails = ally.status.panicRecoveryFails ?? 0;
  log(table, `${helper.name} tries to bring ${ally.name} out of Panic${fails ? ` (+${fails} from ${fails} failed attempt${fails === 1 ? "" : "s"})` : ""}.`);
  const total = storyRoll(table, actor, helper, "prudence", ctx, fails);
  if (total >= PANIC_RECOVERY_ROLL) return recoverFromPanic(table, ally);
  ally.status = { ...ally.status, panicRecoveryFails: fails + 1 };
  log(table, `  Not enough (needs ${PANIC_RECOVERY_ROLL}): ${ally.name} is still Panicking. The next attempt gets +${fails + 1}.`);
}

/**
 * The GM set a character's Sanity by hand: at its minimum they Panic (rolling a Panic type, but no
 * "When I Panic" effects); above it, they're out of Panic.
 */
export function panicByOverride(table: TableState, t: Token) {
  if (t.resources.sanity > -t.resources.maxSanity) return clearPanic(t);
  if (t.status?.panic) return;
  t.status = { ...t.status, panic: true };
  rollPanicType(table, t);
}

// ---- Knocked Out rules (Game setting "Knocked Out rules") ----

/** One step closer to Death: an Upkeep passed while Knocked Out, or a Page with an Offensive Die resolved against them. */
function koTick(table: TableState, t: Token, why: string) {
  const passed = (t.status?.koUpkeeps ?? 0) + 1;
  if (passed >= KO_UPKEEPS) {
    t.status = { ...t.status, koUpkeeps: passed, dead: true };
    log(table, `  ${t.name} is Dead.`);
    return;
  }
  t.status = { ...t.status, koUpkeeps: passed };
  const left = KO_UPKEEPS - passed;
  log(table, `  ${why}: ${t.name} is Dead in ${left} more Upkeep${left === 1 ? "" : "s"} unless revived.`);
}

/** Back up from a Knock Out: a quarter of their Health, 3 + Prudence Sanity and full Stagger Resist. */
function revive(table: TableState, t: Token) {
  const status = { ...t.status, knockedOut: false, staggered: false, staggerUpkeeps: 0 };
  delete status.koUpkeeps;
  delete status.koRecoveryFails;
  delete status.dead;
  delete status.unconscious;
  t.status = status;
  const r = t.resources;
  r.hp = Math.max(r.hp, reviveHealth(r.maxHp, table.combat?.reviveWithMedicine));
  r.stagger = r.maxStagger;
  log(table, `  ${t.name} is back up (${r.hp}/${r.maxHp} Health, full Stagger Resist).`);
  gainRecoverySanity(table, t);
}

/** 3 + Prudence Sanity, as a revive and the end of combat give. */
function gainRecoverySanity(table: TableState, t: Token) {
  const n = recoverySanity(statOf(t, "prudence"));
  const r = t.resources;
  const before = r.sanity;
  changeSanity(table, t, n);
  if (r.sanity !== before) log(table, secret(t, "sanity", `  ${t.name} recovers ${r.sanity - before} Sanity (${r.sanity}).`));
}

/** Allies a character can revive: Knocked Out (not Dead) players' characters on their side, not themselves. */
export function canRevive(table: TableState, helper: Token | undefined, t: Token | undefined): boolean {
  return !!helper && !!t && helper.id !== t.id && revivable(table, t) && allied(table, helper, t);
}

/**
 * Knocked Out rules: on their turn, during Combat Actions, a character revives a Knocked Out ally
 * with a Temperance (or, with "Revive with Medicine", Medicine) Story Roll of KO_RECOVERY_ROLL or more. Both recover 3 + Prudence Sanity. Once a
 * turn; each failed attempt on the ally adds +1 to the next one, whoever makes it.
 */
export function koRecovery(table: TableState, actor: Actor, tokenId: string, ctx?: EngineContext) {
  const c = table.combat!;
  const helper = actingToken(table, actor);
  const ally = table.tokens[tokenId];
  if (!ally) throw new ActionError("Token not found.");
  if (!c.knockOutRules) throw new ActionError("The Knocked Out rules are off in this game.");
  if (!ally.status?.knockedOut) throw new ActionError(`${ally.name} isn't Knocked Out.`);
  if (ally.status.dead) throw new ActionError(`${ally.name} is Dead.`);
  if (!canRevive(table, helper, ally)) throw new ActionError(`${helper.name} can only revive an ally.`);
  if (c.koRecoveryUsed) throw new ActionError(`${helper.name} already tried to revive someone this turn.`);
  c.koRecoveryUsed = true;
  const fails = ally.status.koRecoveryFails ?? 0;
  log(table, `${helper.name} tries to revive ${ally.name}${fails ? ` (+${fails} from ${fails} failed attempt${fails === 1 ? "" : "s"})` : ""}.`);
  const total = storyRoll(table, actor, helper, reviveStat(c.reviveWithMedicine), ctx, fails);
  if (total >= KO_RECOVERY_ROLL) {
    revive(table, ally);
    gainRecoverySanity(table, helper);
    return;
  }
  ally.status = { ...ally.status, koRecoveryFails: fails + 1 };
  log(table, `  Not enough (needs ${KO_RECOVERY_ROLL}): ${ally.name} is still Knocked Out. The next attempt gets +${fails + 1}.`);
}

/**
 * A Page resolving against a Knocked Out character (Knocked Out rules): it does nothing to them, but
 * its dice still go top to bottom (Defensive Dice become Counter Dice), and a Page with an Offensive
 * Die brings their Death an Upkeep closer.
 */
function resolveOnDown(table: TableState, attacker: Token, target: Token, page: Page, dice: Dice[]) {
  const c = table.combat!;
  log(table, `${attacker.name} uses ${page.name} on ${target.name}, who is Knocked Out: it does nothing to them.`);
  for (const d of dice) if (!isOffensive(d.kind)) storeCounter(c, attacker, d, page.id);
  if (dice.some((d) => isOffensive(d.kind)) && !target.status?.dead) koTick(table, target, `${page.name} lands`);
}

/** A Knocked Out character's slotted Pages go to the discard pile; Pages clashing with them stop clashing. */
function onKnockedOut(table: TableState, t: Token) {
  const c = table.combat;
  if (!c) return;
  for (const s of c.slots.filter((x) => x.ownerId === t.id)) removeSlot(c, s);
  c.counters[t.id] = [];
}

function removeSlot(c: CombatState, slot: SlottedPage) {
  // Already gone (e.g. its owner was Knocked Out or Staggered mid-clash): don't discard it twice.
  if (!c.slots.some((s) => s.id === slot.id)) return;
  c.slots = c.slots.filter((s) => s.id !== slot.id);
  for (const s of c.slots) if (s.clashWith === slot.id) delete s.clashWith;
  // Its Counter Dice stop waiting on its On Use (a Page that never began never runs it).
  for (const counter of c.counters[slot.ownerId] ?? []) if (counter.slotId === slot.id) delete counter.slotId;
  discard(c, slot);
}

// ---- Automated effects (shared/effects.ts) ----

/** What the effect rules may do to the table, with the same logging and Knock Out rules as dice. */
/** A library effect that works at the table (a player's only once the GM approves it). */
function liveDef(id: string): EffectDef | undefined {
  const d = engineCtx?.effectDef?.(id) ?? PRESET_EFFECTS[id];
  return isLive(d) ? d : undefined;
}

/** Library ids of a character's Passives and Proficiencies: a player's from their sheet, others' from their token. */
const passivesOf = (t: Token) => (t.side === "player" ? (engineCtx?.loadout(t.id)?.passiveEffects ?? []) : (t.passiveEffects ?? []));

/** Tells everyone fighting that something happened to t, for "When something happens near…" rules. */
function nearby(table: TableState, event: NearEvent, t: Token, ev?: TriggerEvent) {
  if (!table.combat) return;
  runNearby(effectOps(table), event, t, fighters(table), ev);
}

/** A character moved on the map during combat: rules listening for someone moving nearby run. */
export function afterMove(table: TableState, t: Token) {
  if (table.combat?.order.some((x) => x.tokenId === t.id) && !knockedOut(t)) nearby(table, "moves", t);
}

/** How many different Pages a character has: in their Combat Deck, or in every deck. */
function uniquePages(t: Token, all: boolean): number {
  const loadout = t.side !== "player" ? enemyLoadout(t) : engineCtx?.loadout(t.id);
  if (!loadout) return 0;
  const ids = [...loadout.deck, ...(all ? [...loadout.aux.map((a) => a.pageId), ...(loadout.ego ?? [])] : [])];
  return new Set(ids).size;
}

export function effectOps(table: TableState): EffectOps<Token> {
  return {
    def: liveDef,
    passives: passivesOf,
    stat: (t, key) => engineCtx?.loadout(t.id)?.stats?.[key] ?? (key === "justice" ? (t.justice ?? 0) : 0),
    healthPercent: (t) => (t.resources.maxHp ? (100 * t.resources.hp) / t.resources.maxHp : 0),
    sanityOf: (t) => t.resources.sanity,
    state: (t, s) => (s === "panic" ? !!t.status?.panic : staggered(t)),
    round: () => table.combat?.round ?? 0,
    near: (t, range, enemies) =>
      Object.values(table.tokens).filter((x) => x.id !== t.id && !knockedOut(x) && distance(t, x) <= range && hostile(table, t, x) === enemies),
    count: (t, enemies, isDown, range) =>
      Object.values(table.tokens).filter(
        (x) => x.id !== t.id && !x.hidden && knockedOut(x) === isDown && hostile(table, t, x) === enemies && (range === undefined || distance(t, x) <= range),
      ).length,
    out: knockedOut,
    damage: (t, n, source) => {
      n = incoming(table, t, n, "health", source);
      if (n <= 0) return;
      const r = t.resources;
      r.hp = Math.max(0, r.hp - n);
      log(table, `  ${t.name} takes ${secret(t, "hp", `${n} `)}damage${secret(t, "hp", ` (${r.hp}/${r.maxHp} Health)`)}.`);
      checkKnockedOut(table, t, source.by);
    },
    staggerDamage: (t, n, source) => staggerDamage(table, t, n, source),
    heal: (t, n) => {
      const r = t.resources;
      const before = r.hp;
      r.hp = Math.min(r.maxHp, r.hp + n);
      if (r.hp > before) {
        log(table, `  ${t.name} recovers${secret(t, "hp", ` ${r.hp - before}`)} Health${secret(t, "hp", ` (${r.hp}/${r.maxHp})`)}.`);
        trigger(table, "healed", t, { event: { amount: r.hp - before } });
      }
    },
    recoverStagger: (t, n) => recoverStagger(table, t, n),
    light: (t, n) => {
      const r = t.resources;
      if (n > 0 && panicType(t) === 3) return log(table, `  ${t.name} is Panicking and can't gain Light.`);
      const before = r.light;
      r.light = clamp(r.light + n, 0, r.maxLight);
      if (r.light !== before) log(table, secret(t, "light", `  ${t.name} ${r.light > before ? "gains" : "loses"} ${Math.abs(r.light - before)} Light.`));
    },
    sanity: (t, n) => {
      if (!n) return;
      if (panicType(t)) return log(table, secret(t, "sanity", `  ${t.name}'s Sanity stays at ${-t.resources.maxSanity} while Panicking.`));
      log(table, secret(t, "sanity", `  ${t.name} ${n > 0 ? "gains" : "loses"} ${Math.abs(n)} Sanity (${clamp(t.resources.sanity + n, -t.resources.maxSanity, t.resources.maxSanity)}).`));
      changeSanity(table, t, n);
    },
    draw: (t, n) => {
      const c = table.combat;
      if (!c?.decks[t.id]) return;
      if (panicType(t) === 2) return log(table, `  ${t.name} is Panicking and can't draw.`);
      const drawn = Array.from({ length: Math.min(n, 10) }, () => draw(c, t.id)).filter(Boolean).length;
      if (drawn) log(table, `  ${t.name} draws ${drawn}.`);
    },
    movement: (t, n) => {
      const c = table.combat;
      if (!c || !n || activeToken(table)?.id !== t.id) return;
      const before = c.movementLeft;
      c.movementLeft = Math.max(0, c.movementLeft + n);
      if (c.movementLeft !== before) log(table, `  ${t.name} ${n > 0 ? "gains" : "loses"} ${Math.abs(c.movementLeft - before)} Movement (${c.movementLeft}).`);
    },
    push: (from, t, n) => {
      // One tile at a time, straight away from (or toward) the pusher, until something is in the way.
      const sx = Math.sign(t.x - from.x) * Math.sign(n);
      const sy = Math.sign(t.y - from.y) * Math.sign(n);
      if (!sx && !sy) return;
      // Force Damage (Game setting): walls and closed doors stop the push too, and hitting one, or the map's edge, hurts.
      const force = !!table.combat?.forceDamage;
      const walled = force && !!table.map.walls?.length;
      const tiles = Math.min(Math.abs(n), 20);
      let moved = 0;
      let slammed = false;
      for (let i = 0; i < tiles; i++) {
        const x = t.x + sx;
        const y = t.y + sy;
        if (x < 0 || y < 0 || x >= table.map.width || y >= table.map.height || (walled && !walkSteps(table.map, t, 1, blocksMove).has(`${x},${y}`))) {
          slammed = true;
          break;
        }
        if (occupied(table, x, y, t.id)) break;
        t.x = x;
        t.y = y;
        moved++;
      }
      if (moved) log(table, `  ${t.name} is ${n > 0 ? "pushed" : "pulled"} ${moved} ${moved === 1 ? "tile" : "tiles"}.`);
      if (force && slammed && tiles > moved) forceDamage(table, t, tiles - moved, from);
    },
    log: (line) => log(table, line),
    proc: (t, defId, die) => table.combat && recordProc(table.combat, t.id, defId, die && { die: true, otherId: die.other?.id }),
    speed: (t) => table.combat?.order.find((x) => x.tokenId === t.id)?.speed ?? 0,
    resource: (t, key) => t.resources[key],
    hand: (t) => table.combat?.decks[t.id]?.hand.length ?? 0,
    used: (t) => table.combat?.used?.[t.id] ?? 0,
    discard: (t, n) => {
      const deck = table.combat?.decks[t.id];
      if (!deck) return 0;
      let gone = 0;
      for (; gone < Math.min(n, 10) && deck.hand.length; gone++) {
        const [card] = deck.hand.splice(rollDie(deck.hand.length) - 1, 1);
        deck.discard.push(card);
        log(table, `  ${t.name} discards ${secret(t, "deck", table.combat!.pages[card.pageId]?.name ?? "a Page")}.`);
      }
      return gone;
    },
    addPage: (t, names, n) => {
      const c = table.combat;
      const deck = c?.decks[t.id];
      if (!c || !deck) return;
      const own = t.side === "player" ? Object.values(engineCtx?.loadout(t.id)?.pages ?? {}) : (t.pages ?? []);
      const wanted = names.map((x) => x.toLowerCase());
      const matches = own.filter((p) => wanted.includes(p.name.trim().toLowerCase()));
      if (!matches.length) return log(table, `  ${t.name} has no Page named ${names.join(" or ")} to add.`);
      for (let i = 0; i < Math.min(n, 10); i++) {
        const page = matches[rollDie(matches.length) - 1];
        c.pages[page.id] ??= page;
        deck.hand.push({ id: newId(), pageId: page.id });
        log(table, `  ${t.name} adds ${secret(t, "deck", page.name)} to their hand.`);
      }
    },
    costDown: (t, n) => {
      const c = table.combat;
      const deck = c?.decks[t.id];
      const cards = (deck?.hand ?? []).filter((x) => (c!.pages[x.pageId]?.cost ?? 0) >= 1);
      if (!c || !cards.length) return;
      const card = cards[rollDie(cards.length) - 1];
      card.discount = { n: (card.discount?.round === c.round ? card.discount.n : 0) + n, round: c.round };
      log(table, `  ${t.name}'s ${secret(t, "deck", c.pages[card.pageId]?.name ?? "Page")} costs ${n} less this round.`);
    },
    counterDie: (t, die) => {
      const c = table.combat;
      if (!c) return;
      storeCounter(c, t, die, "");
      log(table, `  ${t.name} gains a Counter ${diceText(die)}.`);
    },
    resist: (t, kind, isStagger) => resistance(t, isStagger ? t.staggerResistances : t.resistances, kind, isStagger, table),
    setResist: (t, kind, value, which, until) => {
      const round = until === "combat" ? undefined : (table.combat?.round ?? 0) + (until === "nextRound" ? 1 : 0);
      const sides = which === "both" ? [false, true] : [which === "stagger"];
      for (const stagger of sides) {
        t.resistMods = [...(t.resistMods ?? []).filter((m) => !(m.kind === kind && m.stagger === stagger)), { kind, stagger, value, ...(round !== undefined ? { round } : {}) }];
      }
      log(table, secret(t, "resistances", `  ${t.name}'s ${which === "stagger" ? "Stagger " : ""}Resistance${which === "both" ? "s" : ""} to ${kind} ${which === "both" ? "are" : "is"} now ${value}x${until === "round" ? " this round" : ""}.`));
    },
    enemies: (a, b) => hostile(table, a, b),
    rankOf: (t, defId) => engineCtx?.loadout(t.id)?.ranks?.[defId] ?? 1,
    setPieces: (t, name) => engineCtx?.loadout(t.id)?.sets?.[setKey(name)] ?? 0,
    ask: (t, q) => {
      const c = table.combat;
      if (!c || !c.order.some((x) => x.tokenId === t.id) || (c.choices?.length ?? 0) >= MAX_CHOICES_WAITING) return false;
      (c.choices ??= []).push({
        id: newId(),
        tokenId: t.id,
        ...(q.other && q.other.id !== t.id ? { otherId: q.other.id } : {}),
        defId: q.defId,
        name: q.name,
        stacks: q.stacks,
        choices: q.choices,
        fallback: q.fallback,
        round: c.round,
        turn: c.turn,
      });
      return true;
    },
    skipTurn: (t, turns = 1, now = false) => {
      const c = table.combat;
      if (!c || !c.order.some((x) => x.tokenId === t.id)) return;
      // "Skip their current turn": during their own Combat Actions, the turn ends once this action is done.
      const endsNow = now && c.phase === "actions" && activeToken(table)?.id === t.id && !c.endNow;
      if (endsNow) c.endNow = t.id;
      // Several skips don't add up: the longest one wins.
      const want = turns - (endsNow ? 1 : 0);
      const have = (c.skip ?? []).filter((id) => id === t.id).length;
      for (let i = have; i < want; i++) (c.skip ??= []).push(t.id);
      if (endsNow) log(table, `  ${t.name}'s turn ends${want > 0 ? `, and they will skip their next ${want === 1 ? "turn" : `${want} turns`}` : ""}.`);
      else if (want > have) log(table, `  ${t.name} will skip their next ${want === 1 ? "turn" : `${want} turns`}.`);
    },
    moved: (t) => {
      const from = table.combat?.turnFrom?.[t.id];
      return from ? moveCost(from, t) : 0;
    },
    uniquePages,
    distance,
    unpanic: (t) => recoverFromPanic(table, t),
    nearby: (event, t, ev) => nearby(table, event, t, ev),
    speedDice: (t, n) => {
      const entry = table.combat?.order.find((x) => x.tokenId === t.id);
      if (!entry || !n) return;
      const dice = Math.max(0, Math.min(10, entry.dice + n));
      entry.baseDice = Math.max(0, (entry.baseDice ?? entry.dice) + (dice - entry.dice));
      entry.dice = dice;
      log(table, `  ${t.name} now has ${dice} Speed ${dice === 1 ? "Die" : "Dice"}.`);
    },
  };
}

/** Runs a moment's rules for a character. "They", the die and its owner come in `opts`. */
function trigger(table: TableState, when: When, holder: Token, opts: TriggerOptions<Token> = {}) {
  const result = runTrigger(effectOps(table), when, holder, opts);
  if (when !== "use" && opts.page) laterDiceChanges(table, holder, opts.page, result, opts);
  return result;
}

/**
 * "Dice on the Page gain Power" and the like from a die's rule after the Page was used ("When this die
 * wins a Clash: the next die gets +2 Power"): they go onto the Page's slot, with its On Use changes,
 * so its dice still to roll get them. Only the Page's owner's rules change its dice.
 */
function laterDiceChanges(table: TableState, holder: Token, page: Page, r: TriggerResult, opts: TriggerOptions<Token>) {
  const c = table.combat;
  if (!c || !(Object.keys(r.pageDice).length || Object.keys(r.pageMax).length || Object.keys(r.pageMin).length)) return;
  const slot = liveSlot(table, holder, page, opts.nth);
  if (!slot) return;
  for (const [field, rec] of [["power", r.pageDice], ["max", r.pageMax], ["min", r.pageMin]] as const) {
    const merged: Record<string, number> = { ...slot[field] };
    for (const [id, n] of Object.entries(rec)) merged[id] = (merged[id] ?? 0) + n;
    for (const id of Object.keys(merged)) if (!merged[id]) delete merged[id];
    if (Object.keys(merged).length) slot[field] = merged;
    else delete slot[field];
  }
}

/** The slot a character's Page is being played from, while it resolves (none if it can't be told apart from another copy). */
function liveSlot(table: TableState, owner: Token, page: Page | undefined, nth: number | undefined): SlottedPage | undefined {
  const c = table.combat;
  if (!page || !c) return undefined;
  const found = c.slots.filter((s) => s.ownerId === owner.id && c.pages[s.pageId] === page && s.nth === nth);
  return found.length === 1 ? found[0] : undefined;
}

type RollFx = Pick<TriggerResult, "advantage" | "min" | "rollMax" | "rerollMin">;

/** What a die ignoring changes to its Power, Min and Max leaves out, for the log. */
const ignoredText = (ignore: number) =>
  ignore === IGNORE_GAINS ? "anything that raises its Power, Min or Max" : ignore === IGNORE_LOSSES ? "anything that lowers its Power, Min or Max" : "changes to its Power, Min and Max";

/**
 * A die roll from 1 (plus any raised Min) to its size. Advantage rolls one die more than its count
 * and keeps the highest; Disadvantage the same, keeping the lowest (they cancel each other out
 * first). Effects can also make it roll its Max, or roll again once on its Min.
 */
function rollWith(table: TableState, owner: Token, sides: number, fx: RollFx, purpose: RollPurpose = "die", key?: string): number {
  const max = Math.max(1, sides);
  const min = Math.max(1, Math.min(max, 1 + fx.min));
  if (panicType(owner) === 1) {
    log(table, `  ${owner.name} is Panicking: the die rolls its Min (${min}).`);
    return min;
  }
  if (fx.rollMax) {
    log(table, `  ${owner.name}'s die rolls its Max (${max}).`);
    return max;
  }
  const once = () => {
    const one = () => {
      const fixed = fixedRoll(max, owner.id, purpose, key);
      return fixed !== undefined ? Math.max(min, fixed) : min + rollDie(max - min + 1) - 1;
    };
    if (!fx.advantage) return one();
    const rolls = Array.from({ length: Math.min(10, Math.abs(fx.advantage)) + 1 }, one);
    const kept = fx.advantage > 0 ? Math.max(...rolls) : Math.min(...rolls);
    log(table, `  ${owner.name} rolls with ${fx.advantage > 0 ? "advantage" : "disadvantage"}: ${rolls.slice(0, -1).join(", ")} and ${rolls[rolls.length - 1]}, keeps ${kept}.`);
    return kept;
  };
  const roll = once();
  if (!fx.rerollMin || roll !== min || min === max) return roll;
  const again = once();
  log(table, `  ${owner.name} rolled the Min (${roll}) and rolls again: ${again}.`);
  return again;
}

// ---- Dice Clashes (Act 3, "Dice") ----

interface LiveDie {
  die: Dice;
  owner: Token;
  pageType: Page["type"];
  /** The Page it's on, for effects that ask about it. */
  play?: PagePlay;
}

/**
 * Final Power = roll + Base Power, plus anything the roller's effects add (e.g. Strength) and the
 * opponent's take away (Enemy Power Down). Effects can also change the die's Max or give advantage.
 */
interface RollTriggers {
  mine: TriggerResult;
  theirs?: TriggerResult;
}

/** The rules that run as a die is rolled: the roller's ("When I roll a die") and the other side's ("When someone rolls against me"). */
function rollTriggers(table: TableState, d: Dice, owner: Token, other?: Token, play: PagePlay = {}): RollTriggers {
  const page = { page: play.page, nth: play.nth };
  const mine = trigger(table, "roll", owner, { other, die: d, ...page });
  const theirs = other ? trigger(table, "theyRoll", other, { other: owner, die: d, dieIsMine: false, ...page }) : undefined;
  return { mine, theirs };
}

/** "Ignore changes … on the die it clashes with": what a die's roll rules make the other die in the Clash ignore. */
const ignoreForOther = (t: RollTriggers | undefined) => (t ? t.mine.ignoreThem | (t.theirs?.ignoreThem ?? 0) : 0);

/**
 * `pre`: the roll rules, when they already ran (both dice of a Clash run theirs before either rolls,
 * so each can make the other ignore changes). `otherIgnore`: what the die it clashes with makes it ignore.
 */
function rollPower(table: TableState, d: Dice, owner: Token, other?: Token, play: PagePlay = {}, pre?: RollTriggers, otherIgnore = 0): number {
  const page = { page: play.page, nth: play.nth };
  const { mine, theirs } = pre ?? rollTriggers(table, d, owner, other, play);
  // The Page's dice changes, as they are now: an earlier die's rules can have changed this one's
  // ("the next die gets +2 Power"). Counter Dice took theirs when they were made.
  const slot = d.counter ? undefined : liveSlot(table, owner, play.page, play.nth);
  const used = slot ? usedFx(slot) : play;
  // "Ignore changes to the die's Power, Min and Max", from either side's rules (or the other die's): those changes are left out.
  const ignore = mine.ignore | (theirs?.ignore ?? 0) | otherIgnore;
  const min = sumChanges([changeOf(mine, "min"), changeOf(theirs, "min"), changeBy(used.min?.[d.id])], ignore);
  // "Increase the Max of dice on the Page", from when the Page was used: 2-10 becomes 2-11.
  const max = sumChanges([changeOf(mine, "max"), changeOf(theirs, "max"), changeBy(used.max?.[d.id])], ignore);
  const fx: RollFx = {
    // A Ranged Page fired without Ammo, a Non-Lethal Blow and a thrown Weapon roll every die with disadvantage.
    advantage: mine.advantage + (theirs?.advantage ?? 0) - (play.page?.noAmmo ? 1 : 0) - (play.page?.nonLethal ? 1 : 0) - (play.page?.thrown ? 1 : 0),
    min: min.total,
    rollMax: mine.rollMax || !!theirs?.rollMax,
    rerollMin: mine.rerollMin || !!theirs?.rerollMin,
  };
  const sides = d.sides + max.total;
  // `key`: the die's id, so a die its player rolled by hand (shared/handDice.ts) finds its face.
  const roll = rollWith(table, owner, sides, fx, "die", d.id);
  const power = roll + d.basePower;
  // After the roll: "After I roll a die" and "When a die of mine rolls its Max" can still change its Power.
  const event = { amount: roll };
  const rolled = trigger(table, "rolled", owner, { other, die: d, event, ...page });
  const maxed = roll >= Math.max(1, sides) ? trigger(table, "rollMax", owner, { other, die: d, event, ...page }) : undefined;
  // Power the die was given when its Page was used ("Dice on the Page gain Power").
  const onUse = used.power?.[d.id] ?? 0;
  if (onUse) log(table, `  ${owner.name}'s die ${onUse > 0 ? "+" : "−"}${Math.abs(onUse)} Power (from effects on its Page).`);
  const changes = sumChanges([changeOf(mine, "power"), changeOf(theirs, "power"), changeOf(rolled, "power"), changeOf(maxed, "power"), changeBy(onUse)], ignore);
  if (min.ignored || max.ignored || changes.ignored) log(table, `  ${owner.name}'s die ignores ${ignoredText(ignore)}.`);
  const bonus = changes.total;
  const final = bonus ? Math.max(0, power + bonus) : power;
  const out = play.cover ? partialCover(table, final) : final;
  // "Why?": what changed the die's Power, by name (shared/why.ts). Logged before the line it explains.
  const ignored = min.ignored || max.ignored || changes.ignored;
  const why = powerWhyLine({
    who: owner.name,
    final: out,
    rolled: power,
    range: [d.basePower + 1 + Math.max(0, fx.min), d.basePower + Math.max(1, sides)],
    mine: ignore ? undefined : [...(mine.why ?? []), ...(rolled.why ?? []), ...(maxed?.why ?? [])],
    theirs: ignore ? undefined : theirs?.why,
    theirName: other?.name,
    onUse: ignore ? undefined : onUse,
    cover: out - final || undefined,
    ignored,
  });
  if (why) log(table, why);
  return out;
}

/** Partial Cover takes 2 off a Ranged Page's Final Power, but never takes it below 1. */
function partialCover(table: TableState, power: number): number {
  const after = Math.max(Math.min(power, 1), power - PARTIAL_COVER);
  if (after !== power) log(table, `  Partial Cover: ${power} → ${after}.`);
  return after;
}

/** How far a Melee Page reaches, for the Ranged Page rules ("outside of the target's Weapon Range"). */
const meleeReach = (page: Page | undefined) => pageRange(page ?? { type: "melee" });

interface ClashOutcome {
  winner: "a" | "b" | "draw";
  /** The Final Powers rolled. */
  fa: number;
  fb: number;
  /** What happens to each die afterwards: gone, reused as the current die, or moved to the bottom of its page. */
  a: "gone" | "recycle" | "bottom";
  b: "gone" | "recycle" | "bottom";
}

/**
 * Two Dice clash: higher Final Power wins, equal is a Draw (both Negated), Evade vs Evade is
 * always a Draw. Applies damage, Stagger and Sanity as the ruleset describes.
 */
function clashDice(
  table: TableState,
  a: LiveDie,
  b: LiveDie,
  faGiven?: number,
  /** What a's roll rules (when a already rolled) make b ignore. */
  aIgnoresForB = 0,
): ClashOutcome {
  // Both dice's roll rules run before either rolls, so either can make the other ignore changes.
  const ta = faGiven === undefined ? rollTriggers(table, a.die, a.owner, b.owner, a.play) : undefined;
  const tb = rollTriggers(table, b.die, b.owner, a.owner, b.play);
  const fa = faGiven ?? rollPower(table, a.die, a.owner, b.owner, a.play, ta, ignoreForOther(tb));
  const fb = rollPower(table, b.die, b.owner, a.owner, b.play, tb, faGiven === undefined ? ignoreForOther(ta) : aIgnoresForB);
  const desc = `${a.owner.name}'s ${diceText(a.die)} (${fa}) vs ${b.owner.name}'s ${diceText(b.die)} (${fb})`;
  if (fa === fb || (a.die.kind === "evade" && b.die.kind === "evade")) {
    log(table, ` ${desc}: Draw, both Negated.`);
    return { winner: "draw", a: "gone", b: "gone", fa, fb };
  }
  const aWins = fa > fb;
  const [w, l, fw, fl] = aWins ? [a, b, fa, fb] : [b, a, fb, fa];
  log(table, ` ${desc}: ${w.owner.name} wins.`);
  const wPlay: PagePlay = { ...w.play, oneSided: false };
  changeSanity(table, w.owner, 1);
  changeSanity(table, l.owner, -1);
  let wKeep: ClashOutcome["a"] = "gone";

  if (isOffensive(w.die.kind)) {
    if (isOffensive(l.die.kind)) {
      // Melee vs Ranged: the winning melee die deals no damage; it's recycled to the bottom of the page.
      if (w.pageType === "melee" && l.pageType === "ranged") {
        log(table, `  Melee beats Ranged: the die is recycled to the bottom of the Page.`);
        wKeep = "bottom";
      } else dealDamage(table, l.owner, fw, w.die.kind, w.owner, w.die, wPlay);
    } else if (l.die.kind === "block") {
      // A losing Block reduces the damage (before Type Resistance) by its Final Power.
      dealDamage(table, l.owner, Math.max(0, fw - fl), w.die.kind, w.owner, w.die, wPlay);
    } else dealDamage(table, l.owner, fw, w.die.kind, w.owner, w.die, wPlay);
  } else if (w.die.kind === "block") {
    if (isOffensive(l.die.kind)) {
      // A Ranged attacker outside the Melee target's range takes no Stagger damage from a winning Block.
      const rangedSafe = l.pageType === "ranged" && w.pageType === "melee" && distance(l.owner, w.owner) > meleeReach(w.play?.page);
      if (rangedSafe) log(table, `  ${l.owner.name} is out of melee range: no Stagger damage.`);
      else staggerDamage(table, l.owner, fw - fl, { attack: true, by: w.owner }, w.die);
    } else staggerDamage(table, l.owner, fw, { attack: true, by: w.owner }, w.die);
  } else if (w.die.kind === "evade") {
    recoverStagger(table, w.owner, fw);
    if (isOffensive(l.die.kind)) wKeep = "recycle";
  }
  trigger(table, "clashWin", w.owner, { other: l.owner, die: w.die, page: w.play?.page, nth: w.play?.nth });
  trigger(table, "clashLose", l.owner, { other: w.owner, die: l.die, page: l.play?.page, nth: l.play?.nth });
  return aWins ? { winner: "a", a: wKeep, b: "gone", fa, fb } : { winner: "b", a: "gone", b: wKeep, fa, fb };
}

const fxDie = (d: Dice, power: number): FxDie => ({ kind: d.kind, sides: d.sides, basePower: d.basePower, power, ...(d.counter ? { counter: true } : {}), ...(d.vfxId ? { vfx: d.vfxId } : {}) });

/** Resources and statuses of these tokens right now, for the animation to show at the right moment. */
const fxState = (...tokens: Token[]): FxState =>
  Object.fromEntries(tokens.map((t) => [t.id, { resources: { ...t.resources }, ...(t.status ? { status: { ...t.status } } : {}) }]));

/** Status Effects going off kept for screens to catch up on: enough for one busy clash. */
export const MAX_PROCS = 16;

/** Remember a resolution for the clash animation; only the latest few are kept. */
/** E.G.O. Pages resolving right now (their combat.pages ids), so their animation can say so for the cinematic. */
let egoPages = new Set<string>();

function recordFx(c: CombatState, fx: Omit<ClashFx, "id">) {
  if (fx.rounds.length === 0) return;
  tallyFx(c, fx);
  c.fxSeq = (c.fxSeq ?? 0) + 1;
  const full: ClashFx = { ...fx, id: c.fxSeq };
  if (fx.idA && egoPages.has(fx.idA)) full.egoA = true;
  if (fx.idB && egoPages.has(fx.idB)) full.egoB = true;
  c.fx = [...(c.fx ?? []), full].slice(-8);
  engineCtx?.onClash?.(full);
}

/**
 * Add a resolution to each character's tally for the combat summary (shared/discord.ts): Clashes
 * won, the best die they rolled, and the Health their opponents lost, step by step.
 */
export function tallyFx(c: CombatState, fx: Pick<ClashFx, "a" | "b" | "rounds" | "before" | "targets">) {
  const tally = (c.tally ??= {});
  const t = (id: string) => (tally[id] ??= { won: 0, dealt: 0, best: 0 });
  const best = (id: string, ...dice: (FxDie | undefined)[]) => {
    for (const d of dice) if (d && d.power > t(id).best) t(id).best = d.power;
  };
  const mass = !!fx.targets?.length;
  let prev = fx.before;
  for (const r of fx.rounds) {
    best(fx.a, r.a, ...(r.aDice ?? []));
    if (!mass) best(fx.b, r.b);
    if (!mass && r.result === "a") t(fx.a).won++;
    if (!mass && r.result === "b") t(fx.b).won++;
    for (const [id, side] of Object.entries(r.vs ?? {})) {
      best(id, side.die, ...(side.dice ?? []));
      if (side.result === "a") t(fx.a).won++;
      if (side.result === "b") t(id).won++;
    }
    if (prev && r.after) {
      for (const [id, now] of Object.entries(r.after)) {
        const lost = (prev[id]?.resources.hp ?? now.resources.hp) - now.resources.hp;
        if (lost <= 0) continue;
        // Whoever lost Health took it from the other side: the attacker, or (in a Clash) the defender.
        if (id !== fx.a) t(fx.a).dealt += lost;
        else if (!mass) t(fx.b).dealt += lost;
      }
    }
    if (r.after) prev = r.after;
  }
}

/**
 * Remember an Effect going off, for its VFX; only the latest few are kept. A Dice effect (or a Page's
 * On Use effect) says so with `die`, and names who it went off against, if anyone.
 */
/** "Let them choose" Effects waiting at once; past this, a new one takes its fallback right away. */
export const MAX_CHOICES_WAITING = 8;

export function recordProc(c: CombatState, tokenId: string, defId: string, dieFx?: { die: true; otherId?: string; self?: true; hue?: number }) {
  c.procSeq = (c.procSeq ?? 0) + 1;
  const proc: EffectProc = { id: c.procSeq, tokenId, defId };
  if (dieFx) {
    proc.die = true;
    if (dieFx.self) proc.self = true;
    if (dieFx.hue) proc.hue = dieFx.hue;
    if (dieFx.otherId && dieFx.otherId !== tokenId) proc.otherId = dieFx.otherId;
  }
  c.procs = [...(c.procs ?? []), proc].slice(-MAX_PROCS);
}

/** Unused Defensive Dice become Counter Dice on their owner. */
function storeCounter(c: CombatState, owner: Token, die: Dice, pageId: string, slotId?: string) {
  (c.counters[owner.id] ??= []).push({ id: newId(), die: { ...die, counter: true }, pageId, ...(slotId ? { slotId } : {}) });
}

/** What a slotted Page's dice got On Use, for rolling them. */
const usedFx = (s: SlottedPage): Pick<PagePlay, "power" | "max" | "min"> => ({ ...(s.power ? { power: s.power } : {}), ...(s.max ? { max: s.max } : {}), ...(s.min ? { min: s.min } : {}) });

/**
 * "On Use": a slotted Page's On Use effects run once, as it begins its Clash (or hits One-Sided, or an
 * Instant Page goes off), not when its Light is paid at slotting. The character's effects run first,
 * then the Page's own On Use effects, then each of its dice's Dice effects. "They" is who it's used on.
 * A Page that never begins (Negated, its owner down, no target left) never runs them.
 */
function usePage(table: TableState, slot: SlottedPage | undefined, usedOn: Token | undefined) {
  const c = table.combat!;
  if (!slot?.onUse) return;
  delete slot.onUse;
  const page = c.pages[slot.pageId];
  const token = table.tokens[slot.ownerId];
  if (!page || !token) return;
  if (page.thrown) throwLands(table, slot, token, page, usedOn);
  const nth = slot.nth;
  // Power and Max for the Page's dice ("Dice on the Page gain Power", "Increase the Max…"), added up from every On Use rule.
  const power: Record<string, number> = { ...slot.power };
  const max: Record<string, number> = { ...slot.max };
  const min: Record<string, number> = { ...slot.min };
  const add = (r: TriggerResult) => {
    for (const [id, n] of Object.entries(r.pageDice)) power[id] = (power[id] ?? 0) + n;
    for (const [id, n] of Object.entries(r.pageMax)) max[id] = (max[id] ?? 0) + n;
    for (const [id, n] of Object.entries(r.pageMin)) min[id] = (min[id] ?? 0) + n;
  };
  add(trigger(table, "use", token, { other: usedOn, page, nth }));
  if (page.effectIds?.length) add(trigger(table, "use", token, { other: usedOn, only: "die", itemEffects: page.effectIds, page, nth }));
  // The Page's own VFX play once as it's used, like a Dice effect's: on its user, or on its target.
  // A Page with no VFX of its own plays its Weapon's (Equipment.vfxId), if the Weapon has one.
  const vfxIds = page.vfxIds?.length ? page.vfxIds : page.weaponVfx ? [page.weaponVfx] : [];
  for (const vfxId of vfxIds) recordProc(c, token.id, directVfxKey(vfxId), { die: true, otherId: usedOn?.id, ...(page.vfxHue ? { hue: page.vfxHue } : {}) });
  for (const d of page.dice) add(trigger(table, "use", token, { other: usedOn, die: d, only: "die", page, nth }));
  for (const rec of [power, max, min]) for (const id of Object.keys(rec)) if (!rec[id]) delete rec[id];
  if (Object.keys(power).length) slot.power = power;
  else delete slot.power;
  if (Object.keys(max).length) slot.max = max;
  else delete slot.max;
  if (Object.keys(min).length) slot.min = min;
  else delete slot.min;
  // Its Counter Dice went onto the character when it was slotted: those still waiting get the same.
  for (const counter of c.counters[token.id] ?? []) {
    if (counter.slotId !== slot.id) continue;
    delete counter.slotId;
    const id = counter.die.id;
    if (power[id] || max[id]) counter.die = { ...counter.die, basePower: counter.die.basePower + (power[id] ?? 0), sides: counter.die.sides + (max[id] ?? 0) };
  }
  nearby(table, "uses", token);
}

// ---- Resolving Pages (Act 8, "Resolve Slotted Pages") ----

/**
 * One die of a One-Sided Attack, already rolled: their oldest Counter Die answers it, if they have one;
 * otherwise an Offensive die hits and a Defensive one becomes the attacker's Counter Die (nothing to show).
 * A Counter Die that wins stays first and answers the next die too; one that loses or Draws is spent.
 * Counter Dice used against a Page are added to `used`, to be lost when the Page finishes.
 */
function oneSidedDie(table: TableState, attacker: Token, target: Token, page: Page, die: Dice, fp: number, play: PagePlay, used: Set<string>, ignoreForCounter = 0): Omit<FxRound, "after"> | undefined {
  const c = table.combat!;
  const counter = (c.counters[target.id] ?? [])[0];
  if (counter) {
    used.add(counter.id);
    const counterPage = c.pages[counter.pageId];
    const out = clashDice(
      table,
      { die, owner: attacker, pageType: page.type, play },
      { die: counter.die, owner: target, pageType: counterPage?.type ?? "melee", play: { page: counterPage } },
      fp,
      ignoreForCounter,
    );
    // "On Clash Win, Counter Dice are Recycled": it answers the next die too. Otherwise it's spent.
    if (out.winner !== "b") c.counters[target.id] = (c.counters[target.id] ?? []).filter((x) => x.id !== counter.id);
    return { a: fxDie(die, out.fa), b: fxDie(counter.die, out.fb), result: out.winner };
  }
  if (!isOffensive(die.kind)) {
    storeCounter(c, attacker, die, page.id);
    return undefined;
  }
  log(table, ` ${attacker.name}'s ${diceText(die)} (${fp}) hits ${target.name}.`);
  dealDamage(table, target, fp, die.kind, attacker, die, { ...play, oneSided: true });
  return { a: fxDie(die, fp), result: "hit" };
}

/** Counter Dice used against a Page are lost at the end of its resolution. */
function spendCounters(c: CombatState, target: Token, used: Set<string>) {
  if (used.size) c.counters[target.id] = (c.counters[target.id] ?? []).filter((x) => !used.has(x.id));
}

/**
 * A One-Sided Attack: each die hits the target top to bottom. The target's Counter Dice answer
 * automatically, in the order they were made; any used are lost when the page finishes.
 */
function oneSided(table: TableState, attacker: Token, target: Token, page: Page, dice: Dice[], nth?: number, cover?: boolean, fx: Pick<PagePlay, "power" | "max"> = {}) {
  const c = table.combat!;
  const used = new Set<string>();
  const rounds: FxRound[] = [];
  const before = fxState(attacker, target);
  for (const die of dice) {
    if (knockedOut(target) || down(attacker)) break;
    const play: PagePlay = { page, nth, ...(cover ? { cover } : {}), ...fx };
    const pre = rollTriggers(table, die, attacker, target, play);
    const fp = rollPower(table, die, attacker, target, play, pre);
    const round = oneSidedDie(table, attacker, target, page, die, fp, play, used, ignoreForOther(pre));
    if (round) rounds.push({ ...round, after: fxState(attacker, target) });
  }
  spendCounters(c, target, used);
  recordFx(c, { a: attacker.id, b: target.id, pageA: page.name, idA: page.id, rounds, before });
}

/** Two Pages clash: their dice clash top to bottom until one side runs out. */
function clashPages(table: TableState, a: SlottedPage, b: SlottedPage) {
  const c = table.combat!;
  const owner = (s: SlottedPage) => table.tokens[s.ownerId];
  const pa = c.pages[a.pageId];
  const pb = c.pages[b.pageId];
  const ta = owner(a);
  const tb = owner(b);
  log(table, `Clash: ${ta.name}'s ${pa.name} vs ${tb.name}'s ${pb.name}.`);
  fireAmmo(table, a);
  fireAmmo(table, b);
  // A Ranged Page whose target the GM marked in Partial Cover rolls 2 lower.
  const playOf = (s: SlottedPage, p: Page): PagePlay => ({ page: p, nth: s.nth, ...(p.type === "ranged" && s.cover === "partial" ? { cover: true } : {}), ...usedFx(s) });
  const qa: LiveDie[] = pa.dice.filter((d) => !d.counter).map((die) => ({ die, owner: ta, pageType: pa.type, play: playOf(a, pa) }));
  const qb: LiveDie[] = pb.dice.filter((d) => !d.counter).map((die) => ({ die, owner: tb, pageType: pb.type, play: playOf(b, pb) }));
  const rounds: FxRound[] = [];
  const before = fxState(ta, tb);

  /** A Ranged Page with only Defensive Dice left, out of the Melee target's range, turns the target's Offensive Dice into Counter Dice. */
  const rangedEscape = () => {
    for (const [mine, theirs, me, them] of [
      [qa, qb, ta, tb],
      [qb, qa, tb, ta],
    ] as const) {
      const myType = mine === qa ? pa.type : pb.type;
      const theirPage = mine === qa ? pb : pa;
      // Only while the Ranged Page still has dice: once it's spent, the Melee Page's leftovers become Counter Dice below.
      if (myType === "ranged" && theirPage.type === "melee" && mine.length && !mine.some((d) => isOffensive(d.die.kind)) && distance(me, them) > meleeReach(theirPage)) {
        const converted = theirs.filter((d) => isOffensive(d.die.kind));
        if (!converted.length) continue;
        theirs.splice(0, theirs.length, ...theirs.filter((d) => !isOffensive(d.die.kind)));
        for (const d of converted) storeCounter(c, them, d.die, theirPage.id);
        log(table, `  ${me.name} is out of melee range: ${them.name}'s Offensive Dice become Counter Dice.`);
      }
    }
  };

  for (let guard = 0; qa.length && qb.length && guard < 200; guard++) {
    if (down(ta) || down(tb)) break;
    const out = clashDice(table, qa[0], qb[0]);
    rounds.push({ a: fxDie(qa[0].die, out.fa), b: fxDie(qb[0].die, out.fb), result: out.winner, after: fxState(ta, tb) });
    for (const [q, fate] of [
      [qa, out.a],
      [qb, out.b],
    ] as const) {
      if (fate === "gone") q.shift();
      else if (fate === "bottom") q.push(q.shift()!);
    }
    rangedEscape();
  }
  // Leftover dice: Offensive ones hit One-Sided (Counter Dice don't answer inside a clash);
  // Defensive ones become Counter Dice. A Melee Page's leftovers against a Ranged Page outside its
  // Weapon Range can't reach: they all become Counter Dice.
  for (const [q, me, them, page, other] of [
    [qa, ta, tb, pa, pb],
    [qb, tb, ta, pb, pa],
  ] as const) {
    if (q.length && page.type === "melee" && other.type === "ranged" && !down(me) && distance(me, them) > meleeReach(page)) {
      log(table, `  ${them.name} is out of ${me.name}'s range: ${me.name}'s ${q.length === 1 ? "last die becomes a Counter Die" : `${q.length} remaining dice become Counter Dice`}.`);
      for (const d of q) storeCounter(c, me, d.die, page.id);
      continue;
    }
    for (const d of q) {
      if (down(me) || knockedOut(them)) break;
      if (isOffensive(d.die.kind)) {
        const fp = rollPower(table, d.die, me, them, d.play);
        log(table, ` ${me.name}'s ${diceText(d.die)} (${fp}) hits ${them.name} unopposed.`);
        dealDamage(table, them, fp, d.die.kind, me, d.die, { ...d.play, oneSided: true });
        rounds.push({ [me === ta ? "a" : "b"]: fxDie(d.die, fp), result: "hit", after: fxState(ta, tb) });
      } else storeCounter(c, me, d.die, page.id);
    }
  }
  recordFx(c, { a: ta.id, b: tb.id, pageA: pa.name, pageB: pb.name, idA: pa.id, idB: pb.id, rounds, before });
}

/** The page on a target's chosen Speed Die, or one clashing with this Mass Attack. */
function defendingPage(c: CombatState, mass: SlottedPage, targetId: string, die: number) {
  return c.slots.find((s) => s.ownerId === targetId && s.id !== mass.id && (s.clashWith === mass.id || s.die === die) && !isMassAttack(c.pages[s.pageId]?.type));
}

/**
 * A Mass Attack. Every die is rolled once, and that Final Power is both its check against each
 * target's Page and the damage it deals. Summation rolls all its dice together and sums them against
 * each target's Page summed; the dice then land one by one with the same numbers. Individual rolls
 * each die in turn and meets each target's next die with it. Every target plays at once in one animation.
 * Counter Dice aren't rolled against a Mass Attack; the targets keep them for later.
 */
function resolveMass(table: TableState, slot: SlottedPage) {
  const c = table.combat!;
  const owner = table.tokens[slot.ownerId];
  const page = c.pages[slot.pageId];
  const dice = page.dice.filter((d) => !d.counter);
  const targets = slot.targets.map((t) => ({ ref: t, token: table.tokens[t.tokenId] })).filter((t) => t.token && !knockedOut(t.token));
  const downed = slot.targets.map((x) => table.tokens[x.tokenId]).filter((t): t is Token => revivable(table, t));
  log(table, `${owner.name} unleashes ${page.name} (${page.type === "massSummation" ? "Summation" : "Individual"}) on ${[...targets.map((t) => t.token), ...downed].map((t) => t.name).join(", ")}.`);
  // Knocked Out targets (under the Knocked Out rules) take nothing, but an Offensive Die brings their Death closer.
  if (dice.some((d) => isOffensive(d.kind))) for (const t of downed) koTick(table, t, `${page.name} lands on ${t.name}, who is Knocked Out`);
  usePage(table, slot, targets[0]?.token ?? downed[0]);
  const play: PagePlay = { page, nth: slot.nth, ...usedFx(slot) };
  const tokens = [owner, ...targets.map((t) => t.token)];
  const before = fxState(...tokens);
  const rounds: FxRound[] = [];
  const pages: Record<string, string> = {};
  const pageIds: Record<string, string> = {};
  /** The attacker's side of a step: lands if it hit anyone, otherwise it lost. */
  const push = (round: Omit<FxRound, "result" | "after">) => {
    const sides = Object.values(round.vs ?? {});
    if (!sides.length) return;
    const landed = sides.some((v) => v.result === "a" || v.result === "hit");
    const result = landed ? "hit" : sides.every((v) => v.result === "draw") ? "draw" : "b";
    rounds.push({ ...round, result, after: fxState(...tokens) });
  };
  /**
   * One die, already rolled, landing on these targets at once. Counter Dice don't answer a Mass
   * Attack. An Offensive die hits each of them; a Defensive one has no one to clash with and becomes
   * one Counter Die on the attacker, not one per target.
   */
  const land = (die: Dice, fp: number, on: Token[], vs: Record<string, FxMassSide>) => {
    const live = on.filter((t) => !knockedOut(t));
    if (!live.length || down(owner)) return;
    if (!isOffensive(die.kind)) return storeCounter(c, owner, die, page.id);
    for (const t of live) {
      if (down(owner)) break;
      log(table, ` ${owner.name}'s ${diceText(die)} (${fp}) hits ${t.name}.`);
      dealDamage(table, t, fp, die.kind, owner, die, { ...play, oneSided: true });
      vs[t.id] = { result: "hit" };
    }
  };

  if (page.type === "massSummation") {
    // All the dice at once: the sum is the check, and each die then lands with its own number.
    const powers = dice.map((d) => rollPower(table, d, owner, undefined, play));
    const total = powers.reduce((x, y) => x + y, 0);
    const check: Record<string, FxMassSide> = {};
    const hit: Token[] = [];
    for (const { ref, token } of targets) {
      const defence = defendingPage(c, slot, token.id, ref.die);
      if (defence) fireAmmo(table, defence);
      usePage(table, defence, owner);
      if (!defence) {
        hit.push(token);
        check[token.id] = { result: "hit" };
        continue;
      }
      const dp = c.pages[defence.pageId];
      pages[token.id] = dp.name;
      pageIds[token.id] = dp.id;
      const theirDice = dp.dice.filter((d) => !d.counter);
      const theirPowers = theirDice.map((d) => rollPower(table, d, token, owner, { page: dp, nth: defence.nth, ...usedFx(defence) }));
      const theirs = theirPowers.reduce((x, y) => x + y, 0);
      const fx = theirDice.map((d, i) => fxDie(d, theirPowers[i]));
      log(table, ` Summation: ${owner.name} ${total} vs ${token.name}'s ${dp.name} ${theirs}.`);
      if (theirs < total) {
        log(table, `  ${token.name}'s ${dp.name} is Negated.`);
        removeSlot(c, defence);
        hit.push(token);
        check[token.id] = { dice: fx, result: "a" };
      } else {
        // Equal to or higher: the target isn't affected by the Mass Attack.
        log(table, `  ${theirs === total ? "Tie: " : ""}${token.name} is unaffected.`);
        delete defence.clashWith;
        check[token.id] = { dice: fx, result: theirs === total ? "draw" : "b" };
      }
    }
    push({ aDice: dice.map((d, i) => fxDie(d, powers[i])), vs: check });
    dice.forEach((die, i) => {
      if (down(owner)) return;
      const vs: Record<string, FxMassSide> = {};
      land(die, powers[i], hit, vs);
      push({ a: fxDie(die, powers[i]), vs });
    });
  } else {
    // Individual: each die is rolled in turn and meets each target's next die with that one number;
    // a lower target die is Negated and the Mass die lands, otherwise it doesn't land on them.
    const queues = new Map(
      targets.map(({ ref, token }) => {
        const defence = defendingPage(c, slot, token.id, ref.die);
        if (defence) fireAmmo(table, defence);
        usePage(table, defence, owner);
        if (defence) {
          pages[token.id] = c.pages[defence.pageId].name;
          pageIds[token.id] = defence.pageId;
        }
        return [token.id, { defence, dice: defence ? c.pages[defence.pageId].dice.filter((d) => !d.counter) : [] }];
      }),
    );
    for (const die of dice) {
      if (down(owner)) break;
      const pre = rollTriggers(table, die, owner, undefined, play);
      const fp = rollPower(table, die, owner, undefined, play, pre);
      const vs: Record<string, FxMassSide> = {};
      const unopposed: Token[] = [];
      for (const { token } of targets) {
        if (knockedOut(token)) continue;
        const q = queues.get(token.id)!;
        const theirs = q.dice.shift();
        if (!theirs) {
          unopposed.push(token);
          continue;
        }
        const tf = rollPower(table, theirs, token, owner, { page: q.defence ? c.pages[q.defence.pageId] : undefined, nth: q.defence?.nth, ...(q.defence ? usedFx(q.defence) : {}) }, undefined, ignoreForOther(pre));
        log(table, ` ${owner.name}'s ${diceText(die)} (${fp}) vs ${token.name}'s ${diceText(theirs)} (${tf}).`);
        if (tf >= fp) {
          vs[token.id] = { die: fxDie(theirs, tf), result: tf === fp ? "draw" : "b" };
          continue;
        }
        log(table, `  ${token.name}'s die is Negated.`);
        vs[token.id] = { die: fxDie(theirs, tf), result: "a" };
        if (isOffensive(die.kind)) {
          log(table, ` ${owner.name}'s ${diceText(die)} (${fp}) hits ${token.name}.`);
          dealDamage(table, token, fp, die.kind, owner, die, { ...play, oneSided: true });
        }
      }
      // Unopposed, it lands One-Sided (Counter Dice don't answer a Mass Attack).
      land(die, fp, unopposed, vs);
      push({ a: fxDie(die, fp), vs });
    }
    for (const q of queues.values()) if (q.defence) removeSlot(c, q.defence);
  }
  if (targets.length) recordFx(c, { a: owner.id, b: targets[0].token.id, pageA: page.name, idA: page.id, targets: targets.map((t) => t.token.id), pages, ...(Object.keys(pageIds).length ? { ids: pageIds } : {}), rounds, before });
}

/** Resolve one slotted Page: clashing, Mass, or One-Sided. Returns false if it has to wait. */
/**
 * Planning only (shared/autopilot.ts): resolves one slotted Page right away, as if its owner's next
 * turn had come, on a throwaway copy of the table. The real table never calls this.
 */
export function resolveSlotNow(table: TableState, slotId: string): boolean {
  const slot = table.combat?.slots.find((s) => s.id === slotId);
  return slot ? resolveSlot(table, slot) : false;
}

function resolveSlot(table: TableState, slot: SlottedPage): boolean {
  const c = table.combat!;
  const partnerSlot = slot.clashWith ? c.slots.find((s) => s.id === slot.clashWith) : undefined;
  egoPages = new Set([slot, partnerSlot].filter((s) => s?.fromEgo).map((s) => s!.pageId));
  try {
    return resolveSlotIn(table, slot);
  } finally {
    egoPages = new Set();
  }
}

function resolveSlotIn(table: TableState, slot: SlottedPage): boolean {
  const c = table.combat!;
  const page = c.pages[slot.pageId];
  const owner = table.tokens[slot.ownerId];
  if (!page || down(owner)) {
    removeSlot(c, slot);
    return true;
  }
  if (isMassAttack(page.type)) {
    resolveMass(table, slot);
    removeSlot(c, slot);
    return true;
  }
  // A Page that clashed with a Mass Attack waits for the Mass Attack owner's turn, where the Mass
  // Attack's one roll is checked against it. A Page slotted before a Mass Attack was aimed at its
  // Speed Die still resolves on its owner's turn as usual.
  const mass = c.slots.find((s) => s.id === slot.clashWith && isMassAttack(c.pages[s.pageId]?.type));
  if (mass) return false;
  // A Ranged Page still waiting on its owner's choice against a target in Full Cover can't fire: it holds.
  if (slot.cover === "full") {
    holdFire(table, slot);
    return true;
  }
  let partner = slot.clashWith ? c.slots.find((s) => s.id === slot.clashWith) : undefined;
  if (partner?.cover === "full") {
    holdFire(table, partner);
    partner = undefined;
  }
  if (partner) {
    usePage(table, slot, table.tokens[partner.ownerId]);
    usePage(table, partner, owner);
    clashPages(table, slot, partner);
    removeSlot(c, partner);
    removeSlot(c, slot);
    return true;
  }
  const target = table.tokens[slot.targets[0]?.tokenId];
  if (revivable(table, target)) {
    usePage(table, slot, target);
    resolveOnDown(table, owner, target!, page, page.dice.filter((d) => !d.counter));
  }
  else if (!target || knockedOut(target)) {
    log(table, `${owner.name}'s ${page.name} has no target left.`);
  } else {
    log(table, `${owner.name} uses ${page.name} on ${target.name}.`);
    usePage(table, slot, target);
    fireAmmo(table, slot);
    oneSided(table, owner, target, page, page.dice.filter((d) => !d.counter), slot.nth, page.type === "ranged" && slot.cover === "partial", usedFx(slot));
  }
  removeSlot(c, slot);
  return true;
}

// ---- Turn phases (Act 8, "On Your Turn") ----

/**
 * Runs the active character's turn forward until it needs input: Resolve Slotted Pages, then
 * Upkeep, then Combat Actions (which waits for the player). Knocked Out characters are skipped.
 * New phase effects (e.g. Passives at Upkeep) slot in here.
 */
function runPhases(table: TableState) {
  const c = table.combat!;
  // Each character can be skipped at most twice in a row (Staggered for two Upkeeps).
  for (let skips = 0; skips <= c.order.length * STAGGER_UPKEEPS; skips++) {
    const token = activeToken(table);
    if (!token) return;
    if (knockedOut(token)) {
      if (token.status?.dead) log(table, `${token.name} is Dead; their turn is skipped.`);
      else {
        log(table, `${token.name} is Knocked Out; their turn is skipped.`);
        if (koRules(table, token)) koTick(table, token, "Upkeep");
      }
      nextTurn(table);
      if (!table.combat) return;
      continue;
    }
    // Resolve Slotted Pages
    c.phase = "resolve";
    log(table, `Round ${c.round}: ${token.name}'s turn.`);
    for (const slot of c.slots.filter((s) => s.ownerId === token.id).sort((a, b) => a.die - b.die)) {
      if (c.slots.includes(slot)) resolveSlot(table, slot);
    }
    if (!table.combat) return;
    if (knockedOut(token)) continue;

    // Upkeep: draw, restore Light, then (later) Effects and Passives. Counter Dice expire at its end.
    c.phase = "upkeep";
    // Panicking can stop the draw or the Light.
    const noDraw = panicType(token) === 2;
    const drawn = noDraw ? 0 : Array.from({ length: UPKEEP_DRAW }, () => draw(c, token.id)).filter(Boolean).length;
    const r = token.resources;
    const light = panicType(token) === 3 ? 0 : Math.min(UPKEEP_LIGHT, Math.max(0, r.maxLight - r.light));
    r.light += light;
    if (c.decks[token.id] || light) log(table, `  Upkeep: ${c.decks[token.id] ? (noDraw ? "no draw" : `draws ${drawn}`) : ""}${secret(token, "light", `${c.decks[token.id] && light ? ", " : ""}${light ? `+${light} Light` : ""}`)}.`);
    c.counters[token.id] = [];
    staggerUpkeep(table, token);
    panicUpkeep(table, token);
    if (staggered(token) || skipping(table, token)) {
      // Staggered (or skipping a turn): no Combat Actions this turn, but their effects still tick at Endstep.
      c.phase = "endstep";
      endstep(table, token);
      if (!table.combat) return;
      nextTurn(table);
      continue;
    }
    // Movement first, so effects at the start of the turn can add to it (Haste) or take it away (Bind).
    c.movementLeft = movementPoints(token.justice ?? 0);
    // Where the turn's movement starts, for "tiles moved in a straight line this turn".
    (c.turnFrom ??= {})[token.id] = { x: token.x, y: token.y };
    trigger(table, "turnStart", token);
    if (knockedOut(token)) continue;
    // "At the start of my turn, skip a turn" (a Stun): this turn has no Combat Actions.
    if (skipping(table, token)) {
      c.phase = "endstep";
      endstep(table, token);
      if (!table.combat) return;
      nextTurn(table);
      continue;
    }

    // Combat Actions: wait for the player.
    c.phase = "actions";
    delete c.aim;
    delete c.panicRecoveryUsed;
    delete c.koRecoveryUsed;
    return;
  }
  log(table, "No one in the turn order can act.");
}

/** Whether t's turn is skipped ("Skip a turn"): takes them off the list, and says so. */
function skipping(table: TableState, t: Token): boolean {
  const c = table.combat!;
  const i = c.skip?.indexOf(t.id) ?? -1;
  if (i < 0) return false;
  c.skip!.splice(i, 1);
  if (!c.skip!.length) delete c.skip;
  log(table, `  ${t.name}'s turn is skipped.`);
  return true;
}

/** The next character's turn; after the last one, the round ends and the next begins. */
function nextTurn(table: TableState) {
  const c = table.combat!;
  c.turn += 1;
  if (c.turn < c.order.length) return;
  c.turn = 0;
  endRound(table);
  joinWaiting(table);
  c.round += 1;
  startRound(table);
}

/** Who's fighting this round, in turn order. */
const fighters = (table: TableState) => (table.combat?.order ?? []).map((x) => table.tokens[x.tokenId]).filter((t): t is Token => !!t && !knockedOut(t));

/** End of the round: "At the end of the round" rules, then stacks that wear off at round's end. */
function endRound(table: TableState) {
  const ops = effectOps(table);
  const round = table.combat?.round;
  // Rounds and joining mid-combat (Game setting): the players' side resolves first, then everyone else.
  const order = table.combat?.roundOrder ? [...fighters(table)].sort((a, b) => Number(b.side === "player") - Number(a.side === "player")) : fighters(table);
  for (const t of order) trigger(table, "roundEnd", t);
  for (const t of fighters(table)) decayAtEnd(ops, t, "round");
  // Notes the GM gave a number of rounds count down, and come off at 0.
  for (const t of fighters(table)) {
    if (!t.effects?.some((e) => e.roundsLeft)) continue;
    t.effects = t.effects.flatMap((e) => {
      if (!e.roundsLeft || e.defId) return [e];
      if (e.roundsLeft > 1) return [{ ...e, roundsLeft: e.roundsLeft - 1 }];
      log(table, `  ${t.name}'s ${e.name || "effect"} wore off.`);
      return [];
    });
  }
  // Resistances changed "until the end of the round" go back.
  for (const t of Object.values(table.tokens)) {
    if (!t.resistMods) continue;
    t.resistMods = t.resistMods.filter((m) => m.round === undefined || m.round !== round);
    if (!t.resistMods.length) delete t.resistMods;
  }
}

/** Start of a round: stacks given "next round" arrive, then "At the start of the round" rules. */
function startRound(table: TableState) {
  const ops = effectOps(table);
  const c = table.combat;
  if (c) {
    delete c.used;
    // "Costs less this round" wears off.
    for (const deck of Object.values(c.decks)) for (const card of deck.hand) if (card.discount && card.discount.round !== c.round) delete card.discount;
  }
  for (const t of fighters(table)) arriveAtRoundStart(ops, t);
  for (const t of fighters(table)) trigger(table, "roundStart", t);
}

/** Endstep (Effects and Passives), then the next character's turn. */
export function endTurn(table: TableState) {
  const c = table.combat!;
  delete c.endNow;
  c.phase = "endstep";
  delete c.aim;
  const token = activeToken(table);
  if (token) endstep(table, token);
  if (!table.combat) return;
  nextTurn(table);
  if (table.combat) runPhases(table);
}

/** Effects that run at the end of the character's turn, then stacks that wear off. */
function endstep(table: TableState, token: Token) {
  if (knockedOut(token)) return;
  trigger(table, "turnEnd", token);
  decayAtEnd(effectOps(table), token, "turn");
}

// ---- Starting, joining and leaving combat ----

/** Light back to full, unless Panic (Darkness) stops them gaining any. */
function fullLight(t: Token | undefined) {
  if (t && panicType(t) !== 3) t.resources.light = Math.max(t.resources.light, t.resources.maxLight);
}

export function startCombat(table: TableState, ids: string[], ctx?: EngineContext) {
  // "Once a combat" rules can fire again.
  for (const id of ids) {
    const t = table.tokens[id];
    delete t.effectUses;
    delete t.resistMods;
  }
  const c: CombatState = { round: 1, order: [], turn: 0, phase: "resolve", movementLeft: 0, pages: {}, decks: {}, slots: [], counters: {} };
  table.combat = c;
  if (ctx?.knockOutRules?.()) c.knockOutRules = true;
  if (ctx?.reviveWithMedicine?.()) c.reviveWithMedicine = true;
  if (ctx?.nonLethalBlows?.()) c.nonLethalBlows = true;
  if (ctx?.forceDamage?.()) c.forceDamage = true;
  if (ctx?.roundOrder?.()) c.roundOrder = true;
  // 5 December rulebook: E.G.O. Pages "are only accessible by first meeting a condition in combat"; the GM unlocks them.
  c.egoLocked = true;
  // Combat Start: "Each character fully recovers their Light and draws 3 Pages" (the draw is in setUpDeck).
  for (const id of ids) fullLight(table.tokens[id]);
  c.order = sortOrder(table, ids.map((id) => rollSpeed(table, table.tokens[id])));
  markSpeedRoll(c, ids);
  for (const id of ids) setUpDeck(c, table.tokens[id], ctx);
  log(table, `Combat started. Speed: ${c.order.map((x) => speedText(table.tokens[x.tokenId], x)).join(", ")}.`);
  for (const x of c.order) trigger(table, "combatStart", table.tokens[x.tokenId]);
  startRound(table);
  if (table.combat) runPhases(table);
}

/**
 * The GM ends the Combat Encounter: "When combat ends" rules run, then (when the Game setting
 * says so) every automated status Effect comes off. Effects the GM tracks by hand stay. With the
 * Game setting "Recover when combat ends", everyone who fought recovers too (endOfCombat).
 */
export function finishCombat(table: TableState, ctx?: EngineContext) {
  const c = table.combat;
  if (!c) return;
  const tokens = c.order.map((x) => table.tokens[x.tokenId]).filter((t): t is Token => !!t);
  for (const t of tokens) if (!knockedOut(t)) trigger(table, "combatEnd", t);
  if (ctx?.endOfCombatRecovery?.()) for (const t of tokens) endOfCombat(table, t);
  // Weapons still on the floor go back to their owners when the fight is over.
  for (const w of c.thrown ?? []) if (table.tokens[w.tokenId]) log(table, `${table.tokens[w.tokenId].name} picks up their ${w.name} after the fight.`);
  delete table.combat;
  for (const t of tokens) {
    delete t.effectUses;
    delete t.resistMods;
    if (!ctx?.clearEffectsAfterCombat?.() || !t.effects?.some((e) => e.defId)) continue;
    t.effects = t.effects.filter((e) => !e.defId);
    log(table, `  ${t.name}'s automated Effects wear off.`);
  }
}

/**
 * Act 8, End of Combat: full Light and Stagger Resist, out of Panic (Sanity 0), Stagger and Knock Out
 * (with a quarter of their Health, as a revive gives), then 3 + Prudence Sanity. The Dead stay Dead.
 */
function endOfCombat(table: TableState, t: Token) {
  // The Dead stay Dead; an Unconscious NPC (Non-lethal blows) stays down until the GM sets their Health.
  if (t.status?.dead || t.status?.unconscious) return;
  const r = t.resources;
  if (t.status?.panic) {
    clearPanic(t);
    r.sanity = 0;
  }
  if (t.status?.knockedOut) {
    r.hp = Math.max(r.hp, reviveHealth(r.maxHp, table.combat?.reviveWithMedicine));
  }
  const status = { ...t.status, knockedOut: false, staggered: false, staggerUpkeeps: 0 };
  delete status.koUpkeeps;
  delete status.koRecoveryFails;
  t.status = status;
  r.light = r.maxLight;
  r.stagger = r.maxStagger;
  r.sanity = clamp(r.sanity + recoverySanity(statOf(t, "prudence")), -r.maxSanity, r.maxSanity);
  log(table, `  ${t.name} recovers: full Light and Stagger Resist${secret(t, "sanity", `, Sanity ${r.sanity}/${r.maxSanity}`)}.`);
}

/**
 * Act 7, Resting (the GM, out of combat): each hour restores 6 + (10 − Rank)×2 + Fortitude×2
 * Health and (10 − Rank)×2 + Prudence Sanity to the players' characters (or the ones picked). A
 * character brought above 0 Health is no longer Knocked Out; above their minimum Sanity, out of
 * Panic. The Dead don't recover.
 */
export function rest(table: TableState, hours: number, tokenIds: string[] | undefined, ctx?: EngineContext) {
  if (table.combat) throw new ActionError("Characters can't rest during combat.");
  const h = Math.round(Number(hours));
  if (!Number.isFinite(h) || h < 1 || h > MAX_REST_HOURS) throw new ActionError(`Rest for 1 to ${MAX_REST_HOURS} hours.`);
  const picked = tokenIds?.length ? tokenIds.map((id) => table.tokens[id]).filter((t): t is Token => !!t) : Object.values(table.tokens).filter((t) => t.side === "player");
  if (!picked.length) throw new ActionError("No one to rest.");
  log(table, `The party rests for ${h} hour${h === 1 ? "" : "s"}.`);
  for (const t of picked) {
    const l = ctx?.loadout(t.id);
    if (t.status?.dead) {
      log(table, `  ${t.name} is Dead and doesn't recover.`);
      continue;
    }
    if (!l || l.rank === undefined) {
      log(table, `  ${t.name} has no character sheet to rest with.`);
      continue;
    }
    const per = restPerHour({ rank: l.rank, fortitude: l.stats?.fortitude ?? 0, prudence: l.stats?.prudence ?? 0 });
    const r = t.resources;
    const hp = r.hp;
    const sanity = r.sanity;
    r.hp = Math.min(r.maxHp, r.hp + Math.max(0, per.hp) * h);
    r.sanity = Math.min(r.maxSanity, r.sanity + Math.max(0, per.sanity) * h);
    if (r.hp > 0 && t.status?.knockedOut) {
      const status = { ...t.status, knockedOut: false };
      delete status.unconscious;
      delete status.koUpkeeps;
      delete status.koRecoveryFails;
      t.status = status;
    }
    if (t.status?.panic && r.sanity > -r.maxSanity) clearPanic(t);
    log(table, `  ${t.name} recovers ${r.hp - hp} Health (${r.hp}/${r.maxHp}) and ${r.sanity - sanity} Sanity (${r.sanity}/${r.maxSanity}).`);
  }
}

export function addCombatant(table: TableState, token: Token, ctx?: EngineContext) {
  const c = table.combat!;
  // Rounds and joining mid-combat (Game setting): they wait for the round to end, then roll Speed.
  if (c.roundOrder) {
    (c.joining ??= []).push(token.id);
    log(table, `${token.name} will roll Speed and join the turn order when the round ends.`);
    return;
  }
  joinNow(table, token, ctx);
}

/** Characters waiting to join (roundOrder) roll Speed and take their place, as the round ends. */
function joinWaiting(table: TableState) {
  const c = table.combat!;
  const ids = c.joining ?? [];
  delete c.joining;
  for (const id of ids) {
    const token = table.tokens[id];
    if (token && !c.order.some((x) => x.tokenId === id)) joinNow(table, token, engineCtx);
  }
  // The new round starts from the top of the (re-sorted) turn order.
  c.turn = 0;
}

function joinNow(table: TableState, token: Token, ctx?: EngineContext) {
  const c = table.combat!;
  fullLight(token);
  const entry = rollSpeed(table, token);
  const activeId = c.order[c.turn].tokenId;
  c.order = sortOrder(table, [...c.order, entry]);
  c.turn = c.order.findIndex((x) => x.tokenId === activeId);
  markSpeedRoll(c, [token.id]);
  setUpDeck(c, token, ctx);
  log(table, `${speedText(token, entry)} joined the turn order.`);
}

/** Takes a character out of the order, keeping the turn on the right person. */
export function dropCombatant(table: TableState, tokenId: string) {
  const c = table.combat;
  if (!c) return;
  if (c.joining?.includes(tokenId)) c.joining = c.joining.filter((id) => id !== tokenId);
  const i = c.order.findIndex((x) => x.tokenId === tokenId);
  if (i < 0) return;
  c.order.splice(i, 1);
  for (const s of c.slots.filter((x) => x.ownerId === tokenId)) removeSlot(c, s);
  if (c.thrown?.some((w) => w.tokenId === tokenId)) {
    c.thrown = c.thrown.filter((w) => w.tokenId !== tokenId);
    if (!c.thrown.length) delete c.thrown;
  }
  for (const s of c.slots) s.targets = s.targets.filter((t) => t.tokenId !== tokenId);
  delete c.decks[tokenId];
  delete c.counters[tokenId];
  if (c.order.length === 0) {
    delete table.combat;
    log(table, "Combat ended: no one left in the turn order.");
    return;
  }
  if (i < c.turn) c.turn -= 1;
  else if (i === c.turn) {
    if (c.turn >= c.order.length) {
      c.turn = c.order.length - 1;
      nextTurn(table);
    }
    if (table.combat) runPhases(table);
  }
}

// ---- Combat Actions ----

/** Who may act right now: the GM, or the player whose turn it is, during Combat Actions. */
export function actingToken(table: TableState, actor: Actor): Token {
  const c = table.combat;
  const active = activeToken(table);
  if (!c || !active) throw new ActionError("Combat hasn't started.");
  if (actor.role !== "gm" && active.ownerId !== actor.uid) throw new ActionError("It isn't your turn.");
  if (c.phase !== "actions") throw new ActionError("Wait for Combat Actions.");
  return active;
}

/** "Characters cannot spend any Movement Points while they are the target of an enemy attack, unless the attack is a Mass Attack." */
export function pinnedBy(table: TableState, token: Token): Token | undefined {
  const c = table.combat;
  if (!c) return;
  const slot = c.slots.find((s) => {
    const owner = table.tokens[s.ownerId];
    return owner && hostile(table, owner, token) && !isMassAttack(c.pages[s.pageId]?.type) && s.targets.some((t) => t.tokenId === token.id);
  });
  return slot ? table.tokens[slot.ownerId] : undefined;
}

const STORY_OUTCOME_TEXT = { success: "success", failure: "failure", mixed: "between a failure and a success" } as const;

/**
 * A Story Roll (Act 7): 1d20 + the chosen Stat. Allowed any time, in or out of combat. The log says
 * how it reads by default: 9 or below fails, 12 or higher succeeds.
 */
/** `extra` is added to the Stat (e.g. Panic recovery's bonus from failed attempts). */
export function storyRoll(table: TableState, actor: Actor, token: Token, stat: string, ctx?: EngineContext, extra = 0) {
  if (actor.role !== "gm" && token.ownerId !== actor.uid) throw new ActionError("You can only roll for your own character.");
  const { key, label, value: base, roll } = statRoll(token, stat, ctx);
  const value = base + extra;
  const outcome = STORY_OUTCOME_TEXT[storyOutcome(roll + value)];
  log(table, `${token.name} makes a ${label} Story Roll: ${roll}${secret(token, "justice", `${value >= 0 ? "+" : ""}${value} = ${roll + value}`)}${secret(token, "justice", ` (${outcome})`)}.`);
  table.storyRoll = { id: newId(), tokenId: token.id, stat: key, roll, bonus: value };
  return roll + value;
}

/** 1d20 and a character's Stat, as Story Rolls and Contests roll it (GM characters have only Justice). */
function statRoll(token: Token, stat: string, ctx?: EngineContext) {
  const stats = token.side !== "player" ? { justice: token.justice ?? 0 } : (ctx?.loadout(token.id)?.stats ?? {});
  const key = String(stat).toLowerCase();
  const value = Math.round(Number(stats[key] ?? 0));
  const roll = panicType(token) === 1 ? 1 : (fixedRoll(STORY_DIE, token.id, "story") ?? rollDie(STORY_DIE));
  const label = key.charAt(0).toUpperCase() + key.slice(1);
  return { key, label, value, roll };
}

/** A character's Rank (9 weakest to 1 strongest): a player's from their sheet, a GM character's from its template. */
export function tokenRank(token: Token, ctx?: EngineContext): number | undefined {
  const r = token.side === "player" ? ctx?.loadout(token.id)?.rank : token.rank;
  return validRank(r);
}

function validRank(r: unknown): number | undefined {
  const n = Math.round(Number(r));
  return r !== undefined && r !== null && n >= 1 && n <= 9 ? n : undefined;
}

/**
 * The Contest modifier (Act 7, Contested Rolls): −1 per Rank against a stronger target, +1 per Rank
 * against a weaker one. Rank 1 is the strongest, so a Rank 9 character gets −2 against a Rank 7 one.
 */
export function contestRankModifier(mine: number | undefined, theirs: number | undefined): number {
  if (mine === undefined || theirs === undefined) return 0;
  return theirs - mine;
}

export interface ContestResult {
  totals: [number, number];
  /** The winner's token id; undefined on a tie (the GM decides). */
  winner?: string;
}

/**
 * A Contested Roll (Act 7): both characters make a Story Roll, each with the Rank modifier; the higher
 * total wins, and a tie is the GM's call. `ranks` overrides a Rank the app doesn't know (or the GM wants
 * to change). GM only.
 */
export function contest(
  table: TableState,
  actor: Actor,
  a: Token,
  statA: string,
  b: Token,
  statB: string,
  ctx?: EngineContext,
  ranks: [number | undefined, number | undefined] = [undefined, undefined],
): ContestResult {
  if (actor.role !== "gm") throw new ActionError("Only the GM can call a Contest.");
  if (a.id === b.id) throw new ActionError("A Contest needs two different characters.");
  const rankA = validRank(ranks[0]) ?? tokenRank(a, ctx);
  const rankB = validRank(ranks[1]) ?? tokenRank(b, ctx);
  const side = (t: Token, stat: string, mine: number | undefined, theirs: number | undefined) => {
    const r = statRoll(t, stat, ctx);
    const mod = contestRankModifier(mine, theirs);
    const total = r.roll + r.value + mod;
    const sign = (n: number) => (n >= 0 ? `+${n}` : `−${-n}`);
    const rankText = mod ? ` ${sign(mod)} Rank` : "";
    const text = `${t.name} (${r.label}) ${r.roll}${secret(t, "justice", ` ${sign(r.value)}`)}${rankText}${secret(t, "justice", ` = ${total}`)}`;
    return { total, text };
  };
  const x = side(a, statA, rankA, rankB);
  const y = side(b, statB, rankB, rankA);
  const winner = x.total === y.total ? undefined : x.total > y.total ? a : b;
  const unknown = rankA === undefined || rankB === undefined ? " (a Rank isn't known, so no Rank modifier)" : "";
  log(table, `Contest: ${x.text} against ${y.text}${unknown}. ${winner ? `${winner.name} wins.` : "A tie: the GM decides."}`);
  return { totals: [x.total, y.total], winner: winner?.id };
}

/** The card being used from the hand, Auxiliary Deck or E.G.O. Pages. */
/** Whether a character's E.G.O. Pages are still locked in this combat (the GM hasn't unlocked them). */
export const egoLocked = (c: CombatState, tokenId: string): boolean => !!c.egoLocked && !(c.egoUnlocked ?? []).includes(tokenId);

/** GM: unlock a character's E.G.O. Pages for the rest of this combat, or lock them again. */
export function unlockEgo(table: TableState, tokenId: string, on: boolean): boolean {
  const c = table.combat!;
  const token = table.tokens[tokenId];
  if (!token) throw new ActionError("No such token.");
  const now = c.egoUnlocked ?? [];
  if (on === now.includes(tokenId)) return false;
  c.egoUnlocked = on ? [...now, tokenId] : now.filter((x) => x !== tokenId);
  if (!c.egoUnlocked.length) delete c.egoUnlocked;
  log(table, on ? `${token.name}'s E.G.O. Pages are unlocked.` : `${token.name}'s E.G.O. Pages are locked again.`);
  return true;
}

function pageFor(table: TableState, token: Token, source: PageSource, cardId?: string): { page: Page; card: Card } {
  const c = table.combat!;
  if (source === "ego" && egoLocked(c, token.id)) throw new ActionError(`${token.name}'s E.G.O. Pages are locked until the GM unlocks them.`);
  const card = pile(c.decks[token.id], source)?.find((x) => x.id === cardId);
  if (!card) throw new ActionError(`That Page isn't in ${SOURCE_NAMES[source]}.`);
  return { page: c.pages[card.pageId], card };
}

/** A Speed Die the character has and that holds no Page yet. */
function freeDie(c: CombatState, token: Token, die: number | undefined): number | undefined {
  const count = c.order.find((x) => x.tokenId === token.id)?.dice ?? 0;
  const free = (i: number) => i >= 0 && i < count && !c.slots.some((s) => s.ownerId === token.id && s.die === i);
  if (die !== undefined) return free(die) ? die : undefined;
  return Array.from({ length: count }, (_, i) => i).find(free);
}

/**
 * Characters a Page can target: within Weapon Range and not Knocked Out (under the Knocked Out rules,
 * a Knocked Out player character who isn't Dead can be targeted). Only Instant Pages can target
 * yourself. A Page from a Defensive Weapon can also target, from any distance, an enemy whose
 * Page is aimed at an ally within its range, to Clash with that Page (guardDice).
 */
export function validTargets(table: TableState, user: Token, page: Page): Token[] {
  return Object.values(table.tokens).filter(
    (t) =>
      (!knockedOut(t) || revivable(table, t)) &&
      (t.id !== user.id || page.type === "instant") &&
      (distance(user, t) <= pageRange(page) || guardDice(table, user, page, t.id).length > 0),
  );
}

/**
 * Game setting "Weapon properties": the Speed Dice of `targetId` holding a Page that a Defensive
 * Weapon's Page can Clash with: one aimed at an ally of `user` within the Page's range.
 */
export function guardDice(table: TableState, user: Token, page: Page, targetId: string): number[] {
  const c = table.combat;
  const them = table.tokens[targetId];
  if (!c || !them || page.weaponStyle !== "defensive" || isMassAttack(page.type) || page.type === "instant" || !hostile(table, user, them)) return [];
  return c.slots
    .filter((s) => {
      const p = c.pages[s.pageId];
      if (s.ownerId !== targetId || s.clashWith || !p || p.type === "instant" || isMassAttack(p.type)) return false;
      return s.targets.some((ref) => {
        const ally = table.tokens[ref.tokenId];
        return !!ally && ally.id !== user.id && !knockedOut(ally) && allied(table, user, ally) && distance(user, ally) <= pageRange(page);
      });
    })
    .map((s) => s.die);
}

/**
 * The Speed Dice of `targetId` holding a Page aimed at `user` that nothing has answered yet: a Page
 * not already in a Clash, or a Mass Attack `user` hasn't clashed with. `user` can only Clash with
 * these dice, never go Unopposed onto them.
 */
export function threatDice(table: TableState, user: Token, targetId: string): number[] {
  const c = table.combat;
  if (!c || targetId === user.id) return [];
  return c.slots
    .filter((s) => {
      const p = c.pages[s.pageId];
      if (s.ownerId !== targetId || !p || p.type === "instant" || !s.targets.some((t) => t.tokenId === user.id)) return false;
      if (isMassAttack(p.type)) return !c.slots.some((x) => x.ownerId === user.id && x.clashWith === s.id);
      return !s.clashWith;
    })
    .map((s) => s.die)
    .filter((d, i, all) => all.indexOf(d) === i)
    .sort((a, b) => a - b);
}

/** The Speed Dice of `targetId` that `user` may go Unopposed onto: every die not holding a Page aimed at `user`. */
export function unopposedDice(table: TableState, user: Token, targetId: string): number[] {
  const c = table.combat;
  if (!c) return [];
  const count = Math.max(1, c.order.find((x) => x.tokenId === targetId)?.dice ?? 0);
  const threats = threatDice(table, user, targetId);
  return Array.from({ length: count }, (_, i) => i).filter((i) => !threats.includes(i));
}

/**
 * The Speed Dice of `targetId` holding a Page that `user`'s Page would Clash with: a Page not
 * already in a Clash (a Mass Attack only when it's aimed at `user`). The GM's screen asks Clash or
 * Unopposed only when there's one of these.
 */
export function clashableDice(table: TableState, user: Token, targetId: string): number[] {
  const c = table.combat;
  if (!c || targetId === user.id) return [];
  return c.slots
    .filter((s) => {
      const p = c.pages[s.pageId];
      if (s.ownerId !== targetId || s.clashWith || !p || p.type === "instant") return false;
      return !isMassAttack(p.type) || s.targets.some((t) => t.tokenId === user.id);
    })
    .map((s) => s.die)
    .filter((d, i, all) => all.indexOf(d) === i)
    .sort((a, b) => a - b);
}

/**
 * Whether the GM has full control over `token`'s Clashes: the GM acting for one of their own (not a
 * player's) characters may go Unopposed onto any of the target's Speed Dice, even one holding a Page
 * aimed at that character. Players (and the GM acting for a player's character) must Clash with it.
 */
export function gmChoosesClash(actor: Pick<Actor, "role">, token: Token): boolean {
  return actor.role === "gm" && token.side !== "player";
}

/**
 * On the GM's screen, whether tapping `targetId` for the Page being aimed should ask Clash or
 * Unopposed first: a single-target Page aimed by one of the GM's own characters, at someone with a
 * Page it could Clash with. Otherwise the tap slots it straight away.
 */
export function gmAsksClash(table: TableState, targetId: string): boolean {
  const c = table.combat;
  const a = c?.aim;
  const token = a && table.tokens[a.tokenId];
  if (!c || !a || !token || !gmChoosesClash({ role: "gm" }, token)) return false;
  const page = c.pages[a.pageId] ?? token.pages?.find((p) => p.id === a.pageId);
  if (!page || isMassAttack(page.type) || page.type === "instant") return false;
  return clashableDice(table, token, targetId).length > 0;
}

/** Whether `user` may slot `page` against `targetId` Unopposed: onto any of their Speed Dice not aimed at `user`. */
export function canAttackUnopposed(table: TableState, user: Token, page: Page, targetId: string): boolean {
  if (isMassAttack(page.type) || page.type === "instant") return false;
  return unopposedDice(table, user, targetId).length > 0;
}

export function aim(table: TableState, actor: Actor, source: PageSource, cardId?: string, die?: number) {
  const token = actingToken(table, actor);
  const src: PageSource = source === "aux" || source === "ego" ? source : "hand";
  if (src === "aux" && panicType(token) === 4) throw new ActionError(`${token.name} is Panicking and can't use Auxiliary Pages.`);
  const { page, card } = pageFor(table, token, src, cardId);
  checkWeaponInHand(table.combat!, token, page);
  if (die !== undefined && page.type !== "instant" && freeDie(table.combat!, token, die) === undefined) {
    throw new ActionError(`Speed Die ${die + 1} isn't free.`);
  }
  table.combat!.aim = { tokenId: token.id, pageId: page.id, source: src, cardId: card.id, targets: [], ...(die !== undefined ? { die } : {}) };
}

export function aimTarget(table: TableState, actor: Actor, tokenId: string) {
  const token = actingToken(table, actor);
  const a = table.combat!.aim;
  if (!a || a.tokenId !== token.id) throw new ActionError("Pick a Page first.");
  const page = pageForAim(table, token);
  if (!isMassAttack(page.type)) throw new ActionError("Only Mass Attacks take several targets.");
  if (a.targets.includes(tokenId)) a.targets = a.targets.filter((x) => x !== tokenId);
  else {
    if (!validTargets(table, token, page).some((t) => t.id === tokenId)) throw new ActionError("Out of range.");
    if (page.maxTargets && a.targets.length >= page.maxTargets) throw new ActionError(`${page.name} hits at most ${page.maxTargets} target${page.maxTargets === 1 ? "" : "s"}.`);
    a.targets.push(tokenId);
  }
}

function pageForAim(table: TableState, token: Token): Page {
  const a = table.combat!.aim!;
  return pageFor(table, token, a.source, a.cardId).page;
}

/**
 * Use a Combat Page (or Auxiliary/enemy Page): pay its Light and slot it on a free Speed Die
 * against the target(s). Slotting against a Speed Die that already holds a Page starts a Clash.
 * Instant Pages resolve right away and never clash. A single-target Page can aim at any of the
 * target's Speed Dice (`targetDie`), or go in `unopposed`: a One-Sided attack that starts no Clash.
 */
export function slot(table: TableState, actor: Actor, targetIds?: string[], ctx?: EngineContext, opts: { targetDie?: number; unopposed?: boolean; ammo?: string; resolveNow?: boolean; nonLethal?: boolean; thrown?: boolean } = {}) {
  const c = table.combat!;
  const token = actingToken(table, actor);
  const a = c.aim;
  if (!a || a.tokenId !== token.id) throw new ActionError("Pick a Page first.");
  if (a.source === "aux" && panicType(token) === 4) throw new ActionError(`${token.name} is Panicking and can't use Auxiliary Pages.`);
  const aimedPage = pageForAim(table, token);
  checkWeaponInHand(c, token, aimedPage);
  // Throwing a Weapon (rulebook, Act 8): the Page becomes Ranged, reaching Fortitude + (10 − Rank),
  // every die at disadvantage. The Weapon lands by the target when the Page is used (throwLands).
  const thrown = !!(opts.thrown || a.thrown);
  if (thrown && !canThrow(aimedPage)) throw new ActionError(`${aimedPage.name} can't be thrown: only a Weapon's Melee and Ranged Pages can.`);
  // With "Ranged Pages use Ammo" on, a player's Ranged Page spends Ammo from their inventory; with
  // none, it's used as a Melee Page and every die rolls with disadvantage. A throw spends none.
  const usesAmmo = !thrown && aimedPage.type === "ranged" && token.side === "player" && !!ctx?.rangedAmmo?.();
  const ammo = usesAmmo ? findAmmo(c, token, opts.ammo, ctx!) : undefined;
  const loaded = thrown ? asThrownIn(c, aimedPage) : usesAmmo && !ammo ? withoutAmmo(c, aimedPage) : ammo?.item.effectIds?.length ? withAmmoEffects(c, aimedPage, ammo.item) : aimedPage;
  // Non-lethal blows (Game setting): the attacker can pull their punches, every die at disadvantage.
  const nonLethal = opts.nonLethal || a.nonLethal;
  if (nonLethal && !c.nonLethalBlows) throw new ActionError("Non-Lethal Blows are off in this game.");
  const page = nonLethal ? asNonLethal(c, loaded) : loaded;
  const ids = [...new Set(targetIds?.length ? targetIds : a.targets)];
  const mass = isMassAttack(page.type);
  if (ids.length === 0) throw new ActionError("Pick a target.");
  if (!mass && ids.length > 1) throw new ActionError("This Page takes one target.");
  if (mass && page.maxTargets && ids.length > page.maxTargets) throw new ActionError(`${page.name} hits at most ${page.maxTargets} target${page.maxTargets === 1 ? "" : "s"}.`);
  const allowed = new Set(validTargets(table, token, page).map((t) => t.id));
  for (const id of ids) if (!allowed.has(id)) throw new ActionError(`${table.tokens[id]?.name ?? "That target"} is out of range.`);
  const aimed = a.cardId ? pile(c.decks[token.id], a.source)?.find((x) => x.id === a.cardId) : undefined;
  const cost = Math.max(0, page.cost - (aimed?.discount?.round === c.round ? aimed.discount.n : 0));
  if (token.resources.light < cost) throw new ActionError(`${page.name} costs ${cost} Light; ${token.name} has ${token.resources.light}.`);
  // A Speed Die holding a Page aimed at you can only be Clashed, never hit Unopposed. Their other dice
  // can be Clashed or hit Unopposed. With no die chosen, a Clash goes to the Page aimed at you.
  // The GM, acting for their own character, has full control: Clash or go Unopposed onto any die.
  const gmFree = gmChoosesClash(actor, token);
  const threats = !mass && page.type !== "instant" ? threatDice(table, token, ids[0]) : [];
  const open = !mass && opts.unopposed ? unopposedDice(table, token, ids[0]) : [];
  const targetDie = mass ? 0 : opts.targetDie !== undefined ? opts.targetDie : opts.unopposed ? (open[0] ?? threats[0] ?? 0) : (threats[0] ?? 0);
  if (targetDie > 0) {
    const theirs = c.order.find((x) => x.tokenId === ids[0])?.dice ?? 0;
    if (targetDie >= theirs) throw new ActionError(`${table.tokens[ids[0]]?.name ?? "The target"} has no Speed Die ${targetDie + 1}.`);
  }
  if (opts.unopposed && !gmFree && threats.includes(targetDie)) {
    throw new ActionError(`${table.tokens[ids[0]].name}'s Speed Die ${targetDie + 1} holds a Page aimed at ${token.name}: Clash with it, or go Unopposed onto a die that isn't aimed at ${token.name}.`);
  }
  // A Defensive Weapon's Page aimed past its range can only Clash with a Page aimed at an ally within it.
  const far = !mass && distance(token, table.tokens[ids[0]]) > pageRange(page);
  if (far && (opts.unopposed || !guardDice(table, token, page, ids[0]).includes(targetDie))) {
    throw new ActionError(`${table.tokens[ids[0]].name} is out of range; ${page.name} can only Clash with their Page aimed at an ally within range.`);
  }
  if (opts.resolveNow) {
    if (page.weaponStyle !== "offensive") throw new ActionError("Only a Page from an Offensive Weapon can resolve a Clash right away.");
    const theirs = mass || opts.unopposed ? undefined : c.slots.find((s) => s.ownerId === ids[0] && s.die === targetDie && !s.clashWith && c.pages[s.pageId]?.type !== "instant");
    if (!theirs || isMassAttack(c.pages[theirs.pageId]!.type)) throw new ActionError("Only a Clash with a Page that isn't a Mass Attack can be resolved right away.");
  }

  const card = aimed;
  const free = freeDie(c, token, a.die);
  if (page.type !== "instant" && free === undefined) {
    throw new ActionError(a.die !== undefined ? `Speed Die ${a.die + 1} isn't free.` : "No free Speed Die to slot it on.");
  }

  // Pay, and take the card out of the hand (or Auxiliary Deck).
  token.resources.light -= cost;
  if (card?.discount) delete card.discount;
  const deck = c.decks[token.id];
  if (deck && card) {
    if (a.source === "aux") {
      deck.aux = deck.aux.filter((x) => x.id !== card.id);
      if (card.itemId && token.side !== "player") useTokenItem(token, card.itemId);
      else if (card.itemId) ctx?.onToolUsed?.(token.id, card.itemId);
    } else if (a.source === "ego") deck.ego = (deck.ego ?? []).filter((x) => x.id !== card.id);
    else deck.hand = deck.hand.filter((x) => x.id !== card.id);
  }
  delete c.aim;
  // Count it, for "the first Page I use this round" and "if I haven't used a Page".
  const nth = ((c.used ??= {})[token.id] ?? 0) + 1;
  c.used[token.id] = nth;
  const entry: SlottedPage = {
    id: newId(),
    ownerId: token.id,
    die: free ?? 0,
    pageId: page.id,
    card,
    fromAux: a.source === "aux",
    fromEgo: a.source === "ego",
    targets: ids.map((tokenId) => ({ tokenId, die: targetDie })),
    nth,
    // On Use runs when it begins its Clash (usePage), not now.
    onUse: true,
    // The Ammo is loaded now and spent when the Page resolves (fires); a Page that never fires spends none.
    ...(ammo ? { ammo: ammo.item.name || "Ammo", ammoId: ammo.item.id } : {}),
  };
  const names = ids.map((id) => table.tokens[id].name).join(", ");
  if (ammo) log(table, `${token.name} loads ${ammo.item.name || "Ammo"}${ammo.left > 1 ? ` (${ammo.left - 1} more to load)` : " (the last one)"}.`);
  if (page.noAmmo) log(table, `${token.name} has no Ammo: ${page.name} is used as a Melee Page, every die rolled with disadvantage.`);
  if (page.nonLethal) log(table, `${token.name} makes ${page.name} a Non-Lethal Blow: every die rolls with disadvantage.`);
  if (page.thrown) log(table, `${token.name} will throw their ${page.weaponName ?? "Weapon"} with ${page.name}: Ranged, ${pageRange(page)} tiles, every die rolled with disadvantage.`);

  if (page.type === "instant") {
    log(table, `${token.name} uses ${page.name} (Instant) on ${names}.`);
    c.slots.push(entry);
    resolveSlot(table, entry);
    return;
  }

  // Counter Dice on the Page wait on the character until the end of their next Upkeep.
  for (const d of page.dice.filter((x) => x.counter)) storeCounter(c, token, d, page.id, entry.id);
  c.slots.push(entry);

  if (!mass && opts.unopposed) {
    log(table, `${token.name} slots ${page.name} against ${names}, unopposed (${cost} Light).`);
    return;
  }
  if (!mass) {
    const ref = entry.targets[0];
    const other = c.slots.find((s) => s.ownerId === ref.tokenId && s.die === ref.die && !s.clashWith && c.pages[s.pageId]?.type !== "instant");
    const otherPage = other && c.pages[other.pageId];
    // A Mass Attack only clashes with Pages from characters it's aimed at.
    const clashes = other && (!isMassAttack(otherPage!.type) || other.targets.some((t) => t.tokenId === token.id));
    if (other && clashes) {
      entry.clashWith = other.id;
      if (!isMassAttack(otherPage!.type)) {
        other.clashWith = entry.id;
        // Redirect: the Page on that die now faces whoever clashed with it.
        const was = other.targets[0]?.tokenId;
        other.targets = [{ tokenId: token.id, die: entry.die }];
        if (was && was !== token.id) {
          log(table, `${token.name} redirects ${names}'s ${otherPage!.name} (aimed at ${table.tokens[was]?.name ?? "someone"}) with ${page.name}: Clash!`);
          if (opts.resolveNow) {
            log(table, `${token.name}'s Offensive Weapon resolves the Clash right away.`);
            resolveSlot(table, entry);
          }
          return;
        }
      }
      log(table, `${token.name} slots ${page.name} against ${names}: Clash with ${otherPage!.name}!`);
      if (opts.resolveNow) {
        log(table, `${token.name}'s Offensive Weapon resolves the Clash right away.`);
        resolveSlot(table, entry);
      }
      return;
    }
  }
  log(table, `${token.name} slots ${page.name} against ${names} (${cost} Light).`);
}

// ---- Ranged Pages: Ammo and Cover (ruleset, "Cover") ----

/** How many of an Ammo stack a character's slotted Pages have loaded and not fired yet. */
export function ammoLoaded(c: CombatState | undefined, tokenId: string, itemId: string): number {
  return (c?.slots ?? []).filter((s) => s.ownerId === tokenId && s.ammoId === itemId).length;
}

/**
 * The Ammo a player fires with: the stack they picked, else the one they switched to in their
 * inventory ("Switch Ammo from the inventory"), else their first. Ammo already loaded in their other
 * slotted Pages doesn't count. Undefined if they have none left to load.
 */
function findAmmo(c: CombatState, token: Token, itemId: string | undefined, ctx: EngineContext) {
  const sheets = ctx.sheets;
  const uid = token.ownerId;
  const sheet = uid ? sheets?.sheet(uid) : undefined;
  if (!sheets || !uid || !sheet) throw new ActionError("Players' sheets aren't loaded yet.");
  // The GM marks Ammo in the item library, so each item is read with the library's details.
  const linked = (i: InventoryItem) => (i.templateId ? linkItem(i, { [i.templateId]: sheets.item(i.templateId)! }) : i);
  const left = (i: InventoryItem) => i.count - ammoLoaded(c, token.id, i.id);
  const all = sheet.inventory.items.filter((i) => isAmmo(linked(i)));
  if (itemId) {
    const picked = all.find((i) => i.id === itemId);
    if (!picked) throw new ActionError("That Ammo isn't in the inventory.");
    if (left(picked) <= 0) throw new ActionError(`All your ${picked.name || "Ammo"} is already loaded in slotted Pages.`);
    return { uid, item: linked(picked), left: left(picked) };
  }
  const ammo = all.filter((i) => left(i) > 0);
  if (!ammo.length) return undefined;
  const loaded = ctx.ammoFromInventory?.() ? ammo.find((i) => i.id === sheet.loadedAmmo) : undefined;
  const item = loaded ?? ammo[0];
  return { uid, item: linked(item), left: left(item) };
}

/**
 * A Ranged Page fired with Ammo that carries automated effects: each Offensive die carries the Ammo's
 * Dice effects too, for this shot only. Kept in play under its own id (the card is unchanged).
 */
function withAmmoEffects(c: CombatState, page: Page, ammo: InventoryItem): Page {
  const ids = ammo.effectIds ?? [];
  const id = `${page.id}~ammo~${ammo.templateId ?? ammo.id}~${ids.join(",")}`;
  return (c.pages[id] ??= {
    ...page,
    id,
    dice: page.dice.map((d) => (isOffensive(d.kind) && !d.counter ? { ...d, effectIds: [...new Set([...(d.effectIds ?? []), ...ids])] } : d)),
  });
}

/**
 * A slotted Ranged Page fires: one of the Ammo loaded when it was slotted is spent from its owner's
 * inventory. Once per Page; a Page that never fires (Negated, its owner Staggered…) spends none.
 */
function fireAmmo(table: TableState, s: SlottedPage) {
  if (!s.ammoId || s.ammoSpent) return;
  s.ammoSpent = true;
  const owner = table.tokens[s.ownerId];
  const uid = owner?.ownerId;
  const sheets = engineCtx?.sheets;
  const sheet = uid ? sheets?.sheet(uid) : undefined;
  const item = sheet?.inventory.items.find((i) => i.id === s.ammoId);
  if (!sheets || !uid || !sheet || !item) return log(table, `  ${owner?.name ?? "Someone"}'s ${s.ammo ?? "Ammo"} is no longer in their inventory.`);
  sheets.save(uid, { items: spendOne(sheet.inventory.items, item.id) });
  log(table, `  ${owner.name} fires ${s.ammo ?? "Ammo"}${item.count > 1 ? ` (${item.count - 1} left)` : " (the last one)"}.`);
}

// ---- Using items (a medkit, a flashbang) ----

/**
 * A player uses a Usable Item from their inventory. A consumable one counts down its uses on their
 * sheet; its automated effects (Dice effects from the library) run their "When … used" rules on the
 * player's character, so a medkit heals whoever uses it. In combat it's used during their own Combat
 * Actions. Tools aren't used here: they're Pages in the Auxiliary Deck.
 */
export function useItem(table: TableState, actor: Actor, itemId: string, ctx?: EngineContext, tokenId?: string) {
  if (actor.role === "gm") return gmUseItem(table, tokenId, itemId);
  const sheets = ctx?.sheets;
  const sheet = sheets?.sheet(actor.uid);
  if (!sheets || !sheet) throw new ActionError("Your character sheet isn't loaded yet.");
  const saved = sheet.inventory.items.find((i) => i.id === itemId);
  if (!saved) throw new ActionError("That item isn't in your inventory.");
  // The GM's library has the item's current details (usable, uses, effects).
  const template = saved.templateId ? sheets.item(saved.templateId) : undefined;
  const item = template ? linkItem(saved, { [saved.templateId!]: template }) : saved;
  if (item.kind === "tool") throw new ActionError(`${item.name || "That item"} is used as a Page from your Auxiliary Deck.`);
  if (!isUsable(item)) throw new ActionError(`${item.name || "That item"} can't be used.`);
  const effects = item.kind === "item" ? (item.effectIds ?? []) : [];
  const token = Object.values(table.tokens).find((t) => t.side === "player" && t.ownerId === actor.uid);
  if (effects.length) {
    if (!token) throw new ActionError("Your character isn't on the table.");
    if (knockedOut(token)) throw new ActionError(`${token.name} is Knocked Out.`);
  }
  const c = table.combat;
  if (c && token && c.order.some((x) => x.tokenId === token.id)) {
    if (activeToken(table)?.id !== token.id || c.phase !== "actions") throw new ActionError("In combat, use items during your own Combat Actions.");
  }
  if (!item.consumable && !effects.length) throw new ActionError(`${item.name || "That item"} does nothing when used.`);
  const name = item.name || "an item";
  if (item.consumable) {
    const items = useItemIn(sheet.inventory.items.map((i) => (i.id === itemId ? item : i)), itemId);
    sheets.save(actor.uid, { items });
    const left = items.find((i) => i.id === itemId);
    log(table, `${token?.name ?? actor.displayName} uses ${name}${left ? "" : " (the last one)"}.`);
  } else log(table, `${token?.name ?? actor.displayName} uses ${name}.`);
  if (token && item.vfxId && table.combat) recordProc(table.combat, token.id, directVfxKey(item.vfxId), { die: true, self: true });
  if (token && effects.length) trigger(table, "use", token, { other: token, only: "die", itemEffects: effects });
}

/** Uses one of a GM character's own items: a consumable one counts down (and is gone after its last use). */
function useTokenItem(token: Token, itemId: string) {
  if (!token.items) return;
  const items = useItemIn(token.items, itemId);
  if (items.length) token.items = items;
  else delete token.items;
}

/**
 * The GM uses an item one of their characters was placed with: in combat during its own Combat
 * Actions, like a player. Its automated effects run on that character, and a consumable one counts
 * down on that copy only.
 */
function gmUseItem(table: TableState, tokenId: string | undefined, itemId: string) {
  if (!tokenId) throw new ActionError("Players use their own items.");
  const token = table.tokens[tokenId];
  if (!token) throw new ActionError("Token not found.");
  if (token.side === "player") throw new ActionError("Players use their own items.");
  const item = token.items?.find((i) => i.id === itemId);
  if (!item) throw new ActionError(`${token.name} doesn't carry that item.`);
  if (item.kind === "tool") throw new ActionError(`${item.name || "That item"} is used as a Page from the Auxiliary Deck.`);
  if (!isUsable(item)) throw new ActionError(`${item.name || "That item"} can't be used.`);
  if (knockedOut(token)) throw new ActionError(`${token.name} is Knocked Out.`);
  const c = table.combat;
  if (c && c.order.some((x) => x.tokenId === token.id) && (activeToken(table)?.id !== token.id || c.phase !== "actions")) {
    throw new ActionError(`In combat, use ${token.name}'s items during its own Combat Actions.`);
  }
  const effects = item.effectIds ?? [];
  if (!item.consumable && !effects.length) throw new ActionError(`${item.name || "That item"} does nothing when used.`);
  const name = item.name || "an item";
  if (item.consumable) useTokenItem(token, itemId);
  const left = token.items?.some((i) => i.id === itemId);
  log(table, `${token.name} uses ${name}${item.consumable && !left ? " (the last one)" : ""}.`);
  if (item.vfxId && table.combat) recordProc(table.combat, token.id, directVfxKey(item.vfxId), { die: true, self: true });
  if (effects.length) trigger(table, "use", token, { other: token, only: "die", itemEffects: effects });
}

/** A Ranged Page fired without Ammo, kept in play under its own id (the card is unchanged). */
function withoutAmmo(c: CombatState, page: Page): Page {
  const id = `${page.id}~noammo`;
  return (c.pages[id] ??= { ...asMeleeWithoutAmmo(page), id });
}

/** The Page as a throw of its Weapon, kept in the combat's Pages under its own id (its range follows the Page's). */
function asThrownIn(c: CombatState, page: Page): Page {
  const id = `${page.id}~thrown`;
  return (c.pages[id] = { ...asThrown(page), id });
}

// ---- Throwing a Weapon (rulebook, Act 8) ----

/** The Weapon a Page comes from is lying on the floor: thrown by this character and not picked up yet. */
export function weaponDown(c: CombatState | undefined, tokenId: string, page: Page | undefined): ThrownWeapon | undefined {
  if (!c?.thrown?.length || !page?.weaponId) return undefined;
  return c.thrown.find((w) => w.tokenId === tokenId && w.weaponId === page.weaponId);
}

function checkWeaponInHand(c: CombatState, token: Token, page: Page | undefined) {
  const w = weaponDown(c, token.id, page);
  if (w) throw new ActionError(`${token.name} threw their ${w.name}: pick it up before using its Pages.`);
}

/**
 * Where a thrown Weapon lands: the tile next to the target that's closest to the thrower (on the map).
 * Ties go to the straighter line, then to the top-left tile, so every screen agrees.
 */
export function throwLanding(table: TableState, thrower: Pick<Token, "x" | "y">, target: Pick<Token, "x" | "y">): { x: number; y: number } {
  const { width, height } = table.map;
  let best: { x: number; y: number; d: number; e: number } | undefined;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const x = target.x + dx;
      const y = target.y + dy;
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      const d = moveCost({ x, y }, thrower);
      const e = (x - thrower.x) ** 2 + (y - thrower.y) ** 2;
      if (!best || d < best.d || (d === best.d && e < best.e)) best = { x, y, d, e };
    }
  }
  return best ? { x: best.x, y: best.y } : { x: target.x, y: target.y };
}

/**
 * The thrown Page is used: the Weapon leaves its owner's hands. Their other slotted Pages from that
 * Weapon are Negated, and it lands next to whoever the Page was used on, on the side nearest the thrower.
 */
function throwLands(table: TableState, slot: SlottedPage, token: Token, page: Page, usedOn: Token | undefined) {
  const c = table.combat!;
  if (!page.weaponId || weaponDown(c, token.id, page)) return;
  const name = page.weaponName ?? "Weapon";
  for (const s of c.slots.filter((x) => x.id !== slot.id && x.ownerId === token.id && c.pages[x.pageId]?.weaponId === page.weaponId)) {
    log(table, `  ${token.name}'s ${c.pages[s.pageId]?.name ?? "Page"} is Negated: the ${name} is in the air.`);
    removeSlot(c, s);
  }
  const spot = throwLanding(table, token, usedOn ?? table.tokens[slot.targets[0]?.tokenId] ?? token);
  (c.thrown ??= []).push({ tokenId: token.id, weaponId: page.weaponId, name, ...spot });
  log(table, `${token.name} throws their ${name}! It lands at (${spot.x + 1}, ${spot.y + 1}).`);
}

/**
 * The character picks up a Weapon they threw: free, on their own turn, standing on or next to its tile.
 * Its Pages can be used again.
 */
export function pickUpWeapon(table: TableState, actor: Actor, weaponId: string) {
  const token = actingToken(table, actor);
  const c = table.combat!;
  const w = c.thrown?.find((x) => x.tokenId === token.id && x.weaponId === weaponId);
  if (!w) throw new ActionError(`${token.name} has no thrown Weapon to pick up.`);
  if (moveCost(token, w) > 1) throw new ActionError(`${token.name} must stand next to the ${w.name} to pick it up.`);
  c.thrown = c.thrown!.filter((x) => x !== w);
  if (!c.thrown.length) delete c.thrown;
  log(table, `${token.name} picks up their ${w.name}.`);
}

/** The Page as a Non-Lethal Blow, kept in the combat's Pages under its own id. */
function asNonLethal(c: CombatState, page: Page): Page {
  const id = `${page.id}~nonlethal`;
  return (c.pages[id] ??= { ...page, id, nonLethal: true });
}

/**
 * The GM marks the target of a slotted Ranged Page as in Partial Cover (its dice get Final Power - 2)
 * or Full Cover (its owner fires right away or holds fire), or clears it.
 */
export function setCover(table: TableState, actor: Actor, slotId: string, cover: Cover | null) {
  if (actor.role !== "gm") throw new ActionError("Only the GM marks Cover.");
  const c = table.combat;
  const s = c?.slots.find((x) => x.id === slotId);
  if (!c || !s) throw new ActionError("That Page is no longer slotted.");
  const page = c.pages[s.pageId];
  if (page?.type !== "ranged") throw new ActionError("Only Ranged Pages are affected by Cover.");
  if ((s.cover ?? null) === cover) return false;
  const owner = table.tokens[s.ownerId];
  const target = table.tokens[s.targets[0]?.tokenId]?.name ?? "The target";
  if (!cover) {
    delete s.cover;
    log(table, `${target} is no longer in Cover from ${owner?.name ?? "someone"}'s ${page.name}.`);
  } else {
    s.cover = cover;
    log(
      table,
      cover === "partial"
        ? `${target} is in Partial Cover: ${owner?.name ?? "the attacker"}'s ${page.name} gets Final Power -${PARTIAL_COVER}.`
        : `${target} is moving into Full Cover: ${owner?.name ?? "the attacker"} can fire ${page.name} now or hold fire.`,
    );
  }
  return true;
}

/**
 * The owner of a Ranged Page whose target is going into Full Cover answers it: fire now (the clash or
 * One-Sided attack resolves right away) or hold fire (the Page is Negated).
 */
export function coverChoice(table: TableState, actor: Actor, slotId: string, fire: boolean) {
  const c = table.combat;
  const s = c?.slots.find((x) => x.id === slotId);
  if (!c || !s) throw new ActionError("That Page is no longer slotted.");
  const owner = table.tokens[s.ownerId];
  if (actor.role !== "gm" && owner?.ownerId !== actor.uid) throw new ActionError("Only the Page's owner decides.");
  if (s.cover !== "full") throw new ActionError("Its target isn't going into Full Cover.");
  if (!fire) return void holdFire(table, s);
  delete s.cover;
  log(table, `${owner?.name ?? "Someone"} fires ${c.pages[s.pageId]?.name ?? "their Page"} before the target reaches cover!`);
  if (!resolveSlot(table, s)) {
    s.cover = "full";
    throw new ActionError("It's facing a Mass Attack and resolves with it; hold fire or wait.");
  }
}

/**
 * A Ranged Page that holds fire is Negated: none of its dice are used, except Defensive Dice, which
 * become Counter Dice (its Counter Dice were stored when it was slotted, and stay).
 */
function holdFire(table: TableState, s: SlottedPage) {
  const c = table.combat!;
  const owner = table.tokens[s.ownerId];
  const page = c.pages[s.pageId];
  const kept = owner && page ? page.dice.filter((d) => !d.counter && !isOffensive(d.kind)) : [];
  for (const d of kept) storeCounter(c, owner, d, page.id);
  log(table, `${owner?.name ?? "Someone"} holds fire: ${page?.name ?? "their Page"} is Negated${kept.length ? `; ${kept.length} Defensive ${kept.length === 1 ? "Die becomes a Counter Die" : "Dice become Counter Dice"}` : ""}.`);
  removeSlot(c, s);
}
