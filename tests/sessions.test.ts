// Sessions between sessions (shared/sessions.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyAction, type Actor } from "../shared/engine.ts";
import { clearLog } from "../shared/clearLog.ts";
import { LOG_KEPT, log, sessionLog, startNewLog } from "../shared/core.ts";
import {
  cleanSession,
  formatWhen,
  fromLocalInput,
  nextSession,
  notAnswered,
  recapDraft,
  reminderText,
  rewardsSince,
  stillNext,
  tally,
  toLocalInput,
  withRsvp,
  type GameSession,
} from "../shared/sessions.ts";
import { playersCanReadRecaps, playersCanSeeSchedule, type GameDoc, type TableState } from "../shared/types.ts";

const H = 3600_000;
// Fri 4 Dec 2026, 19:00 UTC.
const FRI = Date.UTC(2026, 11, 4, 19, 0);

const members = {
  gm: { displayName: "GM", role: "gm" },
  ann: { displayName: "Ann", role: "player" },
  bo: { displayName: "Bo", role: "player" },
  cy: { displayName: "Cy", role: "player" },
};

test("players always see the schedule (no longer a setting)", () => {
  assert.equal(playersCanSeeSchedule(undefined), true);
  assert.equal(playersCanSeeSchedule({ settings: {} } as GameDoc), true);
  // A game saved while it was a Game setting reads the same, whichever way it was set.
  assert.equal(playersCanSeeSchedule({ settings: { playersSeeSchedule: false } } as unknown as GameDoc), true);
  assert.equal(playersCanSeeSchedule({ settings: { playersSeeSchedule: true } } as unknown as GameDoc), true);
});

test("players always read shared recaps (no longer a setting)", () => {
  assert.equal(playersCanReadRecaps(undefined), true);
  assert.equal(playersCanReadRecaps({ settings: {} } as GameDoc), true);
  // A game saved while it was a Game setting reads the same, whichever way it was set.
  assert.equal(playersCanReadRecaps({ settings: { playersReadRecaps: false } } as unknown as GameDoc), true);
  assert.equal(playersCanReadRecaps({ settings: { playersReadRecaps: true } } as unknown as GameDoc), true);
});

test("a session is saved clean: up to ten distinct times, soonest first, answers only to those times", () => {
  const s = cleanSession(
    {
      title: "  Session   5 ",
      options: [
        { id: "b", at: FRI + 24 * H },
        { id: "a", at: FRI },
        { id: "dup", at: FRI },
        { id: "bad id!", at: FRI + H },
        { id: "c", at: FRI + 48 * H },
        { id: "d", at: FRI + 72 * H },
        { id: "e", at: FRI + 96 * H },
      ],
      rsvps: { ann: { a: "yes", b: "sure", gone: "no" }, bo: { x: "yes" } },
      status: "weird",
    },
    5,
  );
  assert.equal(s.title, "Session 5");
  assert.deepEqual(s.options.map((o) => o.id), ["a", "b", "c", "d", "e"]);
  assert.deepEqual(s.rsvps, { ann: { a: "yes" } });
  assert.equal(s.status, "planned");
  assert.equal(s.chosen, undefined, "players are still choosing");
  assert.equal(cleanSession({ options: [{ id: "a", at: FRI }] }, 5).chosen, "a", "a single time is the time");
});

test("times show in each person's own time zone", () => {
  assert.equal(formatWhen(FRI, { timeZone: "UTC" }), "Fri 4 Dec, 7:00 PM");
  assert.equal(formatWhen(FRI, { timeZone: "America/New_York" }), "Fri 4 Dec, 2:00 PM");
  assert.equal(formatWhen(FRI, { timeZone: "Asia/Tokyo" }), "Sat 5 Dec, 4:00 AM");
  assert.equal(formatWhen(FRI, { timeZone: "Australia/Adelaide" }), "Sat 5 Dec, 5:30 AM");
  assert.match(formatWhen(FRI, { timeZone: "Europe/Berlin", zone: true }), /^Fri 4 Dec, 8:00 PM (CET|GMT\+1)$/);
  // The GM's datetime-local input round-trips through their own offset.
  assert.equal(toLocalInput(FRI, 300), "2026-12-04T14:00");
  assert.equal(toLocalInput(FRI, -540), "2026-12-05T04:00");
  assert.equal(fromLocalInput("nope"), undefined);
  assert.equal(typeof fromLocalInput("2026-12-04T14:00"), "number");
});

test("the reminder banner shows only within a day of a session", () => {
  assert.equal(reminderText(FRI, FRI - 25 * H), undefined);
  assert.equal(reminderText(FRI, FRI - 24 * H), "Starts in 24 hours");
  assert.equal(reminderText(FRI, FRI - 3 * H), "Starts in 3 hours");
  assert.equal(reminderText(FRI, FRI - 60_000), "Starts in 1 minute");
  assert.equal(reminderText(FRI, FRI + H), "Happening now");
  assert.equal(reminderText(FRI, FRI + 7 * H), undefined, "gone once the session is long over");
});

test("the next session: the picked time, else the earliest still to come; played and past ones don't count", () => {
  const now = FRI - 48 * H;
  const sessions: Record<string, GameSession> = {
    old: cleanSession({ title: "Old", options: [{ id: "a", at: now - 30 * H }] }, now),
    done: { ...cleanSession({ title: "Done", options: [{ id: "a", at: FRI - 10 * H }] }, now), status: "played" },
    vote: cleanSession({ title: "Vote", options: [{ id: "a", at: FRI }, { id: "b", at: FRI + 24 * H }] }, now),
  };
  assert.deepEqual(nextSession(sessions, now), { id: "vote", title: "Vote", at: FRI, proposed: true, options: 2 });
  sessions.vote.chosen = "b";
  assert.deepEqual(nextSession(sessions, now), { id: "vote", title: "Vote", at: FRI + 24 * H });
  assert.equal(nextSession({}, now), undefined);
  // The front page drops a copy that's long past without anyone rewriting it.
  assert.ok(stillNext({ id: "x", title: "x", at: FRI }, FRI + H));
  assert.equal(stillNext({ id: "x", title: "x", at: FRI }, FRI + 7 * H), undefined);
});

test("players answer each time; the tally names only players still in the game", () => {
  const s = cleanSession({ options: [{ id: "a", at: FRI }, { id: "b", at: FRI + H * 24 }] }, 1);
  s.rsvps.ann = withRsvp(s, "ann", "a", "yes");
  s.rsvps.ann = withRsvp(s, "ann", "b", "maybe");
  s.rsvps.bo = withRsvp(s, "bo", "a", "no");
  s.rsvps.kicked = { a: "yes" };
  assert.deepEqual(tally(s, "a", members), { yes: ["Ann"], maybe: [], no: ["Bo"] });
  assert.deepEqual(tally(s, "b", members), { yes: [], maybe: ["Ann"], no: [] });
  assert.deepEqual(notAnswered(s, members), ["Cy"]);
  s.rsvps.ann = withRsvp(s, "ann", "b", null);
  assert.deepEqual(s.rsvps.ann, { a: "yes" });
  assert.throws(() => withRsvp(s, "ann", "zzz", "yes"), /isn't on offer/);
});

test("the archive captures exactly one session's log lines, beyond the 150 the table keeps", () => {
  const table: TableState = { map: { name: "m", width: 4, height: 4 }, tokens: {}, log: [] };
  for (let i = 1; i <= 200; i++) log(table, `line ${i}`);
  assert.equal(table.log.length, LOG_KEPT, "the saved log stays small");
  const first = sessionLog(table);
  assert.equal(first.length, 200);
  assert.equal(first[0], "line 1");
  assert.equal(first.at(-1), "line 200");
  // Ending the session starts the next one's log afresh.
  assert.equal(startNewLog(table), true);
  assert.deepEqual(table.log, []);
  log(table, "next 1");
  log(table, "next 2");
  assert.deepEqual(sessionLog(table), ["next 1", "next 2"]);
  // Clear log in Game settings drops the older lines too.
  for (let i = 0; i < 160; i++) log(table, `x${i}`);
  clearLog(table);
  assert.deepEqual(sessionLog(table), []);
  assert.equal(startNewLog(table), false);
});

test("lines logged through the engine land in the session's archive", () => {
  const table: TableState = { map: { name: "m", width: 4, height: 4 }, tokens: {}, log: [] };
  const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
  applyAction(table, { type: "tableRoll", lines: ["Weather", "Rain"] }, gm, { now: () => 1, loadout: () => undefined });
  assert.ok(sessionLog(table).length >= 1);
  assert.deepEqual(sessionLog(table), table.log);
});

test("a recap draft lists when, who came and the rewards they got", () => {
  const since = 1000;
  const rewards = rewardsSince(
    [
      { id: "p1", sentAt: 500, title: "Old", deal: { kind: "reward", when: "now", ahn: 10 }, outcomes: { ann: "gained" } },
      { id: "p2", sentAt: 2000, title: "The heist", deal: { kind: "reward", when: "now", ahn: 50 }, outcomes: { ann: "gained", bo: "gained", cy: "missed" } },
      { id: "p3", sentAt: 3000, title: "Toll", deal: { kind: "cost", when: "now", ahn: 5 }, outcomes: { ann: "lost" } },
    ],
    since,
    { ann: "Ann", bo: "Bo", cy: "Cy" },
  );
  assert.deepEqual(rewards, ["Ann, Bo: 50 Ahn (The heist)"]);
  const body = recapDraft({ title: "Session 5", at: FRI, attended: ["Ann", "Bo"], rewards, lines: 212, timeZone: "UTC" });
  assert.match(body, /\*\*Played:\*\* Fri 4 Dec, 7:00 PM UTC/);
  assert.match(body, /\*\*Who came:\*\* Ann, Bo/);
  assert.match(body, /- Ann, Bo: 50 Ahn \(The heist\)/);
  assert.match(body, /212 lines/);
});
