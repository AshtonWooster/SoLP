// Clocks and calendar on screen (shared/clocks.ts): the GM's Clocks menu on the GM screen, and the
// strip of shown clocks, timers and the date on the board and phones.
import { CloudSun, Moon, Sun, Sunrise, Sunset, Swords, Timer as TimerIcon, X, type LucideIcon } from "lucide-react";
import { DifficultyBadge } from "../library/EncounterParts.tsx";
import { useEffect, useState } from "react";
import {
  CLOCK_SEGMENTS,
  DAY_MINUTES,
  formatDate,
  formatDuration,
  formatTime,
  MAX_CLOCKS,
  MAX_MONTH_DAYS,
  MAX_TIMERS,
  newCalendar,
  parseMonths,
  timeOfDay,
  timerLeft,
  timerRunning,
  TRACKER_NAME_MAX,
  type Calendar,
  type Clock,
  type Timer,
} from "../../../shared/clocks.ts";
import type { TableAction, TableState } from "../../../shared/types.ts";
import { NumberInput } from "../Fields.tsx";
import { ConfirmButton } from "../ConfirmButton.tsx";

/** The time now in the host's clock, ticking while `live` (a timer is running). */
export function useHostNow(offset = 0, live = true): number {
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => {
    setNow(Date.now() + offset);
    if (!live) return;
    const t = setInterval(() => setNow(Date.now() + offset), 250);
    return () => clearInterval(t);
  }, [offset, live]);
  return now;
}

/** A clock face: a circle cut into parts, filled clockwise from the top. `onPick(n)`: the GM clicked part n (1-based). */
export function ClockFace({ clock, size = 56, onPick }: { clock: Pick<Clock, "segments" | "filled" | "name">; size?: number; onPick?: (n: number) => void }) {
  const r = 46;
  const parts = Array.from({ length: clock.segments }, (_, i) => {
    const a0 = (i / clock.segments) * 2 * Math.PI - Math.PI / 2;
    const a1 = ((i + 1) / clock.segments) * 2 * Math.PI - Math.PI / 2;
    const p = (a: number) => `${50 + r * Math.cos(a)} ${50 + r * Math.sin(a)}`;
    return `M50 50 L${p(a0)} A${r} ${r} 0 0 1 ${p(a1)} Z`;
  });
  return (
    <svg
      className={"clock-face" + (clock.filled >= clock.segments ? " full" : "")}
      viewBox="0 0 100 100"
      width={size}
      height={size}
      role="img"
      aria-label={`${clock.name}: ${clock.filled} of ${clock.segments}`}
    >
      {parts.map((d, i) => (
        <path
          key={i}
          d={d}
          className={"clock-part" + (i < clock.filled ? " on" : "") + (onPick ? " pick" : "")}
          onClick={onPick ? () => onPick(i + 1 === clock.filled ? i : i + 1) : undefined}
        >
          {onPick && <title>{i + 1 === clock.filled ? `Empty part ${i + 1}` : `Fill to ${i + 1}`}</title>}
        </path>
      ))}
      <circle cx="50" cy="50" r={r} className="clock-rim" />
    </svg>
  );
}

const TOD_ICONS: Record<string, LucideIcon> = { Night: Moon, Dawn: Sunrise, Morning: CloudSun, Afternoon: Sun, Evening: Sunset };
function TimeOfDayIcon({ label }: { label: string }) {
  const Icon = TOD_ICONS[label] ?? Sun;
  return <Icon aria-hidden="true" />;
}

/** The calendar as a line: "🌤 14 March, Year 3 · 08:30". */
export function CalendarLine({ calendar }: { calendar: Calendar }) {
  const tod = timeOfDay(calendar.minute);
  return (
    <span className="calendar-line">
      <TimeOfDayIcon label={tod.label} /> {formatDate(calendar)} · {formatTime(calendar.minute)} <span className="muted">({tod.label})</span>
    </span>
  );
}

/**
 * What the board and phones show of the clocks, timers and calendar: only what the host sent them,
 * which is only what the GM shows (shared/clocks.ts). Nothing at all when there's none.
 */
export function TrackerStrip({ table, offset = 0, className = "" }: { table: TableState; offset?: number; className?: string }) {
  const clocks = table.clocks ?? [];
  const timers = table.timers ?? [];
  const running = timers.some((t) => t.endsAt !== undefined);
  const now = useHostNow(offset, running);
  const difficulty = table.encounter?.difficulty;
  if (!clocks.length && !timers.length && !table.calendar && !difficulty) return null;
  return (
    <section className={"tracker-strip " + className} aria-label="Clocks and calendar">
      {difficulty && (
        <span className="tracker-encounter">
          <Swords aria-hidden="true" /> <DifficultyBadge level={difficulty} guide={false} />
        </span>
      )}
      {table.calendar && <CalendarLine calendar={table.calendar} />}
      {clocks.map((c) => (
        <span key={c.id} className="tracker-clock">
          <ClockFace clock={c} size={34} />
          <span className="tracker-name">{c.name}</span>
          <span className="muted num">
            {c.filled}/{c.segments}
          </span>
        </span>
      ))}
      {timers.map((t) => {
        const left = timerLeft(t, now);
        return (
          <span key={t.id} className={"tracker-timer" + (left === 0 ? " done" : timerRunning(t, now) ? " running" : "")} role="timer">
            <TimerIcon aria-hidden="true" /> <span className="tracker-name">{t.name}</span> <strong className="num">{left === 0 ? "Time's up" : formatDuration(left)}</strong>
          </span>
        );
      })}
    </section>
  );
}

type Act = (action: TableAction) => boolean;

/** The GM screen's Clocks menu: progress clocks, countdown timers and the calendar. */
export function GmClocksMenu({ table, act, calendarShown, settingsHref }: { table: TableState; act: Act; calendarShown: boolean; settingsHref: string }) {
  const clocks = table.clocks ?? [];
  const timers = table.timers ?? [];
  const running = timers.some((t) => t.endsAt !== undefined);
  const now = useHostNow(0, running);
  const [clockName, setClockName] = useState("");
  const [segments, setSegments] = useState<number>(4);
  const [timerName, setTimerName] = useState("");
  const [minutes, setMinutes] = useState(5);

  return (
    <div className="clocks-menu">
      <section className="clocks-section">
        <h3>Progress clocks</h3>
        <p className="muted small">Hidden until you show each one. Click a part to fill the clock up to it.</p>
        <ul className="plain clock-list">
          {clocks.map((c) => (
            <ClockRow key={c.id} clock={c} act={act} />
          ))}
        </ul>
        {clocks.length < MAX_CLOCKS && (
          <form
            className="row wrap clock-new"
            onSubmit={(e) => {
              e.preventDefault();
              if (act({ type: "saveClock", clock: { name: clockName || "Clock", segments, filled: 0 } })) setClockName("");
            }}
          >
            <input aria-label="New clock's name" placeholder="New clock, e.g. The Index finds you" value={clockName} maxLength={TRACKER_NAME_MAX} onChange={(e) => setClockName(e.target.value)} />
            <select aria-label="Parts" value={segments} onChange={(e) => setSegments(Number(e.target.value))}>
              {CLOCK_SEGMENTS.map((n) => (
                <option key={n} value={n}>
                  {n} parts
                </option>
              ))}
            </select>
            <button type="submit">Add clock</button>
          </form>
        )}
      </section>

      <section className="clocks-section">
        <h3>Timers</h3>
        <p className="muted small">Real time, for timed scenes. Shown ones count down on the board and phones.</p>
        <ul className="plain clock-list">
          {timers.map((t) => (
            <TimerRow key={t.id} timer={t} now={now} act={act} />
          ))}
        </ul>
        {timers.length < MAX_TIMERS && (
          <form
            className="row wrap clock-new"
            onSubmit={(e) => {
              e.preventDefault();
              if (act({ type: "saveTimer", timer: { name: timerName || "Timer", durationMs: Math.max(1, minutes) * 60_000 } })) setTimerName("");
            }}
          >
            <input aria-label="New timer's name" placeholder="New timer" value={timerName} maxLength={TRACKER_NAME_MAX} onChange={(e) => setTimerName(e.target.value)} />
            <label className="inline small">
              <NumberInput label="Minutes" value={minutes} min={1} max={24 * 60} onChange={(n) => setMinutes(Math.max(1, Math.min(24 * 60, Math.round(n))))} /> min
            </label>
            <button type="submit">Add timer</button>
          </form>
        )}
      </section>

      <CalendarSection calendar={table.calendar} act={act} shown={calendarShown} settingsHref={settingsHref} />
    </div>
  );
}

function ShowToggle({ shown, onChange, what }: { shown: boolean; onChange: (shown: boolean) => void; what: string }) {
  return (
    <button type="button" className={"chip" + (shown ? " active" : "")} aria-pressed={shown} title={shown ? `Players see this ${what}. Click to hide it.` : `Only you see this ${what}. Click to show players.`} onClick={() => onChange(!shown)}>
      {shown ? "Shown" : "Hidden"}
    </button>
  );
}

function ClockRow({ clock, act }: { clock: Clock; act: Act }) {
  const [name, setName] = useState(clock.name);
  useEffect(() => setName(clock.name), [clock.name]);
  return (
    <li className="clock-row">
      <ClockFace clock={clock} size={52} onPick={(n) => act({ type: "saveClock", clock: { id: clock.id, filled: n } })} />
      <div className="clock-row-main">
        <div className="row">
          <input
            aria-label="Clock name"
            value={name}
            maxLength={TRACKER_NAME_MAX}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => name.trim() && name !== clock.name && act({ type: "saveClock", clock: { id: clock.id, name } })}
          />
          <ConfirmButton className="icon danger" aria-label={`Delete ${clock.name}`} confirmLabel={<X aria-hidden="true" />} onConfirm={() => act({ type: "removeClock", clockId: clock.id })}>
            <X aria-hidden="true" />
          </ConfirmButton>
        </div>
        <div className="row wrap clock-controls">
          <button type="button" aria-label="Empty one part" disabled={clock.filled === 0} onClick={() => act({ type: "tickClock", clockId: clock.id, by: -1 })}>
            −
          </button>
          <span className="num">
            {clock.filled}/{clock.segments}
          </span>
          <button type="button" aria-label="Fill one part" disabled={clock.filled >= clock.segments} onClick={() => act({ type: "tickClock", clockId: clock.id, by: 1 })}>
            +
          </button>
          <select aria-label="Parts" value={clock.segments} onChange={(e) => act({ type: "saveClock", clock: { id: clock.id, segments: Number(e.target.value) } })}>
            {[...new Set([...CLOCK_SEGMENTS, clock.segments])].sort((a, b) => a - b).map((n) => (
              <option key={n} value={n}>
                {n} parts
              </option>
            ))}
          </select>
          <ShowToggle what="clock" shown={!!clock.shown} onChange={(shown) => act({ type: "saveClock", clock: { id: clock.id, shown } })} />
        </div>
      </div>
    </li>
  );
}

function TimerRow({ timer, now, act }: { timer: Timer; now: number; act: Act }) {
  const left = timerLeft(timer, now);
  const running = timerRunning(timer, now);
  const control = (op: "start" | "pause" | "reset" | "add", ms?: number) => act({ type: "timerControl", timerId: timer.id, op, ms });
  return (
    <li className={"timer-row" + (left === 0 ? " done" : running ? " running" : "")}>
      <div className="row timer-head">
        <strong className="grow">{timer.name}</strong>
        <strong className="num timer-left" role="timer">
          {left === 0 ? "Time's up" : formatDuration(left)}
        </strong>
      </div>
      <div className="row wrap clock-controls">
        {running ? (
          <button type="button" onClick={() => control("pause")}>
            Pause
          </button>
        ) : (
          <button type="button" className="go" onClick={() => control("start")}>
            {left === 0 ? "Restart" : left < timer.durationMs ? "Resume" : "Start"}
          </button>
        )}
        <button type="button" onClick={() => control("reset")} disabled={!running && left === timer.durationMs}>
          Reset
        </button>
        <button type="button" aria-label="Add a minute" onClick={() => control("add", 60_000)}>
          +1m
        </button>
        <button type="button" aria-label="Take off a minute" onClick={() => control("add", -60_000)} disabled={left === 0}>
          −1m
        </button>
        <span className="grow" />
        <ShowToggle what="timer" shown={!!timer.shown} onChange={(shown) => act({ type: "saveTimer", timer: { id: timer.id, shown } })} />
        <ConfirmButton className="icon danger" aria-label={`Delete ${timer.name}`} confirmLabel={<X aria-hidden="true" />} onConfirm={() => act({ type: "removeTimer", timerId: timer.id })}>
          <X aria-hidden="true" />
        </ConfirmButton>
      </div>
    </li>
  );
}

const STEPS: { label: string; minutes: number }[] = [
  { label: "+10 min", minutes: 10 },
  { label: "+1 hour", minutes: 60 },
  { label: "+8 hours", minutes: 8 * 60 },
  { label: "+1 day", minutes: DAY_MINUTES },
  { label: "+1 week", minutes: 7 * DAY_MINUTES },
];

function CalendarSection({ calendar, act, shown, settingsHref }: { calendar?: Calendar; act: Act; shown: boolean; settingsHref: string }) {
  const [editing, setEditing] = useState(false);
  if (!calendar) {
    return (
      <section className="clocks-section">
        <h3>Calendar</h3>
        <p className="muted small">Keep the in-world date and time of day, and move it on as the story does.</p>
        <button type="button" onClick={() => act({ type: "setCalendar", calendar: newCalendar() })}>
          Start a calendar
        </button>
      </section>
    );
  }
  return (
    <section className="clocks-section">
      <div className="row-between">
        <h3>Calendar</h3>
        <button type="button" className="link small" onClick={() => setEditing((e) => !e)}>
          {editing ? "Done" : "Set date…"}
        </button>
      </div>
      <p className="calendar-now">
        <CalendarLine calendar={calendar} />
      </p>
      <p className="muted small">
        {shown ? "Players and the board see it." : "Only you see it."}{" "}
        <a href={settingsHref} target="_blank" rel="noreferrer">
          {shown ? "Hide it" : "Show it to players"} in Game settings ↗
        </a>
      </p>
      <div className="row wrap clock-controls">
        {STEPS.map((s) => (
          <button key={s.label} type="button" onClick={() => act({ type: "advanceCalendar", minutes: s.minutes })}>
            {s.label}
          </button>
        ))}
        <button type="button" title="Back one hour" onClick={() => act({ type: "advanceCalendar", minutes: -60 })}>
          −1 hour
        </button>
      </div>
      {editing && <CalendarEditor calendar={calendar} act={act} />}
    </section>
  );
}

function CalendarEditor({ calendar, act }: { calendar: Calendar; act: Act }) {
  const set = (patch: Partial<Calendar>) => act({ type: "setCalendar", calendar: { ...calendar, ...patch } });
  const [months, setMonths] = useState(() => calendar.months.map((m) => `${m.name}: ${m.days}`).join("\n"));
  const [era, setEra] = useState(calendar.era ?? "");
  return (
    <div className="calendar-editor">
      <div className="row wrap">
        <label className="inline small">
          Day <NumberInput label="Day" value={calendar.day} min={1} max={calendar.months[calendar.month]?.days ?? MAX_MONTH_DAYS} onChange={(n) => set({ day: n })} />
        </label>
        <label className="inline small">
          Month
          <select aria-label="Month" value={calendar.month} onChange={(e) => set({ month: Number(e.target.value) })}>
            {calendar.months.map((m, i) => (
              <option key={i} value={i}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <label className="inline small">
          Year <NumberInput label="Year" value={calendar.year} onChange={(n) => set({ year: n })} />
        </label>
        <label className="inline small">
          Time
          <input
            type="time"
            aria-label="Time of day"
            value={formatTime(calendar.minute)}
            onChange={(e) => {
              const [h, m] = e.target.value.split(":").map(Number);
              if (Number.isFinite(h) && Number.isFinite(m)) set({ minute: h * 60 + m });
            }}
          />
        </label>
      </div>
      <label className="small">
        After the year (optional)
        <input value={era} maxLength={TRACKER_NAME_MAX} placeholder="of the Smoke War" onChange={(e) => setEra(e.target.value)} onBlur={() => era !== (calendar.era ?? "") && set({ era })} />
      </label>
      <label className="small">
        Months, one per line as "Name: days"
        <textarea
          rows={6}
          value={months}
          onChange={(e) => setMonths(e.target.value)}
          onBlur={() => {
            const parsed = parseMonths(months);
            if (parsed.length) set({ months: parsed });
          }}
        />
      </label>
    </div>
  );
}
