// Finding the images a game still uses, for the weekly image cleanup. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { collectStoragePaths, needsFullRead, passDue, storagePaths, SWEEP_GRACE_MS, SWEEP_PASS_EVERY_MS, sweepPlan, unusedFiles } from "../shared/imageRefs.ts";

const url = (path: string) => `https://firebasestorage.googleapis.com/v0/b/solp.appspot.com/o/${encodeURIComponent(path)}?alt=media&token=abc`;

test("download URLs name their file; other links don't", () => {
  assert.deepEqual(storagePaths(url("games/g1/assets/maps/a b.png")), ["games/g1/assets/maps/a b.png"]);
  assert.deepEqual(storagePaths("http://127.0.0.1:9199/v0/b/demo-solp.appspot.com/o/games%2Fg1%2Fx.png?alt=media"), ["games/g1/x.png"]);
  assert.deepEqual(storagePaths("https://example.com/cat.png"), []);
});

test("every URL anywhere in a document counts, however deep", () => {
  const table = {
    map: { background: url("games/g1/assets/maps/bg.png"), items: [{ kind: "image", url: url("games/g1/assets/maps/tree.png") }] },
    tokens: { t1: { portrait: url("games/g2/users/p1/portrait/me.png") } },
    popups: [{ text: "hi", image: url("games/g1/assets/popups/letter.png") }],
    log: ["Ann moved"],
  };
  assert.deepEqual(
    [...collectStoragePaths(table, new Set())].sort(),
    ["games/g1/assets/maps/bg.png", "games/g1/assets/maps/tree.png", "games/g1/assets/popups/letter.png", "games/g2/users/p1/portrait/me.png"],
  );
});

test("only files nothing uses and older than a week are unused", () => {
  const now = 100 * SWEEP_GRACE_MS;
  const old = now - SWEEP_GRACE_MS - 1;
  const files = [
    { name: "used.png", created: old, size: 1 },
    { name: "orphan.png", created: old, size: 2 },
    { name: "just-uploaded.png", created: now - 1000, size: 3 },
    // A session's saved log: sessions keep no link to it, and it stays until the game is deleted.
    { name: "games/g1/sessions/s1/log.json", created: old, size: 4 },
  ];
  assert.deepEqual(unusedFiles(files, new Set(["used.png"]), now).map((f) => f.name), ["orphan.png"]);
});

test("a run deletes what the last run logged and logs what's newly unused", () => {
  const f = (name: string) => ({ name, created: 0, size: 1 });
  const plan = sweepPlan([f("old.png"), f("new.png")], ["old.png", "back-in-use.png"]);
  assert.deepEqual(plan.remove.map((x) => x.name), ["old.png"]);
  assert.deepEqual(plan.flag.map((x) => x.name), ["new.png"]);
  assert.deepEqual(sweepPlan([f("a.png")], []).remove, []);
});

test("a weekly run reads a game in full only when it changed, or when a full pass hasn't read it yet (hosting #4)", () => {
  assert.equal(needsFullRead(undefined, 0, undefined), true); // nothing saved yet
  assert.equal(needsFullRead({ checkedAt: 100 }, 50, undefined), false); // unchanged since its read
  assert.equal(needsFullRead({ checkedAt: 100 }, 150, undefined), true); // changed since
  assert.equal(needsFullRead({ checkedAt: 100 }, 50, 120), true); // the running pass hasn't read it
  assert.equal(needsFullRead({ checkedAt: 130 }, 50, 120), false); // it has
  assert.equal(passDue({}, 0), true); // the very first run is a full pass
  assert.equal(passDue({ lastPassAt: 0 }, SWEEP_PASS_EVERY_MS - 1), false);
  assert.equal(passDue({ lastPassAt: 0 }, SWEEP_PASS_EVERY_MS), true);
  assert.equal(passDue({ passStartedAt: 5, lastPassAt: 0 }, SWEEP_PASS_EVERY_MS * 2), false); // one is running
});
