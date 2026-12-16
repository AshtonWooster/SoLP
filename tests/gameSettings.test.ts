// The Game settings switches and their presets (shared/gameSettings.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  APPROVAL_FIELDS,
  approvalState,
  matchingPreset,
  MOVED_TO_PREFS,
  newGameSettings,
  presetPatch,
  RETIRED_SETTINGS,
  SETTINGS_PRESETS,
  settingsTabOf,
  SWITCHES,
  switchOn,
  switchPatch,
  switchShown,
} from "../shared/gameSettings.ts";
import { proficiencyRanksOn } from "../shared/proficiencies.ts";
import { craftingOn, equipmentBreaksOn } from "../shared/recipe.ts";
import {
  ammoSwitchedFromInventory,
  armorByRankOn,
  knockOutRulesOn,
  playerCanEdit,
  playersCanCreateEffects,
  playersCanCreateItems,
  playersCanHearMusic,
  playersCanMessageGm,
  playersCanOpenRules,
  playersCanPublishCharacter,
  playersCanReadRecaps,
  playersCanSeeCalendar,
  playersCanSeeDifficulty,
  playersCanSeeQuests,
  playersCanSeeSchedule,
  playersCanStoryRoll,
  proficienciesNeedApproval,
  weaponPropertiesOn,
  type GameDoc,
  type GameSettings,
} from "../shared/types.ts";
import { statusVfxOn } from "../shared/vfx.ts";

const game = (settings?: GameSettings | Record<string, unknown>): GameDoc =>
  ({ name: "G", gmId: "gm", memberIds: ["gm"], members: { gm: { displayName: "GM", role: "gm" } }, settings }) as GameDoc;
const preset = (id: string) => SETTINGS_PRESETS.find((p) => p.id === id)!;

/** Applies an updateDoc patch the way Firestore would. */
function apply(g: GameDoc, patch: Record<string, unknown>): GameDoc {
  const settings = structuredClone((g.settings ?? {}) as Record<string, unknown>);
  for (const [path, v] of Object.entries(patch)) {
    const [, a, b] = path.split(".");
    if (b) settings[a] = { ...(settings[a] as object), [b]: v };
    else settings[a] = v;
  }
  return game(settings);
}

test("one list of switches, each once, with the retired ones gone", () => {
  const keys = SWITCHES.map((s) => s.key);
  assert.equal(new Set(keys).size, keys.length);
  assert.deepEqual(keys, [
    "approvePlayerEdits",
    "playersAddWorkshopCharacters",
    "playersLoadLibraryGear",
    "playersReadLibrary",
    "playersEditLibrary",
    "playersSeeReputation",
    "playersRollTables",
    "endOfCombatRecovery",
    "clearEffectsAfterCombat",
    "rangedAmmo",
    "partyStash",
    "lineOfSight",
    "wallsBlockMovement",
    "playersUseMap",
    "lighting",
    "rememberExplored",
    "enemyAutopilot",
    "playersSeeClashOdds",
    "rulesTips",
    "spectatorLink",
    "standbyHost",
  ]);
  for (const k of Object.keys(RETIRED_SETTINGS)) assert.ok(!keys.includes(k as never), `${k} has no switch`);
  for (const k of MOVED_TO_PREFS) assert.ok(!keys.includes(k as never), `${k} is an Account preference now`);
  // The seven approval fields are behind the one switch, not their own.
  for (const [k] of APPROVAL_FIELDS) assert.ok(!keys.includes(k), `${k} is part of Approve player edits`);
});

test("retired settings read the same in every game, whatever a saved game holds", () => {
  const getters: Record<string, (g: GameDoc) => boolean> = {
    playersSeeSchedule: playersCanSeeSchedule,
    playersReadRecaps: playersCanReadRecaps,
    playersMessageGm: playersCanMessageGm,
    playersSeeCalendar: playersCanSeeCalendar,
    playersHearMusic: playersCanHearMusic,
    playersSeeDifficulty: playersCanSeeDifficulty,
    playersPublishCharacter: playersCanPublishCharacter,
    playersSeeQuests: playersCanSeeQuests,
    playersOpenRules: playersCanOpenRules,
    playerStoryRolls: playersCanStoryRoll,
    statusVfx: statusVfxOn,
    knockOutRules: knockOutRulesOn,
    weaponProperties: weaponPropertiesOn,
    armorByRank: armorByRankOn,
    crafting: craftingOn,
    proficiencyRanks: proficiencyRanksOn,
    equipmentBreaks: equipmentBreaksOn,
  };
  // approveTransfers has no getter: nothing asks any more (tests/transfers.test.ts).
  assert.deepEqual(Object.keys(getters).sort(), Object.keys(RETIRED_SETTINGS).filter((k) => k !== "approveTransfers").sort());
  for (const [k, want] of Object.entries(RETIRED_SETTINGS).filter(([k]) => k in getters)) {
    for (const saved of [game(), game({ [k]: true }), game({ [k]: false })]) assert.equal(getters[k](saved), want, k);
  }
});

test("Approve player edits is off for a new game's switch, and turning it on makes everything wait", () => {
  // A game that never set the older fields: items and effects waited, sheets and Proficiencies didn't.
  assert.equal(approvalState(game()), "some");
  assert.equal(switchOn(game(), "approvePlayerEdits"), false);

  const on = apply(game(), switchPatch("approvePlayerEdits", true));
  assert.equal(approvalState(on), "all");
  assert.equal(switchOn(on, "approvePlayerEdits"), true);
  for (const k of ["stats", "inventory", "augment", "equipment"] as const) assert.equal(playerCanEdit(on, k), false, k);
  assert.equal(playersCanCreateItems(on), false);
  assert.equal(playersCanCreateEffects(on), false);
  assert.equal(proficienciesNeedApproval(on), true);

  const off = apply(on, switchPatch("approvePlayerEdits", false));
  assert.equal(approvalState(off), "none");
  for (const k of ["stats", "inventory", "augment", "equipment"] as const) assert.equal(playerCanEdit(off, k), true, k);
  assert.equal(playersCanCreateItems(off), true);
  assert.equal(playersCanCreateEffects(off), true);
  assert.equal(proficienciesNeedApproval(off), false);
});

test("Approve player edits writes the older fields in one patch, so the security rules read them unchanged", () => {
  assert.deepEqual(switchPatch("approvePlayerEdits", true), {
    "settings.playerEdit.stats": false,
    "settings.playerEdit.inventory": false,
    "settings.playerEdit.augment": false,
    "settings.playerEdit.equipment": false,
    "settings.playersCreateItems": false,
    "settings.playersCreateEffects": false,
    "settings.approveProficiencies": true,
  });
  assert.deepEqual(switchPatch("playersReadLibrary", true), { "settings.playersReadLibrary": true });
});

test("a saved game with every older approval switch set the GM-led way reads as on", () => {
  const g = game({ playerEdit: { stats: false, inventory: false, augment: false, equipment: false }, playersCreateItems: false, playersCreateEffects: false, approveProficiencies: true });
  assert.equal(switchOn(g, "approvePlayerEdits"), true);
  assert.equal(approvalState(game({ playersCreateItems: true, playersCreateEffects: true })), "none");
});

test("a switch that needs another shows only while that one is on", () => {
  const reputation = SWITCHES.find((s) => s.key === "playersSeeReputation")!;
  assert.equal(switchShown(game(), reputation), false);
  assert.equal(switchShown(game({ playersReadLibrary: true }), reputation), true);
  // Switching Ammo from the inventory has no switch: it comes with Ranged Pages use Ammo.
  assert.equal(ammoSwitchedFromInventory(game({ rangedAmmo: true })), true);
  assert.equal(ammoSwitchedFromInventory(game({ ammoFromInventory: true } as never)), false);
});

test("plain switches read their saved value, or off", () => {
  for (const s of SWITCHES.filter((x) => x.key !== "approvePlayerEdits")) assert.equal(switchOn(game(), s.key), false, s.key);
  assert.equal(switchOn(game({ rangedAmmo: true }), "rangedAmmo"), true);
});

test("presets write only what changes, and then the game matches them", () => {
  for (const p of SETTINGS_PRESETS) {
    for (const start of [game(), game({ playersReadLibrary: true, rangedAmmo: true }), apply(game(), switchPatch("approvePlayerEdits", true))]) {
      const after = apply(start, presetPatch(start, p));
      assert.equal(matchingPreset(after, p.kind)?.id, p.id, p.id);
      assert.deepEqual(presetPatch(after, p), {}, `${p.id} again writes nothing`);
    }
  }
  assert.equal(presetPatch(game({ playersReadLibrary: true }), preset("open"))["settings.playersReadLibrary"], undefined, "already on");
});

test("a game from before matches As before, and Custom for players until a preset or the approval switch is set", () => {
  assert.equal(matchingPreset(game(), "rules")?.id, "classic");
  assert.equal(matchingPreset(game(), "players"), undefined, "its approvals are mixed");
  assert.equal(matchingPreset(apply(game(), switchPatch("approvePlayerEdits", false)), "players")?.id, "default");
  assert.equal(matchingPreset(apply(game(), switchPatch("approvePlayerEdits", true)), "players")?.id, "closed");
});

test("the GM-led preset turns approval on and the library off", () => {
  const patch = presetPatch(game({ playersReadLibrary: true }), preset("closed"));
  assert.equal(patch["settings.playerEdit.stats"], false);
  assert.equal(patch["settings.approveProficiencies"], true);
  assert.equal(patch["settings.playersReadLibrary"], false);
});

test("the Latest ruleset preset touches combat rules only", () => {
  const patch = presetPatch(game(), preset("latest"));
  assert.deepEqual(Object.keys(patch).sort(), ["settings.clearEffectsAfterCombat", "settings.endOfCombatRecovery", "settings.rangedAmmo"]);
});

test("one Game settings tab; old links to the players and rules tabs open it", () => {
  assert.equal(settingsTabOf("settings"), "settings");
  assert.equal(settingsTabOf("players"), "settings");
  assert.equal(settingsTabOf("rules"), "settings");
  assert.equal(settingsTabOf("danger"), "danger");
  assert.equal(settingsTabOf("nope"), "game");
  assert.equal(settingsTabOf(null), "game");
});

test("a new game starts with every switch off and its approvals written out, matching Standard and As before", () => {
  const g = game(newGameSettings());
  for (const s of SWITCHES) assert.equal(switchOn(g, s.key), false, s.key);
  assert.equal(approvalState(g), "none");
  assert.equal(matchingPreset(g, "players")?.id, "default");
  assert.equal(matchingPreset(g, "rules")?.id, "classic");
});

test("new game settings keep only real switches set to true or false", () => {
  const g = game(newGameSettings({ approvePlayerEdits: true, rangedAmmo: true, knockOutRules: true, playersReadLibrary: "yes", statFormulas: { maxHp: "1" }, playersSeeQuests: false }));
  assert.equal(switchOn(g, "approvePlayerEdits"), true);
  assert.equal(switchOn(g, "rangedAmmo"), true);
  assert.equal((g.settings as Record<string, unknown>).knockOutRules, undefined, "always on now: not saved");
  assert.equal(switchOn(g, "playersReadLibrary"), false);
  assert.equal((g.settings as Record<string, unknown>).statFormulas, undefined);
  assert.equal((g.settings as Record<string, unknown>).playersSeeQuests, undefined);
  assert.equal(newGameSettings(null).playersCreateItems, true);
});
