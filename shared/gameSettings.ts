// The switches on the Game settings page, grouped so the GM sees a few groups instead of seventeen
// sections, and the presets that set many of them in one write.
//
// Nothing here adds or renames a setting: every switch is one of GameSettings' existing fields,
// with the same default, so saved games read exactly as before. A preset is only a shortcut that
// writes those fields; a game whose switches match no preset shows as "Custom".

import type { GameDoc, GameSettings, PlayerEditKey } from "./types.ts";

/** A switch's field in GameSettings, as a dotted path ("playerEdit.stats" or "playersReadLibrary"). */
export type SwitchKey = `playerEdit.${PlayerEditKey}` | Exclude<{ [K in keyof GameSettings]: GameSettings[K] extends boolean | undefined ? K : never }[keyof GameSettings], undefined>;

export type SettingsTab = "game" | "players" | "rules" | "danger";

export const SETTINGS_TABS: { key: SettingsTab; label: string }[] = [
  { key: "game", label: "Game & players" },
  { key: "players", label: "What players can do" },
  { key: "rules", label: "Rules" },
  { key: "danger", label: "Log & delete" },
];

export function settingsTabOf(raw: string | null | undefined): SettingsTab {
  return SETTINGS_TABS.some((t) => t.key === raw) ? (raw as SettingsTab) : "game";
}

export interface SettingSwitch {
  key: SwitchKey;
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

export interface SwitchGroup {
  id: string;
  tab: "players" | "rules";
  title: string;
  /** A line under the title, when the whole group needs one. */
  intro?: string;
  switches: SettingSwitch[];
}

export const SWITCH_GROUPS: SwitchGroup[] = [
  {
    id: "sheet",
    tab: "players",
    title: "Their character sheet",
    intro: "Off: a player's changes to that part wait for your approval on their sheet, and the table keeps using what you last approved. You can always edit any sheet, and Decks lock on their own during combat.",
    switches: [
      {
        key: "playerEdit.stats",
        label: "Edit their Stats",
        hint: "Off: changes to Primary and Secondary Stats wait for your approval.",
        defaultOn: true,
      },
      { key: "playerEdit.inventory", label: "Edit their Inventory & Ahn", hint: "Off: changes to items, the Trinket Slot and Ahn wait for your approval.", defaultOn: true },
      { key: "playerEdit.augment", label: "Edit their Augment & Proficiencies", hint: "Off: changes to the Augment, its Passives and Proficiencies wait for your approval.", defaultOn: true },
      { key: "playerEdit.equipment", label: "Edit their Weapons, Armor & Decks", hint: "Off: changes to Weapons, Armor, Pages and E.G.O. wait for your approval.", defaultOn: true },
      {
        key: "playerStoryRolls",
        label: "Make Story Rolls on their own",
        hint: "Off: they roll only when one of your popups asks them to.",
        more: "On: players roll a Story Roll whenever they like from the Story roll button on their phone. Off: the button is gone and they roll only when one of your popups asks them to. Either way, every roll plays its dice on the board, your map and the roller's phone.",
        defaultOn: true,
      },
    ],
  },
  {
    id: "making",
    tab: "players",
    title: "Making things",
    switches: [
      {
        key: "playersCreateItems",
        label: "Their new items work right away",
        hint: "Off: each item a player makes or changes waits for your approval.",
        more: "Players make items in the item library and can change only the ones they made. On: their new items and changes reach inventories right away. Off: each waits for your approval in the item library.",
        defaultOn: false,
      },
      {
        key: "playersCreateEffects",
        label: "Their new effects work right away",
        hint: "Off: each effect a player builds does nothing until you approve it.",
        more: "Players build automated effects in the effect library and can change only the ones they made. On: their effects work at the table right away. Off: a new or changed effect does nothing until you approve it there.",
        defaultOn: false,
      },
      {
        key: "approveProficiencies",
        label: "You approve Proficiency tree changes",
        hint: "On: new or changed Proficiencies wait for you before anyone can pick them.",
        more: "Players add Proficiencies to the shared tree and change the ones they made. On: each new or changed one waits for your approval in the effect library, and nobody can pick it until then. Off: they join the tree right away.",
        defaultOn: false,
      },
      {
        key: "playersAddWorkshopCharacters",
        label: "Add Workshop characters",
        hint: "Players take a character from the public Workshop as their sheet.",
        more: "Players pick a character from the public Workshop and take it as their own sheet in this game. What it uses from the item and effect libraries comes along, and waits for your approval unless players can make items and effects. You can always add a Workshop character for a player.",
        defaultOn: false,
      },
      {
        key: "playersPublishCharacter",
        label: "Publish their character",
        hint: "Players share the character they made here on the Workshop.",
        more: "Players publish the character they made in this game to the Workshop, for anyone to add to their own games (under CC BY-NC 4.0). You can always publish what you made.",
        defaultOn: false,
      },
    ],
  },
  {
    id: "campaign",
    tab: "players",
    title: "The campaign",
    switches: [
      {
        key: "playersReadLibrary",
        label: "Read the Campaign library",
        hint: "Players read the entries you share with everyone or with them.",
        more: "Players get a Library on the game page with the entries you share with everyone or with them. Off: the library is yours alone, and Show to players still reaches them as a popup.",
        defaultOn: false,
      },
      {
        key: "playersEditLibrary",
        label: "Add and edit shared notes",
        hint: "The party keeps its notes, people and factions in the library.",
        more: "Players add notes, people and factions to the library, and anyone in the game can edit the name and description of what's shared with everyone. Your folders, hidden details, notes and reputation stay yours. Off: only you write in the library.",
        parent: "playersReadLibrary",
        defaultOn: false,
      },
      {
        key: "playersSeeReputation",
        label: "See faction reputation",
        hint: "Players see the party's standing on each faction you share.",
        more: "Players see the party's reputation meter on each faction you share with them in the Library. Off: reputation is yours alone.",
        parent: "playersReadLibrary",
        defaultOn: false,
      },
      {
        key: "playersRollTables",
        label: "Roll on shared tables",
        hint: "Players roll on the random tables you mark \"Players can roll on it\".",
        more: "Players get a Tables button on their phone to roll on the random tables you share with them and mark \"Players can roll on it\". Your screen rolls for them and the result goes in the log. Off: only you roll.",
        parent: "playersReadLibrary",
        defaultOn: false,
      },
      {
        key: "playersSeeQuests",
        label: "See the quest log",
        hint: "Players see the quests you share, with the clues you reveal.",
        more: "Players get a Quests button on their phone, and a Quests tab in their Library, with the quests you share: the objectives you don't hide and the clues you reveal. Off: quests are yours alone, and rewards still pay out.",
        defaultOn: false,
      },
      {
        key: "playersOpenRules",
        label: "Open the rules reference",
        hint: "A Rules button on their phone, and keywords on Pages link to it.",
        more: "Players get a Rules button on their phone to search the ruleset, and the keywords on their Pages and Effects (Staggered, Upkeep, Burn…) link to it. It's always on for you. Off: players don't see it.",
        defaultOn: false,
      },
    ],
  },
  {
    id: "table",
    tab: "players",
    title: "At the table",
    switches: [
      {
        key: "playersSeeCalendar",
        label: "See the calendar",
        hint: "The in-world date and time show on the board and phones.",
        more: "The in-world date and time of day you keep in the GM screen's Clocks menu shows on the board and on players' phones. Off: the calendar is yours alone. Clocks and timers don't need this: each stays hidden until you show it.",
        defaultOn: false,
      },
      {
        key: "playersSeeDifficulty",
        label: "See encounter difficulty",
        hint: "Players see how hard a placed encounter looks.",
        more: "When you place a prepared encounter, players see how hard it looks (Easy, Fair, Hard or Deadly) on the board and their phone. It's a guide from Ranks and dice. Off: the guide is yours alone.",
        defaultOn: false,
      },
      {
        key: "playersHearMusic",
        label: "Hear music on their phones",
        hint: "For remote players: music and sound also play on phones.",
        more: "Music, ambience and sound effects you play from the Sound menu also play on players' phones. Each phone sets its own volume and can mute. Off: they play on the board only. Each screen downloads the audio file once, from your Storage.",
        defaultOn: false,
      },
    ],
  },
  {
    id: "sessions",
    tab: "players",
    title: "Between sessions",
    switches: [
      {
        key: "playersSeeSchedule",
        label: "See the session schedule",
        hint: "Players answer Yes, No or Maybe, and get a reminder on the day.",
        more: "Players see the sessions you plan on the game page and answer each time Yes, No or Maybe. The next session shows on their front page in their own time zone, with a reminder on the day. Off: the schedule is yours alone.",
        defaultOn: false,
      },
      {
        key: "playersReadRecaps",
        label: "Read session recaps",
        hint: "Players read the recaps you share, even with the library closed.",
        more: "Players read the recaps you share with everyone from the game page, even with the Campaign library closed to them. Recaps start as drafts only you see when you end a session. Off: recaps stay in your library.",
        defaultOn: false,
      },
      {
        key: "playersMessageGm",
        label: "Message you",
        hint: "Players start private messages with you and reply to yours.",
        more: "Players start private messages with you from their phone and reply to yours. You can always message one player or a group from the GM screen's Messages menu. Off: players read your messages but can't write back. Players never message each other.",
        defaultOn: false,
      },
    ],
  },
  {
    id: "combat",
    tab: "rules",
    title: "Combat rules",
    intro: "Rules from the latest ruleset that change how combat plays. Each is off until you turn it on.",
    switches: [
      {
        key: "knockOutRules",
        label: "Knocked Out rules",
        hint: "Allies revive with a Story Roll; three Upkeeps down and they're Dead.",
        more: "On: a player's character at 0 Health can be revived by an ally's Temperance Story Roll of 12 or more (+1 for each failed attempt), coming back with a quarter of their Health, 3 + Prudence Sanity and full Stagger Resist; the ally gains 3 + Prudence Sanity too. After 3 of their Upkeeps without a revive they're Dead. Pages can still target them: they do nothing, but one with an Offensive Die brings Death an Upkeep closer. Takes effect from the next combat. Off: a Knocked Out character stays down until you set their Health.",
        defaultOn: false,
      },
      {
        key: "endOfCombatRecovery",
        label: "Recover when combat ends",
        hint: "Full Light and Stagger Resist, some Sanity, and Panic and Stagger end.",
        more: "On: when you end combat, everyone who fought gets full Light and Stagger Resist and 3 + Prudence Sanity, and Panic, Stagger and Knock Out end (a Knocked Out character comes back with a quarter of their Health). The Dead stay Dead. Off: resources stay as they were.",
        defaultOn: false,
      },
      {
        key: "clearEffectsAfterCombat",
        label: "Effects wear off when combat ends",
        hint: "Automated status Effects (Burn, Poise…) come off everyone who fought.",
        more: "On: when you end combat, every automated status Effect (Burn, Poise…) comes off the characters who fought. Effects you track by hand stay. Off: they stay until they wear off or you remove them.",
        defaultOn: false,
      },
      {
        key: "weaponProperties",
        label: "Weapon properties",
        hint: "Melee or Ranged sizes set hands and range; Offensive or Defensive.",
        more: "On: each Weapon is Melee (Small, Medium or Heavy) or Ranged (Low Caliber, 6 range; High Caliber, 10 range), which sets its hands and range, and Offensive (a Clash it starts can resolve right away) or Defensive (it can Clash with an attack aimed at an ally within its range). Melee Weapons can't carry Ranged Pages. Takes effect from the next combat. Off: Weapons are just hands and ranges.",
        defaultOn: false,
      },
      {
        key: "rangedAmmo",
        label: "Ranged Pages use Ammo",
        hint: "Each shot spends one Ammo; without any, the Page rolls at disadvantage.",
        more: "On: when a player fires a Ranged Page, they pick which Ammo from their inventory to use and one is spent; with none, the Page is used as a Melee Page and every die rolls with disadvantage. Mark an Item as Ammo in the item library. Off: Ranged Pages need no Ammo.",
        defaultOn: false,
      },
      {
        key: "ammoFromInventory",
        label: "Switch Ammo from the inventory",
        hint: "Players pick their Ammo once in the inventory instead of every shot.",
        more: "On: players switch which Ammo they fire by clicking it in their inventory, and their Ranged Pages fire it without asking each time (their first Ammo until they switch, or once the one they picked runs out). Off: players pick the Ammo every time they fire a Ranged Page.",
        parent: "rangedAmmo",
        defaultOn: false,
      },
    ],
  },
  {
    id: "look",
    tab: "rules",
    title: "On the map",
    switches: [
      {
        key: "statusVfx",
        label: "Status effect VFX",
        hint: "Status effects play the VFX you built for them, on every screen.",
        more: "On: status effects play the VFX you built for them in the VFX editor (flames for Burn, a glow for a shield…) on the map, on every screen. Off: the map looks as it always has.",
        defaultOn: false,
      },
    ],
  },
];

export const ALL_SWITCHES: SettingSwitch[] = SWITCH_GROUPS.flatMap((g) => g.switches);

function switchOf(key: SwitchKey): SettingSwitch {
  return ALL_SWITCHES.find((s) => s.key === key)!;
}

/** The switch's raw value in this game, with its default when the GM never set it. */
export function switchOn(game: GameDoc | undefined, key: SwitchKey): boolean {
  const s = game?.settings as Record<string, unknown> | undefined;
  const [head, tail] = key.split(".");
  const raw = tail ? (s?.[head] as Record<string, unknown> | undefined)?.[tail] : s?.[head];
  return typeof raw === "boolean" ? raw : switchOf(key).defaultOn;
}

/** Whether a switch shows: one with a parent only while the parent is on. */
export function switchShown(game: GameDoc | undefined, s: SettingSwitch): boolean {
  return !s.parent || switchOn(game, s.parent);
}

/** "3 of 5 on", counting the switches that show. */
export function groupSummary(game: GameDoc | undefined, group: SwitchGroup): string {
  const shown = group.switches.filter((s) => switchShown(game, s));
  const on = shown.filter((s) => switchOn(game, s.key)).length;
  if (on === 0) return "All off";
  if (on === shown.length) return shown.length === 1 ? "On" : "All on";
  return `${on} of ${shown.length} on`;
}

export interface SettingsPreset {
  id: string;
  tab: "players" | "rules";
  label: string;
  hint: string;
  values: Partial<Record<SwitchKey, boolean>>;
}

const playerKeys = ALL_SWITCHES.filter((s) => SWITCH_GROUPS.find((g) => g.switches.includes(s))!.tab === "players").map((s) => s.key);
const combatKeys = SWITCH_GROUPS.find((g) => g.id === "combat")!.switches.map((s) => s.key);
const all = (keys: SwitchKey[], on: (k: SwitchKey) => boolean) => Object.fromEntries(keys.map((k) => [k, on(k)])) as Partial<Record<SwitchKey, boolean>>;

export const SETTINGS_PRESETS: SettingsPreset[] = [
  {
    id: "closed",
    tab: "players",
    label: "GM-led",
    hint: "Players play their sheet. Their changes and creations wait for you, and the rest is yours.",
    values: all(playerKeys, (k) => k === "approveProficiencies"),
  },
  {
    id: "default",
    tab: "players",
    label: "Standard",
    hint: "A new game's settings: players edit their own sheets and roll Story Rolls; the rest is yours.",
    values: all(playerKeys, (k) => switchOf(k).defaultOn),
  },
  {
    id: "open",
    tab: "players",
    label: "Open table",
    hint: "Players see and do everything on this page, and what they make works right away.",
    values: all(playerKeys, (k) => k !== "approveProficiencies"),
  },
  {
    id: "classic",
    tab: "rules",
    label: "As before",
    hint: "None of the newer ruleset's combat rules.",
    values: all(combatKeys, () => false),
  },
  {
    id: "latest",
    tab: "rules",
    label: "Latest ruleset",
    hint: "Every combat rule from the latest ruleset, with Ammo picked from the inventory.",
    values: all(combatKeys, () => true),
  },
];

/** The preset this game's switches match, if any. */
export function matchingPreset(game: GameDoc | undefined, tab: "players" | "rules"): SettingsPreset | undefined {
  return SETTINGS_PRESETS.find((p) => p.tab === tab && Object.entries(p.values).every(([k, v]) => switchOn(game, k as SwitchKey) === v));
}

/**
 * The fields to write for a preset, as an updateDoc patch ("settings.playersReadLibrary": true),
 * holding only the switches that change, so a preset is one small write. The session schedule
 * isn't in it: turning that on or off also moves the next session (shared/sessions.ts), so the
 * caller writes it on its own when `schedule` is set.
 */
export function presetPatch(game: GameDoc | undefined, preset: SettingsPreset): { patch: Record<string, boolean>; schedule?: boolean } {
  const patch: Record<string, boolean> = {};
  let schedule: boolean | undefined;
  for (const [k, v] of Object.entries(preset.values) as [SwitchKey, boolean][]) {
    if (switchOn(game, k) === v) continue;
    if (k === "playersSeeSchedule") schedule = v;
    else patch[`settings.${k}`] = v;
  }
  return { patch, schedule };
}
