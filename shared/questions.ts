// "Ask the GM": a player sends a short question from their phone ("Can I clash Rook's second die?")
// and the GM answers Yes, No or with a line, from the GM screen's "Needs you" tray (shared/gmInbox.ts).
// Questions ride on the table over the table connection, like crafting requests: no database reads,
// and they're saved with the table's usual autosave. A phone gets only its own player's questions.
import { ActionError, type Actor } from "./core.ts";
import { newId } from "./id.ts";
import type { TableState } from "./types.ts";

export interface GmQuestion {
  id: string;
  /** The player (user id) and their character's name. */
  uid: string;
  who: string;
  text: string;
  at: number;
  /** The GM's answer. Missing: still waiting. */
  answer?: string;
  answeredAt?: number;
}

/** Questions kept on the table at once; answered ones go first. */
export const MAX_QUESTIONS = 20;
export const MAX_QUESTION_LENGTH = 200;
export const MAX_ANSWER_LENGTH = 200;
/** A player can't have more than this many waiting at once, so a stuck button can't flood the GM. */
export const MAX_WAITING_PER_PLAYER = 3;

const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

function nameOf(table: TableState, uid: string, fallback: string): string {
  return Object.values(table.tokens).find((t) => t.ownerId === uid && t.side === "player")?.name || fallback;
}

function trim(table: TableState) {
  const all = table.questions ?? [];
  let over = all.length - MAX_QUESTIONS;
  table.questions = all.filter((q) => !(over > 0 && q.answer !== undefined && over--));
  if (table.questions.length > MAX_QUESTIONS) table.questions = table.questions.slice(-MAX_QUESTIONS);
  if (!table.questions.length) delete table.questions;
}

/** A player asks the GM something. */
export function askGm(table: TableState, actor: Actor, a: { text?: unknown }, now = Date.now()): GmQuestion {
  if (actor.role === "gm") throw new ActionError("Players ask the GM questions.");
  const text = str(a.text, MAX_QUESTION_LENGTH);
  if (!text) throw new ActionError("Write a question first.");
  const waiting = (table.questions ?? []).filter((q) => q.uid === actor.uid && q.answer === undefined);
  if (waiting.length >= MAX_WAITING_PER_PLAYER) throw new ActionError("Your GM hasn't answered your last questions yet.");
  const q: GmQuestion = { id: newId(), uid: actor.uid, who: nameOf(table, actor.uid, actor.displayName), text, at: now };
  table.questions = [...(table.questions ?? []), q];
  trim(table);
  return q;
}

/** The GM answers ("Yes", "No", or a line of their own). Answers aren't posted to the shared log: they're between the GM and that player. */
export function answerGm(table: TableState, a: { questionId?: unknown; answer?: unknown }, now = Date.now()): void {
  const q = table.questions?.find((x) => x.id === String(a.questionId));
  if (!q) throw new ActionError("That question is gone.");
  const answer = str(a.answer, MAX_ANSWER_LENGTH);
  if (!answer) throw new ActionError("Write an answer first.");
  q.answer = answer;
  q.answeredAt = now;
}

/** The asker (or the GM) clears a question off the table. */
export function dismissQuestion(table: TableState, actor: Actor, questionId: unknown): boolean {
  const q = table.questions?.find((x) => x.id === String(questionId));
  if (!q) return false;
  if (actor.role !== "gm" && q.uid !== actor.uid) throw new ActionError("That's someone else's question.");
  table.questions = table.questions!.filter((x) => x !== q);
  if (!table.questions.length) delete table.questions;
  return true;
}

/** A phone gets its own player's questions; the board none. */
export function questionsFor(table: TableState, uid: string | undefined): GmQuestion[] | undefined {
  const mine = uid ? (table.questions ?? []).filter((q) => q.uid === uid) : [];
  return mine.length ? mine : undefined;
}

