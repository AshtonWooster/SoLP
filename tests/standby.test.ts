// Standby GM screen (shared/standby.ts) and its Game setting. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { claimSession, STANDBY_WAIT_MS, standbyArmed, standbySecondsLeft } from "../shared/standby.ts";
import { matchingPreset, newGameSettings, SETTINGS_PRESETS, SWITCHES, switchOn } from "../shared/gameSettings.ts";
import { standbyHostOn, type GameDoc } from "../shared/types.ts";

const game = (settings: Record<string, unknown> = {}) => ({ name: "G", ownerId: "gm", members: {}, memberIds: [], settings, createdAt: 0 }) as unknown as GameDoc;

test("the setting is off by default, in saved games and new ones", () => {
  assert.equal(standbyHostOn(game()), false);
  assert.equal(standbyHostOn(undefined), false);
  assert.equal(switchOn(game(), "standbyHost"), false);
  assert.equal(newGameSettings({}).standbyHost, false);
  assert.equal(standbyHostOn(game({ standbyHost: true })), true);
  assert.equal(newGameSettings({ standbyHost: true }).standbyHost, true);
});

test("no preset touches it, so turning it on never makes a game Custom", () => {
  const s = SWITCHES.find((x) => x.key === "standbyHost")!;
  assert.equal(s.kind, "hosting");
  for (const p of SETTINGS_PRESETS) assert.ok(!("standbyHost" in p.values), p.id);
  const g = game({ standbyHost: true });
  assert.equal(matchingPreset(g, "rules")?.id, "classic");
});

test("a standby counts down only after losing the host the session still names", () => {
  const lostAt = 1_000_000;
  // Still connected: nothing to do.
  assert.equal(standbyArmed({ connected: true, lastConnected: "a", hostSession: "a" }), false);
  // Never connected (joining a screen that wasn't there): not a drop.
  assert.equal(standbyArmed({ connected: false, hostSession: "a", lostAt }), false);
  // The table was closed on purpose: the session document is gone.
  assert.equal(standbyArmed({ connected: false, lastConnected: "a", lostAt }), false);
  // Hosting moved to another screen: the session names someone else.
  assert.equal(standbyArmed({ connected: false, lastConnected: "a", hostSession: "b", lostAt }), false);
  // A crash: the session document still names the lost host.
  const w = { connected: false, lastConnected: "a", hostSession: "a", lostAt };
  assert.equal(standbyArmed(w), true);
  assert.equal(standbySecondsLeft(w, lostAt), STANDBY_WAIT_MS / 1000);
  assert.equal(standbySecondsLeft(w, lostAt + 4_200), Math.ceil((STANDBY_WAIT_MS - 4_200) / 1000));
  assert.equal(standbySecondsLeft(w, lostAt + STANDBY_WAIT_MS + 5_000), 0);
  assert.equal(standbySecondsLeft({ ...w, connected: true }, lostAt), undefined);
});

test("only one standby wins the claim", () => {
  const mine = { sessionId: "new1", hostUid: "co", startedAt: 5 };
  assert.deepEqual(claimSession({ sessionId: "a", hostUid: "gm", startedAt: 1 }, "a", mine), mine);
  // Another standby claimed first: the session names it now.
  assert.equal(claimSession({ sessionId: "new2", hostUid: "gm", startedAt: 4 }, "a", mine), null);
  // The GM closed the table meanwhile.
  assert.equal(claimSession(undefined, "a", mine), null);
});
