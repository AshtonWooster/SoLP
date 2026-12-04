// The availability poll and the .ics calendar file (shared/sessions.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { bestOption, cleanSession, icsFileName, MAX_OPTIONS, pollGrid, pollScore, sessionIcs } from "../shared/sessions.ts";

const H = 3600_000;
const FRI = Date.UTC(2026, 11, 11, 1, 0); // Fri 11 Dec 2026, 1:00 UTC
const members = {
  gm: { displayName: "GM", role: "gm" },
  a: { displayName: "Ann", role: "player" },
  b: { displayName: "Bo", role: "player" },
  c: { displayName: "Cy", role: "player" },
};
const opts = Array.from({ length: 12 }, (_, i) => ({ id: `o${i}`, at: FRI + i * 24 * H }));

test("a poll offers up to ten times", () => {
  assert.equal(MAX_OPTIONS, 10);
  assert.equal(cleanSession({ options: opts }, 1).options.length, 10);
});

test("the best time: most Yes and Maybe, then fewest No, then earliest", () => {
  const s = cleanSession({ options: opts.slice(0, 3), rsvps: { a: { o0: "maybe", o1: "yes", o2: "yes" }, b: { o0: "yes", o1: "maybe", o2: "yes" }, c: { o0: "yes", o1: "no", o2: "no" } } }, 1);
  assert.deepEqual(pollScore(s, "o0", members), { score: 5, yes: 2, maybe: 1, no: 0 });
  assert.equal(bestOption(s, members, FRI - H), "o0");
  // A tie on score goes to fewer No answers.
  const t = cleanSession({ options: opts.slice(0, 2), rsvps: { a: { o0: "yes", o1: "yes" }, b: { o0: "no", o1: "maybe" }, c: { o0: "yes", o1: "no" } } }, 1);
  assert.equal(pollScore(t, "o0", members).score, 4);
  assert.equal(pollScore(t, "o1", members).score, 3);
  const u = cleanSession({ options: opts.slice(0, 2), rsvps: { a: { o0: "yes", o1: "yes" }, b: { o0: "maybe", o1: "maybe" } } }, 1);
  assert.equal(bestOption(u, members, FRI - H), "o0", "then the earliest");
  const v = cleanSession({ options: opts.slice(0, 2), rsvps: { a: { o0: "yes", o1: "yes" }, b: { o0: "no", o1: "maybe" }, c: { o0: "maybe" } } }, 1);
  assert.equal(bestOption(v, members, FRI - H), "o1", "same score, fewer No");
  // Past times and former players don't count; nobody answered: no best.
  assert.equal(bestOption(s, members, FRI + 10 * H), "o2");
  assert.equal(bestOption(cleanSession({ options: opts.slice(0, 2) }, 1), members, 0), undefined);
  assert.equal(bestOption(cleanSession({ options: opts.slice(0, 2), rsvps: { a: { o0: "no" } } }, 1), members, 0), undefined, "only No answers");
  assert.equal(bestOption(cleanSession({ options: opts.slice(0, 2), rsvps: { gone: { o1: "yes" } } }, 1), members, 0), undefined);
});

test("the GM's grid: one row per player, in name order", () => {
  const s = cleanSession({ options: opts.slice(0, 2), rsvps: { b: { o1: "yes" }, a: { o0: "no" } } }, 1);
  assert.deepEqual(pollGrid(s, members), [
    { uid: "a", name: "Ann", answers: ["no", undefined] },
    { uid: "b", name: "Bo", answers: [undefined, "yes"] },
    { uid: "c", name: "Cy", answers: [undefined, undefined] },
  ]);
});

test("the .ics file: one event in UTC, escaped and folded", () => {
  const ics = sessionIcs({ sessionId: "s1", gameId: "g1", title: "Session 4; the vault, part 2", gameName: "Seed of Light", at: FRI, url: "https://solp.example/games/g1", now: FRI - 48 * H });
  const lines = ics.split("\r\n");
  assert.equal(lines[0], "BEGIN:VCALENDAR");
  assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
  assert.ok(lines.includes("DTSTART:20261211T010000Z"));
  assert.ok(lines.includes("DTEND:20261211T040000Z"));
  assert.ok(lines.includes("UID:s1.g1@solp"));
  assert.ok(ics.includes("SUMMARY:Seed of Light: Session 4\\; the vault\\, part 2"));
  for (const l of lines) assert.ok(new TextEncoder().encode(l).length <= 75, `folded: ${l}`);
  // Unfolded, the long description is whole again.
  assert.ok(ics.replace(/\r\n /g, "").includes("DESCRIPTION:Join the game: https://solp.example/games/g1"));
  assert.equal(icsFileName("Session 4: the vault!"), "Session-4-the-vault.ics");
  assert.equal(icsFileName("???"), "session.ics");
});
