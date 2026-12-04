// The watch link for spectators (shared/watch.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { newGameSettings, SWITCHES } from "../shared/gameSettings.ts";
import { spectatorLinkOn, type GameDoc } from "../shared/types.ts";
import { isWatchCode, newWatchCode, WATCH_CODE_LENGTH, watcherAllowed, watchLinks } from "../shared/watch.ts";

test("Spectator link is off unless the GM turns it on", () => {
  assert.equal(spectatorLinkOn({ settings: {} } as GameDoc), false);
  assert.equal(spectatorLinkOn({ settings: { spectatorLink: true } } as GameDoc), true);
  assert.equal(SWITCHES.find((s) => s.key === "spectatorLink")?.defaultOn, false);
  assert.equal((newGameSettings() as Record<string, unknown>).spectatorLink, false);
});

test("codes are long, unguessable and easy to read; links point at the watch page", () => {
  const a = newWatchCode();
  assert.equal(a.length, WATCH_CODE_LENGTH);
  assert.ok(isWatchCode(a));
  assert.notEqual(a, newWatchCode());
  assert.ok(!/[01ilo]/.test(newWatchCode(() => new Uint8Array(WATCH_CODE_LENGTH).map((_, i) => i * 13))));
  assert.equal(isWatchCode("ABC123"), false);
  assert.equal(isWatchCode(undefined), false);
  assert.deepEqual(watchLinks("https://solp.app", a), { board: `https://solp.app/watch/${a}`, overlay: `https://solp.app/watch/${a}?overlay=1` });
});

test("the host lets a spectator in only with the setting on and the current code", () => {
  const code = newWatchCode();
  assert.equal(watcherAllowed({ setting: true, currentCode: code, watcher: { code, at: 1 } }), true);
  assert.equal(watcherAllowed({ setting: false, currentCode: code, watcher: { code, at: 1 } }), false);
  assert.equal(watcherAllowed({ setting: true, currentCode: newWatchCode(), watcher: { code, at: 1 } }), false, "an old link");
  assert.equal(watcherAllowed({ setting: true, currentCode: undefined, watcher: { code, at: 1 } }), false, "link turned off");
  assert.equal(watcherAllowed({ setting: true, currentCode: code }), false, "never registered");
});
