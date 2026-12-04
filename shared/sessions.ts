// Sessions between sessions: the GM plans the next one (one time, or a few to choose from), players
// answer Yes, No or Maybe, and the front page shows each game's next session in every person's own
// time zone, with a reminder banner on the day. All of it is worked out in the browser: no email
// and no scheduled Cloud Function.
//
// Each session is a document in games/{gameId}/sessions. When the GM ends one from the GM screen,
// that session's table log is saved as a file in Storage, the live log starts afresh, and a recap
// draft goes in the Campaign library (a document with `recap: true`) for the GM to finish and share.
//
// The next session is copied onto the game document (`nextSession`) only while "Show the session
// schedule to players" is on, so the front page needs no extra reads; while it's off the copy lives
// in the GM-only gm/schedule document instead.
import type { GmPopup } from "./types.ts";
import { dealSummary } from "./rewards.ts";

export type Rsvp = "yes" | "no" | "maybe";
export const RSVPS: { key: Rsvp; label: string }[] = [
  { key: "yes", label: "Yes" },
  { key: "maybe", label: "Maybe" },
  { key: "no", label: "No" },
];

export interface SessionOption {
  id: string;
  /** When it starts (ms since 1970, UTC). */
  at: number;
}

export interface GameSession {
  title: string;
  /** One time, or a few for players to choose from. */
  options: SessionOption[];
  /** The option the GM picked; with a single option it's that one. */
  chosen?: string;
  /** Each player's answer to each option: rsvps[uid][optionId]. Players write only their own. */
  rsvps: Record<string, Record<string, Rsvp>>;
  status: "planned" | "played";
  /** When the GM ended it. */
  endedAt?: number;
  /** Who was there (uids), as the GM confirmed when ending it. */
  attended?: string[];
  /** The archived table log (a JSON file in Storage) and how many lines it has. */
  logUrl?: string;
  logLines?: number;
  /** Its recap in the Campaign library. */
  recapId?: string;
  createdAt: number;
  updatedAt: number;
}

/** What the front page shows of a game's next session. */
export interface NextSession {
  id: string;
  title: string;
  at: number;
  /** Still a proposal: players are choosing between `options` times. */
  proposed?: boolean;
  options?: number;
}

/** Times a session can offer: up to 10 for an availability poll (it was 4 before December 2026). */
export const MAX_OPTIONS = 10;
/** Sessions the game page shows (newest first): older ones stay in the library as recaps. */
export const SESSIONS_SHOWN = 12;
/** A session still counts as "next" this long after it starts (it's being played). */
export const RUNNING_MS = 6 * 3600_000;
/** The reminder banner shows from a day before a session starts. */
export const REMINDER_MS = 24 * 3600_000;

const idOf = (v: unknown) => (typeof v === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : undefined);
const isRsvp = (v: unknown): v is Rsvp => v === "yes" || v === "no" || v === "maybe";

/** A session as the GM saves it: a title, 1 to 4 distinct times, and answers only to those times. */
export function cleanSession(raw: unknown, now: number): GameSession {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const seen = new Set<number>();
  const options: SessionOption[] = [];
  for (const o of Array.isArray(r.options) ? r.options : []) {
    const id = idOf((o as SessionOption)?.id);
    const at = Math.round(Number((o as SessionOption)?.at));
    if (!id || !Number.isFinite(at) || at <= 0 || seen.has(at) || options.length >= MAX_OPTIONS) continue;
    seen.add(at);
    options.push({ id, at });
  }
  options.sort((a, b) => a.at - b.at);
  const ids = new Set(options.map((o) => o.id));
  const rsvps: GameSession["rsvps"] = {};
  for (const [uid, answers] of Object.entries((r.rsvps && typeof r.rsvps === "object" ? r.rsvps : {}) as Record<string, unknown>)) {
    if (!idOf(uid) && !/^[A-Za-z0-9]{1,128}$/.test(uid)) continue;
    const mine = Object.fromEntries(Object.entries((answers ?? {}) as Record<string, unknown>).filter(([k, v]) => ids.has(k) && isRsvp(v))) as Record<string, Rsvp>;
    if (Object.keys(mine).length) rsvps[uid] = mine;
  }
  const out: GameSession = {
    title: String(r.title ?? "").replace(/\s+/g, " ").trim().slice(0, 80) || "Next session",
    options,
    rsvps,
    status: r.status === "played" ? "played" : "planned",
    createdAt: Number(r.createdAt) > 0 ? Number(r.createdAt) : now,
    updatedAt: now,
  };
  const chosen = idOf(r.chosen);
  if (chosen && ids.has(chosen)) out.chosen = chosen;
  else if (options.length === 1) out.chosen = options[0].id;
  if (Number(r.endedAt) > 0) out.endedAt = Number(r.endedAt);
  if (Array.isArray(r.attended)) out.attended = r.attended.filter((u): u is string => typeof u === "string").slice(0, 50);
  if (typeof r.logUrl === "string" && /^https?:\/\//.test(r.logUrl)) out.logUrl = r.logUrl.slice(0, 2048);
  if (Number(r.logLines) >= 0 && r.logLines !== undefined) out.logLines = Math.round(Number(r.logLines));
  const recap = idOf(r.recapId);
  if (recap) out.recapId = recap;
  return out;
}

/** When a session starts: the picked time, or (while players are still choosing) the earliest. */
export function sessionTime(s: Pick<GameSession, "options" | "chosen">): number | undefined {
  const picked = s.options.find((o) => o.id === s.chosen);
  return picked ? picked.at : s.options[0]?.at;
}

/** Planned sessions that haven't been and gone, soonest first. */
export function upcomingSessions<T extends Pick<GameSession, "options" | "chosen" | "status">>(sessions: Record<string, T>, now: number): [string, T][] {
  return Object.entries(sessions)
    .filter(([, s]) => s.status === "planned" && s.options.some((o) => o.at + RUNNING_MS > now))
    .sort(([, a], [, b]) => (sessionTime(a) ?? 0) - (sessionTime(b) ?? 0));
}

/** The game's next session for the front page, or undefined if none is planned. */
export function nextSession(sessions: Record<string, GameSession>, now: number): NextSession | undefined {
  const [first] = upcomingSessions(sessions, now);
  if (!first) return undefined;
  const [id, s] = first;
  const at = s.chosen ? sessionTime(s)! : s.options.find((o) => o.at + RUNNING_MS > now)!.at;
  const out: NextSession = { id, title: s.title, at };
  if (!s.chosen && s.options.length > 1) {
    out.proposed = true;
    out.options = s.options.length;
  }
  return out;
}

/** A front-page copy still worth showing (not long past). */
export function stillNext(n: NextSession | undefined | null, now: number): NextSession | undefined {
  return n && typeof n.at === "number" && n.at + RUNNING_MS > now ? n : undefined;
}

/** Whether two copies of the next session say the same (Firestore may hand back keys in another order). */
export function sameNext(a: NextSession | undefined | null, b: NextSession | undefined | null): boolean {
  if (!a || !b) return !a && !b;
  return a.id === b.id && a.title === b.title && a.at === b.at && !!a.proposed === !!b.proposed && (a.options ?? 0) === (b.options ?? 0);
}

/**
 * A session time in the viewer's own time zone, e.g. "Fri 4 Dec, 7:00 PM". `timeZone` and `locale`
 * default to the browser's; tests pass them.
 */
export function formatWhen(at: number, opts: { timeZone?: string; locale?: string; zone?: boolean } = {}): string {
  return new Intl.DateTimeFormat(opts.locale ?? "en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: opts.timeZone,
    ...(opts.zone ? { timeZoneName: "short" } : {}),
  })
    .format(at)
    .replace(" am", " AM")
    .replace(" pm", " PM");
}

/** The value a datetime-local input shows for a time, in the browser's time zone (or `offsetMin`). */
export function toLocalInput(at: number, offsetMin = new Date(at).getTimezoneOffset()): string {
  return new Date(at - offsetMin * 60_000).toISOString().slice(0, 16);
}

/** A datetime-local input's value as a time: it's in the browser's own time zone. */
export function fromLocalInput(value: string): number | undefined {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return undefined;
  const at = new Date(value).getTime();
  return Number.isFinite(at) ? at : undefined;
}

/**
 * The reminder banner's words, from a day before a session until a few hours after it starts;
 * undefined the rest of the time.
 */
export function reminderText(at: number, now: number): string | undefined {
  const left = at - now;
  if (left > REMINDER_MS || left <= -RUNNING_MS) return undefined;
  if (left <= 0) return "Happening now";
  const min = Math.round(left / 60_000);
  if (min < 60) return `Starts in ${Math.max(1, min)} minute${min === 1 ? "" : "s"}`;
  const h = Math.round(left / 3600_000);
  return `Starts in ${h} hour${h === 1 ? "" : "s"}`;
}

/** Sets (or clears, with null) one player's answer to one time. */
export function withRsvp(s: Pick<GameSession, "options" | "rsvps">, uid: string, optionId: string, answer: Rsvp | null): Record<string, Rsvp> {
  if (!s.options.some((o) => o.id === optionId)) throw new Error("That time isn't on offer any more.");
  const mine = { ...(s.rsvps[uid] ?? {}) };
  if (answer) mine[optionId] = answer;
  else delete mine[optionId];
  return mine;
}

/** Each time's answers from players still in the game, with their names. */
export function tally(s: Pick<GameSession, "rsvps">, optionId: string, members: Record<string, { displayName: string; role: string }>): Record<Rsvp, string[]> {
  const out: Record<Rsvp, string[]> = { yes: [], maybe: [], no: [] };
  for (const [uid, answers] of Object.entries(s.rsvps ?? {})) {
    const m = members[uid];
    const a = answers?.[optionId];
    if (m && m.role === "player" && a) out[a].push(m.displayName);
  }
  for (const k of Object.keys(out) as Rsvp[]) out[k].sort((a, b) => a.localeCompare(b));
  return out;
}

/** Players who haven't answered any time yet. */
export function notAnswered(s: Pick<GameSession, "rsvps">, members: Record<string, { displayName: string; role: string }>): string[] {
  return Object.entries(members)
    .filter(([uid, m]) => m.role === "player" && !Object.keys(s.rsvps?.[uid] ?? {}).length)
    .map(([, m]) => m.displayName)
    .sort((a, b) => a.localeCompare(b));
}

// ---- Ending a session ----

/** Where a session's archived log goes in Storage. */
export function sessionLogPath(gameId: string, sessionId: string): string {
  return `games/${gameId}/sessions/${sessionId}/log.json`;
}

export interface ArchivedLog {
  sessionId: string;
  title: string;
  endedAt: number;
  lines: string[];
}

/** The rewards players got from the GM's popups sent since `since`, in words. */
export function rewardsSince(popups: GmPopup[] | undefined, since: number, names: Record<string, string>): string[] {
  const out: string[] = [];
  for (const p of popups ?? []) {
    if (p.sentAt < since || p.deal?.kind !== "reward") continue;
    const got = Object.entries(p.outcomes ?? {}).filter(([, o]) => o === "gained").map(([uid]) => names[uid] ?? "Someone");
    if (got.length) out.push(`${got.join(", ")}: ${dealSummary(p.deal)}${p.title ? ` (${p.title})` : ""}`);
  }
  return out;
}

/** A recap draft for the Campaign library, in its Markdown: when, who came, what they got, then notes. */
export function recapDraft(r: { title: string; at: number; attended: string[]; rewards: string[]; lines: number; timeZone?: string }): string {
  const parts = [
    `**Played:** ${formatWhen(r.at, { timeZone: r.timeZone, zone: true })}`,
    "",
    `**Who came:** ${r.attended.length ? r.attended.join(", ") : "nobody recorded"}`,
    "",
    "## Rewards",
    ...(r.rewards.length ? r.rewards.map((x) => `- ${x}`) : ["- None handed out from the GM screen."]),
    "",
    "## What happened",
    "",
    `_Write the recap here. The table log (${r.lines} line${r.lines === 1 ? "" : "s"}) is saved with the session on the game page._`,
  ];
  return parts.join("\n");
}

/** A recap entry's name: the session's title and date, e.g. "Session 4 recap (4 Dec)". */
export function recapName(title: string, at: number, timeZone?: string): string {
  const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone }).format(at);
  return `${title} recap (${day})`.slice(0, 80);
}

/** The next session across all your games, if any is still ahead. */
export function soonestSession(games: { nextSession?: NextSession }[], now: number): NextSession | undefined {
  let best: NextSession | undefined;
  for (const g of games) {
    const n = g.nextSession;
    if (n && n.at > now && (!best || n.at < best.at)) best = n;
  }
  return best;
}

// ---- Availability poll ----

/** A time's score in the poll: Yes counts 2, Maybe 1, No 0, from players still in the game. */
export function pollScore(s: Pick<GameSession, "rsvps">, optionId: string, members: Record<string, { displayName: string; role: string }>): { score: number; yes: number; maybe: number; no: number } {
  const t = tally(s, optionId, members);
  return { score: t.yes.length * 2 + t.maybe.length, yes: t.yes.length, maybe: t.maybe.length, no: t.no.length };
}

/**
 * The poll's best time: the highest score, then the fewest No answers, then the earliest. Only a
 * time still to come, and only once somebody has answered; undefined otherwise.
 */
export function bestOption(s: Pick<GameSession, "rsvps" | "options">, members: Record<string, { displayName: string; role: string }>, now: number): string | undefined {
  let best: { id: string; score: number; no: number; at: number } | undefined;
  for (const o of s.options) {
    if (o.at + RUNNING_MS <= now) continue;
    const p = pollScore(s, o.id, members);
    if (!p.yes && !p.maybe && !p.no) continue;
    if (!best || p.score > best.score || (p.score === best.score && (p.no < best.no || (p.no === best.no && o.at < best.at)))) best = { id: o.id, score: p.score, no: p.no, at: o.at };
  }
  return best && best.score > 0 ? best.id : undefined;
}

/** The poll as a grid for the GM: each player still in the game, and their answer to each time. */
export function pollGrid(s: Pick<GameSession, "rsvps" | "options">, members: Record<string, { displayName: string; role: string }>): { uid: string; name: string; answers: (Rsvp | undefined)[] }[] {
  return Object.entries(members)
    .filter(([, m]) => m.role === "player")
    .map(([uid, m]) => ({ uid, name: m.displayName, answers: s.options.map((o) => s.rsvps?.[uid]?.[o.id]) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// ---- Calendar file ----

/** How long a session lasts in a calendar, when nothing says otherwise. */
export const ICS_DURATION_MS = 3 * 3600_000;

const icsTime = (at: number) => new Date(at).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
/** RFC 5545 text: backslashes, semicolons, commas and line breaks escaped. */
const icsText = (v: string) => v.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
/** Lines over 75 octets fold onto the next line with a leading space (RFC 5545 3.1). */
function fold(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (new TextEncoder().encode(rest).length > 75) {
    let cut = 74;
    while (new TextEncoder().encode(rest.slice(0, cut)).length > 74) cut--;
    out.push(rest.slice(0, cut));
    rest = " " + rest.slice(cut);
  }
  out.push(rest);
  return out.join("\r\n");
}

/**
 * A session as an .ics calendar file (one event, in UTC so every calendar shows it in its own time
 * zone). Made in the browser and downloaded: nothing is stored. `url` is the game page's link.
 */
export function sessionIcs(a: { sessionId: string; gameId: string; title: string; gameName: string; at: number; url: string; now: number }): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Seed of Light Project//Sessions//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${a.sessionId}.${a.gameId}@solp`,
    `DTSTAMP:${icsTime(a.now)}`,
    `DTSTART:${icsTime(a.at)}`,
    `DTEND:${icsTime(a.at + ICS_DURATION_MS)}`,
    `SUMMARY:${icsText(`${a.gameName}: ${a.title}`)}`,
    `DESCRIPTION:${icsText(`Join the game: ${a.url}`)}`,
    `URL:${a.url}`,
    "BEGIN:VALARM",
    "TRIGGER:-PT1H",
    "ACTION:DISPLAY",
    `DESCRIPTION:${icsText(a.title)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}

/** A file name for the session's .ics file. */
export function icsFileName(title: string): string {
  return `${title.replace(/[^A-Za-z0-9 _-]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "session"}.ics`;
}
