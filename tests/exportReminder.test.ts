import { test } from "node:test";
import assert from "node:assert/strict";
import { coversEverything, everyPick, markExported, marksOf, needsExport, reminderText, snooze } from "../shared/exportReminder.ts";
import type { GameAssets } from "../shared/packages.ts";

const DAY = 86_400_000;
const now = 100 * DAY;

test("export reminder: waits out a new game's first week, then asks until there's a recent copy", () => {
  assert.equal(needsExport(undefined, now - 3 * DAY, now), false);
  assert.equal(needsExport(undefined, now - 8 * DAY, now), true);
  assert.equal(needsExport({ exportedAt: now - 10 * DAY }, 0, now), false);
  assert.equal(needsExport({ exportedAt: now - 30 * DAY }, 0, now), true);
  assert.match(reminderText(undefined, now), /haven't saved/);
  assert.match(reminderText({ exportedAt: now - 45 * DAY }, now), /45 days old/);
});

test("export reminder: Not now quiets it for two weeks, and an export clears the snooze", () => {
  const snoozed = snooze({}, "g", now);
  assert.equal(needsExport(snoozed.g, 0, now + 13 * DAY), false);
  assert.equal(needsExport(snoozed.g, 0, now + 14 * DAY), true);
  const done = markExported(snoozed, "g", now);
  assert.deepEqual(done.g, { exportedAt: now });
  assert.deepEqual(marksOf({ g: { exportedAt: "soon", snoozedUntil: 5 }, h: null, i: [] }), { g: { snoozedUntil: 5 }, i: {} });
  assert.deepEqual(marksOf("junk"), {});
});

test("export reminder: only a full export counts, and folders aren't picks", () => {
  const assets = { maps: { m1: {}, m2: {} }, library: { f: { kind: "folder" }, e: { kind: "entry" } } } as unknown as GameAssets;
  const all = everyPick(assets);
  assert.deepEqual(all.map((p) => `${p.kind}:${p.id}`).sort(), ["library:e", "maps:m1", "maps:m2"]);
  assert.equal(coversEverything(assets, all), true);
  assert.equal(coversEverything(assets, all.slice(1)), false);
  assert.equal(coversEverything({} as GameAssets, []), false);
});
