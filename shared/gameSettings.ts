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
  { key: "settings", label: "Rules and switches" },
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
  // The 5 December rulebook: every game plays these rules.
  knockOutRules: true,
  weaponProperties: true,
  armorByRank: true,
  // ammoFromInventory has no switch either: switching Ammo from the inventory comes with Ranged Pages use Ammo.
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
    key: "rangedAmmo",
    kind: "rules",
    label: "Ranged Pages use Ammo",
    hint: "Each shot spends one Ammo; without any, the Page rolls at disadvantage.",
    more: "On: players switch which Ammo they fire by clicking it in their inventory (their first Ammo until they switch), and one is spent when a Ranged Page fires (a Page that never fires spends none). Ammo with automated effects adds them to the shot. With none, the Page is used as a Melee Page and every die rolls with disadvantage. Mark an Item as Ammo in the item library. Off: Ranged Pages need no Ammo.",
    defaultOn: false,
  },
  {
    key: "crafting",
    kind: "rules",
    label: "Crafting",
    hint: "Players craft from Schematics you write recipes on, once you approve.",
    more: "Write a recipe on an item in the item library to make it a Schematic: what it makes (an item, a Weapon or Armor from the Equipment library, or a repair), the materials and Ahn, the Stats to roll, and what a Fail, a Mixed result, a Success and a Masterwork each do. Give the Schematic to a player like any item. They ask to craft from their phone; the request waits in your Popups menu until you approve it (with another target or a bonus if you like) or decline it. Then they roll, and their sheet is settled as the recipe says. Off: there's no crafting, and recipes do nothing.",
    defaultOn: false,
  },
  {
    key: "partyStash",
    kind: "rules",
    label: "Party stash",
    hint: "One shared inventory on the table that every player can put items into and take from.",
    more: "Players open the Stash from their phone's Crafting panel to put items in or take them out, and the log says who did what. With \"Approve item trades\" on, taking from the stash waits for your approval in Needs you, like a trade. It's saved with the table. Off: there's no stash; anything left in it waits there until you turn it on again.",
    defaultOn: false,
  },
  {
    key: "egoCinematics",
    kind: "rules",
    label: "E.G.O. cinematics",
    hint: "An E.G.O. Page with a cinematic VFX dims the map and sweeps in a portrait band with its name before it resolves.",
    more: "Make a VFX of the kind E.G.O. activation in the VFX Studio, set up its cut-in, title and line, and put it on an E.G.O. Page. When that Page resolves, every map screen plays the cinematic (at most 4 seconds), then the Page's own VFX. People who turn off animations see the title card only. Off: E.G.O. Pages play their VFX like any other Page.",
    defaultOn: false,
  },
  {
    key: "mapMarks",
    kind: "rules",
    label: "Marks on the map",
    hint: "VFX with a Mark layer leave a scorch, crater or splatter on the map that fades over a few rounds.",
    more: "Add a Mark layer to a VFX in the VFX Studio and set how many rounds it stays. Each screen draws the marks it sees made, under the tokens, at most 12 on a map (the oldest goes first); they're gone when combat ends. Nothing is saved. Off: Mark layers don't draw.",
    defaultOn: false,
  },
  {
    key: "proficiencyRanks",
    kind: "rules",
    label: "Proficiency ranks",
    hint: "Proficiencies you allow can be taken again, to Rank II or III, each rank costing a pick.",
    more: "In the Proficiency editor, set how many ranks one can reach (2 or 3). A player who has it can raise it on the Proficiency tree with a free pick. Its rules count the rank as their stacks: \"1 per stack\" is 1 at Rank I, 2 at Rank II and 3 at Rank III. Off: every Proficiency is Rank I, and saved ranks wait until you turn it on again.",
    defaultOn: false,
  },
  {
    key: "equipmentBreaks",
    kind: "rules",
    label: "Equipment can break",
    hint: "Mark a Weapon or Armor Broken on a sheet: its Passives stop until it's repaired.",
    more: "On: a Broken switch shows on each Weapon and Armor on players' sheets, for you alone. A Broken piece keeps its Pages, but its Passives do nothing until you clear the switch or the player repairs it with a repair recipe (with Crafting on). Off: nothing is Broken, whatever a sheet was marked.",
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
    key: "enemyAutopilot",
    kind: "rules",
    label: "Enemy autopilot",
    hint: "Your characters' turn popup suggests a whole turn that you step through and change.",
    more: "On: on your characters' turns, the turn popup on the GM screen that hosts the table has an Autopilot. It works out a turn from the character's behaviour (set on its sheet in the character editor: Balanced, Aggressive, Defensive and more), its Pages, Light, Passives and effects, by trying each choice with the real rules a few dozen times. You step through it one action at a time: do it, skip it, or change its Page, target or how it lands. Nothing happens without your click, and Undo works as usual. It never looks at players' hands or draw piles, only at what's on the table and their sheets. Off: you play your characters by hand.",
    defaultOn: false,
  },
  {
    key: "playersSeeClashOdds",
    kind: "players",
    label: "Players see clash odds",
    hint: "When players slot a Page against one, they see each die's chance to win the Clash.",
    more: "You always see clash odds when you slot a Page for your characters. On: players see them too, on their phone's clash preview: the chance each of their dice wins, draws or loses against the die it meets, worked out from the dice alone (Effects and Passives that change Power aren't in it). Off: players see only the dice.",
    defaultOn: false,
  },
  {
    key: "rulesTips",
    kind: "players",
    label: "Rules tips during play",
    hint: "The first Clash, Mass Attack, Stagger or Panic shows a short tip and a link to its lesson.",
    more: "On: the first time each of these happens at your table, every screen (yours and the players' phones) shows a short tip once, with a link to the practice lesson that teaches it on the Learn page. Each device remembers the tips it has shown, so nobody sees one twice. Nothing is saved in the game. Off: no tips.",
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
export const PRESET_FREE: SwitchKey[] = [
  "approveTransfers",
  "crafting",
  "partyStash",
  "egoCinematics",
  "mapMarks",
  "proficiencyRanks",
  "equipmentBreaks",
  "lineOfSight",
  "wallsBlockMovement",
  "playersUseMap",
  "lighting",
  "rememberExplored",
  "enemyAutopilot",
  "playersSeeClashOdds",
  "spectatorLink",
  "rulesTips",
];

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
    hint: "Every optional combat rule: Ammo, recovery when combat ends, and Effects wearing off.",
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
