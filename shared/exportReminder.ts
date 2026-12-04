// A reminder on the game page for the GM to export the whole campaign now and then, so a copy lives
// on their own computer. Kept per device in localStorage (src/exportReminder.ts): no database writes.
import { PACKAGE_KINDS, type GameAssets, type Pick } from "./packages.ts";

const DAY = 24 * 60 * 60 * 1000;
/** Ask again once the last export is this old. */
export const EXPORT_EVERY_DAYS = 30;
/** "Not now" quiets the reminder for this long. */
export const SNOOZE_DAYS = 14;
/** A brand-new game has nothing worth saving yet. */
export const NEW_GAME_DAYS = 7;

/** What this device remembers about one game's exports. */
export interface ExportMark {
  exportedAt?: number;
  snoozedUntil?: number;
}
export type ExportMarks = Record<string, ExportMark>;

/** Reads the stored marks, dropping anything that isn't a number. */
export function marksOf(raw: unknown): ExportMarks {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: ExportMarks = {};
  for (const [id, m] of Object.entries(raw as Record<string, unknown>)) {
    if (!m || typeof m !== "object") continue;
    const { exportedAt, snoozedUntil } = m as Record<string, unknown>;
    const mark: ExportMark = {};
    if (typeof exportedAt === "number" && Number.isFinite(exportedAt)) mark.exportedAt = exportedAt;
    if (typeof snoozedUntil === "number" && Number.isFinite(snoozedUntil)) mark.snoozedUntil = snoozedUntil;
    out[id] = mark;
  }
  return out;
}

/** Whether to show the reminder: the game is past its first week, not snoozed, and not exported in a month. */
export function needsExport(mark: ExportMark | undefined, createdAt: number, now: number): boolean {
  if (now - createdAt < NEW_GAME_DAYS * DAY) return false;
  if (mark?.snoozedUntil && now < mark.snoozedUntil) return false;
  return !mark?.exportedAt || now - mark.exportedAt >= EXPORT_EVERY_DAYS * DAY;
}

/** The reminder's line. */
export function reminderText(mark: ExportMark | undefined, now: number): string {
  if (!mark?.exportedAt) return "You haven't saved a copy of this campaign from this device yet.";
  const days = Math.floor((now - mark.exportedAt) / DAY);
  return `Your last copy of this campaign from this device is ${days} days old.`;
}

export const markExported = (marks: ExportMarks, gameId: string, now: number): ExportMarks => ({ ...marks, [gameId]: { exportedAt: now } });
export const snooze = (marks: ExportMarks, gameId: string, now: number): ExportMarks => ({ ...marks, [gameId]: { ...marks[gameId], snoozedUntil: now + SNOOZE_DAYS * DAY } });

/** Every exportable thing in the game, for "Export everything" (folders come along with what's in them). */
export function everyPick(assets: GameAssets): Pick[] {
  return PACKAGE_KINDS.flatMap(({ key }) =>
    Object.entries((assets[key] ?? {}) as Record<string, unknown>)
      .filter(([, d]) => !(key === "library" && (d as { kind?: string }).kind === "folder"))
      .map(([id]) => ({ kind: key, id })),
  );
}

/** Whether a set of picks covers the whole game, so an export counts as a full copy. */
export function coversEverything(assets: GameAssets, picks: Pick[]): boolean {
  const have = new Set(picks.map((p) => `${p.kind}:${p.id}`));
  const all = everyPick(assets);
  return all.length > 0 && all.every((p) => have.has(`${p.kind}:${p.id}`));
}
