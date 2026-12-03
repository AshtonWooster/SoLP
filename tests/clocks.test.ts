// Clocks and calendar (shared/clocks.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  advanceCalendar,
  cleanCalendar,
  DAY_MINUTES,
  formatDate,
  formatDateTime,
  formatDuration,
  MAX_CLOCKS,
  newCalendar,
  parseMonths,
  timerLeft,
  timeOfDay,
} from "../shared/clocks.ts";
import { applyAction, newTable, type Actor, type EngineContext } from "../shared/engine.ts";
import { tableForPlayers } from "../shared/secrets.ts";
import { type GameDoc, playersCanSeeCalendar, type TableState } from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const ann: Actor = { uid: "ann", role: "player", displayName: "Ann" };

/** A host whose clock reads whatever the test sets. */
function host(start = 1_000_000) {
  let now = start;
  const ctx = { now: () => now } as EngineContext;
  return {
    ctx,
    at: (t: number) => (now = t),
    act: (table: TableState, action: Parameters<typeof applyAction>[1], who: Actor = gm) => applyAction(table, action, who, ctx),
  };
}

test("players always see the calendar (no longer a setting)", () => {
  assert.equal(playersCanSeeCalendar(undefined), true);
  assert.equal(playersCanSeeCalendar({ settings: {} } as GameDoc), true);
  // A game saved while it was a Game setting reads the same, whichever way it was set.
  assert.equal(playersCanSeeCalendar({ settings: { playersSeeCalendar: false } } as unknown as GameDoc), true);
  assert.equal(playersCanSeeCalendar({ settings: { playersSeeCalendar: true } } as unknown as GameDoc), true);
});

test("a saved table from before clocks has none, and players get none", () => {
  const t = newTable();
  const out = tableForPlayers(t);
  assert.equal(out.clocks, undefined);
  assert.equal(out.timers, undefined);
  assert.equal(out.calendar, undefined);
});

test("clocks: the GM adds, fills and empties one within its parts", () => {
  const h = host();
  const t = newTable();
  h.act(t, { type: "saveClock", clock: { name: "  The Index   finds you ", segments: 6 } });
  const clock = t.clocks![0];
  assert.deepEqual({ name: clock.name, segments: clock.segments, filled: clock.filled, shown: clock.shown }, { name: "The Index finds you", segments: 6, filled: 0, shown: undefined });
  assert.equal(h.act(t, { type: "tickClock", clockId: clock.id, by: 4 }), true);
  assert.equal(t.clocks![0].filled, 4);
  h.act(t, { type: "tickClock", clockId: clock.id, by: 10 });
  assert.equal(t.clocks![0].filled, 6);
  // Already full: nothing changes.
  assert.equal(h.act(t, { type: "tickClock", clockId: clock.id, by: 1 }), false);
  h.act(t, { type: "tickClock", clockId: clock.id, by: -99 });
  assert.equal(t.clocks![0].filled, 0);
  // Fewer parts keeps the fill inside them.
  h.act(t, { type: "saveClock", clock: { id: clock.id, filled: 6 } });
  h.act(t, { type: "saveClock", clock: { id: clock.id, segments: 4 } });
  assert.deepEqual([t.clocks![0].segments, t.clocks![0].filled], [4, 4]);
  // Out-of-range parts are clamped.
  h.act(t, { type: "saveClock", clock: { name: "Huge", segments: 500 } });
  assert.equal(t.clocks![1].segments, 12);
  h.act(t, { type: "removeClock", clockId: clock.id });
  assert.deepEqual(t.clocks!.map((c) => c.name), ["Huge"]);
});

test("clocks: only the GM changes them", () => {
  const h = host();
  const t = newTable();
  assert.throws(() => h.act(t, { type: "saveClock", clock: { name: "Mine" } }, ann), /GM only/);
  h.act(t, { type: "saveClock", clock: { name: "Theirs" } });
  const id = t.clocks![0].id;
  assert.throws(() => h.act(t, { type: "tickClock", clockId: id, by: 1 }, ann), /GM only/);
  assert.throws(() => h.act(t, { type: "removeClock", clockId: id }, ann), /GM only/);
  assert.throws(() => h.act(t, { type: "saveTimer", timer: { name: "x" } }, ann), /GM only/);
  assert.throws(() => h.act(t, { type: "advanceCalendar", minutes: 60 }, ann), /GM only/);
  assert.throws(() => h.act(t, { type: "setCalendar", calendar: { year: 3 } }, ann), /GM only/);
});

test("clocks: a table holds a limited number", () => {
  const h = host();
  const t = newTable();
  for (let i = 0; i < MAX_CLOCKS; i++) h.act(t, { type: "saveClock", clock: { name: `C${i}` } });
  assert.throws(() => h.act(t, { type: "saveClock", clock: { name: "One more" } }), /holds/);
});

test("hidden clocks and timers never reach players or the board", () => {
  const h = host();
  const t = newTable();
  h.act(t, { type: "saveClock", clock: { name: "Secret plot", segments: 8, filled: 3 } });
  h.act(t, { type: "saveClock", clock: { name: "Alarm", segments: 4, shown: true } });
  h.act(t, { type: "saveTimer", timer: { name: "Hidden fuse", durationMs: 60_000 } });
  h.act(t, { type: "saveTimer", timer: { name: "Train leaves", durationMs: 120_000, shown: true } });
  const out = tableForPlayers(t);
  assert.deepEqual(out.clocks!.map((c) => c.name), ["Alarm"]);
  assert.deepEqual(out.timers!.map((x) => x.name), ["Train leaves"]);
  assert.ok(!JSON.stringify(out).includes("Secret plot"));
  assert.ok(!JSON.stringify(out).includes("Hidden fuse"));
  // The GM's own table keeps them all.
  assert.equal(t.clocks!.length, 2);
  assert.equal(t.timers!.length, 2);
  // Hiding a shown one takes it off players' screens.
  h.act(t, { type: "saveClock", clock: { id: t.clocks![1].id, shown: false } });
  assert.equal(tableForPlayers(t).clocks, undefined);
});

test("a shown clock filling up goes in the log; a hidden one doesn't", () => {
  const h = host();
  const t = newTable();
  h.act(t, { type: "saveClock", clock: { name: "Hidden", segments: 4 } });
  h.act(t, { type: "saveClock", clock: { name: "Alarm", segments: 4, shown: true } });
  const [hidden, shown] = t.clocks!;
  const before = t.log.length;
  h.act(t, { type: "tickClock", clockId: hidden.id, by: 4 });
  assert.equal(t.log.length, before);
  h.act(t, { type: "tickClock", clockId: shown.id, by: 3 });
  assert.equal(t.log.length, before);
  h.act(t, { type: "tickClock", clockId: shown.id, by: 1 });
  assert.equal(t.log.at(-1), "⏲ Alarm is full.");
});

test("timers: start, pause, resume, add time and reset by the host's clock", () => {
  const h = host(10_000);
  const t = newTable();
  h.act(t, { type: "saveTimer", timer: { name: "Bomb", durationMs: 5 * 60_000, shown: true } });
  const id = t.timers![0].id;
  assert.equal(timerLeft(t.timers![0], 10_000), 300_000);
  h.act(t, { type: "timerControl", timerId: id, op: "start" });
  assert.equal(t.timers![0].endsAt, 310_000);
  assert.equal(timerLeft(t.timers![0], 70_000), 240_000);
  h.at(70_000);
  h.act(t, { type: "timerControl", timerId: id, op: "pause" });
  assert.equal(t.timers![0].endsAt, undefined);
  // Paused: time doesn't move.
  assert.equal(timerLeft(t.timers![0], 999_999), 240_000);
  h.at(100_000);
  h.act(t, { type: "timerControl", timerId: id, op: "start" });
  assert.equal(t.timers![0].endsAt, 340_000);
  h.act(t, { type: "timerControl", timerId: id, op: "add", ms: 60_000 });
  assert.equal(t.timers![0].endsAt, 400_000);
  h.act(t, { type: "timerControl", timerId: id, op: "add", ms: -10 * 60_000 });
  assert.equal(timerLeft(t.timers![0], 100_000), 0);
  h.act(t, { type: "timerControl", timerId: id, op: "reset" });
  assert.deepEqual([t.timers![0].endsAt, t.timers![0].leftMs], [undefined, 300_000]);
});

test("timers stay in sync after a reconnect: every screen counts to the same end", () => {
  const h = host(50_000);
  const t = newTable();
  h.act(t, { type: "saveTimer", timer: { name: "Train", durationMs: 120_000, shown: true } });
  h.act(t, { type: "timerControl", timerId: t.timers![0].id, op: "start" });
  // A phone whose own clock is 7 seconds fast joins 30s later: it gets the table and the host's time.
  const sent = tableForPlayers(structuredClone(t));
  const hostNow = 80_000;
  const phoneNow = hostNow + 7_000;
  const offset = hostNow - phoneNow;
  // A moment later, by its own clock, it shows what the host would.
  assert.equal(timerLeft(sent.timers![0], phoneNow + 5_000 + offset), timerLeft(t.timers![0], hostNow + 5_000));
  assert.equal(timerLeft(sent.timers![0], hostNow), 90_000);
});

test("a timer that ran out starts again from the top", () => {
  const h = host(0);
  const t = newTable();
  h.act(t, { type: "saveTimer", timer: { name: "Short", durationMs: 10_000 } });
  const id = t.timers![0].id;
  h.act(t, { type: "timerControl", timerId: id, op: "start" });
  h.at(60_000);
  assert.equal(timerLeft(t.timers![0], 60_000), 0);
  h.act(t, { type: "timerControl", timerId: id, op: "start" });
  assert.equal(t.timers![0].endsAt, 70_000);
});

test("formatDuration reads like a clock", () => {
  assert.equal(formatDuration(0), "0:00");
  assert.equal(formatDuration(4_050), "0:05");
  assert.equal(formatDuration(245_000), "4:05");
  assert.equal(formatDuration(3_723_000), "1:02:03");
});

test("calendar: advances across day, month and year boundaries", () => {
  const cal = { ...newCalendar(), year: 3, month: 0, day: 31, minute: 23 * 60 + 30 };
  const a = advanceCalendar(cal, 60);
  assert.deepEqual([a.year, a.month, a.day, a.minute], [3, 1, 1, 30]);
  const b = advanceCalendar({ ...newCalendar(), year: 3, month: 1, day: 28, minute: 0 }, DAY_MINUTES);
  assert.deepEqual([b.month, b.day], [2, 1]);
  const c = advanceCalendar({ ...newCalendar(), year: 3, month: 11, day: 31, minute: 600 }, DAY_MINUTES);
  assert.deepEqual([c.year, c.month, c.day, c.minute], [4, 0, 1, 600]);
  // Back again.
  const d = advanceCalendar(c, -DAY_MINUTES);
  assert.deepEqual([d.year, d.month, d.day], [3, 11, 31]);
  const e = advanceCalendar({ ...newCalendar(), year: 3, month: 0, day: 1, minute: 30 }, -60);
  assert.deepEqual([e.year, e.month, e.day, e.minute], [2, 11, 31, 23 * 60 + 30]);
});

test("calendar: long jumps land on the right day", () => {
  const start = { ...newCalendar(), year: 1, month: 2, day: 14, minute: 0 };
  const yearLater = advanceCalendar(start, 365 * DAY_MINUTES);
  assert.deepEqual([yearLater.year, yearLater.month, yearLater.day], [2, 2, 14]);
  const tenYears = advanceCalendar(start, 3650 * DAY_MINUTES + 20 * DAY_MINUTES);
  assert.deepEqual([tenYears.year, tenYears.month, tenYears.day], [11, 3, 3]);
  const back = advanceCalendar(tenYears, -(3650 * DAY_MINUTES + 20 * DAY_MINUTES));
  assert.deepEqual([back.year, back.month, back.day], [1, 2, 14]);
});

test("calendar: custom months, and a day past a short month's end is pulled in", () => {
  const months = parseMonths("Smoke: 20\nAsh,10\n\nEmber");
  assert.deepEqual(months, [
    { name: "Smoke", days: 20 },
    { name: "Ash", days: 10 },
    { name: "Ember", days: 30 },
  ]);
  const cal = cleanCalendar({ year: 5, month: 1, day: 25, minute: 0, months });
  assert.equal(cal.day, 10);
  const next = advanceCalendar(cal, DAY_MINUTES);
  assert.deepEqual([next.month, next.day], [2, 1]);
  const wrap = advanceCalendar({ ...cal, month: 2, day: 30 }, DAY_MINUTES);
  assert.deepEqual([wrap.year, wrap.month, wrap.day], [6, 0, 1]);
});

test("calendar: bad input is cleaned", () => {
  const c = cleanCalendar({ year: 1e12, month: 99, day: -4, minute: 99999, months: [] });
  assert.equal(c.months.length, 12);
  assert.equal(c.month, 11);
  assert.equal(c.day, 1);
  assert.equal(c.minute, DAY_MINUTES - 1);
  assert.equal(c.year, 99_999);
});

test("calendar: reads as a date and time of day", () => {
  const cal = { ...newCalendar(), year: 3, month: 2, day: 14, minute: 8 * 60 + 30, era: "of the Smoke War" };
  assert.equal(formatDate(cal), "14 March, Year 3 of the Smoke War");
  assert.equal(formatDateTime(cal), "14 March, Year 3 of the Smoke War · 08:30 (Morning)");
  assert.equal(timeOfDay(23 * 60).label, "Night");
  assert.equal(timeOfDay(18 * 60).label, "Evening");
});

test("the calendar reaches players only with the setting on", () => {
  const h = host();
  const t = newTable();
  h.act(t, { type: "setCalendar", calendar: { year: 7 } });
  h.act(t, { type: "advanceCalendar", minutes: 90 });
  assert.equal(t.calendar!.minute, 8 * 60 + 90);
  assert.equal(tableForPlayers(t).calendar, undefined);
  assert.equal(tableForPlayers(t, { calendar: false }).calendar, undefined);
  assert.equal(tableForPlayers(t, { calendar: true }).calendar!.year, 7);
  // Nothing about the calendar went in the shared log.
  assert.ok(!t.log.some((l) => /Year|08:|09:/.test(l)));
});
