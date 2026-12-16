// Types shared by the web app and the Cloud Functions.
//
// During play the GM's browser hosts the live table and every other screen (board, phones)
// connects straight to it over WebRTC. Firestore is used for accounts, the games list,
// saving the table between sessions, and helping devices find each other.
//
// Firestore layout:
//   users/{uid}                     UserDoc            owner read/write (display name, theme)
//   inviteCodes/{code}              { gameId }         functions only
//   joinAttempts/{uid}              JoinAttempts       functions only (shared/invites.ts)
//   games/{gameId}                  GameDoc            members read; functions write
//   games/{gameId}/table/state      TableState         GM read/write (host autosave)
//   games/{gameId}/table/status     TableStatus        members read; GM write (host autosave)
//   games/{gameId}/gm/meta          GmMeta             GM read; functions write
//   games/{gameId}/gm/notes         GmNotes            GM read/write
//   games/{gameId}/secret/discord   { url, by, at }    functions only: the Discord webhook URL (shared/discord.ts)
//   games/{gameId}/session/host     SessionDoc         members read; GM write
//   games/{gameId}/signals/{id}     SignalDoc          connection handshakes (see src/net)
//   games/{gameId}/characters/{uid} Character          members read; owner or GM write (shared/character.ts)
//   games/{gameId}/enemies/{id}     NpcTemplate        GM only (shared/character.ts)
//   games/{gameId}/vfx/{id}         VfxDef             members read; GM write (shared/vfx.ts)
//   games/{gameId}/library/{id}     LibraryEntry       GM read/write; players read shared entries if allowed (shared/library.ts)

import type { BossPhase } from "./bossPhases.ts";
import type { DiscordSettings } from "./discord.ts";
import type { Prefs } from "./prefs.ts";
import type { ThemeId } from "./account.ts";
import type { DeckEntry, Dice, InventoryItem, NpcSide, Page, ResistanceSet } from "./character.ts";
import type { Calendar, Clock, Timer, TimerOp } from "./clocks.ts";
import type { CraftRequest } from "./recipe.ts";
import type { GmQuestion } from "./questions.ts";
import type { GroupOp } from "./groupActions.ts";
import type { Fog, FogRect } from "./fog.ts";
import type { MapLight } from "./lighting.ts";
import type { MapArea, MapSound, MapZone } from "./mapZones.ts";
import type { Wall, WallPatch } from "./walls.ts";
import type { MapThing, ThingRoll } from "./mapThings.ts";
import type { DungeonRecipe } from "./dungeonRecipe.ts";
import type { AreaTemplate } from "./areas.ts";
import type { CombatReplay } from "./replay.ts";
import type { TableRoll } from "./randomTables.ts";
import type { Scene, SceneLast } from "./scenes.ts";
import type { NextSession } from "./sessions.ts";
import type { TableParts } from "./packages.ts";
import type { Playlist, SoundLayer, SoundOp, SoundState, Track } from "./sound.ts";
import type { Difficulty, EncounterReward, EncounterSpawn, PlacedEncounter, RewardTables } from "./encounters.ts";
import type { StatFormulas } from "./formulas.ts";
import type { SheetSecrets } from "./secrets.ts";
import type { Behavior } from "./behavior.ts";
import type { TokenLook } from "./tokenLooks.ts";

// ---- Accounts and games ----

export interface User {
  id: string;
  email: string;
  displayName: string;
}

export interface UserDoc {
  displayName: string;
  email: string;
  /** The look of the app on this person's devices (shared/account.ts). Missing (or the retired "classic") means Library Hall. */
  theme?: ThemeId;
  /** Motion and feedback switches (shared/prefs.ts). Missing fields take their defaults. */
  prefs?: Partial<Prefs>;
  /** Retired: games once hidden from the front page. Nothing reads it now; every game shows. Kept so saved profiles still save. */
  hiddenGames?: string[];
}

/** Every account is the same; your role is per game. Creating a game makes you its GM. */
export type GameRole = "gm" | "player";

export interface GameDoc {
  name: string;
  gmId: string;
  /** Everyone in the game, GM included. Lets the front page query "games I'm in". */
  memberIds: string[];
  members: Record<string, { displayName: string; role: GameRole }>;
  createdAt: number;
  /** The game's image (a download URL), set by the GM in Game settings: shown on the game's page and its box on the front page. */
  image?: string;
  /** A few lines about the game (shared/newGame.ts), set when it's made or in Game settings, shown on its page. */
  description?: string;
  /** Set by the GM on the game settings page. */
  settings?: GameSettings;
  /**
   * The next session, for the front page (shared/sessions.ts). Kept here only while "Show the session
   * schedule to players" is on; otherwise it's in the GM-only gm/schedule document.
   */
  nextSession?: NextSession;
}

/**
 * Parts of their character sheet players may edit freely. Each is on unless the GM turns it off;
 * then a player's changes to it wait for the GM's approval (shared/permissions.ts).
 */
export type PlayerEditKey = "stats" | "inventory" | "augment" | "equipment";

export interface GameSettings {
  // Retired settings (shared/gameSettings.ts RETIRED_SETTINGS): saved games may still hold
  // playersSeeQuests, playersOpenRules, playersSeeCalendar, playersSeeDifficulty, playersHearMusic,
  // playerStoryRolls, statusVfx, playersSeeSchedule, playersReadRecaps, playersMessageGm and
  // playersPublishCharacter, but nothing reads them: each is now always on (difficulty always off).
  // Since the 5 December rulebook the same goes for knockOutRules, weaponProperties, armorByRank and
  // ammoFromInventory: every game plays the rulebook's rules. Since 12 December, crafting,
  // proficiencyRanks and equipmentBreaks are always on and approveTransfers always off, and
  // egoCinematics and mapMarks are each person's own preference (shared/prefs.ts).
  playerEdit?: Partial<Record<PlayerEditKey, boolean>>;
  /**
   * The link to the group's voice or video call (shared/callLink.ts): a "Join the call" button on
   * the game's page and phones. Missing or empty: no button.
   */
  callLink?: string;
  /** The GM's session-zero questions for players (shared/sessionZero.ts). Missing: none asked. */
  sessionZero?: import("./sessionZero.ts").SessionZero;
  /**
   * Players read the Campaign library entries the GM shares with everyone or with them
   * (shared/library.ts). Off unless the GM turns it on: then players have no Library, and
   * "Show to players" still reaches them as a popup.
   */
  playersReadLibrary?: boolean;
  /**
   * Players see the reputation meter of each faction shared with them in the library
   * (shared/people.ts). Off unless the GM turns it on: then the party's standing is the GM's alone.
   */
  playersSeeReputation?: boolean;
  /**
   * Players add documents, people and factions to the Campaign library and edit any entry shared
   * with everyone, so the party keeps its notes together (shared/library.ts). Off unless the GM
   * turns it on, and only with the library open to players. The GM's folders, hidden details and
   * notes stay the GM's.
   */
  playersEditLibrary?: boolean;
  /**
   * Players roll on the random tables the GM shares with them and marks "Players can roll", from a
   * Tables button on their phone (shared/randomTables.ts). Needs the library open to players. Off
   * unless the GM turns it on: then only the GM rolls.
   */
  playersRollTables?: boolean;
  /**
   * A GM screen that joined the table (a co-GM's, or the GM's second device) takes over hosting on
   * its own when the hosting screen drops (shared/standby.ts). Off unless the GM turns it on: then a
   * joined screen offers "Run the table here" and waits for the GM to click it.
   */
  standbyHost?: boolean;
  /**
   * Players' new and changed items in the item library go straight into use. Off unless the GM turns
   * it on: then each waits for the GM's approval.
   */
  playersCreateItems?: boolean;
  /**
   * Players' new and changed automated effects in the effect library work at the table right away.
   * Off unless the GM turns it on: then each does nothing until the GM approves it.
   */
  playersCreateEffects?: boolean;
  /**
   * Players' new and changed Proficiencies in the Proficiency tree (shared/proficiencies.ts) wait for
   * the GM's approval, and nobody can pick them until then. Off unless the GM turns it on: then
   * players' Proficiencies join the tree right away, as they always have.
   */
  approveProficiencies?: boolean;
  /**
   * When the GM ends combat, every automated status Effect (Burn, Poise…) comes off the characters
   * who fought. Off unless the GM turns it on: then Effects stay until they wear off or the GM removes them.
   */
  clearEffectsAfterCombat?: boolean;
  /**
   * Firing a player's Ranged Page spends one Ammo from their inventory, picked when they use it;
   * without any, it's used as a Melee Page with every die rolled at disadvantage. Off unless the GM
   * turns it on: then Ranged Pages need no Ammo.
   */
  rangedAmmo?: boolean;
  /**
   * Players see only the tiles their characters can see past the map's walls and closed doors
   * (shared/sight.ts); the rest is covered like fog. Off unless the GM turns it on: then walls hide nothing.
   */
  lineOfSight?: boolean;
  /**
   * Players' tokens can't cross walls or closed doors, and in combat a move costs the steps around
   * them (shared/sight.ts). Off unless the GM turns it on: then walls stop no one.
   */
  wallsBlockMovement?: boolean;
  /**
   * Players use things on the map beside their character from their phone: open doors, search,
   * read, pull levers, step through portals and disarm traps (shared/mapThings.ts). Off unless the GM
   * turns it on: then only the GM sets things off.
   */
  playersUseMap?: boolean;
  /**
   * Maps the GM marks dark show players only what a light reaches and the tiles around their
   * characters (shared/lighting.ts). Off unless the GM turns it on: then every map is lit.
   */
  lighting?: boolean;
  /**
   * With Line of sight on, tiles the party has seen stay drawn, dimmed, once no one can see them
   * (shared/lighting.ts). Off unless the GM turns it on: then only what they see now is shown.
   */
  rememberExplored?: boolean;
  /**
   * People without an account can watch the board read-only, or as a stream overlay, from a watch
   * link the GM shares (shared/watch.ts). Off unless the GM turns it on: then no link works.
   */
  spectatorLink?: boolean;
  /**
   * The first Clash, Mass Attack, Stagger or Panic at the table shows a one-time tip on each screen,
   * with a link to the /learn lesson for it (shared/rulesTips.ts). Off unless the GM turns it on.
   */
  rulesTips?: boolean;
  /**
   * The ruleset's End of Combat: when the GM ends combat, everyone who fought gets full Light and
   * Stagger Resist and 3 + Prudence Sanity, and Panic, Stagger and Knock Out end. Off unless the GM
   * turns it on: then ending combat leaves resources as they are.
   */
  endOfCombatRecovery?: boolean;
  /**
   * How Rank and Stats set max Health, Stagger Resist, Sanity and Light (shared/formulas.ts). New
   * games start with the standard formulas; a game from before formulas has none saved and keeps
   * its old numbers until the GM changes them.
   */
  statFormulas?: Partial<StatFormulas>;
  /**
   * Whether the built-in statuses (Burn, Bleed, Strength…, shared/effects.ts PRESET_EFFECTS) are in
   * the game's effect library. Not a toggle: games made since December 2026 are saved with false
   * and get their statuses from the Workshop; an older game has none saved and keeps them. Ids like
   * "preset:burn" already saved on Pages and tokens work either way.
   */
  builtInEffects?: boolean;
  /**
   * When the GM last cleared the table log (ms since 1970), from the Clear log button. Not a toggle:
   * a game that never cleared its log has none (shared/clearLog.ts).
   */
  logClearedAt?: number;
  /**
   * Players add a character from the Workshop as their own sheet in this game (shared/workshop.ts).
   * Off unless the GM turns it on; the GM can always add one for a player.
   */
  playersAddWorkshopCharacters?: boolean;
  /**
   * Players read the GM's Equipment and Page libraries (games/{id}/equipment and /pages) to load
   * copies onto their sheet (shared/loadGear.ts). Off unless the GM turns it on.
   */
  playersLoadLibraryGear?: boolean;
  /** Party stash (shared/stash.ts): one shared inventory on the table for the whole party. Off: no stash. */
  partyStash?: boolean;
  /** Game-wide VFX for clash outcomes (won, critical, Staggered, Panic, knocked out), by VFX id. Missing: none. */
  vfxOutcomes?: import("./vfxStudio.ts").VfxOutcomes;
  /**
   * Posting to a Discord channel (shared/discord.ts): whether a webhook is connected and which events
   * post. Missing: nothing posts. The webhook URL itself is never here (games/{id}/secret/discord).
   */
  discord?: DiscordSettings;
  /**
   * Players see the chance each of their dice wins, draws or loses a Clash when they slot a Page
   * (shared/clashOdds.ts). The GM always sees it. Off unless the GM turns it on.
   */
  playersSeeClashOdds?: boolean;
  /**
   * The GM's characters get an Autopilot in their turn popup on the hosting GM screen: a suggested
   * turn, worked out from their behaviour, Passives and effects (shared/autopilot.ts), that the GM
   * steps through and changes action by action. Nothing is played without the GM's click. Off
   * unless the GM turns it on.
   */
  enemyAutopilot?: boolean;
}

/** The Game setting "Players see clash odds" (shared/clashOdds.ts). */
export function playersSeeClashOddsOn(game: GameDoc | undefined): boolean {
  return game?.settings?.playersSeeClashOdds === true;
}

/** The Game setting "Enemy autopilot" (shared/autopilot.ts). */
export function enemyAutopilotOn(game: GameDoc | undefined): boolean {
  return game?.settings?.enemyAutopilot === true;
}

export function playersCanReadLibrary(game: GameDoc | undefined): boolean {
  return game?.settings?.playersReadLibrary === true;
}

export function playersCanSeeReputation(game: GameDoc | undefined): boolean {
  return game?.settings?.playersSeeReputation === true;
}

/** Always on now (shared/gameSettings.ts RETIRED_SETTINGS), whatever a saved game holds. */
export function playersCanSeeQuests(_game?: GameDoc): boolean {
  return true;
}

/** Always on now (shared/gameSettings.ts RETIRED_SETTINGS), whatever a saved game holds. */
export function playersCanOpenRules(_game?: GameDoc): boolean {
  return true;
}

/** Always on now (shared/gameSettings.ts RETIRED_SETTINGS), whatever a saved game holds. */
export function playersCanSeeCalendar(_game?: GameDoc): boolean {
  return true;
}

/** Always on now (shared/gameSettings.ts RETIRED_SETTINGS), whatever a saved game holds. */
export function playersCanHearMusic(_game?: GameDoc): boolean {
  return true;
}

/** Always on now (shared/gameSettings.ts RETIRED_SETTINGS), whatever a saved game holds. */
export function playersCanSeeSchedule(_game?: GameDoc): boolean {
  return true;
}

/** Always on now (shared/gameSettings.ts RETIRED_SETTINGS), whatever a saved game holds. */
export function playersCanMessageGm(_game?: GameDoc): boolean {
  return true;
}

/** Game setting "Standby GM screen" (shared/standby.ts): joined GM screens take over if the host drops. */
export function standbyHostOn(game: GameDoc | undefined): boolean {
  return game?.settings?.standbyHost === true;
}

/** Game setting "Load gear from your libraries": players copy your Weapons, Armor and Pages onto their sheet. */
export function playersCanLoadLibraryGear(game: GameDoc | undefined): boolean {
  return game?.settings?.playersLoadLibraryGear === true;
}

export function playersCanAddWorkshopCharacters(game: GameDoc | undefined): boolean {
  return game?.settings?.playersAddWorkshopCharacters === true;
}

/** Always on now (shared/gameSettings.ts RETIRED_SETTINGS), whatever a saved game holds. */
export function playersCanPublishCharacter(_game?: GameDoc): boolean {
  return true;
}

/** Always on now (shared/gameSettings.ts RETIRED_SETTINGS), whatever a saved game holds. */
export function playersCanReadRecaps(_game?: GameDoc): boolean {
  return true;
}

/** Always off now (shared/gameSettings.ts RETIRED_SETTINGS): the difficulty guide is the GM's alone. */
export function playersCanSeeDifficulty(_game?: GameDoc): boolean {
  return false;
}

/** Players roll on shared random tables: needs the library open to players too. */
export function playersCanRollTables(game: GameDoc | undefined): boolean {
  return playersCanReadLibrary(game) && game?.settings?.playersRollTables === true;
}

/** Players can add and edit shared notes: needs the library open to players too. */
export function playersCanEditLibrary(game: GameDoc | undefined): boolean {
  return playersCanReadLibrary(game) && game?.settings?.playersEditLibrary === true;
}

export function playersCanCreateItems(game: GameDoc | undefined): boolean {
  return game?.settings?.playersCreateItems === true;
}

export function playersCanCreateEffects(game: GameDoc | undefined): boolean {
  return game?.settings?.playersCreateEffects === true;
}

export function proficienciesNeedApproval(game: GameDoc | undefined): boolean {
  return game?.settings?.approveProficiencies === true;
}

/** Always on now (shared/gameSettings.ts RETIRED_SETTINGS), whatever a saved game holds. */
export function playersCanStoryRoll(_game?: GameDoc): boolean {
  return true;
}

export function rangedPagesUseAmmo(game: GameDoc | undefined): boolean {
  return game?.settings?.rangedAmmo === true;
}

/** Players switch Ammo from their inventory instead of picking it on every shot: always, with "Ranged Pages use Ammo" on. */
export function ammoSwitchedFromInventory(game: GameDoc | undefined): boolean {
  return rangedPagesUseAmmo(game);
}

export function effectsClearAfterCombat(game: GameDoc | undefined): boolean {
  return game?.settings?.clearEffectsAfterCombat === true;
}

/** The Game setting "Line of sight" (shared/sight.ts). */
export function lineOfSightOn(game: GameDoc | undefined): boolean {
  return game?.settings?.lineOfSight === true;
}

/** The Game setting "Spectator link" (shared/watch.ts). */
export function spectatorLinkOn(game: GameDoc | undefined): boolean {
  return game?.settings?.spectatorLink === true;
}

/** The Game setting "Players use things on the map" (shared/mapThings.ts). */
export function lightingOn(game: GameDoc | undefined): boolean {
  return game?.settings?.lighting === true;
}

export function rememberExploredOn(game: GameDoc | undefined): boolean {
  return game?.settings?.rememberExplored === true;
}

export function playersUseMapOn(game: GameDoc | undefined): boolean {
  return game?.settings?.playersUseMap === true;
}

/** The Game setting "Walls block movement" (shared/sight.ts). */
export function wallsBlockMovementOn(game: GameDoc | undefined): boolean {
  return game?.settings?.wallsBlockMovement === true;
}

/**
 * The rulebook's rules below are on in every game (5 December rulebook; they were Game settings,
 * shared/gameSettings.ts RETIRED_SETTINGS), whatever a saved game holds. Knocked Out rules: allies
 * revive a player's character with a Medicine Story Roll of 12+; three Upkeeps down and they're Dead.
 */
export function knockOutRulesOn(_game?: GameDoc): boolean {
  return true;
}

export function endOfCombatRecoveryOn(game: GameDoc | undefined): boolean {
  return game?.settings?.endOfCombatRecovery === true;
}

/** Always on: Weapons are Melee or Ranged, Offensive or Defensive, with an Offensive Type. */
export function weaponPropertiesOn(_game?: GameDoc): boolean {
  return true;
}

/** Always on: armor's resistances follow Act 4's table for its Rank ("Still to do" checks it). */
export function armorByRankOn(_game?: GameDoc): boolean {
  return true;
}

/** Always on. The 5 December rulebook's revive: a Medicine Story Roll, 25% Health rounded up (needs Knocked Out rules). */
export function reviveWithMedicineOn(_game?: GameDoc): boolean {
  return true;
}

/** Always on. NPCs at 0 Health are Dead unless a Non-Lethal Blow knocks them Unconscious. */
export function nonLethalBlowsOn(_game?: GameDoc): boolean {
  return true;
}

/** Always on. Mass Attack Pages reach their Weapon's range. */
export function massAttackWeaponRangeOn(_game?: GameDoc): boolean {
  return true;
}

/** Always on. Pushed into a wall or the map's edge: 1d8 per tile left. */
export function forceDamageOn(_game?: GameDoc): boolean {
  return true;
}

/** Always on. Round-end rules resolve players first; joiners wait for the round to end. */
export function roundOrderOn(_game?: GameDoc): boolean {
  return true;
}

/** The Game settings "Still to do" reads (characterChecks in shared/ruleset.ts). */
export function sheetCheckOptions(game: GameDoc | undefined): { weaponProperties: boolean; armorByRank: boolean; proficiencyRanks: boolean } {
  return { weaponProperties: weaponPropertiesOn(game), armorByRank: armorByRankOn(game), proficiencyRanks: true };
}

export const PLAYER_EDIT_OPTIONS: { key: PlayerEditKey; label: string; hint: string; fields: string[] }[] = [
  { key: "stats", label: "Stats", hint: "Primary and Secondary Stats", fields: ["primary", "secondary"] },
  { key: "inventory", label: "Inventory & Ahn", hint: "Items, the Trinket Slot and Ahn", fields: ["inventory", "ahn"] },
  { key: "augment", label: "Augment & Proficiencies", hint: "The Augment, its Passives and Proficiencies", fields: ["augment", "proficiencies"] },
  { key: "equipment", label: "Weapons, Armor & Decks", hint: "Weapons, Armor, their Pages, the Combat Deck and E.G.O. Pages", fields: ["weapons", "armor", "deck", "ego"] },
];

/** Whether players in this game may edit a part of their sheet without the GM's approval (the GM always can). */
export function playerCanEdit(game: GameDoc | undefined, key: PlayerEditKey): boolean {
  return game?.settings?.playerEdit?.[key] !== false;
}

/** Only the GM can read this, so only the GM can hand out the invite code. */
export interface GmMeta {
  inviteCode: string;
}

export interface GmNotes {
  /** Notes per token id, hidden from the board and players. */
  tokens: Record<string, string>;
}

/** Present while a GM screen is hosting the table. Its id changes every time hosting starts. */
export interface SessionDoc {
  sessionId: string;
  hostUid: string;
  startedAt: number;
}

/** A device asking to join the hosted table, and the host's reply. */
export interface SignalDoc {
  uid: string;
  sessionId: string;
  offer: string;
  answer?: string;
  createdAt: number;
  /** When Firestore deletes it if nothing else did (a TTL policy in firestore.indexes.json). */
  expireAt?: Date;
}

// ---- Live table ----

export type Side = "player" | NpcSide;

export interface Resources {
  hp: number;
  maxHp: number;
  stagger: number;
  maxStagger: number;
  light: number;
  maxLight: number;
  sanity: number;
  maxSanity: number;
}

export interface Token {
  id: string;
  name: string;
  side: Side;
  /** The combat team the GM put it on (shared/teams.ts). Missing: its side's (players and allies the Party, others the Enemies). */
  team?: string;
  x: number;
  y: number;
  color: string;
  resources: Resources;
  /** User who controls this token, if any. */
  ownerId?: string;
  /** A light the token carries, in tiles (shared/lighting.ts). */
  lightRadius?: number;
  /** Added to Speed rolls and Movement Points. Players' comes from their character; the GM sets enemies'. */
  justice?: number;
  /** Damage multipliers. Players' come from their Armor; the GM sets enemies'. Missing = 1. */
  resistances?: ResistanceSet;
  /** Stagger damage multipliers, the same way. */
  staggerResistances?: ResistanceSet;
  /** An enemy's Pages and Combat Deck (players' come from their character sheet). */
  pages?: Page[];
  deck?: DeckEntry[];
  /** The enemy template this token was copied from. */
  templateId?: string;
  /** A GM character's Rank (9 to 1), copied from its template, for Contests. Players' come from their character. */
  rank?: number;
  /** Portrait image URL (players' from their character, enemies' from their template): the look it shows now. */
  portrait?: string;
  /**
   * The pictures the token can switch between (shared/tokenLooks.ts): the usual portrait first,
   * then the character's extra looks. Missing when the character has no extra looks.
   */
  looks?: TokenLook[];
  /** Which of `looks` it shows; missing: the first (the usual portrait). */
  look?: number;
  /** Effects on the character: set by the GM, or given by automated effects. */
  effects?: Effect[];
  /** An enemy's automated Passives (library effect ids); players' come from their character sheet. */
  passiveEffects?: string[];
  /** Automated rules that fire once a round or once a combat: the round each last fired in. */
  effectUses?: Record<string, number>;
  /** Resistances changed by automated effects for a while (cleared when combat ends). */
  resistMods?: ResistMod[];
  status?: TokenStatus;
  /** Only the GM sees it (map editor). Joining combat reveals it. */
  hidden?: boolean;
  /** The GM locked it in place: no one moves it until the GM unlocks it (forced movement from effects still does). */
  locked?: boolean;
  /** The GM's characters: parts of the sheet players can't see (shared/secrets.ts). */
  secret?: SheetSecrets;
  /** Set on the copy players get, which leaves out what `secret` hides. */
  concealed?: boolean;
  /**
   * The GM's characters: how the Enemy autopilot plays this copy, over its template's (switched for
   * one fight, or set by its encounter group). Never sent to players.
   */
  behavior?: Behavior;
  /** The GM's characters: whom the autopilot lets it see whatever the walls say (the GM's call). Never sent to players. */
  sees?: string[];
  /** The GM's characters: the gear it was placed with, so players can see it if the GM shows it. */
  gear?: TokenGearInfo;
  /**
   * The GM's characters: the Tools and Usable Items it was placed with (each copy has its own, and
   * uses them up on its own). Tools' Pages make its Auxiliary Deck. Players never get these.
   */
  items?: InventoryItem[];
  /** The GM's characters: boss phases (shared/bossPhases.ts), copied from its template. Never sent to players. */
  phases?: BossPhase[];
  /** How many of its phases have started. Missing: none. */
  phase?: number;
}

/** A Resistance changed by an automated effect: the multiplier for one damage type, until the round ends or combat ends. */
export interface ResistMod {
  kind: "slash" | "pierce" | "blunt";
  stagger: boolean;
  value: number;
  /** The round it wears off at the end of; missing: when combat ends. */
  round?: number;
}

/** Names of a character's Weapons, Armor and Augment, for the token popup. */
export interface TokenGearInfo {
  weapons: { id: string; name: string; hands: 1 | 2 }[];
  armor?: { name: string };
  augment?: { name: string; passives: string[] };
}

/** A temporary ailment, buff or environmental effect (Act 7, "Effects"). */
export interface Effect {
  id: string;
  name: string;
  /** Stacks or count. */
  count: number;
  description: string;
  /** e.g. "until end of next turn". */
  duration?: string;
  /**
   * A note the GM tracks by hand that wears off on its own: the rounds left, counted down at the end
   * of each round of combat; at 0 it comes off. Missing: it stays until removed.
   */
  roundsLeft?: number;
  /** The automated effect from the library this is (count is its stacks). Missing: a note the GM tracks by hand. */
  defId?: string;
  /** Stacks given "next round": they arrive at the start of the next round. */
  pending?: number;
  /** Who gave the stacks, for automated effects that keep each character's apart (Marks). */
  sourceId?: string;
}

/** How a character Panics, by the d4 rolled when they Panic (shared/ruleset.ts, PANIC_TYPES). */
export type PanicType = 1 | 2 | 3 | 4;

export interface TokenStatus {
  /** Health reached 0. */
  knockedOut?: boolean;
  /** Stagger Resist reached 0. Can't act; all Resistances are 2x until they recover. */
  staggered?: boolean;
  /** Upkeeps the character has passed while Staggered; they recover at STAGGER_UPKEEPS. */
  staggerUpkeeps?: number;
  /** Sanity reached its minimum. */
  panic?: boolean;
  /** The d4 rolled on Panicking (ruleset.ts, PANIC_TYPES). */
  panicType?: PanicType;
  /** Upkeeps the character has passed while Panicking with a type; they recover at PANIC_UPKEEPS. */
  panicUpkeeps?: number;
  /** Failed Panic recovery attempts on the character this Panic: each adds +1 to the next attempt. */
  panicRecoveryFails?: number;
  /** Knocked Out rules (Game setting): Upkeeps passed while Knocked Out; at KO_UPKEEPS they're Dead. */
  koUpkeeps?: number;
  /** Knocked Out rules: failed revive attempts on the character this Knock Out; each adds +1 to the next. */
  koRecoveryFails?: number;
  /** Knocked Out rules: three Upkeeps passed without a revive. Only the GM setting their Health brings them back. */
  dead?: boolean;
  /**
   * Game setting "Non-lethal blows": brought to 0 Health by a Non-Lethal Blow, so out of the fight
   * for the rest of combat but not Dead. Always with knockedOut.
   */
  unconscious?: boolean;
}

/** One character in the turn order. */
export interface Combatant {
  tokenId: string;
  /** The d6 result. Speed = roll + bonus. */
  roll: number;
  bonus: number;
  speed: number;
  /** How many Speed Dice (Page slots) they have. */
  dice: number;
  /** Speed Dice before automated effects added or took any (missing: the same as dice). */
  baseDice?: number;
}

/**
 * A turn's phases, in order (Act 8, "On Your Turn"). Phases that need nothing from the player
 * pass automatically; only Combat Actions waits for them.
 */
export type TurnPhase = "resolve" | "upkeep" | "actions" | "endstep";

/**
 * Enemy autopilot: how the GM's characters plan together. focus: pile onto one target but never past
 * a Knock Out; spread: share the hits out; protect: guard the side's leaders first.
 */
export type TeamTactics = "focus" | "spread" | "protect";
export const TEAM_TACTICS: { value: TeamTactics; label: string; hint: string }[] = [
  { value: "focus", label: "Focus fire, no overkill", hint: "Pile onto one target, but stop once it's expected to drop" },
  { value: "spread", label: "Spread out", hint: "Share the hits out between targets" },
  { value: "protect", label: "Protect the leader", hint: "Clash Pages aimed at a leader first" },
];

/** One copy of a Page in a deck, hand or discard pile. */
export interface Card {
  id: string;
  pageId: string;
  /** For Auxiliary Pages: the inventory Tool it comes from. */
  itemId?: string;
  /** Costs this much less until the end of this round (an automated effect). */
  discount?: { n: number; round: number };
}

/** A player's Pages during combat. The draw pile's order is hidden from other players. */
export interface DeckState {
  draw: Card[];
  hand: Card[];
  /** Top of the pile is the end of the list. */
  discard: Card[];
  /** Auxiliary Deck: available from the start of combat. */
  aux: Card[];
  /** Auxiliary Pages already used this combat. */
  auxUsed: Card[];
  /** E.G.O. Pages: available from the start; each is used once per combat. */
  ego?: Card[];
  egoUsed?: Card[];
}

export interface TargetRef {
  tokenId: string;
  /** Which of the target's Speed Dice. */
  die: number;
}

/** A Page slotted on one of a character's Speed Dice, waiting to resolve at the start of their next turn. */
export interface SlottedPage {
  id: string;
  ownerId: string;
  die: number;
  pageId: string;
  /** The card it came from (players), so it can go to the discard pile. */
  card?: Card;
  fromAux?: boolean;
  fromEgo?: boolean;
  targets: TargetRef[];
  /** The page this one is clashing with, if any. */
  clashWith?: string;
  /** Which of its owner's Pages this round it was (1: the first), for "the first Page I use" effects. */
  nth?: number;
  /**
   * Set by the GM on a Ranged Page: its target is in Cover. Partial: its dice get Final Power - 2.
   * Full: its owner fires it right away or holds fire, which Negates it.
   */
  cover?: Cover;
  /** The Ammo it was fired with, by name, when the Game setting "Ranged Pages use Ammo" is on. */
  ammo?: string;
  /**
   * The inventory item id of that Ammo: loaded when the Page is slotted, spent when it resolves.
   * Missing on Pages slotted before Ammo was spent on firing (theirs was spent when slotted).
   */
  ammoId?: string;
  /** Set once the Page has fired and its Ammo was spent. */
  ammoSpent?: boolean;
  /** Power its dice gain (or lose) when they roll, by die id, from effects run when it was used. */
  power?: Record<string, number>;
  /** How much higher (or lower) its dice's Max goes, by die id, from effects run when it was used. */
  max?: Record<string, number>;
  /** How much higher (or lower) its dice's Min goes, by die id, from effects run when it was used. */
  min?: Record<string, number>;
  /**
   * Its On Use effects haven't run yet: they run when it begins its Clash (or hits One-Sided), not when
   * it's slotted. Missing on Pages slotted before On Use moved there: theirs already ran when slotted.
   */
  onUse?: boolean;
}

/** How much Cover the target of a Ranged Page is in (ruleset, "Cover"). */
export type Cover = "partial" | "full";

/** A Counter Die waiting on a character, used automatically against One-Sided attacks. */
export interface CounterDie {
  id: string;
  die: Dice;
  pageId: string;
  /** The slotted Page it came from, while that Page's On Use effects are still to run (they add to it). */
  slotId?: string;
}

/** The Page a player is picking targets for, so the board can light up valid targets. */
export interface Aim {
  tokenId: string;
  pageId: string;
  source: PageSource;
  cardId?: string;
  /** The Speed Die picked for it, if the player chose one. */
  die?: number;
  /** Picked so far (Mass Attacks pick several). */
  targets: string[];
  /** Game setting "Non-lethal blows": the Page will be slotted as a Non-Lethal Blow. */
  nonLethal?: boolean;
  /** The Page will be slotted as a throw of its Weapon (Throwing a Weapon). */
  thrown?: boolean;
}

/** A Weapon thrown in this combat (Throwing a Weapon), lying where it landed until its owner picks it up. */
export interface ThrownWeapon {
  /** Who threw it. */
  tokenId: string;
  weaponId: string;
  name: string;
  /** The tile it landed on. */
  x: number;
  y: number;
}

/** Where a Page being used comes from: the hand, the Auxiliary Deck, or E.G.O. Pages. */
export type PageSource = "hand" | "aux" | "ego";

/** Present while combat is running (Act 8). */
export interface CombatState {
  round: number;
  /** Highest Speed first. */
  order: Combatant[];
  /** Index into order of whoever's turn it is. */
  turn: number;
  phase: TurnPhase;
  /** Movement Points the active character has left this turn. */
  movementLeft: number;
  /** Every Page in play, by id, copied from character sheets and enemy page lists. */
  pages: Record<string, Page>;
  /** Everyone's decks in this combat, by token id. */
  decks: Record<string, DeckState>;
  slots: SlottedPage[];
  /** Counter Dice waiting on each character, by token id, in the order they were made. */
  counters: Record<string, CounterDie[]>;
  aim?: Aim;
  /** The active character already used Panic recovery this turn (cleared when the next turn's Combat Actions start). */
  panicRecoveryUsed?: boolean;
  /** The active character already tried to revive someone this turn (Knocked Out rules), cleared like panicRecoveryUsed. */
  koRecoveryUsed?: boolean;
  /** The Game setting "Knocked Out rules" was on when this combat started; it holds for the whole combat. */
  knockOutRules?: boolean;
  /** The Game setting "Revive with Medicine" (with Knocked Out rules), fixed when combat started. */
  reviveWithMedicine?: boolean;
  /** The Game setting "Non-lethal blows", fixed when combat started. */
  nonLethalBlows?: boolean;
  /** The Game setting "Force Damage", fixed when combat started. */
  forceDamage?: boolean;
  /** The Game setting "Rounds and joining mid-combat", fixed when combat started. */
  roundOrder?: boolean;
  /** With roundOrder: characters added mid-combat, by token id, who roll Speed and join when the round ends. */
  joining?: string[];
  /**
   * Set on combats started since the 5 December rulebook: E.G.O. Pages are locked until the GM unlocks
   * them for a character (by hand, once its condition is met). Older combats keep them open.
   */
  egoLocked?: boolean;
  /** With egoLocked: the token ids whose E.G.O. Pages the GM unlocked. */
  egoUnlocked?: string[];
  /** Weapons thrown and not picked up yet (Throwing a Weapon). Their owners can't use their Pages until they do. */
  thrown?: ThrownWeapon[];
  /** The latest Page resolutions, die by die, so screens can animate them. Newest last. */
  fx?: ClashFx[];
  /** Id of the newest entry in fx. */
  fxSeq?: number;
  /** The latest Speed roll (combat starting, a re-roll, or someone joining), so screens can animate it. */
  speedRoll?: SpeedRoll;
  /** Status Effects that just went off (their rules fired), newest last, so screens can play their VFX (shared/vfx.ts). */
  procs?: EffectProc[];
  /** Id of the newest entry in procs. */
  procSeq?: number;
  /** Pages each character has used this round, by token id. */
  used?: Record<string, number>;
  /** Token ids whose next turn is skipped ("Skip a turn"): no Combat Actions. One copy comes off for each turn skipped (an id twice: two turns). */
  skip?: string[];
  /** "Skip their current turn": this token's turn ends as soon as the action that skipped it is done. */
  endNow?: string;
  /** Where each character stood when their last turn's Movement started, by token id (tiles moved in a straight line). */
  turnFrom?: Record<string, { x: number; y: number }>;
  /** Enemy autopilot: how the GM's characters work together this fight. GM only: never sent to players. */
  teamTactics?: TeamTactics;
  /** Each character's Clashes won, damage dealt and best roll this combat, by token id, for the Discord combat summary (shared/discord.ts). */
  tally?: Record<string, CombatTally>;
  /** "Let them choose" Effects waiting for a pick (shared/choices.ts). Players get only their own. */
  choices?: PendingChoice[];
}

/** An Effect that asked its character's player (or the GM) to pick one of its choices. */
export interface PendingChoice {
  id: string;
  tokenId: string;
  /** Who it went off against, if anyone. */
  otherId?: string;
  defId: string;
  /** The Effect's name, for the phone. */
  name: string;
  stacks: number;
  choices: import("./effects.ts").Choice[];
  /** The choice that happens if nobody picks before the turn ends. */
  fallback: number;
  /** The round and turn it asked on: once either moves on, the fallback happens. */
  round: number;
  turn: number;
}

export interface CombatTally {
  won: number;
  dealt: number;
  best: number;
}

/** An Effect going off on a character: its rules fired. */
export interface EffectProc {
  id: number;
  tokenId: string;
  /** The Effect's library id. */
  defId: string;
  /** A Dice effect (on a die, a Page's On Use effects or an item) rather than a status Effect. */
  die?: true;
  /** Dice effects: who it went off against (the one the die hit or clashed with, the Page's target). */
  otherId?: string;
  /** A VFX played on this character whoever it's set to play on (a boss phase's VFX). */
  self?: true;
  /** Quick recolor (Page.vfxHue): its colors turned this many degrees. Missing: as made. */
  hue?: number;
}

/** Who just rolled Speed. A new id each roll, so screens play each roll once. */
export interface SpeedRoll {
  id: string;
  tokenIds: string[];
}

/** One die as it was rolled, for the clash animation. */
export interface FxDie {
  kind: import("./character.ts").DiceKind;
  sides: number;
  basePower: number;
  counter?: boolean;
  /** Final Power: the roll plus the base. */
  power: number;
  /** The die's own VFX (Dice.vfxId), which plays in place of its Page's Attack set look. */
  vfx?: string;
}

/** One step of a resolution: two dice clashing, or one die landing unopposed ("hit"). */
export interface FxRound {
  a?: FxDie;
  b?: FxDie;
  result: "a" | "b" | "draw" | "hit";
  /** Both characters' resources and statuses right after this step, so screens can apply the damage when the animation gets here. */
  after?: FxState;
  /** A Mass Summation check: all of the attacker's dice, rolled together and summed (`a` is then left out). */
  aDice?: FxDie[];
  /** A Mass Attack: each target's side of this step at once, by token id. Targets left out sit this step out. */
  vs?: Record<string, FxMassSide>;
}

/** One Mass Attack target's side of a step: what they answered with, and how it went. */
export interface FxMassSide {
  /** The die they answered with: a die of their Page, or a Counter Die. */
  die?: FxDie;
  /** A Summation check: every die of the Page they defend with, rolled together and summed. */
  dice?: FxDie[];
  /** "a": the Mass Attack won and lands, "b": the target held, "draw", or "hit": it landed unopposed. */
  result: FxRound["result"];
}

/** Resources and statuses of the characters in a resolution, by token id. */
export type FxState = Record<string, { resources: Resources; status?: TokenStatus }>;

/** A Page resolving against a character: a Clash between two Pages, or a One-Sided Attack (b only answers with Counter Dice). */
export interface ClashFx {
  id: number;
  /** Token ids: a is the side whose Page resolved first. */
  a: string;
  b: string;
  pageA: string;
  pageB?: string;
  rounds: FxRound[];
  /** Both characters as they were before the first die. */
  before?: FxState;
  /** A Mass Attack: every target, which all play at once with `a`. `b` is the first of them. */
  targets?: string[];
  /** A Mass Attack: the Page each target defends with, by token id. */
  pages?: Record<string, string>;
  /** The Pages' ids in combat.pages (pageA and pageB are their names), for each die's VFX (shared/vfxStudio.ts). */
  idA?: string;
  idB?: string;
  /** A Mass Attack: the Page id each target defends with, by token id. */
  ids?: Record<string, string>;
  /** Side a's (or b's) Page is an E.G.O. Page, so its cinematic can play first (Game setting "E.G.O. cinematics"). */
  egoA?: true;
  egoB?: true;
}

/** Everything on the table that every member may see. GM-only data lives under games/{id}/gm. */
/** A battle map: its name, size in tiles and optional background image. */
export interface MapInfo {
  /** Missing on tables saved before there were several maps. */
  id?: string;
  name: string;
  width: number;
  height: number;
  /** Image URL stretched over the whole grid: the map's bottom layer. */
  background?: string;
  /** A VFX from the game's library whose Weather layers play over the whole map (rain, snow, fog). Missing: none. */
  weather?: string;
  /** The background is only shown to the GM. */
  backgroundHidden?: boolean;
  /** Don't draw tile lines over the map. */
  hideGrid?: boolean;
  /**
   * The middle layer (images and other assets) and the pins and notes drawn above the tokens, in
   * drawing order: later ones are on top.
   */
  items?: MapItem[];
  /** Fog of war over this map (shared/fog.ts). Missing: nothing is hidden. */
  fog?: Fog;
  /** Walls and doors, in tiles (shared/walls.ts). Missing: none. They hide anything only with "Line of sight" on. */
  walls?: Wall[];
  /** The GM's folder this map is sorted into (shared/mapFolders.ts). Missing: the top level. */
  folder?: string;
  /** How the dungeon generator made it, so it can be made again (shared/dungeonStock.ts). GM only. */
  dungeon?: DungeonRecipe;
  /** Named boxes the GM reveals from the fog in one click (shared/mapZones.ts). GM only. */
  areas?: MapArea[];
  /** Difficult terrain and hazards (shared/mapZones.ts). Everyone sees them. */
  zones?: MapZone[];
  /** Dark: with the Game setting "Lighting", players see only lit tiles (shared/lighting.ts). */
  dark?: boolean;
  /** Tiles the party has seen, a base64 bitset (shared/lighting.ts). GM side only. */
  explored?: string;
  /** Players' screens only: tiles they remember but can't see now, drawn dimmed (shared/lighting.ts). */
  dim?: FogRect[];
}

/** A folder in the map editor's list of maps. */
export interface MapFolder {
  name: string;
}

/** An image on a map's asset layer, or a pin with a note. Positions and sizes are in tiles. */
export interface MapItem {
  id: string;
  kind: "image" | "pin";
  /** Top-left corner for images, the point for pins. Fractions when not snapped to the grid. */
  x: number;
  y: number;
  /** Images only. */
  w?: number;
  h?: number;
  /** Degrees clockwise (images). */
  rotation?: number;
  /** The image (images). */
  url?: string;
  /** The image's name, or the pin's label. */
  name?: string;
  /** A pin's note. */
  note?: string;
  /** A pin's color. */
  color?: string;
  /** Only the GM sees it. */
  hidden?: boolean;
  /** Can't be dragged in the editor. */
  locked?: boolean;
  /**
   * Images only: drawn above the tokens (a roof, treetops, a bridge), and faded while a token is
   * under it so no one loses their character (shared/foreground.ts).
   */
  above?: boolean;
  /** Something players can search, read, set off, pull or step through (shared/mapThings.ts). */
  thing?: MapThing;
  /** Hidden things only: the Insight Story Roll total that notices it when a character comes near. */
  notice?: number;
  /** A breakable object: Health left. At 0 it's gone (and a search's contents are found). */
  hp?: number;
  /** Made by the dungeon generator: replaced when the dungeon is made again. */
  gen?: boolean;
  /** A VFX from the game's VFX library (by id) looping on it (shared/mapZones.ts). */
  vfx?: string;
  /** A sound loop heard near it (shared/mapZones.ts). */
  sound?: MapSound;
  /** A light it gives off (shared/lighting.ts). */
  light?: MapLight;
}

/** A map that isn't on the table right now: its enemies wait here, and where each player stood. */
export interface SavedMap extends MapInfo {
  id: string;
  /** "From the Workshop, by …" on a copy added from the Workshop (shared/credit.ts). */
  credit?: string;
  /** Tokens that stay with this map (enemies, NPCs), with their Health and decks as they were. */
  tokens: Record<string, Token>;
  /** Where the tokens that travel between maps (player characters) last stood here. */
  positions: Record<string, { x: number; y: number }>;
}

/** What members may read of the saved table: whether combat is running. */
export interface TableStatus {
  combat: boolean;
}

export interface TableState {
  map: MapInfo;
  /** The GM's other maps, by id. The current one is `map`, with its tokens in `tokens`. */
  maps?: Record<string, SavedMap>;
  /** Folders the GM sorts the maps into, by id (shared/mapFolders.ts). */
  mapFolders?: Record<string, MapFolder>;
  tokens: Record<string, Token>;
  log: string[];
  combat?: CombatState;
  /** Popups the GM sent to players: text, an image, a Story Roll prompt (shared/popups.ts). Newest last. Finished ones stay for the GM's record. */
  popups?: GmPopup[];
  /** Item trades between players waiting for the GM's approval (shared/transfers.ts). GM only. */
  transfers?: PendingTransfer[];
  /** Crafting requests (shared/crafting.ts). The GM's screens get them all; a phone only its player's own. */
  crafts?: CraftRequest[];
  /** The party stash (Game setting "Party stash", shared/stash.ts): items any player can put in and take out. */
  stash?: import("./character.ts").InventoryItem[];
  /** Questions players asked the GM from their phones (shared/questions.ts). A phone gets only its player's own. */
  questions?: GmQuestion[];
  /** Quests whose reward the host paid, by quest id, with when (shared/quests.ts): none pays twice. */
  questsPaid?: Record<string, number>;
  /** The latest Story Roll, for screens to play its dice (shared/combat.ts). */
  storyRoll?: StoryRoll;
  /** Combat teams and who fights whom (shared/teams.ts). Missing: Party against Enemies. Players get only the shared ones. */
  teams?: import("./teams.ts").Team[];
  /** Progress clocks the GM fills (shared/clocks.ts). Players get only the shown ones. */
  clocks?: Clock[];
  /** Countdown timers (shared/clocks.ts). Players get only the shown ones. */
  timers?: Timer[];
  /** The in-world date and time of day (shared/clocks.ts). Players get it only with "Show the calendar to players" on. */
  calendar?: Calendar;
  /** The latest roll on a random table made for everyone, for the board to show (shared/randomTables.ts). */
  tableRoll?: TableRoll;
  /** The prepared encounter placed last, while its reinforcements or reward wait (shared/encounters.ts). GM only, but for its difficulty when shown. */
  encounter?: PlacedEncounter;
  /** Music, ambience and the latest sound effect, plus the GM's playlists and pads (shared/sound.ts). */
  sound?: SoundState;
  /** The GM's scenes, in the running order (shared/scenes.ts). GM only. */
  scenes?: Scene[];
  /** Burst, line and cone shapes the GM put on the table for everyone to see (shared/areas.ts). Missing: none. */
  areas?: AreaTemplate[];
  /** The scene played last, for Next scene. */
  sceneAt?: string;
  /** The session chat (shared/chat.ts): everyone at the table reads it. Newest last, the last CHAT_KEPT. */
  chat?: import("./chat.ts").ChatLine[];
  /** What the GM's screen shows of the scene played last: skipped parts, and whether undo is there. */
  sceneLast?: SceneLast;
}

/** A Story Roll: 1d20 (the roll) + a Stat (the bonus). Players' copy leaves out a hidden bonus. */
export interface StoryRoll {
  id: string;
  tokenId: string;
  /** The Stat rolled, as "insight", "justice"… */
  stat: string;
  roll: number;
  bonus?: number;
}

/** A popup the GM sends to every player or to some of them. Any mix of text, an image and a Story Roll prompt. */
export interface GmPopup {
  id: string;
  title?: string;
  text?: string;
  /** An image URL (uploaded to the game's assets). */
  image?: string;
  /** Asks for a Story Roll: the Stat to roll, or "any" to let the player pick. */
  roll?: { stat: string };
  /** A search, trap or noticed secret on the map that the roll decides (shared/mapThings.ts). Never sent to players. */
  thing?: ThingRoll;
  /** Players (user ids) it's for. Missing: every player, including ones who join later. */
  to?: string[];
  sentAt: number;
  /** Players who closed it. */
  closedBy?: string[];
  /** Each player's Story Roll total, by user id. */
  rolls?: Record<string, number>;
  /** An item and/or Ahn it hands out or takes away (shared/rewards.ts). */
  deal?: PopupDeal;
  /** How the deal turned out for each player, by user id. */
  outcomes?: Record<string, DealOutcome>;
  /** A loot pile the players it's for split between them (shared/loot.ts). */
  loot?: LootPile;
  /**
   * When it came down: every player it's for closed it, or the GM took it down (`takenDown`). It's
   * off every phone then; the GM's screen keeps it, with its results, until they clear it.
   */
  doneAt?: number;
  takenDown?: boolean;
}

/**
 * Items and Ahn a GM popup hands out (a reward) or takes away (a cost), and when: right away when
 * it's sent, on a Story Roll of at least `need`, or when the player pays `price` Ahn (rewards only).
 * On a roll a reward is gained on a success; a cost is lost on a failure.
 */
export interface PopupDeal {
  kind: "reward" | "cost";
  /** An item from the GM's item library, with its name as sent (the library item may change later). */
  itemId?: string;
  itemName?: string;
  /** How many of the item. */
  count?: number;
  /** Ahn gained (a reward) or lost (a cost). */
  ahn?: number;
  when: "now" | "roll" | "buy";
  need?: number;
  price?: number;
}

/**
 * An item one player offered another, waiting for the GM. Only saved tables hold these now: the Game
 * setting "Approve item trades" is gone and trades happen right away (shared/transfers.ts).
 */
export interface PendingTransfer {
  id: string;
  /** The giver and the receiver (user ids). */
  from: string;
  to: string;
  /** The item in the giver's inventory (its inventory id), with its name when offered. */
  itemId: string;
  itemName: string;
  count: number;
  at: number;
}

/** One item in a loot pile: how many there were, and how many are left to take. */
export interface LootItem {
  itemId: string;
  itemName: string;
  count: number;
  left: number;
}

/** A reward the party splits (shared/loot.ts): items players take one at a time, and Ahn already shared out. */
export interface LootPile {
  items: LootItem[];
  /** The Ahn each player got when it was sent. */
  ahnEach?: number;
  /** What each player took, by user id, then item id. */
  taken?: Record<string, Record<string, number>>;
}

/** What a player's screen gets of a loot pile: what's left, and what they took themselves. */
export interface PlayerLoot {
  items: LootItem[];
  ahnEach?: number;
  mine?: Record<string, number>;
}

/**
 * gained: got the reward (or bought it). missed: failed the roll for a reward. lost: lost the cost.
 * kept: passed the roll and kept it. full: no free Slot for the item. none: had none of the cost to
 * lose. nosheet: has no character sheet.
 */
export type DealOutcome = "gained" | "missed" | "lost" | "kept" | "full" | "none" | "nosheet";

/** What a player's screen gets of a popup sent to them: nothing about anyone else. */
export interface PlayerPopup {
  id: string;
  title?: string;
  text?: string;
  image?: string;
  roll?: { stat: string };
  /** Their own Story Roll total, once they've rolled. */
  rolled?: number;
  deal?: PopupDeal;
  /** How the deal turned out for them, once it's settled. */
  outcome?: DealOutcome;
  /** A loot pile to take from. */
  loot?: PlayerLoot;
}

/** What a placed copy of a GM-made character starts with (worked out by npcSpawnData in shared/ruleset.ts). */
export interface SpawnData {
  name: string;
  color: string;
  side: NpcSide;
  maxHp: number;
  maxStagger: number;
  maxLight: number;
  maxSanity: number;
  justice: number;
  /** Its Rank, for Contests. Missing on copies made before Contests. */
  rank?: number;
  resistances: ResistanceSet;
  staggerResistances: ResistanceSet;
  pages: Page[];
  deck: DeckEntry[];
  portrait?: string;
  /** Extra pictures its token can switch to (shared/tokenLooks.ts). */
  looks?: TokenLook[];
  /** Library ids of the automated effects its Passives and Proficiencies link to. */
  passiveEffects?: string[];
  /** Parts of its sheet players can't see. */
  secret?: SheetSecrets;
  gear?: TokenGearInfo;
  /** Its Tools and Usable Items (npcItems in shared/ruleset.ts). */
  items?: InventoryItem[];
  /** How the Enemy autopilot plays this copy, when its encounter group sets one. */
  behavior?: Behavior;
  /** Boss phases (shared/bossPhases.ts). */
  phases?: BossPhase[];
}

/** Partial resource edits the GM can apply to any token. */
export type ResourcePatch = Partial<Resources>;

/** Every change to the table goes through shared/engine.ts on the host, which checks who may do it. */
export type TableAction =
  /** Players may move only their own token; the GM may move any token. */
  | { type: "move"; tokenId: string; x: number; y: number }
  /** Move one tile relative to where the token is now, so quick taps on a phone all count. */
  | { type: "step"; tokenId: string; dx: number; dy: number }
  // GM override actions
  /** mapId: put it on another map the GM is getting ready instead of the one on the table. */
  | { type: "addToken"; name: string; side: Side; x: number; y: number; mapId?: string; hidden?: boolean }
  | { type: "removeToken"; tokenId: string; mapId?: string }
  | { type: "setResources"; tokenId: string; patch: ResourcePatch }
  | { type: "setNote"; tokenId: string; note: string }
  | { type: "setJustice"; tokenId: string; justice: number }
  /** Rename one copy of a GM character on the map (players' tokens follow their sheets). */
  | { type: "renameToken"; tokenId: string; name: string }
  /** Switch a token's picture to one of its looks (0: the usual portrait). The GM any token; a player their own. */
  | { type: "setLook"; tokenId: string; look: number }
  /** Which parts of a GM character's sheet players can't see (shared/secrets.ts). */
  | { type: "setSecret"; tokenId: string; secret: SheetSecrets }
  /** Enemy autopilot (shared/autopilot.ts): how one placed GM character plays, this fight; null: back to its template's. */
  | { type: "setBehavior"; tokenId: string; behavior: Behavior | null }
  /** Combat teams (shared/teams.ts): add, rename, recolour, remove, share, or Fights / Peace between two. GM only. */
  | { type: "teams"; op: import("./teams.ts").TeamOp }
  /** Put a character on a team; "" puts it back on its side's. GM only. */
  | { type: "setTeam"; tokenId: string; team: string }
  /** Enemy autopilot: let a GM character see someone whatever the walls say, or stop. */
  | { type: "setSees"; tokenId: string; targetId: string; on: boolean }
  /** Enemy autopilot: how the GM's characters work together this fight; null: each on its own. */
  | { type: "teamTactics"; tactics: TeamTactics | null }
  /** A line the GM wrote for one of their characters, said in the log. */
  | { type: "bark"; tokenId: string; text: string }
  /** The GM starts a character's next boss phase by hand (shared/bossPhases.ts). */
  | { type: "bossPhase"; tokenId: string }
  | { type: "chooseEffect"; choiceId: string; index: number }
  | { type: "stashPut"; itemId: string; count?: number }
  | { type: "stashTake"; stashId: string; count?: number }
  | { type: "combineFragments"; templateId: string }
  | { type: "askItem"; to: string; name: string }
  | { type: "setResistances"; tokenId: string; resistances: ResistanceSet; staggerResistances?: ResistanceSet }
  /** Replace an enemy token's Pages and deck. */
  | { type: "setEnemyDeck"; tokenId: string; pages: Page[]; deck: DeckEntry[] }
  /** Place a copy of a GM-made character on the map. */
  | { type: "spawnEnemy"; templateId: string; template: SpawnData; x: number; y: number; mapId?: string; hidden?: boolean }
  // Maps (shared/maps.ts). GM only.
  /** copyFrom: start from another map's size, background and assets (not its tokens). */
  | { type: "createMap"; id?: string; name: string; width: number; height: number; background?: string; copyFrom?: string; dungeon?: DungeonRecipe; folder?: string }
  | {
      type: "updateMap";
      mapId: string;
      name?: string;
      width?: number;
      height?: number;
      background?: string | null;
      backgroundHidden?: boolean;
      hideGrid?: boolean;
      /** A VFX whose Weather layers play over the whole map; null takes it off. */
      weather?: string | null;
      /** The dungeon generator's recipe; null forgets it. */
      dungeon?: DungeonRecipe | null;
    }
  // The map editor works on any map: the one on the table, or one the GM is getting ready.
  | { type: "addMapItem"; mapId: string; item: Partial<MapItem> }
  | { type: "updateMapItem"; mapId: string; itemId: string; patch: Partial<MapItem> }
  | { type: "removeMapItem"; mapId: string; itemId: string }
  | { type: "arrangeMapItem"; mapId: string; itemId: string; to: "front" | "back" | "forward" | "backward" }
  /** Replace every item (undo and redo). */
  | { type: "setMapItems"; mapId: string; items: MapItem[] }
  /** Move a token on any map. On a map that isn't on the table, a player's token sets where they arrive. */
  | { type: "placeToken"; mapId: string; tokenId: string; x: number; y: number }
  | { type: "setTokenHidden"; mapId?: string; tokenId: string; hidden: boolean }
  /** The GM locks a token in place, or unlocks it. */
  | { type: "lockToken"; tokenId: string; locked: boolean }
  /** Anyone at the table says something in the session chat (shared/chat.ts). */
  | { type: "chat"; text: string }
  /** The GM clears the session chat. */
  | { type: "clearChat" }
  /** Fog of war (shared/fog.ts): draw a box of whole tiles that hides, or reveals, that part of a map. */
  | { type: "drawFog"; mapId?: string; x: number; y: number; w: number; h: number; reveal?: boolean }
  /** Hide or reveal the whole map. */
  | { type: "fogAll"; mapId?: string; hidden: boolean }
  /** Named areas and zones (shared/mapZones.ts): the GM sets a map's whole list. */
  | { type: "setAreas"; mapId?: string; areas: MapArea[] }
  | { type: "setZones"; mapId?: string; zones: MapZone[] }
  /** Lighting (shared/lighting.ts): mark a map dark or lit, forget what the party explored, give a token a light. */
  | { type: "setMapLight"; mapId?: string; dark?: boolean; forget?: boolean }
  | { type: "setTokenLight"; mapId?: string; tokenId: string; radius: number }
  /** Walls and doors (shared/walls.ts): add some (drawn, or from a map import), remove some, or replace them all. */
  | { type: "addWalls"; mapId?: string; walls: Partial<Wall>[] }
  | { type: "removeWalls"; mapId?: string; wallIds: string[] }
  | { type: "setWalls"; mapId?: string; walls: Wall[] }
  /** Area templates (shared/areas.ts): put a burst, line or cone on the table; remove one, or all (no id). */
  | { type: "placeArea"; area: Partial<AreaTemplate> }
  | { type: "removeArea"; areaId?: string }
  /** Open or close a door. */
  | { type: "setDoor"; mapId?: string; wallId: string; open: boolean }
  /** The GM changes one wall or door: secret, locked, its key, notice total, Health (shared/walls.ts). */
  | { type: "updateWall"; mapId?: string; wallId: string; patch: WallPatch }
  /** Secrets and things on the map the players are on (shared/mapThings.ts). */
  | { type: "useThing"; itemId: string; tokenId?: string }
  | { type: "revealThing"; itemId?: string; wallId?: string }
  | { type: "setLocked"; itemId?: string; wallId?: string; locked: boolean }
  | { type: "damageThing"; itemId?: string; wallId?: string; amount: number }
  | { type: "noticeRoll"; tokenId: string; itemId?: string; wallId?: string }
  /** Move the players to another map. */
  | { type: "switchMap"; mapId: string }
  | { type: "deleteMap"; mapId: string }
  /** Folders for sorting maps (shared/mapFolders.ts). Deleting one moves its maps to the top level. */
  | { type: "createMapFolder"; id?: string; name: string }
  | { type: "renameMapFolder"; folderId: string; name: string }
  | { type: "deleteMapFolder"; folderId: string }
  /** folderId null: back to the top level. */
  | { type: "setMapFolder"; mapId: string; folderId: string | null }
  // Combat (Act 8). The GM runs it; whoever's turn it is can move, use Pages and end their turn.
  | { type: "startCombat"; tokenIds: string[] }
  | { type: "endCombat" }
  | { type: "addCombatant"; tokenId: string }
  | { type: "removeCombatant"; tokenId: string }
  /** Swap a combatant with its neighbour, for breaking Speed ties. */
  /** dir: one place up or down; to: straight to that place in the order (dragging). */
  | { type: "reorderCombatant"; tokenId: string; dir?: -1 | 1; to?: number }
  | { type: "rerollSpeed" }
  | { type: "endTurn" }
  /** Move the active character to a tile, spending Movement Points. Used from the board and phones. */
  | { type: "turnMove"; x: number; y: number }
  /** Roll a Story Roll with one of the character's Stats; the result goes in the log. */
  | { type: "storyRoll"; tokenId: string; stat: string }
  /** A Contested Roll (Act 7) between two characters, with the Rank modifier. GM only. A rank overrides the one the app knows. */
  | { type: "contest"; tokenId: string; stat: string; targetId: string; targetStat: string; rank?: number; targetRank?: number }
  /** On your turn, help a Panicking ally: a Prudence Story Roll, and on PANIC_RECOVERY_ROLL or more they recover. */
  | { type: "panicRecovery"; tokenId: string }
  /** Knocked Out rules: on your turn, revive a Knocked Out ally with a Temperance Story Roll of KO_RECOVERY_ROLL or more. */
  | { type: "koRecovery"; tokenId: string }
  /** GM, out of combat: the players' characters rest this many hours, recovering Health and Sanity (ruleset, "Resting"). */
  | { type: "rest"; hours: number; tokenIds?: string[] }
  // GM popups (shared/popups.ts).
  /** GM: show players a popup. `to` missing or empty: every player. */
  | { type: "sendPopup"; id?: string; title?: string; text?: string; image?: string; roll?: { stat: string }; to?: string[]; deal?: PopupDeal }
  /** GM: take a popup down from every screen. Its results stay in the GM's finished list. */
  | { type: "removePopup"; popupId: string }
  /** GM: clear a finished popup from their list, or every finished one when `popupId` is missing. */
  | { type: "clearPopups"; popupId?: string }
  /** A player closes a popup sent to them. */
  | { type: "closePopup"; popupId: string }
  /** A player makes the Story Roll a popup asks for. `stat`: their pick, when the popup lets them choose. */
  | { type: "popupRoll"; popupId: string; stat?: string }
  /** A player pays the Ahn a popup asks for its reward. */
  | { type: "popupBuy"; popupId: string }
  /**
   * GM: pay a quest's reward once, to `to` (missing: every player). `pile`: one loot pile the players
   * split, instead of the whole reward for each of them (shared/loot.ts).
   */
  | {
      type: "payQuest";
      questId: string;
      title: string;
      reward: { itemId?: string; itemName?: string; count?: number; ahn?: number; more?: { itemId: string; itemName?: string; count?: number }[] };
      to?: string[];
      pile?: boolean;
      /** Pays one objective's reward instead of the quest's: its id and its text, for the popup. */
      objectiveId?: string;
      objective?: string;
    }
  /** A player takes one of an item from a loot pile sent to them. */
  | { type: "takeLoot"; popupId: string; itemId: string }
  /** A player gives another player `count` of an item in their inventory (its inventory id). */
  | { type: "giveItem"; itemId: string; to: string; count?: number }
  /** GM: approve or decline an item trade waiting for them. */
  | { type: "settleTransfer"; transferId: string; approve: boolean }
  /** Player: ask the GM to craft from a Schematic in their inventory (shared/crafting.ts). */
  | { type: "requestCraft"; itemId: string; repairId?: string }
  /** GM: approve a crafting request, with another target or a bonus, or decline it. */
  | { type: "approveCraft"; craftId: string; need?: number; bonus?: number; note?: string }
  | { type: "declineCraft"; craftId: string; note?: string }
  /** Player: make the approved crafting roll. */
  | { type: "rollCraft"; craftId: string; stat: string }
  /** Take a finished crafting request away (a player their own; the GM any). */
  | { type: "dismissCraft"; craftId: string }
  /** A player asks the GM a short question (shared/questions.ts). */
  | { type: "askGm"; text: string }
  /** GM: answer a player's question. */
  | { type: "answerGm"; questionId: string; answer: string }
  /** The asker or the GM clears a question. */
  | { type: "dismissQuestion"; questionId: string }
  /** GM: the same change on several tokens at once (shared/groupActions.ts), as one Undo step. */
  | { type: "groupAct"; tokenIds: string[]; op: GroupOp }
  /** GM: set a player's Ahn (Game setting "Rewards and costs in popups"). */
  | { type: "setAhn"; uid: string; ahn: number }
  | { type: "setEffects"; tokenId: string; effects: Effect[] }
  /** Pick a Page to use, so the board can show its valid targets. */
  | { type: "aim"; source: PageSource; cardId?: string; pageId?: string; die?: number }
  /** Add or remove a target while aiming a Mass Attack. */
  | { type: "aimTarget"; tokenId: string }
  | { type: "clearAim" }
  /** Game setting "Non-lethal blows": make the Page being aimed a Non-Lethal Blow, or not. */
  | { type: "aimNonLethal"; on: boolean }
  | { type: "aimThrow"; on: boolean }
  | { type: "pickUpWeapon"; weaponId: string }
  /** GM: unlock (or lock again) a character's E.G.O. Pages for this combat. */
  | { type: "unlockEgo"; tokenId: string; on: boolean }
  /**
   * Pay the Light and slot the aimed Page against the given targets (or the ones picked while aiming).
   * `targetDie` picks which of a single target's Speed Dice to clash with (the first by default);
   * `unopposed` slots it as a One-Sided attack that doesn't clash with the Page on that die.
   * `ammo` is the inventory item a player's Ranged Page spends (Game setting "Ranged Pages use Ammo").
   * `resolveNow`: a Page from an Offensive Weapon that starts a Clash resolves it right away (Game setting "Weapon properties").
   */
  | { type: "slot"; targets?: string[]; targetDie?: number; unopposed?: boolean; ammo?: string; resolveNow?: boolean; nonLethal?: boolean; thrown?: boolean }
  /**
   * A player uses a Usable Item from their inventory (not a Tool: those are Auxiliary Pages). Its uses
   * count down, and its automated effects' "When … used" rules run on their character (a medkit heals).
   */
  /** tokenId: the GM uses an item of one of their characters (on its turn, in combat). */
  | { type: "useItem"; itemId: string; tokenId?: string }
  // Clocks and calendar (shared/clocks.ts). GM only.
  /** Add a progress clock (no id) or change one. */
  | { type: "saveClock"; clock: Partial<Clock> }
  /** Fill (by > 0) or empty (by < 0) parts of a clock. */
  | { type: "tickClock"; clockId: string; by: number }
  | { type: "removeClock"; clockId: string }
  /** Add a countdown timer (no id) or change one. */
  | { type: "saveTimer"; timer: { id?: string; name?: string; durationMs?: number; shown?: boolean } }
  /** Start, pause, reset, or add `ms` (may be negative) to a timer. */
  | { type: "timerControl"; timerId: string; op: TimerOp; ms?: number }
  | { type: "removeTimer"; timerId: string }
  /** Set the date, time, months or era. */
  | { type: "setCalendar"; calendar: Partial<Calendar> }
  /** Move the date and time on (or back, negative) by minutes. */
  | { type: "advanceCalendar"; minutes: number }
  // Random tables (shared/randomTables.ts).
  /** GM: post a roll made in their tab to the log and the board. */
  | { type: "tableRoll"; lines: string[] }
  /** The GM rolls dice for everyone to see (a hidden roll never leaves the GM's screen). */
  | { type: "gmRoll"; expr: string; label?: string }
  /** A player rolls on a shared table (Game setting "Players can roll on shared tables"); the host rolls. */
  | { type: "rollTable"; entryId: string }
  // Prepared encounters (shared/encounters.ts).
  /**
   * GM: place a prepared encounter on its map. The GM's tab sends each character's starting values
   * once (templates) and where each copy goes; copies with a round wait as reinforcements.
   */
  | {
      type: "placeEncounter";
      encounterId: string;
      name: string;
      mapId?: string;
      templates: Record<string, SpawnData>;
      spawns: EncounterSpawn[];
      startCombat?: boolean;
      reward?: EncounterReward;
      rewardTables?: RewardTables;
      difficulty?: Difficulty;
      /** The players the spoils go to (missing: every player). */
      rewardTo?: string[];
    }
  /** GM: drop the placed encounter's waiting reinforcements and reward. */
  | { type: "clearEncounter" }
  // Music and the soundboard (shared/sound.ts).
  /** GM: play tracks on a layer from the start (or from track `start`). */
  | { type: "playSound"; layer: SoundLayer; tracks: Track[]; start?: number; loop?: boolean; shuffle?: boolean; playlistId?: string; name?: string }
  /** GM: pause, resume, stop, fade out, skip or seek a layer. */
  | { type: "soundControl"; layer: SoundLayer; op: SoundOp; ms?: number }
  | { type: "soundVolume"; layer: SoundLayer | "effects"; volume: number }
  /** GM: a one-shot effect from the soundboard. */
  | { type: "soundEffect"; track: Track }
  // Scenes (shared/scenes.ts).
  | { type: "saveScene"; scene: Scene }
  /** GM: maps, scenes and playlists from an imported package (shared/packages.ts), merged in by the host. */
  | { type: "importTableParts"; parts: TableParts; from?: string }
  | { type: "removeScene"; sceneId: string }
  | { type: "moveScene"; sceneId: string; to: number }
  /**
   * GM: play a scene. The GM's tab sends what it needs from the library: the popup to show and the
   * encounter's placement (shared/encounters.ts), when the scene has them.
   */
  | {
      type: "playScene";
      sceneId: string;
      popup?: { title: string; text: string; image?: string };
      encounter?: Omit<Extract<TableAction, { type: "placeEncounter" }>, "type">;
    }
  /** GM: put back what the last scene changed. */
  | { type: "undoScene" }
  /** GM: save their playlists and soundboard pads. */
  | { type: "saveSoundboard"; playlists?: Playlist[]; pads?: Track[] }
  /** The GM marks the target of a slotted Ranged Page as in Partial or Full Cover, or out of it. */
  | { type: "setCover"; slotId: string; cover: Cover | null }
  /** A Ranged Page whose target is in Full Cover: fire it now, or hold fire (it's Negated). */
  | { type: "coverChoice"; slotId: string; fire: boolean };

/** Which screen a connecting device is: a player's phone, the shared board, or another GM screen joining the table. */
export type View = "play" | "board" | "gm";

// Messages over the WebRTC data channel between a device and the host.
export type PeerMessage =
  /**
   * raw: a GM screen asks for the host's own copy of the table (log secrets still marked), so it can
   * take over hosting without losing anything (shared/standby.ts). It reveals the log itself.
   */
  | { t: "hello"; view: View; raw?: boolean }
  | { t: "act"; id: number; action: TableAction }
  /** A GM screen that joined the table takes back the last GM action (acked with an error if there's none). */
  | { t: "undo"; id: number }
  /** A map ping (shared/pings.ts), in tiles on the map that's on the table. Not acked. */
  | { t: "ping"; x: number; y: number }
  /**
   * Dice this player rolled by hand (shared/handDice.ts), for their character's next rolls. Sent just
   * before the action that rolls them; the host keeps them in memory only. Not acked.
   */
  | { t: "dice"; tokenId: string; dice: import("./handDice.ts").HandDie[] }
  /** A quick emote floated over a token (shared/emotes.ts). Not acked. */
  | { t: "emote"; tokenId: string; emote: string };

export type HostMessage =
  | {
      t: "state";
      table: TableState;
      /** User ids connected right now, host included. */
      online: string[];
      /** Only sent to the GM's own devices. */
      notes?: Record<string, string>;
      /** A player's phone: the GM's popups for them that they haven't closed (shared/popups.ts). */
      popups?: PlayerPopup[];
      /** The host's clock when it sent this (ms since 1970), so timers count down alike on every screen. */
      now?: number;
      /** A GM screen that joined the table: what Undo would take back, if anything. */
      undo?: string;
      /** The board: the GM asked it to play the last combat back (shared/replay.ts). Sent once. */
      replay?: { id: string; replay: CombatReplay };
    }
  | { t: "ack"; id: number; error?: string }
  | { t: "bye"; reason: string }
  /** Someone pinged the map (shared/pings.ts). */
  | { t: "ping"; ping: import("./pings.ts").Ping }
  /** Someone floated an emote over a token (shared/emotes.ts). */
  | { t: "emote"; emote: import("./emotes.ts").Emote };
