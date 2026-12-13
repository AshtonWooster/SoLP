// Session zero: the GM writes a few questions (the tone the group wants, hard lines, what each player
// hopes for), and each player answers them once, from the game's page. Only the GM reads the answers.
// The questions sit in the game's settings (settings.sessionZero); each player's answers are one small
// document, games/{gameId}/sessionZero/{uid}, read only by that player and the GMs (firestore.rules).
import { newId } from "./id.ts";
import type { GameDoc } from "./types.ts";

export interface SessionQuestion {
  id: string;
  text: string;
}

export interface SessionZero {
  /** A short note from the GM above the questions. */
  intro?: string;
  questions: SessionQuestion[];
}

/** One player's answers (games/{gameId}/sessionZero/{uid}). */
export interface SessionAnswers {
  /** By question id. */
  answers: Record<string, string>;
  updatedAt: number;
}

export const QUESTIONS_MAX = 20;
export const QUESTION_MAX = 200;
export const ANSWER_MAX = 1500;
export const INTRO_MAX = 500;

/** A starting set, from the usual session-zero tools (expectations, lines and veils). */
export const SUGGESTED_QUESTIONS = [
  "What kind of story are you hoping for? Grim, hopeful, funny, mysterious…",
  "What do you enjoy most: fights, talking with people, exploring, puzzles, building your character?",
  "Lines: what should never come up in our game?",
  "Veils: what can happen, but off-screen, without the details?",
  "Is there anything from your character's past you'd like the story to pick up?",
  "Anything else the GM should know (how often you can play, how you like to be told about rules)?",
];

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

/** The GM's questions, tidied: blank ones dropped, each cut to size, at most QUESTIONS_MAX. */
export function cleanSessionZero(raw: unknown): SessionZero | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as { intro?: unknown; questions?: unknown };
  const seen = new Set<string>();
  const questions: SessionQuestion[] = [];
  for (const q of Array.isArray(r.questions) ? r.questions : []) {
    const text = String((q as SessionQuestion)?.text ?? "").replace(/\s+/g, " ").trim().slice(0, QUESTION_MAX);
    if (!text) continue;
    let id = String((q as SessionQuestion)?.id ?? "");
    if (!ID_RE.test(id) || seen.has(id)) id = newId();
    seen.add(id);
    questions.push({ id, text });
    if (questions.length >= QUESTIONS_MAX) break;
  }
  const intro = String(r.intro ?? "").trim().slice(0, INTRO_MAX);
  if (!questions.length) return undefined;
  return { ...(intro ? { intro } : {}), questions };
}

/** The game's session-zero questions, if the GM wrote any. */
export function sessionZeroOf(game: Pick<GameDoc, "settings"> | undefined): SessionZero | undefined {
  return cleanSessionZero(game?.settings?.sessionZero);
}

/** A player's answers, tidied for saving: only the game's questions, cut to size, blanks left out. */
export function cleanAnswers(questions: SessionQuestion[], raw: Record<string, unknown> | undefined, now: number): SessionAnswers {
  const answers: Record<string, string> = {};
  for (const q of questions) {
    const a = String(raw?.[q.id] ?? "").trim().slice(0, ANSWER_MAX);
    if (a) answers[q.id] = a;
  }
  return { answers, updatedAt: now };
}

/** How many of the questions a player answered. */
export function answeredCount(questions: SessionQuestion[], answers: SessionAnswers | undefined): number {
  return questions.filter((q) => answers?.answers?.[q.id]?.trim()).length;
}
