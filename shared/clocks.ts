// Clocks and calendar: progress clocks, countdown timers and the in-world date, kept on the table
// the GM's tab hosts. Changing one is a host action sent over WebRTC like a move, so none of it
// costs a database write per click; the table's autosave keeps them between sessions.
//
// Progress clock: a named circle in 4, 6 or 8 parts ("The Index finds you") that the GM fills.
// Countdown timer: real time, for timed scenes. A running timer stores when it ends in the host's
// clock; every state message carries the host's time, so each screen counts down from the same end
// even after reconnecting, whatever its own clock says.
// Calendar: the in-world date and time of day, which the GM advances.
//
// Clocks and timers are hidden until the GM shows each one. The calendar reaches players only while
// "Show the calendar to players" is on in Game settings. Hidden ones never leave the GM's tab
// (`trackersForPlayers`, called from shared/secrets.ts).
import { ActionError, log } from "./core.ts";
import { newId } from "./id.ts";
import type { TableState } from "./types.ts";

export interface Clock {
  id: string;
  name: string;
  /** How many parts the circle is split into. */
  segments: number;
  /** How many parts are filled, 0 to segments. */
  filled: number;
  /** Players and the board see it. */
  shown?: boolean;
}

export interface Timer {
  id: string;
  name: string;
  /** What it counts down from, in ms. */
  durationMs: number;
  /** Running: when it reaches zero, in the host's clock (ms since 1970). */
  endsAt?: number;
  /** Paused or not started: the time left, in ms. */
  leftMs: number;
  /** Players and the board see it. */
  shown?: boolean;
}

export interface CalendarMonth {
  name: string;
  days: number;
}

/** The in-world date and time of day. */
export interface Calendar {
  year: number;
  /** Index into `months`. */
  month: number;
  /** 1 to that month's days. */
  day: number;
  /** Minutes since midnight, 0 to 1439. */
  minute: number;
  months: CalendarMonth[];
  /** Shown after the year ("Year 3 of the Smoke War"); optional. */
  era?: string;
}

export const CLOCK_SEGMENTS = [4, 6, 8] as const;
export const MIN_SEGMENTS = 2;
export const MAX_SEGMENTS = 12;
export const MAX_CLOCKS = 20;
export const MAX_TIMERS = 10;
export const TRACKER_NAME_MAX = 60;
/** Longest timer: a day. */
export const MAX_TIMER_MS = 24 * 60 * 60 * 1000;
export const MAX_MONTHS = 24;
export const MAX_MONTH_DAYS = 100;
export const MAX_YEAR = 99_999;
/** Most the GM can move the calendar in one go: 100 years. */
export const MAX_ADVANCE_MINUTES = 100 * 366 * 24 * 60;
export const DAY_MINUTES = 24 * 60;

export const DEFAULT_MONTHS: CalendarMonth[] = [
  { name: "January", days: 31 },
  { name: "February", days: 28 },
  { name: "March", days: 31 },
  { name: "April", days: 30 },
  { name: "May", days: 31 },
  { name: "June", days: 30 },
  { name: "July", days: 31 },
  { name: "August", days: 31 },
  { name: "September", days: 30 },
  { name: "October", days: 31 },
  { name: "November", days: 30 },
  { name: "December", days: 31 },
];

export function newCalendar(): Calendar {
  return { year: 1, month: 0, day: 1, minute: 8 * 60, months: DEFAULT_MONTHS.map((m) => ({ ...m })) };
}

const whole = (n: unknown, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(Number(n) || 0)));
const name = (v: unknown, fallback: string) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, TRACKER_NAME_MAX) || fallback;

// ---- Clocks ----

export function cleanClock(raw: Partial<Clock>, fallback?: Clock): Clock {
  const segments = whole(raw.segments ?? fallback?.segments ?? 4, MIN_SEGMENTS, MAX_SEGMENTS);
  return {
    id: fallback?.id ?? newId(),
    name: name(raw.name ?? fallback?.name, "Clock"),
    segments,
    filled: whole(raw.filled ?? fallback?.filled ?? 0, 0, segments),
    ...((raw.shown ?? fallback?.shown) === true ? { shown: true } : {}),
  };
}

/** Adds a clock (no id, or one not on the table) or changes one. */
export function saveClock(table: TableState, raw: Partial<Clock>): Clock {
  const clocks = (table.clocks ??= []);
  const at = raw.id ? clocks.findIndex((c) => c.id === raw.id) : -1;
  if (at < 0 && clocks.length >= MAX_CLOCKS) throw new ActionError(`A table holds ${MAX_CLOCKS} clocks.`);
  const before = at >= 0 ? clocks[at] : undefined;
  const clock = cleanClock(raw, before);
  if (at >= 0) clocks[at] = clock;
  else clocks.push(clock);
  announceFull(table, before, clock);
  return clock;
}

/** Fills (or empties, with a negative `by`) parts of a clock. Returns false if it was already at the end. */
export function tickClock(table: TableState, clockId: string, by: number): boolean {
  const clock = table.clocks?.find((c) => c.id === clockId);
  if (!clock) throw new ActionError("That clock is gone.");
  const filled = whole(clock.filled + Math.round(Number(by) || 0), 0, clock.segments);
  if (filled === clock.filled) return false;
  const before = { ...clock };
  clock.filled = filled;
  announceFull(table, before, clock);
  return true;
}

export function removeClock(table: TableState, clockId: string): boolean {
  const before = table.clocks?.length ?? 0;
  table.clocks = (table.clocks ?? []).filter((c) => c.id !== clockId);
  return table.clocks.length !== before;
}

/** A shown clock filling up goes in the log, so everyone at the table notices. */
function announceFull(table: TableState, before: Clock | undefined, after: Clock) {
  if (after.shown && after.filled === after.segments && !(before && before.filled === before.segments && before.shown)) {
    log(table, `⏲ ${after.name} is full.`);
  }
}

// ---- Timers ----

/** Time left on a timer at `now` (the host's clock), in ms. */
export function timerLeft(t: Timer, now: number): number {
  return t.endsAt !== undefined ? Math.max(0, t.endsAt - now) : Math.max(0, t.leftMs);
}

export function timerRunning(t: Timer, now: number): boolean {
  return t.endsAt !== undefined && t.endsAt > now;
}

export function saveTimer(table: TableState, raw: { id?: string; name?: string; durationMs?: number; shown?: boolean }, now: number): Timer {
  const timers = (table.timers ??= []);
  const at = raw.id ? timers.findIndex((t) => t.id === raw.id) : -1;
  if (at < 0 && timers.length >= MAX_TIMERS) throw new ActionError(`A table holds ${MAX_TIMERS} timers.`);
  const before = at >= 0 ? timers[at] : undefined;
  const durationMs = whole(raw.durationMs ?? before?.durationMs ?? 5 * 60_000, 1000, MAX_TIMER_MS);
  const timer: Timer = {
    id: before?.id ?? newId(),
    name: name(raw.name ?? before?.name, "Timer"),
    durationMs,
    // A new length resets a timer that isn't running.
    leftMs: before && durationMs === before.durationMs ? before.leftMs : durationMs,
    ...((raw.shown ?? before?.shown) === true ? { shown: true } : {}),
  };
  if (before?.endsAt !== undefined && timerRunning(before, now)) timer.endsAt = before.endsAt;
  if (at >= 0) timers[at] = timer;
  else timers.push(timer);
  return timer;
}

export type TimerOp = "start" | "pause" | "reset" | "add";

/** Starts, pauses, resets, or adds time (`ms`, may be negative) to a timer. */
export function timerControl(table: TableState, timerId: string, op: TimerOp, now: number, ms = 0): boolean {
  const t = table.timers?.find((x) => x.id === timerId);
  if (!t) throw new ActionError("That timer is gone.");
  const left = timerLeft(t, now);
  switch (op) {
    case "start":
      if (timerRunning(t, now)) return false;
      // A timer that ran out starts again from the top.
      t.leftMs = left > 0 ? left : t.durationMs;
      t.endsAt = now + t.leftMs;
      return true;
    case "pause":
      if (t.endsAt === undefined) return false;
      t.leftMs = left;
      delete t.endsAt;
      return true;
    case "reset":
      t.leftMs = t.durationMs;
      delete t.endsAt;
      return true;
    case "add": {
      const next = whole(left + Math.round(Number(ms) || 0), 0, MAX_TIMER_MS);
      t.leftMs = next;
      if (t.endsAt !== undefined) t.endsAt = now + next;
      return true;
    }
    default:
      throw new ActionError("Unknown timer control.");
  }
}

export function removeTimer(table: TableState, timerId: string): boolean {
  const before = table.timers?.length ?? 0;
  table.timers = (table.timers ?? []).filter((t) => t.id !== timerId);
  return table.timers.length !== before;
}

/** "4:05", or "1:02:03" past an hour. */
export function formatDuration(ms: number): string {
  const s = Math.ceil(Math.max(0, ms) / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

// ---- Calendar ----

export function cleanCalendar(raw: Partial<Calendar> | undefined, fallback: Calendar = newCalendar()): Calendar {
  const r = raw ?? {};
  const monthsRaw = Array.isArray(r.months) ? r.months : fallback.months;
  const months = monthsRaw.slice(0, MAX_MONTHS).map((m, i) => ({ name: name(m?.name, `Month ${i + 1}`), days: whole(m?.days, 1, MAX_MONTH_DAYS) }));
  if (!months.length) months.push(...DEFAULT_MONTHS.map((m) => ({ ...m })));
  const month = whole(r.month ?? fallback.month, 0, months.length - 1);
  const era = String(r.era ?? fallback.era ?? "").replace(/\s+/g, " ").trim().slice(0, TRACKER_NAME_MAX);
  return {
    year: whole(r.year ?? fallback.year, -MAX_YEAR, MAX_YEAR),
    month,
    day: whole(r.day ?? fallback.day, 1, months[month].days),
    minute: whole(r.minute ?? fallback.minute, 0, DAY_MINUTES - 1),
    months,
    ...(era ? { era } : {}),
  };
}

/** The calendar moved by `minutes` (negative goes back), across days, months and years. */
export function advanceCalendar(cal: Calendar, minutes: number): Calendar {
  const out = cleanCalendar(cal);
  const total = out.minute + whole(minutes, -MAX_ADVANCE_MINUTES, MAX_ADVANCE_MINUTES);
  const days = Math.floor(total / DAY_MINUTES);
  out.minute = total - days * DAY_MINUTES;
  // Whole years first, so a jump of decades doesn't walk every month.
  const yearDays = out.months.reduce((n, m) => n + m.days, 0);
  // Days from the 1st of this month.
  let dayIndex = out.day - 1 + days;
  out.day = 1;
  if (Math.abs(dayIndex) >= yearDays) {
    const years = Math.trunc(dayIndex / yearDays);
    out.year += years;
    dayIndex -= years * yearDays;
  }
  while (dayIndex >= out.months[out.month].days) {
    dayIndex -= out.months[out.month].days;
    out.month++;
    if (out.month >= out.months.length) {
      out.month = 0;
      out.year++;
    }
  }
  while (dayIndex < 0) {
    out.month--;
    if (out.month < 0) {
      out.month = out.months.length - 1;
      out.year--;
    }
    dayIndex += out.months[out.month].days;
  }
  out.day = dayIndex + 1;
  out.year = whole(out.year, -MAX_YEAR, MAX_YEAR);
  return out;
}

export const TIMES_OF_DAY: { from: number; label: string; icon: string }[] = [
  { from: 0, label: "Night", icon: "🌙" },
  { from: 5 * 60, label: "Dawn", icon: "🌅" },
  { from: 7 * 60, label: "Morning", icon: "🌤" },
  { from: 12 * 60, label: "Afternoon", icon: "☀" },
  { from: 17 * 60, label: "Evening", icon: "🌆" },
  { from: 21 * 60, label: "Night", icon: "🌙" },
];

export function timeOfDay(minute: number): { label: string; icon: string } {
  const m = whole(minute, 0, DAY_MINUTES - 1);
  return [...TIMES_OF_DAY].reverse().find((t) => m >= t.from)!;
}

/** "08:30" */
export function formatTime(minute: number): string {
  const m = whole(minute, 0, DAY_MINUTES - 1);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** "14 March, Year 3" (with the era if there is one). */
export function formatDate(cal: Calendar): string {
  const c = cleanCalendar(cal);
  return `${c.day} ${c.months[c.month].name}, Year ${c.year}${c.era ? ` ${c.era}` : ""}`;
}

/** "14 March, Year 3 · 08:30 (Morning)", for documents and the log. */
export function formatDateTime(cal: Calendar): string {
  return `${formatDate(cal)} · ${formatTime(cal.minute)} (${timeOfDay(cal.minute).label})`;
}

export function setCalendar(table: TableState, raw: Partial<Calendar>): boolean {
  const next = cleanCalendar(raw, table.calendar ?? newCalendar());
  if (JSON.stringify(next) === JSON.stringify(table.calendar)) return false;
  table.calendar = next;
  return true;
}

export function moveCalendar(table: TableState, minutes: number): boolean {
  if (!Math.round(Number(minutes) || 0)) return false;
  table.calendar = advanceCalendar(table.calendar ?? newCalendar(), minutes);
  return true;
}

/** "January: 31" lines into months; lines without a number of days get 30. */
export function parseMonths(text: string): CalendarMonth[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const m = l.match(/^(.*?)[\s:,-]+(\d{1,3})$/);
      return m ? { name: m[1].trim() || "Month", days: Number(m[2]) } : { name: l, days: 30 };
    });
}

// ---- What players get ----

/**
 * Takes out what players mustn't see: clocks and timers the GM hasn't shown, and the calendar
 * unless "Show the calendar to players" is on. Changes `table` in place (it's already a copy).
 */
export function trackersForPlayers(table: TableState, showCalendar: boolean): void {
  if (table.clocks) {
    const shown = table.clocks.filter((c) => c.shown);
    if (shown.length) table.clocks = shown;
    else delete table.clocks;
  }
  if (table.timers) {
    const shown = table.timers.filter((t) => t.shown);
    if (shown.length) table.timers = shown;
    else delete table.timers;
  }
  if (!showCalendar) delete table.calendar;
}
