// Each game's Storage allowance (shared/storageQuota.ts). Run with `npm run test:engine`.
// The rules side is in tests/rules.test.ts, the counting in tests/sweepImagesFn.test.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fitsInGame, GAME_STORAGE_CAP, gameFullMessage, gameOfPath, usageByGame } from "../shared/storageQuota.ts";

test("a file's game comes from its path", () => {
  assert.equal(gameOfPath("games/abc/assets/maps/x.webp"), "abc");
  assert.equal(gameOfPath("games/abc/users/p1/portrait.png"), "abc");
  assert.equal(gameOfPath("games/abc"), undefined);
  assert.equal(gameOfPath("workshopUploads/p1/upload.solp"), undefined);
  assert.equal(gameOfPath("workshop/l1/thumb-1"), undefined);
});

test("bytes add up per game", () => {
  assert.deepEqual(
    usageByGame([
      { name: "games/a/assets/1.png", size: 100 },
      { name: "games/a/users/p/2.png", size: 50 },
      { name: "games/b/library/x.pdf", size: 7 },
      { name: "workshop/l/thumb-1", size: 9999 },
      { name: "games/b/assets/bad", size: Number.NaN },
    ]),
    { a: 150, b: 7 },
  );
});

test("the cap is 500 MB, and an unknown total counts as empty", () => {
  assert.equal(GAME_STORAGE_CAP, 500 * 1024 * 1024);
  assert.equal(fitsInGame(undefined, 10), true);
  assert.equal(fitsInGame(GAME_STORAGE_CAP - 10, 10), true);
  assert.equal(fitsInGame(GAME_STORAGE_CAP - 10, 11), false);
  assert.equal(fitsInGame(Number.NaN, 10), true);
  assert.match(gameFullMessage(GAME_STORAGE_CAP), /500 MB of its 500 MB/);
});

test("storage.rules uses the same cap", () => {
  const rules = readFileSync("storage.rules", "utf8");
  assert.ok(rules.includes(`<= ${GAME_STORAGE_CAP / 1024 / 1024} * 1024 * 1024`));
});
