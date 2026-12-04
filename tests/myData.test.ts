import { test } from "node:test";
import assert from "node:assert/strict";
import { buildMyData, MY_DATA_FORMAT, myDataFileName } from "../shared/myData.ts";

const parts = {
  uid: "u1",
  email: "me@example.com",
  account: { displayName: "Roland" },
  publicProfile: null,
  games: [
    { id: "g1", name: "The Smoke War", role: "gm" as const, items: [], effects: [], messages: [], skipped: [] },
    { id: "g2", name: "Backstreets", role: "player" as const, character: { name: "Roland" }, items: [{ id: "i" }], effects: [], messages: [], skipped: ["effects"] },
  ],
  workshopListings: [],
  workshopRatings: [],
};

test("my data: one file with everything gathered, and what it leaves out in words", () => {
  const now = Date.UTC(2026, 11, 3, 20);
  const file = buildMyData(parts, now);
  assert.equal(file.format, MY_DATA_FORMAT);
  assert.equal(file.exportedAt, "2026-12-03T20:00:00.000Z");
  assert.deepEqual(file.games, parts.games);
  assert.ok(file.about.some((l) => /password/i.test(l)));
  assert.ok(file.about.some((l) => l.includes("The Smoke War") && l.includes("Export and import")), "points GMs at the campaign export");
  assert.ok(!file.about.some((l) => l.includes("Backstreets")));
  assert.equal(myDataFileName(now), "solp-my-data-2026-12-03.json");
  // It survives a round trip as JSON.
  assert.deepEqual(JSON.parse(JSON.stringify(file)), file);
});
