// The grouped Game settings switches and their presets (shared/gameSettings.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ALL_SWITCHES, groupSummary, matchingPreset, presetPatch, SETTINGS_PRESETS, settingsTabOf, SWITCH_GROUPS, switchOn, switchShown } from "../shared/gameSettings.ts";
import { playerCanEdit, playersCanStoryRoll, type GameDoc, type GameSettings } from "../shared/types.ts";

const game = (settings?: GameSettings): GameDoc =>
  ({ name: "G", gmId: "gm", memberIds: ["gm"], members: { gm: { displayName: "GM", role: "gm" } }, settings }) as GameDoc;
const preset = (id: string) => SETTINGS_PRESETS.find((p) => p.id === id)!;

test("every switch is listed once, so none is lost from the page", () => {
  const keys = ALL_SWITCHES.map((s) => s.key);
  assert.equal(new Set(keys).size, keys.length);
  for (const k of ["playerEdit.stats", "playerEdit.inventory", "playerEdit.augment", "playerEdit.equipment", "playersReadLibrary", "playersSeeReputation", "playersEditLibrary", "playersSeeQuests", "playersOpenRules", "playersSeeCalendar", "playersRollTables", "playersSeeDifficulty", "playersHearMusic", "playersCreateItems", "playersCreateEffects", "approveProficiencies", "playerStoryRolls", "clearEffectsAfterCombat", "rangedAmmo", "ammoFromInventory", "statusVfx", "knockOutRules", "endOfCombatRecovery", "weaponProperties", "playersSeeSchedule", "playersReadRecaps", "playersMessageGm", "playersAddWorkshopCharacters", "playersPublishCharacter"]) {
    assert.ok(keys.includes(k as never), `${k} is on the page`);
  }
});

test("a game that never set anything reads each switch's old default", () => {
  const g = game();
  for (const s of ALL_SWITCHES) assert.equal(switchOn(g, s.key), s.defaultOn, s.key);
  // The defaults agree with the getters the rest of the app uses.
  assert.equal(switchOn(g, "playerEdit.stats"), playerCanEdit(g, "stats"));
  assert.equal(switchOn(g, "playerStoryRolls"), playersCanStoryRoll(g));
  assert.equal(switchOn(game({ playerEdit: { stats: false } }), "playerEdit.stats"), false);
  assert.equal(switchOn(game({ playerStoryRolls: false }), "playerStoryRolls"), false);
  assert.equal(switchOn(game({ knockOutRules: true }), "knockOutRules"), true);
});

test("a switch that needs another shows only while that one is on", () => {
  const reputation = ALL_SWITCHES.find((s) => s.key === "playersSeeReputation")!;
  assert.equal(switchShown(game(), reputation), false);
  assert.equal(switchShown(game({ playersReadLibrary: true }), reputation), true);
  const ammo = ALL_SWITCHES.find((s) => s.key === "ammoFromInventory")!;
  assert.equal(switchShown(game({ rangedAmmo: true }), ammo), true);
});

test("a new game matches Standard and As before", () => {
  assert.equal(matchingPreset(game(), "players")?.id, "default");
  assert.equal(matchingPreset(game(), "rules")?.id, "classic");
  assert.equal(matchingPreset(game({ playersReadLibrary: true }), "players"), undefined);
});

test("a preset writes only what changes, and then the game matches it", () => {
  const g = game({ playersReadLibrary: true });
  const { patch, schedule } = presetPatch(g, preset("open"));
  assert.equal(patch["settings.playersReadLibrary"], undefined, "already on");
  assert.equal(patch["settings.playersSeeQuests"], true);
  assert.equal(patch["settings.approveProficiencies"], undefined, "already off");
  assert.equal(schedule, true);
  assert.equal(patch["settings.playersSeeSchedule"], undefined, "the schedule is written on its own");
  // Apply it the way Firestore would.
  const settings: Record<string, unknown> = { playersReadLibrary: true, playersSeeSchedule: schedule };
  for (const [path, v] of Object.entries(patch)) {
    const [, a, b] = path.split(".");
    if (b) settings[a] = { ...(settings[a] as object), [b]: v };
    else settings[a] = v;
  }
  assert.equal(matchingPreset(game(settings as GameSettings), "players")?.id, "open");
});

test("the GM-led preset turns sheet edits off and Proficiency approval on", () => {
  const { patch } = presetPatch(game(), preset("closed"));
  assert.equal(patch["settings.playerEdit.stats"], false);
  assert.equal(patch["settings.playerStoryRolls"], false);
  assert.equal(patch["settings.approveProficiencies"], true);
});

test("the Latest ruleset preset touches combat rules only", () => {
  const { patch, schedule } = presetPatch(game(), preset("latest"));
  assert.deepEqual(Object.keys(patch).sort(), ["settings.ammoFromInventory", "settings.clearEffectsAfterCombat", "settings.endOfCombatRecovery", "settings.knockOutRules", "settings.rangedAmmo", "settings.weaponProperties"]);
  assert.equal(schedule, undefined);
  assert.deepEqual(presetPatch(game({ knockOutRules: true, endOfCombatRecovery: true, clearEffectsAfterCombat: true, weaponProperties: true, rangedAmmo: true, ammoFromInventory: true }), preset("latest")).patch, {});
});

test("group counts follow the switches that show", () => {
  const library = SWITCH_GROUPS.find((g) => g.id === "campaign")!;
  assert.equal(groupSummary(game(), library), "All off");
  assert.equal(groupSummary(game({ playersReadLibrary: true }), library), "1 of 6 on");
  const sheet = SWITCH_GROUPS.find((g) => g.id === "sheet")!;
  assert.equal(groupSummary(game(), sheet), "All on");
});

test("an unknown tab opens the first one", () => {
  assert.equal(settingsTabOf("rules"), "rules");
  assert.equal(settingsTabOf("nope"), "game");
  assert.equal(settingsTabOf(null), "game");
});
