// The switches on the Game settings page, in one list, and the presets that set many of them in
// one write.
//
// Every switch is one of GameSettings' existing fields with the same default, so saved games read
// exactly as before, except "Approve player edits", which stands for seven older fields at once
// (see APPROVAL_FIELDS). Settings that are now always on or always off (RETIRED_SETTINGS) have no
// switch, and their getters in shared/types.ts no longer read the game.
//
// A preset is only a shortcut that writes those fields; a game whose switches match no preset
// shows as "Custom".

import type { GameDoc, GameSettings, PlayerEditKey } from "./types.ts";

/** A plain switch's field in GameSettings, as a dotted path ("playerEdit.stats" or "playersReadLibrary"). */
export type FieldKey = `playerEdit.${PlayerEditKey}` | Exclude<{ [K in keyof GameSettings]: GameSettings[K] extends boolean | undefined ? K : never }[keyof GameSettings], undefined>;

/** A switch on the page: a field, or "approvePlayerEdits", which sets every field in APPROVAL_FIELDS. */
export type SwitchKey = FieldKey | "approvePlayerEdits";

export type SettingsTab = "game" | "settings" | "danger";

export const SETTINGS_TABS: { key: SettingsTab; label: string }[] = [
  { key: "game", label: "Game & players" },
  { key: "settings", label: "Game settings" },
  { key: "danger", label: "Log & delete" },
];

/** The tab a link asks for. Links from before the tabs were merged ("players", "rules") open Game settings. */
export function settingsTabOf(raw: string | null | undefined): SettingsTab {
  if (raw === "players" || raw === "rules") return "settings";
  return SETTINGS_TABS.some((t) => t.key === raw) ? (raw as SettingsTab) : "game";
}

/**
 * The older settings "Approve player edits" stands for, each with its value when approval is on.
 * Turning the switch writes all seven, so the security rules and every getter keep reading the
 * same fields as before and no saved game needs changing.
 */
export const APPROVAL_FIELDS: [FieldKey, boolean][] = [
  ["playerEdit.stats", false],
  ["playerEdit.inventory", false],
  ["playerEdit.augment", false],
  ["playerEdit.equipment", false],
  ["playersCreateItems", false],
  ["playersCreateEffects", false],
  ["approveProficiencies", true],
];

/**
 * Settings with no switch any more: each is always on (or, for playersSeeDifficulty, always off),
 * whatever a saved game holds. Kept here so nothing brings one back by mistake.
 */
export const RETIRED_SETTINGS: Record<string, boolean> = {
  playersSeeSchedule: true,
  playersReadRecaps: true,
  playersMessageGm: true,
  playersSeeCalendar: true,
  playersHearMusic: true,
  playersSeeDifficulty: false,
  playersPublishCharacter: true,
  playersSeeQuests: true,
  playersOpenRules: true,
  playerStoryRolls: true,
  statusVfx: true,
};

export interface SettingSwitch {
  key: SwitchKey;
  /** Which presets set it ("hosting": none do). */
  kind: "players" | "rules" | "hosting";
  label: string;
  /** One line under the label. */
  hint: string;
  /** The whole story, behind "More". */
  more?: string;
  /** Shown (indented) only while this other switch is on: it does nothing without it. */
  parent?: SwitchKey;
  /** What a game that never set it reads (the field's default in GameSettings). */
  defaultOn: boolean;
}

export const SWITCHES: SettingSwitch[] = [
  {
    key: "approvePlayerEdits",
    kind: "players",
    label: "Approve player edits",
    hint: "On: players' sheet changes, new items, effects and Proficiencies wait for your approval.",
    more: "On: a player's changes to their Stats, Inventory & Ahn, Augment & Proficiencies, and Weapons, Armor & Decks wait for your approval on their sheet, and the table keeps using what you last approved. The items, effects and Proficiencies they make or change wait for you in the item and effect libraries. Off: all of it works right away. You can always edit any sheet, and Decks lock on their own during combat.",
    defaultOn: false,
  },
  {
    key: "approveTransfers",
    kind: "players",
    label: "Approve item trades",
    hint: "On: an item a player gives another waits for your approval.",
    more: "Players can give items from their inventory to each other during the game, and each trade goes in the table log. On: each trade waits in your Popups menu until you approve or decline it. Off: trades happen right away. Your GM screen needs to be open either way, since it hosts the table.",
    defaultOn: false,
  },
  {
    key: "playersAddWorkshopCharacters",
    kind: "players",
    label: "Add Workshop characters",
    hint: "Players take a character from the public Workshop as their sheet.",
    more: "Players pick a character from the public Workshop and take it as their own sheet in this game. What it uses from the item and effect libraries comes along, and waits for your approval while Approve player edits is on. You can always add a Workshop character for a player.",
    defaultOn: false,
  },
  {
    key: "playersReadLibrary",
    kind: "players",
    label: "Read the Campaign library",
    hint: "Players read the entries you share with everyone or with them.",
    more: "Players get a Library on the game page with the entries you share with everyone or with them. Off: the library is yours alone, and Show to players still reaches them as a popup. Quests and shared recaps reach players either way.",
    defaultOn: false,
  },
  {
    key: "playersEditLibrary",
    kind: "players",
    label: "Add and edit shared notes",
    hint: "The party keeps its notes, people and factions in the library.",
    more: "Players add notes, people and factions to the library, and anyone in the game can edit the name and description of what's shared with everyone. Your folders, hidden details, notes and reputation stay yours. Off: only you write in the library.",
    parent: "playersReadLibrary",
    defaultOn: false,
  },
  {
    key: "playersSeeReputation",
    kind: "players",
    label: "See faction reputation",
    hint: "Players see the party's standing on each faction you share.",
    more: "Players see the party's reputation meter on each faction you share with them in the Library. Off: reputation is yours alone.",
    parent: "playersReadLibrary",
    defaultOn: false,
  },
  {
    key: "playersRollTables",
    kind: "players",
    label: "Roll on shared tables",
    hint: "Players roll on the random tables you mark \"Players can roll on it\".",
    more: "Players get a Tables button on their phone to roll on the random tables you share with them and mark \"Players can roll on it\". Your screen rolls for them and the result goes in the log. Off: only you roll.",
    parent: "playersReadLibrary",
    defaultOn: false,
  },
  {
    key: "knockOutRules",
    kind: "rules",
    label: "Knocked Out rules",
    hint: "Allies revive with a Story Roll; three Upkeeps down and they're Dead.",
    more: "On: a player's character at 0 Health can be revived by an ally's Temperance Story Roll (Medicine with \"Revive with Medicine\") of 12 or more (+1 for each failed attempt), coming back with a quarter of their Health, 3 + Prudence Sanity and full Stagger Resist; the ally gains 3 + Prudence Sanity too. After 3 of their Upkeeps without a revive they're Dead. Pages can still target them: they do nothing, but one with an Offensive Die brings Death an Upkeep closer. Takes effect from the next combat. Off: a Knocked Out character stays down until you set their Health.",
    defaultOn: false,
  },
  {
    key: "reviveWithMedicine",
    kind: "rules",
    label: "Revive with Medicine",
    hint: "Reviving takes a Medicine Story Roll and brings back 25% Health, rounded up.",
    more: "On (5 December rulebook): an ally revives a Knocked Out character with a Medicine Story Roll of 12 or more, and they come back with 25% of their max Health rounded up. Off: the roll is Temperance and Health is rounded down, as before.",
    parent: "knockOutRules",
    defaultOn: false,
  },
  {
    key: "nonLethalBlows",
    kind: "rules",
    label: "Non-lethal blows",
    hint: "NPCs at 0 Health are Dead, unless a Non-Lethal Blow knocks them out.",
    more: "On (5 December rulebook): an enemy or neutral character brought to 0 Health is Dead. When slotting a Page against one, the attacker can make it a Non-Lethal Blow: every die on it rolls with disadvantage, and if it brings them to 0 Health they're Unconscious instead, out of the fight for the rest of combat (their Pages, and Pages aimed at them, are Negated). Off: they're Knocked Out at 0 Health, as before.",
    defaultOn: false,
  },
  {
    key: "endOfCombatRecovery",
    kind: "rules",
    label: "Recover when combat ends",
    hint: "Full Light and Stagger Resist, some Sanity, and Panic and Stagger end.",
    more: "On: when you end combat, everyone who fought gets full Light and Stagger Resist and 3 + Prudence Sanity, and Panic, Stagger and Knock Out end (a Knocked Out character comes back with a quarter of their Health). The Dead stay Dead. Off: resources stay as they were.",
    defaultOn: false,
  },
  {
    key: "clearEffectsAfterCombat",
    kind: "rules",
    label: "Effects wear off when combat ends",
    hint: "Automated status Effects (Burn, Poise…) come off everyone who fought.",
    more: "On: when you end combat, every automated status Effect (Burn, Poise…) comes off the characters who fought. Effects you track by hand stay. Off: they stay until they wear off or you remove them.",
    defaultOn: false,
  },
  {
    key: "weaponProperties",
    kind: "rules",
    label: "Weapon properties",
    hint: "Melee or Ranged sizes set hands and range; Offensive or Defensive.",
    more: "On: each Weapon is Melee (Small, Medium or Heavy) or Ranged (Low Caliber, 6 range; High Caliber, 10 range), which sets its hands and range, and Offensive (a Clash it starts can resolve right away) or Defensive (it can Clash with an attack aimed at an ally within its range). Melee Weapons can't carry Ranged Pages. Takes effect from the next combat. Off: Weapons are just hands and ranges.",
    defaultOn: false,
  },
  {
    key: "massAttackWeaponRange",
    kind: "rules",
    label: "Mass Attacks use the Weapon's range",
    hint: "A Mass Attack reaches as far as its Weapon, not 3 tiles.",
    more: "On (5 December rulebook): a Mass Attack Page on a Weapon reaches the Weapon's range: 1 tile for a Melee Weapon, 6 or 10 for a Ranged one, or whatever range you set. Mass Attacks on enemies or Armor still reach 3 tiles. Takes effect from the next combat. Off: every Mass Attack reaches 3 tiles.",
    defaultOn: false,
  },
  {
    key: "armorByRank",
    kind: "rules",
    label: "Armor follows its Rank",
    hint: "Armor's resistances match the rulebook's table for its Rank.",
    more: "On: each Armor's resistances should match Act 4's table for its Rank (Rank 9: 1 Fatal and 1 Weak for Health, 2 Fatal for Stagger; Rank 5: all Normal; Rank 1: 2 Endured and 1 Ineffective). Sheets list a mismatch under Still to do, and the armor editor has a button to fit it, keeping which Damage Types are weak. Off: armor can have any resistances.",
    defaultOn: false,
  },
  {
    key: "rangedAmmo",
    kind: "rules",
    label: "Ranged Pages use Ammo",
    hint: "Each shot spends one Ammo; without any, the Page rolls at disadvantage.",
    more: "On: when a player fires a Ranged Page, they pick which Ammo from their inventory to load, and one is spent when the Page fires (a Page that never fires spends none). Ammo with automated effects adds them to the shot. With none, the Page is used as a Melee Page and every die rolls with disadvantage. Mark an Item as Ammo in the item library. Off: Ranged Pages need no Ammo.",
    defaultOn: false,
  },
  {
    key: "ammoFromInventory",
    kind: "rules",
    label: "Switch Ammo from the inventory",
    hint: "Players pick their Ammo once in the inventory instead of every shot.",
    more: "On: players switch which Ammo they fire by clicking it in their inventory, and their Ranged Pages fire it without asking each time (their first Ammo until they switch, or once the one they picked runs out). Off: players pick the Ammo every time they fire a Ranged Page.",
    parent: "rangedAmmo",
    defaultOn: false,
  },
  {
    key: "forceDamage",
    kind: "rules",
    label: "Force Damage",
    hint: "Pushed into a wall or the map's edge: 1d8 damage per tile left.",
    more: "On (5 December rulebook): when an effect pushes or pulls a character into a wall, a closed door or the edge of the map, they take 1d8 Health damage for each tile of the push they couldn't move. Another character in the way stops the push without damage. Off: the push just stops.",
    defaultOn: false,
  },
  {
    key: "roundOrder",
    kind: "rules",
    label: "Rounds and joining mid-combat",
    hint: "End-of-round rules go players first; joiners wait for the round to end.",
    more: "On (5 December rulebook): when a round ends, \"At the end of the round\" rules resolve for the players' side first, then everyone else, each in turn order. A character added to a running combat waits until the round ends, then rolls Speed and joins the turn order. Off: end-of-round rules go in turn order, and a character added mid-combat rolls Speed and joins right away.",
    defaultOn: false,
  },
  {
    key: "lineOfSight",
    kind: "rules",
    label: "Line of sight",
    hint: "Players see only what their characters can see past walls and closed doors.",
    more: "On: on a map with walls (drawn in the Map editor, or brought in with a map import), the board and phones show only the tiles the party's characters can see, and what's beyond is covered like fog, with the tokens, assets and pins there left out. Your screen still shows everything. Open and close doors from the table. A map without walls is unchanged. Off: walls are only lines on your map.",
    defaultOn: false,
  },
  {
    key: "wallsBlockMovement",
    kind: "rules",
    label: "Walls block movement",
    hint: "Players' tokens can't walk through walls or closed doors.",
    more: "On: a player's token can't cross a wall, window or closed door, in or out of combat, and in combat the Movement Points a move costs count the steps around them. You can still move any token anywhere. Off: walls don't stop anyone.",
    defaultOn: false,
  },
  {
    key: "playersUseMap",
    kind: "rules",
    label: "Players use things on the map",
    hint: "Players open doors, search, read and pull levers beside their character, from their phone.",
    more: "On: a player whose character stands next to a door can open or close it (a locked one only with its key), and next to a searchable thing, handout, lever or portal you set up in the Map editor can use it from their phone. A trap they can see they can try to disarm. Secret doors stay walls until found. Off: only you set things off, from the GM screen's Secrets panel.",
    defaultOn: false,
  },
  {
    key: "lighting",
    kind: "rules",
    label: "Lighting",
    hint: "On maps you mark dark, players see only what a light reaches and the tiles around their characters.",
    more: "On: in the Map editor's Map settings, mark a map dark, then give pins or assets a light (a torch, a brazier) and characters a light they carry. Players see the tiles a light reaches, past no walls, and one tile around their own characters; everything else is covered like fog. Off: every map is lit.",
    defaultOn: false,
  },
  {
    key: "rememberExplored",
    kind: "rules",
    label: "Remember explored areas",
    hint: "With Line of sight on, tiles the party has seen stay drawn, dimmed, once no one can see them.",
    more: "On: the map the party has seen stays on players' screens, dimmed, when they walk away; enemies and other tokens there are hidden until seen again. Each map remembers between sessions, and Map settings can make the party forget. Off: players see only what they see right now.",
    defaultOn: false,
  },
  {
    key: "spectatorLink",
    kind: "players",
    label: "Spectator link",
    hint: "People without an account watch the board, or add it to a stream.",
    more: "On: you get a watch link on this page to share. Anyone who opens it sees the board, read-only, exactly as the board shows it (nothing you hide, nothing under the fog), without making an account. A second link is a see-through overlay of the turn order, Health bars and Clashes, for streaming software like OBS. Make a new link to cut off the old one. Spectators connect to your GM screen like the board does. Off: the link stops working.",
    defaultOn: false,
  },
  {
    key: "standbyHost",
    kind: "hosting",
    label: "Standby GM screen",
    hint: "A second GM screen takes over hosting by itself if yours drops.",
    more: "On: a GM screen that joined the table (a co-GM's, or your own second device) stands by. If the hosting screen drops (a crashed tab, a laptop going to sleep, a lost network), the standby counts down 15 seconds and takes over with the latest table, and phones and the board reconnect to it on their own. Closing the table on purpose never sets it off. Off: a joined screen waits for you to click \"Run the table here\".",
    defaultOn: false,
  },
];

/** Kept under its old name for callers that list every switch. */
export const ALL_SWITCHES = SWITCHES;

function switchOf(key: SwitchKey): SettingSwitch {
  return SWITCHES.find((s) => s.key === key)!;
}

const FIELD_DEFAULTS: Partial<Record<FieldKey, boolean>> = {
  "playerEdit.stats": true,
  "playerEdit.inventory": true,
  "playerEdit.augment": true,
  "playerEdit.equipment": true,
  playersCreateItems: false,
  playersCreateEffects: false,
  approveProficiencies: false,
};

/** A field's value in this game, with its default when the GM never set it. */
export function fieldOn(game: GameDoc | undefined, key: FieldKey): boolean {
  const s = game?.settings as Record<string, unknown> | undefined;
  const [head, tail] = key.split(".");
  const raw = tail ? (s?.[head] as Record<string, unknown> | undefined)?.[tail] : s?.[head];
  if (typeof raw === "boolean") return raw;
  return FIELD_DEFAULTS[key] ?? switchOf(key)?.defaultOn ?? false;
}

/**
 * How many of the parts "Approve player edits" covers wait for the GM: "all", "none", or "some"
 * for a game whose older settings were set one by one (a game that never set them has items and
 * effects waiting, and sheets and Proficiencies free, as before).
 */
export function approvalState(game: GameDoc | undefined): "all" | "none" | "some" {
  const waiting = APPROVAL_FIELDS.filter(([k, v]) => fieldOn(game, k) === v).length;
  return waiting === APPROVAL_FIELDS.length ? "all" : waiting === 0 ? "none" : "some";
}

/** The switch's value in this game: "Approve player edits" is on only while every part it covers waits. */
export function switchOn(game: GameDoc | undefined, key: SwitchKey): boolean {
  if (key === "approvePlayerEdits") return approvalState(game) === "all";
  return fieldOn(game, key);
}

/** The fields to write to turn a switch on or off, as an updateDoc patch ("settings.playersReadLibrary": true). */
export function switchPatch(key: SwitchKey, on: boolean): Record<string, boolean> {
  if (key === "approvePlayerEdits") return Object.fromEntries(APPROVAL_FIELDS.map(([k, v]) => [`settings.${k}`, on ? v : !v]));
  return { [`settings.${key}`]: on };
}

/** Whether a switch shows: one with a parent only while the parent is on. */
export function switchShown(game: GameDoc | undefined, s: SettingSwitch): boolean {
  return !s.parent || switchOn(game, s.parent);
}

export interface SettingsPreset {
  id: string;
  kind: "players" | "rules";
  label: string;
  hint: string;
  values: Partial<Record<SwitchKey, boolean>>;
}

/**
 * Switches no preset sets, so adding one never turns a game's preset into "Custom": the presets
 * leave it as the GM set it.
 */
export const PRESET_FREE: SwitchKey[] = ["approveTransfers", "lineOfSight", "wallsBlockMovement", "playersUseMap", "lighting", "rememberExplored", "spectatorLink"];

const keysOf = (kind: "players" | "rules") => SWITCHES.filter((s) => s.kind === kind && !PRESET_FREE.includes(s.key)).map((s) => s.key);
const all = (keys: SwitchKey[], on: (k: SwitchKey) => boolean) => Object.fromEntries(keys.map((k) => [k, on(k)])) as Partial<Record<SwitchKey, boolean>>;

export const SETTINGS_PRESETS: SettingsPreset[] = [
  {
    id: "closed",
    kind: "players",
    label: "GM-led",
    hint: "Players play their sheet. Their edits and creations wait for you, and the library is yours.",
    values: all(keysOf("players"), (k) => k === "approvePlayerEdits"),
  },
  {
    id: "default",
    kind: "players",
    label: "Standard",
    hint: "Players edit their own sheets and make things freely; the library is yours.",
    values: all(keysOf("players"), () => false),
  },
  {
    id: "open",
    kind: "players",
    label: "Open table",
    hint: "Players read and write in the library, roll on tables and bring Workshop characters.",
    values: all(keysOf("players"), (k) => k !== "approvePlayerEdits"),
  },
  {
    id: "classic",
    kind: "rules",
    label: "As before",
    hint: "None of the newer ruleset's combat rules.",
    values: all(keysOf("rules"), () => false),
  },
  {
    id: "latest",
    kind: "rules",
    label: "Latest ruleset",
    hint: "Every combat rule from the latest ruleset, with Ammo picked from the inventory.",
    values: all(keysOf("rules"), () => true),
  },
];

/** The preset of this kind the game's switches match, if any. */
export function matchingPreset(game: GameDoc | undefined, kind: "players" | "rules"): SettingsPreset | undefined {
  // A game whose approvals are mixed matches neither side of "Approve player edits".
  const matches = (k: SwitchKey, v: boolean) => (k === "approvePlayerEdits" ? approvalState(game) === (v ? "all" : "none") : switchOn(game, k) === v);
  return SETTINGS_PRESETS.find((p) => p.kind === kind && Object.entries(p.values).every(([k, v]) => matches(k as SwitchKey, v)));
}

/**
 * The fields to write for a preset, as an updateDoc patch, holding only the fields that change, so
 * a preset is one small write.
 */
export function presetPatch(game: GameDoc | undefined, preset: SettingsPreset): Record<string, boolean> {
  const patch: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(preset.values) as [SwitchKey, boolean][]) {
    for (const [path, value] of Object.entries(switchPatch(k, v))) {
      if (fieldOn(game, path.slice("settings.".length) as FieldKey) !== value) patch[path] = value;
    }
  }
  return patch;
}

/**
 * A new game's switches, as GameSettings: every switch off unless `values` turns it on, with the
 * fields behind "Approve player edits" written out so a new game never starts with them mixed.
 * Keys that aren't switches, and values that aren't true or false, are ignored, so this also
 * cleans what a client sends to createGame.
 */
export function newGameSettings(values: unknown = {}): GameSettings {
  const given = (values && typeof values === "object" ? values : {}) as Record<string, unknown>;
  const settings: Record<string, unknown> = {};
  for (const s of SWITCHES) {
    const on = typeof given[s.key] === "boolean" ? (given[s.key] as boolean) : s.defaultOn;
    for (const [path, v] of Object.entries(switchPatch(s.key, on))) {
      const [, a, b] = path.split(".");
      if (b) settings[a] = { ...(settings[a] as object), [b]: v };
      else settings[a] = v;
    }
  }
  return settings as GameSettings;
}
