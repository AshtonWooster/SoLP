// The large-table check (beta plan A11): what the host sends for a big campaign, and how long it takes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PART_CHARS, PartJoiner, splitMessage } from "../shared/chunks.ts";
import { playerView } from "../shared/maps.ts";
import { tableForGm, tableForPlayers } from "../shared/secrets.ts";
import { bigTable } from "./fixtures/bigTable.ts";

const bytes = (s: string) => Buffer.byteLength(s);
const message = (table: unknown) => JSON.stringify({ t: "state", table, online: ["p0", "p1"], now: 1 });

test("large table: each phone's copy stays small and quick to make", (t) => {
  const table = bigTable();
  const start = performance.now();
  for (let p = 0; p < 8; p++) tableForPlayers(playerView(table, `p${p}`), { sound: true });
  const perPhone = (performance.now() - start) / 8;
  const phone = message(tableForPlayers(playerView(table, "p0"), { sound: true }));
  t.diagnostic(`phone message ${(bytes(phone) / 1024).toFixed(1)} KB, ${perPhone.toFixed(1)} ms to make`);
  assert.ok(bytes(phone) < 96 * 1024, "a phone's message is under 96 KB");
  assert.ok(perPhone < 50, "under 50 ms per phone");
});

test("large table: the GM's copy passes the browser's message cap, so it goes in parts and comes back whole", (t) => {
  const gm = message(tableForGm(bigTable()));
  t.diagnostic(`GM message ${(bytes(gm) / 1024).toFixed(1)} KB`);
  assert.ok(bytes(gm) > 256 * 1024, "the fixture is big enough to need parts");
  const parts = splitMessage(gm, 7);
  assert.ok(parts.length > 1);
  for (const p of parts) assert.ok(bytes(p) < 64 * 1024, "every part fits Safari's cap too");
  const join = new PartJoiner();
  const got = parts.map((p) => join.take(p));
  assert.deepEqual(got.slice(0, -1), Array(parts.length - 1).fill(undefined));
  assert.equal(got.at(-1), gm);
});

test("parts: short messages go as they are; a newer message replaces a half-received one", () => {
  assert.deepEqual(splitMessage('{"t":"state"}', 1), ['{"t":"state"}']);
  const join = new PartJoiner();
  assert.equal(join.take('{"t":"ack","id":"a"}'), '{"t":"ack","id":"a"}');
  const a = splitMessage("x".repeat(PART_CHARS * 2 + 5), 1);
  const b = splitMessage("y".repeat(PART_CHARS + 1), 2);
  assert.equal(a.length, 3);
  assert.equal(join.take(a[0]), undefined);
  assert.equal(join.take(b[0]), undefined);
  assert.equal(join.take(b[1]), "y".repeat(PART_CHARS + 1));
  // Unicode is cut by characters and joined back exactly.
  const emoji = "🎲é".repeat(PART_CHARS);
  const back = new PartJoiner();
  let whole: string | undefined;
  for (const p of splitMessage(emoji, 3)) whole = back.take(p);
  assert.equal(whole, emoji);
});
