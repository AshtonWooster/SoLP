// Boss phases: on a GM character, up to MAX_PHASES phases that switch on one after another, each once,
// when its condition is met (Health at most X %, a round, an ally down, or the GM presses it). A
// phase can swap the Combat Deck, add and remove Passives, recover Stagger and Health, give statuses,
// play a VFX and say a line. They're written on the character in the Character editor and copied onto
// each token placed from it, so the table needs no extra reads; a character without phases plays as
// before. Players never get them (shared/secrets.ts).
import { teamOf } from "./teams.ts";
import { effectOps, rebuildEnemyDeck, recordProc } from "./combat.ts";
import type { DeckEntry } from "./character.ts";
import { giveEffect } from "./effects.ts";
import type { TableState, Token } from "./types.ts";
import { directVfxKey } from "./vfx.ts";

export const MAX_PHASES = 4;
export const MAX_PHASE_STATUSES = 4;
export const PHASE_NAME_MAX = 40;
export const PHASE_LINE_MAX = 140;

export type PhaseWhen =
  /** Health at or below this share of max (1–99 %). */
  | { kind: "hp"; pct: number }
  /** From this combat round on. */
  | { kind: "round"; n: number }
  /** Another character on its side is down (0 Health or Knocked Out). */
  | { kind: "allyDown" }
  /** Only when the GM presses "Next phase". */
  | { kind: "manual" };

export const PHASE_WHENS: { value: PhaseWhen["kind"]; label: string }[] = [
  { value: "hp", label: "Health at or below" },
  { value: "round", label: "From round" },
  { value: "allyDown", label: "An ally goes down" },
  { value: "manual", label: "When I press it" },
];

export interface BossPhase {
  id: string;
  name: string;
  when: PhaseWhen;
  /** A new Combat Deck from the character's own Pages. Missing: the deck stays. */
  deck?: DeckEntry[];
  /** Passives (library effect ids) it gains, and ones it loses. */
  addPassives?: string[];
  removePassives?: string[];
  /** Stagger back to full. */
  recoverStagger?: boolean;
  /** Health it recovers, as a share of max (1–100 %). */
  healPct?: number;
  /** Statuses it gains (library ids). */
  statuses?: { defId: string; count: number }[];
  /** A VFX from the VFX library, played on it as the phase starts. */
  vfxId?: string;
  /** A line it says, in the log every screen shows. */
  line?: string;
}

const str = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const ids = (v: unknown, max = 20) => (Array.isArray(v) ? [...new Set(v.map((x) => str(x, 80)).filter(Boolean))].slice(0, max) : []);
const int = (v: unknown, min: number, max: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : undefined;
};

function cleanWhen(raw: unknown): PhaseWhen {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (r.kind === "round") return { kind: "round", n: int(r.n, 1, 99) ?? 2 };
  if (r.kind === "allyDown") return { kind: "allyDown" };
  if (r.kind === "manual") return { kind: "manual" };
  return { kind: "hp", pct: int(r.pct, 1, 99) ?? 50 };
}

/** Phases as they may be saved: at most MAX_PHASES, only known fields. Undefined when there are none. */
export function cleanPhases(raw: unknown): BossPhase[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out = raw.slice(0, MAX_PHASES).map((x, i): BossPhase => {
    const r = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const p: BossPhase = { id: str(r.id, 40) || `phase${i + 1}`, name: str(r.name, PHASE_NAME_MAX) || `Phase ${i + 2}`, when: cleanWhen(r.when) };
    if (Array.isArray(r.deck)) {
      p.deck = r.deck
        .map((e) => e as Record<string, unknown>)
        .filter((e) => typeof e?.pageId === "string")
        .map((e) => ({ pageId: str(e.pageId, 80), copies: int(e.copies, 0, 12) ?? 0 }))
        .filter((e) => e.copies > 0)
        .slice(0, 60);
    }
    const add = ids(r.addPassives);
    if (add.length) p.addPassives = add;
    const remove = ids(r.removePassives);
    if (remove.length) p.removePassives = remove;
    if (r.recoverStagger === true) p.recoverStagger = true;
    const heal = int(r.healPct, 0, 100);
    if (heal) p.healPct = heal;
    if (Array.isArray(r.statuses)) {
      const statuses = r.statuses
        .map((s) => s as Record<string, unknown>)
        .filter((s) => typeof s?.defId === "string" && s.defId)
        .map((s) => ({ defId: str(s.defId, 80), count: int(s.count, 1, 99) ?? 1 }))
        .slice(0, MAX_PHASE_STATUSES);
      if (statuses.length) p.statuses = statuses;
    }
    const vfx = str(r.vfxId, 80);
    if (vfx) p.vfxId = vfx;
    const line = str(r.line, PHASE_LINE_MAX);
    if (line) p.line = line;
    return p;
  });
  return out.length ? out : undefined;
}

export function newPhase(n: number): BossPhase {
  return { id: `phase${Date.now().toString(36)}${n}`, name: `Phase ${n + 2}`, when: { kind: "hp", pct: n === 0 ? 50 : 25 } };
}

/** "Health at or below 50 %": a phase's condition, for the editor and the GM's token popup. */
export function phaseWhenText(w: PhaseWhen): string {
  switch (w.kind) {
    case "hp":
      return `Health at or below ${w.pct} %`;
    case "round":
      return `From round ${w.n}`;
    case "allyDown":
      return "When an ally goes down";
    case "manual":
      return "When the GM presses it";
  }
}

/** The phase that comes next for a token (phases go in order, each once), or undefined. */
export function nextPhase(t: Pick<Token, "phases" | "phase">): BossPhase | undefined {
  return t.phases?.[t.phase ?? 0];
}

const isDown = (t: Token) => t.resources.hp <= 0 || !!t.status?.knockedOut || !!t.status?.dead;

/** Whether the token's next phase should start now. A character that's down never changes phase. */
export function phaseDue(table: TableState, t: Token): boolean {
  const p = nextPhase(t);
  if (!p || isDown(t)) return false;
  switch (p.when.kind) {
    case "hp":
      return t.resources.maxHp > 0 && t.resources.hp * 100 <= t.resources.maxHp * p.when.pct;
    case "round":
      return !!table.combat && table.combat.round >= p.when.n;
    case "allyDown":
      return Object.values(table.tokens).some((o) => o.id !== t.id && teamOf(table, o) === teamOf(table, t) && isDown(o));
    case "manual":
      return false;
  }
}

/**
 * Starts a token's next phase: changes its deck, Passives, Health, Stagger and statuses, plays its
 * VFX, and says its line. Returns the log lines (the caller says them).
 */
export function enterPhase(table: TableState, t: Token): string[] {
  const p = nextPhase(t);
  if (!p) return [];
  t.phase = (t.phase ?? 0) + 1;
  const lines = [`⚔ ${t.name} enters ${p.name}!`];
  if (p.deck && t.side !== "player") {
    const own = new Set((t.pages ?? []).map((x) => x.id));
    const deck = p.deck.filter((e) => own.has(e.pageId));
    if (deck.length) {
      t.deck = deck;
      rebuildEnemyDeck(table, t);
    }
  }
  if (p.removePassives?.length || p.addPassives?.length) {
    const next = (t.passiveEffects ?? []).filter((id) => !p.removePassives?.includes(id));
    for (const id of p.addPassives ?? []) if (!next.includes(id)) next.push(id);
    if (next.length) t.passiveEffects = next.slice(0, 30);
    else delete t.passiveEffects;
  }
  const r = t.resources;
  if (p.recoverStagger) r.stagger = r.maxStagger;
  if (p.healPct) r.hp = Math.min(r.maxHp, r.hp + Math.ceil((r.maxHp * p.healPct) / 100));
  if (p.recoverStagger && t.status?.staggered) {
    delete t.status.staggered;
    delete t.status.staggerUpkeeps;
  }
  if (p.statuses?.length) {
    const ops = effectOps(table);
    for (const s of p.statuses) giveEffect(ops, t, s.defId, s.count);
  }
  if (p.vfxId && table.combat) recordProc(table.combat, t.id, directVfxKey(p.vfxId), { die: true, self: true });
  if (p.line) lines.push(`${t.name}: "${p.line}"`);
  return lines;
}

/** Starts every phase that's due, after any change to the table. Returns the log lines. */
export function phasesAfter(table: TableState): string[] {
  const lines: string[] = [];
  for (const t of Object.values(table.tokens)) {
    // A big hit past two thresholds starts both, one after another.
    for (let i = 0; i < MAX_PHASES && t.phases?.length && phaseDue(table, t); i++) lines.push(...enterPhase(table, t));
  }
  return lines;
}
