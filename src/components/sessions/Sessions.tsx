// Sessions between sessions (shared/sessions.ts): planning the next one and answering it on the game
// page, the next session on the front page, and ending one from the GM screen.
import { discordOn } from "../../../shared/discord.ts";
import { postToDiscord } from "../../discord.ts";
import { CalendarPlus, X } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { collection, deleteDoc, deleteField, doc, limit, onSnapshot, orderBy, query, setDoc, updateDoc, where } from "firebase/firestore";
import { getBytes, ref } from "firebase/storage";
import { uploadFile } from "../../verify.ts";
import { newId } from "../../../shared/id.ts";
import { newEntry, type LibraryEntry } from "../../../shared/library.ts";
import {
  bestOption,
  cleanSession,
  icsFileName,
  pollGrid,
  sessionIcs,
  formatWhen,
  fromLocalInput,
  MAX_OPTIONS,
  nextSession,
  notAnswered,
  recapDraft,
  recapName,
  reminderText,
  rewardsSince,
  RSVPS,
  sameNext,
  sessionLogPath,
  SESSIONS_SHOWN,
  sessionTime,
  stillNext,
  tally,
  toLocalInput,
  upcomingSessions,
  withRsvp,
  type ArchivedLog,
  type GameSession,
  type NextSession,
  type Rsvp,
} from "../../../shared/sessions.ts";
import { type GameDoc, type GmPopup } from "../../../shared/types.ts";
import { auth, db, friendlyError, storage } from "../../firebase.ts";
import { ConfirmButton } from "../ConfirmButton.tsx";
import { Markdown } from "../library/Markdown.tsx";
import { Overlay } from "../player/Overlay.tsx";
import { InlineLoader } from "../feedback/Loader.tsx";

type Sessions = Record<string, GameSession>;

const sessionsCol = (gameId: string) => collection(db, "games", gameId, "sessions");
const sessionRef = (gameId: string, id: string) => doc(db, "games", gameId, "sessions", id);
const scheduleRef = (gameId: string) => doc(db, "games", gameId, "gm", "schedule");

/** The game's latest sessions, newest first (a few, to keep reads down). Pass on=false to skip. */
export function useSessions(gameId: string, on: boolean): Sessions | undefined {
  const [docs, setDocs] = useState<Sessions | undefined>(undefined);
  useEffect(() => {
    if (!on || !gameId) return setDocs(undefined);
    return onSnapshot(
      query(sessionsCol(gameId), orderBy("createdAt", "desc"), limit(SESSIONS_SHOWN)),
      (snap) => setDocs(Object.fromEntries(snap.docs.map((d) => [d.id, cleanSession(d.data(), (d.data() as GameSession).updatedAt)]))),
      () => setDocs({}),
    );
  }, [gameId, on]);
  return docs;
}

/** Recaps the GM shared with everyone, for a player while "Players can read session recaps" is on. */
function useSharedRecaps(gameId: string, on: boolean): [string, LibraryEntry][] | undefined {
  const [list, setList] = useState<[string, LibraryEntry][] | undefined>(undefined);
  useEffect(() => {
    if (!on) return setList(undefined);
    return onSnapshot(
      query(collection(db, "games", gameId, "library"), where("recap", "==", true), where("visibility", "==", "all")),
      (snap) => setList(snap.docs.map((d) => [d.id, d.data() as LibraryEntry] as [string, LibraryEntry]).sort(([, a], [, b]) => b.createdAt - a.createdAt)),
      () => setList([]),
    );
  }, [gameId, on]);
  return list;
}

/** The current minute, so reminders and "next" follow the clock while a page is open. */
export function useNow(stepMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), stepMs);
    return () => clearInterval(t);
  }, [stepMs]);
  return now;
}

/**
 * Keeps the front page's copy of the next session current: on the game doc, where everyone in the
 * game reads it, and in gm/schedule for the GM. Writes only what changed. A game that hid its
 * schedule before it was always shown has none on the game doc: the GM's next visit puts it there.
 */
export async function saveNextSession(gameId: string, game: GameDoc, sessions: Sessions, gmCopy: NextSession | null | undefined, now = Date.now()) {
  const next = nextSession(sessions, now);
  const writes: Promise<unknown>[] = [];
  if (!sameNext(gmCopy, next)) writes.push(setDoc(scheduleRef(gameId), next ? { nextSession: next } : {}));
  if (!sameNext(game.nextSession, next)) writes.push(updateDoc(doc(db, "games", gameId), { nextSession: next ?? deleteField() }));
  await Promise.all(writes);
}

/** The GM's copy of the next session, for their front page while players can't see the schedule. */
export function useGmSchedule(gameId: string, on: boolean): { data?: NextSession | null; loaded: boolean } {
  const [state, setState] = useState<{ data?: NextSession | null; loaded: boolean }>({ loaded: false });
  useEffect(() => {
    if (!on) return setState({ loaded: false });
    return onSnapshot(
      scheduleRef(gameId),
      (snap) => setState({ data: (snap.data()?.nextSession as NextSession | undefined) ?? null, loaded: true }),
      () => setState({ data: null, loaded: true }),
    );
  }, [gameId, on]);
  return state;
}

/** "Next: Fri 4 Dec, 7:00 PM · Session 5", in the viewer's time zone, with the reminder on the day. */
export function NextSessionLine({ next, now }: { next: NextSession | undefined; now: number }) {
  const n = stillNext(next, now);
  if (!n) return null;
  const reminder = reminderText(n.at, now);
  return (
    <span className="next-session">
      <span className="next-session-when">
        {n.proposed ? "Proposed: " : "Next: "}
        <strong>{formatWhen(n.at)}</strong>
        {n.proposed && n.options ? ` (+${n.options - 1} more time${n.options === 2 ? "" : "s"})` : ""} · {n.title}
      </span>
      {reminder && !n.proposed && <span className="session-reminder">{reminder}</span>}
    </span>
  );
}

// ---- The game page ----

/** Downloads a session as an .ics file, made here in the browser: nothing is stored. */
function downloadIcs(gameId: string, sessionId: string, s: GameSession, gameName: string) {
  const at = sessionTime(s);
  if (at === undefined) return;
  const text = sessionIcs({ sessionId, gameId, title: s.title, gameName, at, url: `${location.origin}/games/${gameId}`, now: Date.now() });
  const url = URL.createObjectURL(new Blob([text], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = icsFileName(s.title);
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const GRID_MARK: Record<Rsvp, string> = { yes: "✓", maybe: "?", no: "✕" };

/** The GM's view of a poll: who can make each time, with the best time marked. */
function PollGrid({ s, members, best, onPick }: { s: GameSession; members: GameDoc["members"]; best?: string; onPick: (optionId: string) => void }) {
  const rows = pollGrid(s, members);
  const day = (at: number) => new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short" }).format(at);
  const time = (at: number) => new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(at);
  return (
    <div className="poll-grid-wrap">
      <table className="poll-grid">
        <caption className="sr-only">Who can make each time</caption>
        <thead>
          <tr>
            <th scope="col">Player</th>
            {s.options.map((o) => (
              <th key={o.id} scope="col" className={o.id === best ? "best" : undefined}>
                <span className="poll-day">{day(o.at)}</span>
                <span className="poll-time muted small">{time(o.at)}</span>
                {o.id === best && <span className="chip static ok">Best</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.uid}>
              <th scope="row">{row.name}</th>
              {row.answers.map((a, i) => (
                <td key={s.options[i].id} className={(a ? `poll-${a}` : "poll-none") + (s.options[i].id === best ? " best" : "")} aria-label={a ?? "no answer"}>
                  {a ? GRID_MARK[a] : "·"}
                </td>
              ))}
            </tr>
          ))}
          {!rows.length && (
            <tr>
              <td colSpan={s.options.length + 1} className="muted small">
                No players yet.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {best && (
        <button type="button" className="small go" onClick={() => onPick(best)}>
          Pick the best: {formatWhen(s.options.find((o) => o.id === best)!.at)}
        </button>
      )}
    </div>
  );
}

const zone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return "";
  }
};

/** Planning sessions (GM), answering them (players), and played sessions with their recaps. */
export function SessionsPanel({ gameId, game, uid, isGm }: { gameId: string; game: GameDoc; uid: string; isGm: boolean }) {
  // The schedule and shared recaps reach players in every game now (they were Game settings).
  const sharedRecaps = useSharedRecaps(gameId, !isGm);
  const sessions = useSessions(gameId, true);
  const gmCopy = useGmSchedule(gameId, isGm);
  const now = useNow();
  const [planning, setPlanning] = useState(false);
  const [error, setError] = useState("");
  const [reading, setReading] = useState<[string, LibraryEntry] | null>(null);
  const [log, setLog] = useState<{ title: string; path: string } | null>(null);

  // The GM's page keeps the front page's next session current (a passed session gives way to the next).
  useEffect(() => {
    if (!isGm || !sessions || !gmCopy.loaded) return;
    saveNextSession(gameId, game, sessions, gmCopy.data, now).catch(() => {});
  }, [isGm, sessions, gmCopy.loaded, gmCopy.data, game, gameId, now]);

  const upcoming = sessions ? upcomingSessions(sessions, now) : [];
  const played = sessions
    ? Object.entries(sessions)
        .filter(([, s]) => s.status === "played")
        .sort(([, a], [, b]) => (b.endedAt ?? 0) - (a.endedAt ?? 0))
    : [];
  const next = upcoming[0];
  const reminder = next && next[1].chosen ? reminderText(sessionTime(next[1])!, now) : undefined;
  const names = Object.fromEntries(Object.entries(game.members).map(([u, m]) => [u, m.displayName]));

  const answer = async (id: string, s: GameSession, optionId: string, a: Rsvp) => {
    setError("");
    try {
      const mine = withRsvp(s, uid, optionId, s.rsvps[uid]?.[optionId] === a ? null : a);
      await updateDoc(sessionRef(gameId, id), { [`rsvps.${uid}`]: mine });
    } catch (err) {
      setError(friendlyError(err));
    }
  };
  const pick = async (id: string, optionId: string | null) => {
    setError("");
    try {
      await updateDoc(sessionRef(gameId, id), { chosen: optionId ?? deleteField(), updatedAt: Date.now() });
    } catch (err) {
      setError(friendlyError(err));
    }
  };
  const remove = async (id: string) => {
    setError("");
    try {
      await deleteDoc(sessionRef(gameId, id));
    } catch (err) {
      setError(friendlyError(err));
    }
  };

  return (
    <section className="panel sessions-panel" id="sessions" aria-label="Sessions">
      <div className="row-between">
        <h2>Sessions</h2>
        {isGm && !planning && (
          <button type="button" onClick={() => setPlanning(true)}>
            Plan a session
          </button>
        )}
      </div>
      {reminder && next && (
        <p className="session-banner" role="status">
          <strong>{next[1].title}</strong> · {reminder.toLowerCase().startsWith("happening") ? "Happening now" : reminder}, {formatWhen(sessionTime(next[1])!)}
        </p>
      )}
      {planning && <PlanForm gameId={gameId} game={game} count={nextNumber(sessions)} onDone={() => setPlanning(false)} />}
      {sessions === undefined && <InlineLoader />}
      {sessions && !upcoming.length && !planning && <p className="muted">{isGm ? "Nothing planned. Propose a time, or a few for players to choose from." : "No session planned yet."}</p>}
      <ul className="plain session-list">
        {upcoming.map(([id, s]) => (
          <li key={id} className="session-card">
            <div className="row-between">
              <strong>{s.title}</strong>
              {isGm && (
                <ConfirmButton className="icon danger" confirmLabel="Delete?" aria-label={`Delete ${s.title}`} onConfirm={() => remove(id)}>
                  <X aria-hidden="true" />
                </ConfirmButton>
              )}
            </div>
            {!s.chosen && s.options.length > 1 && <p className="muted small">{isGm ? "Players are choosing. Pick a time when you're ready." : "Your GM offered a few times. Answer each one."}</p>}
            {isGm && !s.chosen && s.options.length > 1 && <PollGrid s={s} members={game.members} best={bestOption(s, game.members, now)} onPick={(o) => pick(id, o)} />}
            <ul className="plain session-options">
              {s.options
                .filter((o) => !s.chosen || o.id === s.chosen)
                .map((o) => {
                  const t = tally(s, o.id, game.members);
                  const mine = s.rsvps[uid]?.[o.id];
                  return (
                    <li key={o.id} className="session-option">
                      <span className="session-when">
                        {formatWhen(o.at)}
                        {s.chosen && s.options.length > 1 && <span className="chip static ok">Picked</span>}
                      </span>
                      <span className="muted small session-tally">
                        {t.yes.length} yes · {t.maybe.length} maybe · {t.no.length} no
                        {isGm && (t.yes.length + t.maybe.length + t.no.length > 0) && (
                          <> ({[...t.yes.map((n) => `${n} ✓`), ...t.maybe.map((n) => `${n} ?`), ...t.no.map((n) => `${n} ✕`)].join(", ")})</>
                        )}
                      </span>
                      {!isGm && (
                        <span className="rsvp" role="group" aria-label={`Can you make ${formatWhen(o.at)}?`}>
                          {RSVPS.map((r) => (
                            <button key={r.key} type="button" className={`rsvp-${r.key}${mine === r.key ? " on" : ""}`} aria-pressed={mine === r.key} onClick={() => answer(id, s, o.id, r.key)}>
                              {r.label}
                            </button>
                          ))}
                        </span>
                      )}
                      {isGm && s.options.length > 1 && (
                        <button type="button" className="small" onClick={() => pick(id, s.chosen ? null : o.id)}>
                          {s.chosen ? "Reopen the vote" : "Pick this time"}
                        </button>
                      )}
                    </li>
                  );
                })}
            </ul>
            {isGm && notAnswered(s, game.members).length > 0 && <p className="muted small">Not answered yet: {notAnswered(s, game.members).join(", ")}</p>}
            {s.chosen && (
              <div className="row wrap">
                <button type="button" className="small" onClick={() => downloadIcs(gameId, id, s, game.name)}>
                  <CalendarPlus aria-hidden="true" /> Add to calendar
                </button>
                {/* Game starting (shared/discord.ts): the GM says so in the game's Discord channel. */}
                {isGm && id === next?.[0] && discordOn(game, "start") && (
                  <ConfirmButton className="small" confirmLabel="Post it?" confirmHint="Says the game starts now, in your Discord channel." ms={4000} onConfirm={() => void postToDiscord(gameId, game, { event: "start", title: s.title }, { confirm: true })}>
                    Post to Discord: starting now
                  </ConfirmButton>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {played.length > 0 && (
        <>
          <h3>Played</h3>
          <ul className="plain session-list">
            {played.map(([id, s]) => (
              <li key={id} className="session-card played">
                <div className="row-between">
                  <strong>{s.title}</strong>
                  <span className="muted small">{formatWhen(s.endedAt ?? sessionTime(s) ?? 0)}</span>
                </div>
                {s.attended && <p className="muted small">With {s.attended.map((u) => names[u] ?? "a former player").join(", ") || "nobody recorded"}</p>}
                <div className="row wrap">
                  {s.recapId && isGm && (
                    <Link className="button-like" to={`/library/${gameId}?entry=${s.recapId}`}>
                      Recap
                    </Link>
                  )}
                  {s.recapId && sharedRecaps?.some(([r]) => r === s.recapId) && (
                    <button type="button" onClick={() => setReading(sharedRecaps.find(([r]) => r === s.recapId)!)}>
                      Read the recap
                    </button>
                  )}
                  {isGm && (s.logUrl || s.logLines !== undefined) && (
                    <button type="button" onClick={() => setLog({ title: s.title, path: sessionLogPath(gameId, id) })}>
                      Log ({s.logLines ?? 0} lines)
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {error && <p className="error">{error}</p>}
      {reading && (
        <Overlay title={reading[1].name} onClose={() => setReading(null)}>
          <Markdown body={reading[1].body ?? ""} />
        </Overlay>
      )}
      {log && <LogReader title={log.title} path={log.path} onClose={() => setLog(null)} />}
    </section>
  );
}

/** The next "Session N" number, after the highest in the titles so far. */
function nextNumber(sessions: Sessions | undefined): number {
  const nums = Object.values(sessions ?? {}).map((s) => Number(/session\s+(\d+)/i.exec(s.title)?.[1] ?? 0));
  return Math.max(Object.keys(sessions ?? {}).length, ...nums) + 1;
}

/** The same time a day later, for the next option. */
function dayAfter(value: string): string {
  const at = fromLocalInput(value);
  return at === undefined ? value : toLocalInput(at + 24 * 3600_000);
}

/** The GM proposes a session: a title and one time, or up to four for players to choose from. */
function PlanForm({ gameId, game, count, onDone }: { gameId: string; game: GameDoc; count: number; onDone: () => void }) {
  // A week from now at 7 PM, the GM's time.
  const weekOn = new Date();
  weekOn.setDate(weekOn.getDate() + 7);
  weekOn.setHours(19, 0, 0, 0);
  const [title, setTitle] = useState(`Session ${count}`);
  const [times, setTimes] = useState<string[]>([toLocalInput(weekOn.getTime())]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const ats = times.map(fromLocalInput).filter((x): x is number => x !== undefined);
    if (!ats.length) return setError("Give it a date and time.");
    setBusy(true);
    setError("");
    try {
      const now = Date.now();
      const s = cleanSession({ title, options: ats.map((at) => ({ id: newId().slice(0, 8), at })), rsvps: {}, status: "planned", createdAt: now }, now);
      await setDoc(sessionRef(gameId, newId()), s);
      // An availability poll (a few times to vote on) goes to Discord when the GM turned that on.
      if (s.options.length > 1) void postToDiscord(gameId, game, { event: "poll", title: s.title, times: s.options.map((o) => o.at) }, { confirm: true });
      onDone();
    } catch (err) {
      setError(friendlyError(err));
      setBusy(false);
    }
  };
  return (
    <form className="stack plan-session" onSubmit={save}>
      <label>
        Title
        <input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} required />
      </label>
      {times.map((t, i) => (
        <div key={i} className="row">
          <label className="grow">
            {times.length > 1 ? `Option ${i + 1}` : "When"}
            <input type="datetime-local" value={t} onChange={(e) => setTimes(times.map((x, j) => (j === i ? e.target.value : x)))} required />
          </label>
          {times.length > 1 && (
            <button type="button" className="icon" aria-label={`Remove option ${i + 1}`} onClick={() => setTimes(times.filter((_, j) => j !== i))}>
              <X aria-hidden="true" />
            </button>
          )}
        </div>
      ))}
      <p className="muted small">Times are in your time zone ({zone() || "this device's"}). Everyone sees them in their own.</p>
      <div className="row wrap">
        {times.length < MAX_OPTIONS && (
          <button type="button" onClick={() => setTimes([...times, dayAfter(times[times.length - 1])])}>
            Offer another time
          </button>
        )}
        <span className="grow" />
        <button type="button" onClick={onDone}>
          Cancel
        </button>
        <button className="go" disabled={busy}>
          {times.length > 1 ? "Ask players" : "Plan it"}
        </button>
      </div>
      {error && <p className="error">{error}</p>}
    </form>
  );
}

/** The GM reads a played session's archived log. */
/** A saved log, read through the Storage rules (GM only): it keeps what the GM hid from players. */
function LogReader({ title, path, onClose }: { title: string; path: string; onClose: () => void }) {
  const [lines, setLines] = useState<string[] | null | undefined>(undefined);
  useEffect(() => {
    getBytes(ref(storage, path))
      .then((b) => JSON.parse(new TextDecoder().decode(b)) as ArchivedLog)
      .then(
        (j) => setLines(Array.isArray(j.lines) ? j.lines.map(String) : []),
        () => setLines(null),
      );
  }, [path]);
  return (
    <Overlay title={`${title}: table log`} onClose={onClose}>
      {lines === undefined && <InlineLoader />}
      {lines === null && <p className="error">Couldn't load the log.</p>}
      {lines && (
        <ol className="plain session-log">
          {lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ol>
      )}
    </Overlay>
  );
}

// ---- The GM screen: ending a session ----

export interface SessionSoFar {
  lines: string[];
  attended: string[];
  popups: GmPopup[];
}

/**
 * Ending a session: saves its table log in Storage, marks it played with who came, drafts a recap in
 * the Campaign library (GM-only until shared), and starts the next session's log afresh.
 */
export function GmSessionMenu({ gameId, game, soFar, onEnded }: { gameId: string; game: GameDoc; soFar: () => SessionSoFar; onEnded: () => void }) {
  const sessions = useSessions(gameId, true);
  const gmCopy = useGmSchedule(gameId, true);
  const [snapshot] = useState(soFar);
  const now = Date.now();
  const players = Object.entries(game.members).filter(([, m]) => m.role === "player");
  const candidates = sessions ? upcomingSessions(sessions, now).filter(([, s]) => (sessionTime(s) ?? 0) < now + 12 * 3600_000) : [];
  const [which, setWhich] = useState<string>("");
  const [attended, setAttended] = useState<Set<string>>(() => new Set(snapshot.attended));
  const [recap, setRecap] = useState(true);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");
  const [error, setError] = useState("");
  const picked = which || candidates[0]?.[0] || "new";
  const lastEnded = sessions ? Math.max(0, ...Object.values(sessions).map((s) => s.endedAt ?? 0)) : 0;

  const end = async () => {
    setBusy(true);
    setError("");
    try {
      const at = Date.now();
      const id = picked === "new" ? newId() : picked;
      const base = picked === "new" ? cleanSession({ title: `Session ${nextNumber(sessions)}`, options: [{ id: "now", at }], rsvps: {}, createdAt: at }, at) : sessions![picked];
      const { lines, popups } = soFar();
      const r = ref(storage, sessionLogPath(gameId, id));
      const file: ArchivedLog = { sessionId: id, title: base.title, endedAt: at, lines };
      await uploadFile(r, new Blob([JSON.stringify(file)], { type: "application/json" }), { contentType: "application/json" });
      const who = players.filter(([u]) => attended.has(u)).map(([u]) => u);
      let recapId: string | undefined;
      if (recap) {
        recapId = newId();
        const body = recapDraft({
          title: base.title,
          at,
          attended: who.map((u) => game.members[u].displayName),
          rewards: rewardsSince(popups, lastEnded, Object.fromEntries(players.map(([u, m]) => [u, m.displayName]))),
          lines: lines.length,
        });
        await setDoc(doc(db, "games", gameId, "library", recapId), { ...newEntry("doc", { name: recapName(base.title, at), body, now: at, by: auth.currentUser?.uid }), recap: true, sessionId: id });
      }
      const played: GameSession = cleanSession({ ...base, status: "played", endedAt: at, attended: who, logLines: lines.length, ...(recapId ? { recapId } : {}) }, at);
      await setDoc(sessionRef(gameId, id), played);
      onEnded();
      const after = { ...(sessions ?? {}), [id]: played };
      await saveNextSession(gameId, game, after, gmCopy.data).catch(() => {});
      setDone(`${base.title} ended. Its log (${lines.length} line${lines.length === 1 ? "" : "s"}) is saved${recapId ? " and a recap draft is in the library" : ""}.`);
    } catch (err) {
      setError(friendlyError(err));
    }
    setBusy(false);
  };

  if (done) {
    return (
      <div className="stack end-session">
        <p role="status">{done}</p>
        <Link to={`/games/${gameId}`}>See it on the game page</Link>
      </div>
    );
  }
  return (
    <div className="stack end-session">
      <p className="muted small">Saves this session's table log ({snapshot.lines.length} line{snapshot.lines.length === 1 ? "" : "s"}) with the session, then clears the log for next time.</p>
      <label>
        Which session
        <select value={picked} onChange={(e) => setWhich(e.target.value)} disabled={!sessions}>
          {candidates.map(([id, s]) => (
            <option key={id} value={id}>
              {s.title} ({formatWhen(sessionTime(s)!)})
            </option>
          ))}
          <option value="new">One that wasn't planned</option>
        </select>
      </label>
      <fieldset className="stack">
        <legend>Who came</legend>
        {players.length === 0 && <p className="muted small">No players in this game yet.</p>}
        {players.map(([u, m]) => (
          <label key={u} className="row">
            <input
              type="checkbox"
              checked={attended.has(u)}
              onChange={(e) => {
                const next = new Set(attended);
                if (e.target.checked) next.add(u);
                else next.delete(u);
                setAttended(next);
              }}
            />
            {m.displayName}
          </label>
        ))}
      </fieldset>
      <label className="row">
        <input type="checkbox" checked={recap} onChange={(e) => setRecap(e.target.checked)} />
        Draft a recap in the Campaign library (only you see it until you share it)
      </label>
      <button type="button" className="go" onClick={end} disabled={busy || !sessions}>
        {busy ? "Ending…" : "End session"}
      </button>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
