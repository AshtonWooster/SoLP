// Making a game from the New Game popup (shared/newGame.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { matchingPreset, switchOn } from "../shared/gameSettings.ts";
import { cleanDescription, GAME_DESCRIPTION_MAX, parseNewGame } from "../shared/newGame.ts";
import type { GameDoc } from "../shared/types.ts";

const asGame = (p: ReturnType<typeof parseNewGame>) => ({ name: p.name, settings: p.settings }) as GameDoc;

test("a name alone makes a game like before: every switch off, no description", () => {
  const p = parseNewGame({ name: "  The Hollow Archive  " });
  assert.equal(p.name, "The Hollow Archive");
  assert.equal("description" in p, false);
  assert.equal(matchingPreset(asGame(p), "players")?.id, "default");
  assert.equal(matchingPreset(asGame(p), "rules")?.id, "classic");
});

test("the switches the GM picked in the popup are saved, and nothing else", () => {
  const p = parseNewGame({ name: "G", switches: { approvePlayerEdits: true, playersReadLibrary: true, endOfCombatRecovery: true, knockOutRules: true, statFormulas: true, playersSeeQuests: false, rangedAmmo: "on" } });
  const g = asGame(p);
  assert.equal(switchOn(g, "approvePlayerEdits"), true);
  assert.equal(switchOn(g, "playersReadLibrary"), true);
  assert.equal(switchOn(g, "endOfCombatRecovery"), true);
  assert.equal(switchOn(g, "rangedAmmo"), false, "not a boolean");
  const keys = Object.keys(p.settings);
  assert.ok(!keys.includes("statFormulas") && !keys.includes("playersSeeQuests"));
  assert.ok(!keys.includes("knockOutRules"), "always on since the 5 December rulebook: no switch to save");
});

test("descriptions are trimmed, keep paragraphs, and stay short", () => {
  assert.equal(cleanDescription("  Grim city.\r\n\r\n\r\n\r\nWeekly, Fridays.  "), "Grim city.\n\nWeekly, Fridays.");
  assert.equal(cleanDescription(undefined), "");
  assert.equal(cleanDescription("x".repeat(900)).length, GAME_DESCRIPTION_MAX);
  assert.equal(parseNewGame({ name: "G", description: "   " }).description, undefined);
  assert.equal(parseNewGame({ name: "G", description: " A heist. " }).description, "A heist.");
});

test("odd requests make an empty name (createGame refuses it) rather than throwing", () => {
  assert.equal(parseNewGame(null).name, "");
  assert.equal(parseNewGame({ name: "x".repeat(80) }).name.length, 60);
});
